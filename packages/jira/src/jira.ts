import { Context, Duration, Effect, flow, Layer, type Redacted, Schedule } from "effect";
import {
  HttpBody,
  HttpClient,
  HttpClientError,
  HttpClientRequest,
  HttpClientResponse,
} from "effect/http";

import { IssueNotFound, JiraError, TransitionNotFound } from "./errors.ts";
import { Issue, SearchResult, Transitions } from "./schemas.ts";

const ISSUE_FIELDS = ["summary", "description", "labels", "status"];

const decodeIssue = HttpClientResponse.schemaBodyJson(Issue);
const decodeSearchResult = HttpClientResponse.schemaBodyJson(SearchResult);
const decodeTransitions = HttpClientResponse.schemaBodyJson(Transitions);

export type JiraOptions = {
  /** The Jira site, e.g. `https://acme.atlassian.net`. */
  readonly host: string;
  readonly email: string;
  readonly apiToken: Redacted.Redacted;
};

export class Jira extends Context.Service<
  Jira,
  {
    getIssue(key: string): Effect.Effect<Issue, IssueNotFound | JiraError>;
    searchIssues(
      jql: string,
      options?: { readonly maxResults?: number },
    ): Effect.Effect<ReadonlyArray<Issue>, JiraError>;
    /** Moves the issue into `toStatus` (e.g. "In Progress"), using whichever transition leads there. */
    transitionIssue(
      key: string,
      toStatus: string,
    ): Effect.Effect<void, IssueNotFound | TransitionNotFound | JiraError>;
  }
>()("@abstraction-library/jira/Jira") {
  static readonly layer = (options: JiraOptions) =>
    Layer.effect(
      Jira,
      Effect.gen(function* () {
        const client = (yield* HttpClient.HttpClient).pipe(
          HttpClient.mapRequest(
            flow(
              HttpClientRequest.prependUrl(`${options.host}/rest/api/2`),
              HttpClientRequest.basicAuth(options.email, options.apiToken),
              HttpClientRequest.acceptJson,
            ),
          ),
          HttpClient.filterStatusOk,
          HttpClient.retryTransient({
            times: 2,
            schedule: Schedule.exponential(Duration.seconds(1)),
          }),
          HttpClient.transformResponse(Effect.timeout(Duration.seconds(30))),
        );

        const issueUrl = (key: string) => `/issue/${encodeURIComponent(key)}`;

        const getIssue = Effect.fn("Jira.getIssue")(
          function* (key: string) {
            yield* Effect.annotateCurrentSpan({ "jira.issue.key": key });

            const response = yield* client.get(issueUrl(key), {
              urlParams: { fields: ISSUE_FIELDS.join(",") },
            });

            return yield* decodeIssue(response);
          },
          (effect, key) =>
            Effect.catchIf(effect, hasStatus(404), () => Effect.fail(new IssueNotFound({ key }))),
          Effect.catchTag(unexpectedErrorTags, toJiraError),
        );

        const searchIssues = Effect.fn("Jira.searchIssues")(
          function* (jql: string, searchOptions?: { readonly maxResults?: number }) {
            yield* Effect.annotateCurrentSpan({ "jira.jql": jql });

            const response = yield* client.post("/search/jql", {
              body: HttpBody.jsonUnsafe({
                jql,
                maxResults: searchOptions?.maxResults ?? 100,
                fields: ISSUE_FIELDS,
              }),
            });

            const { issues } = yield* decodeSearchResult(response);

            return issues;
          },
          Effect.catchTag(unexpectedErrorTags, toJiraError),
        );

        const transitionIssue = Effect.fn("Jira.transitionIssue")(
          function* (key: string, toStatus: string) {
            yield* Effect.annotateCurrentSpan({
              "jira.issue.key": key,
              "jira.to_status": toStatus,
            });

            const listed = yield* client.get(`${issueUrl(key)}/transitions`);
            const { transitions } = yield* decodeTransitions(listed);

            const transition = transitions.find(
              (t) => t.to.name.toLowerCase() === toStatus.toLowerCase(),
            );
            if (!transition) {
              return yield* new TransitionNotFound({
                key,
                toStatus,
                available: transitions.map((t) => t.to.name),
              });
            }

            yield* client.post(`${issueUrl(key)}/transitions`, {
              body: HttpBody.jsonUnsafe({ transition: { id: transition.id } }),
            });
          },
          (effect, key) =>
            Effect.catchIf(effect, hasStatus(404), () => Effect.fail(new IssueNotFound({ key }))),
          Effect.catchTag(unexpectedErrorTags, toJiraError),
        );

        return Jira.of({ getIssue, searchIssues, transitionIssue });
      }),
    );
}

const hasStatus = (status: number) => (error: unknown) =>
  HttpClientError.isHttpClientError(error) && error.response?.status === status;

const unexpectedErrorTags = ["HttpClientError", "SchemaError", "TimeoutError"] as const;

const toJiraError = (cause: unknown) => Effect.fail(new JiraError({ cause }));
