import { Context, Duration, Effect, flow, Layer, type Redacted, Schedule } from "effect";
import { HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http";

import { IssueNotFound, JiraError, TransitionNotFound } from "./errors.ts";
import { Issue, SearchResult, Transitions } from "./schemas.ts";

const ISSUE_FIELDS = ["summary", "description", "labels", "status"];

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
          HttpClient.retryTransient({
            times: 2,
            schedule: Schedule.exponential(Duration.seconds(1)),
          }),
          HttpClient.transformResponse(Effect.timeout(Duration.seconds(30))),
        );

        const issueUrl = (key: string) => `/issue/${encodeURIComponent(key)}`;

        const getIssue = Effect.fn("Jira.getIssue")(function* (key: string) {
          yield* Effect.annotateCurrentSpan({ "jira.issue.key": key });
          const response = yield* client.get(issueUrl(key), {
            urlParams: { fields: ISSUE_FIELDS.join(",") },
          });
          return yield* HttpClientResponse.matchStatus(response, {
            "2xx": (res) => HttpClientResponse.schemaBodyJson(Issue)(res),
            404: () => Effect.fail(new IssueNotFound({ key })),
            orElse: unexpectedStatus,
          });
        }, Effect.catchTags(unexpected));

        const searchIssues = Effect.fn("Jira.searchIssues")(function* (
          jql: string,
          searchOptions?: { readonly maxResults?: number },
        ) {
          yield* Effect.annotateCurrentSpan({ "jira.jql": jql });
          const response = yield* HttpClientRequest.post("/search/jql").pipe(
            HttpClientRequest.bodyJsonUnsafe({
              jql,
              maxResults: searchOptions?.maxResults ?? 100,
              fields: ISSUE_FIELDS,
            }),
            client.execute,
          );
          const result = yield* HttpClientResponse.matchStatus(response, {
            "2xx": (res) => HttpClientResponse.schemaBodyJson(SearchResult)(res),
            orElse: unexpectedStatus,
          });
          return result.issues;
        }, Effect.catchTags(unexpected));

        const transitionIssue = Effect.fn("Jira.transitionIssue")(function* (
          key: string,
          toStatus: string,
        ) {
          yield* Effect.annotateCurrentSpan({
            "jira.issue.key": key,
            "jira.to_status": toStatus,
          });

          const listed = yield* client.get(`${issueUrl(key)}/transitions`);
          const { transitions } = yield* HttpClientResponse.matchStatus(listed, {
            "2xx": (res) => HttpClientResponse.schemaBodyJson(Transitions)(res),
            404: () => Effect.fail(new IssueNotFound({ key })),
            orElse: unexpectedStatus,
          });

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

          const posted = yield* HttpClientRequest.post(`${issueUrl(key)}/transitions`).pipe(
            HttpClientRequest.bodyJsonUnsafe({
              transition: { id: transition.id },
            }),
            client.execute,
          );
          yield* HttpClientResponse.matchStatus(posted, {
            "2xx": () => Effect.void,
            orElse: unexpectedStatus,
          });
        }, Effect.catchTags(unexpected));

        return Jira.of({ getIssue, searchIssues, transitionIssue });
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

const toJiraError = (cause: unknown) => Effect.fail(new JiraError({ cause }));

const unexpected = {
  HttpClientError: toJiraError,
  SchemaError: toJiraError,
  TimeoutError: toJiraError,
} as const;
