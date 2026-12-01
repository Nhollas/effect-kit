import { isDeepStrictEqual } from "node:util";

import { assert, describe, layer } from "@effect/vitest";
import { Effect, Layer, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";
import { HttpResponse, http } from "msw";

import { server } from "../test-support/msw.ts";
import { IssueNotFound, TransitionNotFound } from "./errors.ts";
import { Jira } from "./jira.ts";

const HOST = "https://acme.atlassian.test";
const API = `${HOST}/rest/api/2`;

const TestLayer = Jira.layer({
  host: HOST,
  email: "bot@acme.test",
  apiToken: Redacted.make("test-token"),
}).pipe(Layer.provide(FetchHttpClient.layer));

const issue = (key: string, status = "To Do") => ({
  key,
  fields: {
    summary: `Issue ${key}`,
    description: null,
    labels: ["agent"],
    status: { name: status },
  },
});

layer(TestLayer)("Jira", (it) => {
  describe("getIssue", () => {
    it.effect("returns the issue, asking only for the fields it decodes", () =>
      Effect.gen(function* () {
        server.use(
          http.get(`${API}/issue/:key`, ({ request, params }) => {
            const fields = new URL(request.url).searchParams.get("fields");
            if (fields !== "summary,description,labels,status") {
              return new HttpResponse(null, { status: 400 });
            }

            return HttpResponse.json(issue(String(params["key"])));
          }),
        );

        const jira = yield* Jira;
        const result = yield* jira.getIssue("PROJ-1");

        assert.strictEqual(result.key, "PROJ-1");
        assert.strictEqual(result.fields.status.name, "To Do");
      }),
    );

    it.effect("authenticates with basic auth from email and API token", () =>
      Effect.gen(function* () {
        server.use(
          http.get(`${API}/issue/:key`, ({ request }) => {
            const expected = `Basic ${btoa("bot@acme.test:test-token")}`;
            if (request.headers.get("authorization") !== expected) {
              return new HttpResponse(null, { status: 401 });
            }

            return HttpResponse.json(issue("PROJ-1"));
          }),
        );

        const jira = yield* Jira;
        const result = yield* jira.getIssue("PROJ-1");

        assert.strictEqual(result.key, "PROJ-1");
      }),
    );

    it.effect("fails with IssueNotFound on 404", () =>
      Effect.gen(function* () {
        server.use(http.get(`${API}/issue/:key`, () => new HttpResponse(null, { status: 404 })));

        const jira = yield* Jira;
        const error = yield* jira.getIssue("PROJ-404").pipe(Effect.flip);

        assert.instanceOf(error, IssueNotFound);
        assert.strictEqual(error.key, "PROJ-404");
      }),
    );
  });

  describe("searchIssues", () => {
    it.effect("posts the JQL, page size and fields, and returns the issues", () =>
      Effect.gen(function* () {
        server.use(
          http.post(`${API}/search/jql`, async ({ request }) => {
            const expected = {
              jql: 'project = "PROJ"',
              maxResults: 10,
              fields: ["summary", "description", "labels", "status"],
            };
            if (!isDeepStrictEqual(await request.json(), expected)) {
              return new HttpResponse(null, { status: 400 });
            }

            return HttpResponse.json({
              issues: [issue("PROJ-1"), issue("PROJ-2")],
            });
          }),
        );

        const jira = yield* Jira;
        const issues = yield* jira.searchIssues('project = "PROJ"', {
          maxResults: 10,
        });

        assert.deepStrictEqual(
          issues.map((i) => i.key),
          ["PROJ-1", "PROJ-2"],
        );
      }),
    );
  });

  describe("transitionIssue", () => {
    const transitions = {
      transitions: [
        { id: "11", name: "Start", to: { name: "In Progress" } },
        { id: "21", name: "Review", to: { name: "In Review" } },
      ],
    };

    it.effect("posts the transition whose target matches the status", () =>
      Effect.gen(function* () {
        server.use(
          http.get(`${API}/issue/:key/transitions`, () => HttpResponse.json(transitions)),
          http.post(`${API}/issue/:key/transitions`, async ({ request, params }) => {
            const body = await request.json();
            if (
              params["key"] !== "PROJ-42" ||
              !isDeepStrictEqual(body, { transition: { id: "21" } })
            ) {
              return new HttpResponse(null, { status: 400 });
            }

            return new HttpResponse(null, { status: 204 });
          }),
        );

        const jira = yield* Jira;
        const result = yield* jira.transitionIssue("PROJ-42", "in review");

        assert.isUndefined(result);
      }),
    );

    it.effect("fails with TransitionNotFound, listing what is available", () =>
      Effect.gen(function* () {
        server.use(http.get(`${API}/issue/:key/transitions`, () => HttpResponse.json(transitions)));

        const jira = yield* Jira;
        const error = yield* jira.transitionIssue("PROJ-42", "Done").pipe(Effect.flip);

        assert.instanceOf(error, TransitionNotFound);
        assert.strictEqual(error.key, "PROJ-42");
        assert.strictEqual(error.toStatus, "Done");
        assert.deepStrictEqual(error.available, ["In Progress", "In Review"]);
      }),
    );

    it.effect("fails with IssueNotFound when the issue does not exist", () =>
      Effect.gen(function* () {
        server.use(
          http.get(`${API}/issue/:key/transitions`, () => new HttpResponse(null, { status: 404 })),
        );

        const jira = yield* Jira;
        const error = yield* jira.transitionIssue("PROJ-404", "Done").pipe(Effect.flip);

        assert.instanceOf(error, IssueNotFound);
        assert.strictEqual(error.key, "PROJ-404");
      }),
    );
  });
});
