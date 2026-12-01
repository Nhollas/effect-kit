import { Context, Duration, Effect, flow, Layer, type Redacted, Schedule, Schema } from "effect";
import { HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http";

import { GitHubError, RepoNotFound } from "./errors.ts";
import { PullRequest, Repo } from "./schemas.ts";

export type GitHubOptions = {
  readonly token: Redacted.Redacted;
  readonly baseUrl?: string;
};

export const GITHUB_API = "https://api.github.com";

export class GitHub extends Context.Service<
  GitHub,
  {
    getRepo(repo: string): Effect.Effect<Repo, RepoNotFound | GitHubError>;
    listOpenPullRequests(
      repo: string,
      params: { readonly head: string; readonly base: string },
    ): Effect.Effect<ReadonlyArray<PullRequest>, GitHubError>;
    createPullRequest(
      repo: string,
      params: {
        readonly title: string;
        readonly body: string;
        readonly head: string;
        readonly base: string;
      },
    ): Effect.Effect<PullRequest, GitHubError>;
  }
>()("@abstraction-library/github/GitHub") {
  static readonly layer = (options: GitHubOptions) =>
    Layer.effect(
      GitHub,
      Effect.gen(function* () {
        const client = (yield* HttpClient.HttpClient).pipe(
          HttpClient.mapRequest(
            flow(
              HttpClientRequest.prependUrl(options.baseUrl ?? GITHUB_API),
              HttpClientRequest.bearerToken(options.token),
              HttpClientRequest.setHeaders({
                Accept: "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
              }),
            ),
          ),
          HttpClient.retryTransient({
            times: 2,
            schedule: Schedule.exponential(Duration.seconds(1)),
          }),
          HttpClient.transformResponse(Effect.timeout(Duration.seconds(30))),
        );

        const getRepo = Effect.fn("GitHub.getRepo")(function* (repo: string) {
          yield* Effect.annotateCurrentSpan({ "github.repo": repo });
          const response = yield* client.get(`/repos/${repo}`);
          return yield* HttpClientResponse.matchStatus(response, {
            "2xx": (res) => HttpClientResponse.schemaBodyJson(Repo)(res),
            404: () => Effect.fail(new RepoNotFound({ repo })),
            orElse: unexpectedStatus,
          });
        }, Effect.catchTags(unexpected));

        const listOpenPullRequests = Effect.fn("GitHub.listOpenPullRequests")(function* (
          repo: string,
          params: { readonly head: string; readonly base: string },
        ) {
          yield* Effect.annotateCurrentSpan({ "github.repo": repo });
          const response = yield* client.get(`/repos/${repo}/pulls`, {
            urlParams: {
              head: params.head,
              base: params.base,
              state: "open",
            },
          });
          return yield* HttpClientResponse.matchStatus(response, {
            "2xx": (res) => HttpClientResponse.schemaBodyJson(Schema.Array(PullRequest))(res),
            orElse: unexpectedStatus,
          });
        }, Effect.catchTags(unexpected));

        const createPullRequest = Effect.fn("GitHub.createPullRequest")(function* (
          repo: string,
          params: {
            readonly title: string;
            readonly body: string;
            readonly head: string;
            readonly base: string;
          },
        ) {
          yield* Effect.annotateCurrentSpan({ "github.repo": repo });
          const response = yield* HttpClientRequest.post(`/repos/${repo}/pulls`).pipe(
            HttpClientRequest.bodyJsonUnsafe(params),
            client.execute,
          );
          return yield* HttpClientResponse.matchStatus(response, {
            "2xx": (res) => HttpClientResponse.schemaBodyJson(PullRequest)(res),
            orElse: unexpectedStatus,
          });
        }, Effect.catchTags(unexpected));

        return GitHub.of({ getRepo, listOpenPullRequests, createPullRequest });
      }),
    );
}

const unexpectedStatus = (response: HttpClientResponse.HttpClientResponse) =>
  Effect.fail(
    new HttpClientError.HttpClientError({
      reason: new HttpClientError.StatusCodeError({
        request: response.request,
        response,
      }),
    }),
  );

const toGitHubError = (cause: unknown) => Effect.fail(new GitHubError({ cause }));

const unexpected = {
  HttpClientError: toGitHubError,
  SchemaError: toGitHubError,
  TimeoutError: toGitHubError,
} as const;
