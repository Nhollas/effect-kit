import { Context, Duration, Effect, flow, Layer, Redacted, Schedule, Schema } from "effect";
import { HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http";

import { GitLabError, MergeRequestAlreadyExists, ProjectNotFound } from "./errors.ts";
import { MergeRequest, Project } from "./schemas.ts";

export type GitLabOptions = {
  readonly token: Redacted.Redacted;
  /** The GitLab host, e.g. `https://gitlab.example.com`. Defaults to gitlab.com. */
  readonly host?: string;
};

export const GITLAB_HOST = "https://gitlab.com";

export class GitLab extends Context.Service<
  GitLab,
  {
    getProject(project: string): Effect.Effect<Project, ProjectNotFound | GitLabError>;
    listOpenMergeRequests(
      project: string,
      params: { readonly sourceBranch: string; readonly targetBranch: string },
    ): Effect.Effect<ReadonlyArray<MergeRequest>, GitLabError>;
    createMergeRequest(
      project: string,
      params: {
        readonly title: string;
        readonly description: string;
        readonly sourceBranch: string;
        readonly targetBranch: string;
      },
    ): Effect.Effect<MergeRequest, MergeRequestAlreadyExists | GitLabError>;
  }
>()("@abstraction-library/gitlab/GitLab") {
  static readonly layer = (options: GitLabOptions) =>
    Layer.effect(
      GitLab,
      Effect.gen(function* () {
        const client = (yield* HttpClient.HttpClient).pipe(
          HttpClient.mapRequest(
            flow(
              HttpClientRequest.prependUrl(`${options.host ?? GITLAB_HOST}/api/v4`),
              HttpClientRequest.setHeader("PRIVATE-TOKEN", Redacted.value(options.token)),
              HttpClientRequest.acceptJson,
            ),
          ),
          HttpClient.retryTransient({
            times: 2,
            schedule: Schedule.exponential(Duration.seconds(1)),
          }),
          HttpClient.transformResponse(Effect.timeout(Duration.seconds(30))),
        );

        // GitLab takes a project's full path ("group/sub/project") as one URL-encoded segment.
        const projectUrl = (project: string) => `/projects/${encodeURIComponent(project)}`;

        const getProject = Effect.fn("GitLab.getProject")(function* (project: string) {
          yield* Effect.annotateCurrentSpan({ "gitlab.project": project });
          const response = yield* client.get(projectUrl(project));
          return yield* HttpClientResponse.matchStatus(response, {
            "2xx": (res) => HttpClientResponse.schemaBodyJson(Project)(res),
            404: () => Effect.fail(new ProjectNotFound({ project })),
            orElse: unexpectedStatus,
          });
        }, Effect.catchTags(unexpected));

        const listOpenMergeRequests = Effect.fn("GitLab.listOpenMergeRequests")(function* (
          project: string,
          params: {
            readonly sourceBranch: string;
            readonly targetBranch: string;
          },
        ) {
          yield* Effect.annotateCurrentSpan({ "gitlab.project": project });
          const response = yield* client.get(`${projectUrl(project)}/merge_requests`, {
            urlParams: {
              source_branch: params.sourceBranch,
              target_branch: params.targetBranch,
              state: "opened",
            },
          });
          return yield* HttpClientResponse.matchStatus(response, {
            "2xx": (res) => HttpClientResponse.schemaBodyJson(Schema.Array(MergeRequest))(res),
            orElse: unexpectedStatus,
          });
        }, Effect.catchTags(unexpected));

        const createMergeRequest = Effect.fn("GitLab.createMergeRequest")(function* (
          project: string,
          params: {
            readonly title: string;
            readonly description: string;
            readonly sourceBranch: string;
            readonly targetBranch: string;
          },
        ) {
          yield* Effect.annotateCurrentSpan({ "gitlab.project": project });
          const response = yield* HttpClientRequest.post(
            `${projectUrl(project)}/merge_requests`,
          ).pipe(
            HttpClientRequest.bodyJsonUnsafe({
              title: params.title,
              description: params.description,
              source_branch: params.sourceBranch,
              target_branch: params.targetBranch,
            }),
            client.execute,
          );
          return yield* HttpClientResponse.matchStatus(response, {
            "2xx": (res) => HttpClientResponse.schemaBodyJson(MergeRequest)(res),
            409: () =>
              Effect.fail(
                new MergeRequestAlreadyExists({
                  project,
                  sourceBranch: params.sourceBranch,
                }),
              ),
            orElse: unexpectedStatus,
          });
        }, Effect.catchTags(unexpected));

        return GitLab.of({
          getProject,
          listOpenMergeRequests,
          createMergeRequest,
        });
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

const toGitLabError = (cause: unknown) => Effect.fail(new GitLabError({ cause }));

const unexpected = {
  HttpClientError: toGitLabError,
  SchemaError: toGitLabError,
  TimeoutError: toGitLabError,
} as const;
