import { Context, Duration, Effect, flow, Layer, type Redacted, Schedule, Schema } from "effect";
import {
  HttpBody,
  HttpClient,
  HttpClientError,
  HttpClientRequest,
  HttpClientResponse,
} from "effect/http";

import { GitHubError, RepoNotFound } from "./errors.ts";
import { PullRequest, Repo } from "./schemas.ts";

export type GitHubOptions = {
  readonly token: Redacted.Redacted;
  readonly baseUrl?: string;
};

export type PullRequestQuery = {
  readonly head: string;
  readonly base: string;
};

export type NewPullRequest = {
  readonly title: string;
  readonly body: string;
  readonly head: string;
  readonly base: string;
};

export const GITHUB_API = "https://api.github.com";

export class GitHub extends Context.Service<
  GitHub,
  {
    getRepo(repo: string): Effect.Effect<Repo, RepoNotFound | GitHubError>;
    listOpenPullRequests(
      repo: string,
      query: PullRequestQuery,
    ): Effect.Effect<ReadonlyArray<PullRequest>, GitHubError>;
    createPullRequest(
      repo: string,
      pullRequest: NewPullRequest,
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
          HttpClient.filterStatusOk,
          HttpClient.retryTransient({
            times: 2,
            schedule: Schedule.exponential(Duration.seconds(1)),
          }),
          HttpClient.transformResponse(Effect.timeout(Duration.seconds(30))),
        );

        const getRepo = Effect.fn("GitHub.getRepo")(
          function* (repo: string) {
            yield* Effect.annotateCurrentSpan({ "github.repo": repo });

            const response = yield* client.get(`/repos/${repo}`);

            return yield* HttpClientResponse.schemaBodyJson(Repo)(response);
          },
          (effect, repo) =>
            Effect.catchIf(effect, hasStatus(404), () => Effect.fail(new RepoNotFound({ repo }))),
          Effect.catchTag(unexpectedErrorTags, toGitHubError),
        );

        const listOpenPullRequests = Effect.fn("GitHub.listOpenPullRequests")(
          function* (repo: string, query: PullRequestQuery) {
            yield* Effect.annotateCurrentSpan({ "github.repo": repo });

            const response = yield* client.get(`/repos/${repo}/pulls`, {
              urlParams: { head: query.head, base: query.base, state: "open" },
            });

            return yield* HttpClientResponse.schemaBodyJson(Schema.Array(PullRequest))(response);
          },
          Effect.catchTag(unexpectedErrorTags, toGitHubError),
        );

        const createPullRequest = Effect.fn("GitHub.createPullRequest")(
          function* (repo: string, pullRequest: NewPullRequest) {
            yield* Effect.annotateCurrentSpan({ "github.repo": repo });

            const response = yield* client.post(`/repos/${repo}/pulls`, {
              body: HttpBody.jsonUnsafe(pullRequest),
            });

            return yield* HttpClientResponse.schemaBodyJson(PullRequest)(response);
          },
          Effect.catchTag(unexpectedErrorTags, toGitHubError),
        );

        return GitHub.of({ getRepo, listOpenPullRequests, createPullRequest });
      }),
    );
}

const hasStatus = (status: number) => (error: unknown) =>
  HttpClientError.isHttpClientError(error) && error.response?.status === status;

const unexpectedErrorTags = ["HttpClientError", "SchemaError", "TimeoutError"] as const;

const toGitHubError = (cause: unknown) => Effect.fail(new GitHubError({ cause }));
