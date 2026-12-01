import { isDeepStrictEqual } from "node:util";

import { assert, describe, layer } from "@effect/vitest";
import { Effect, Layer, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";
import { HttpResponse, http } from "msw";

import { server } from "../test-support/msw.ts";
import { MergeRequestAlreadyExists, ProjectNotFound } from "./errors.ts";
import { GitLab } from "./gitlab.ts";
import { MergeRequest } from "./schemas.ts";

const HOST = "https://gitlab.example.test";
const API = `${HOST}/api/v4`;
const PROJECT = "group/sub-group/project";
const ENCODED = encodeURIComponent(PROJECT);

const TestLayer = GitLab.layer({
  token: Redacted.make("test-token"),
  host: HOST,
}).pipe(Layer.provide(FetchHttpClient.layer));

layer(TestLayer)("GitLab", (it) => {
  describe("getProject", () => {
    it.effect("returns the project's default branch, addressing it by encoded full path", () =>
      Effect.gen(function* () {
        server.use(
          http.get(`${API}/projects/:id`, ({ request }) => {
            if (request.url !== `${API}/projects/${ENCODED}`) {
              return new HttpResponse(null, { status: 400 });
            }

            return HttpResponse.json({ default_branch: "develop", id: 1 });
          }),
        );

        const gitlab = yield* GitLab;
        const project = yield* gitlab.getProject(PROJECT);

        assert.strictEqual(project.default_branch, "develop");
      }),
    );

    it.effect("sends the token as PRIVATE-TOKEN", () =>
      Effect.gen(function* () {
        server.use(
          http.get(`${API}/projects/:id`, ({ request }) => {
            if (request.headers.get("private-token") !== "test-token") {
              return new HttpResponse(null, { status: 401 });
            }

            return HttpResponse.json({ default_branch: "main" });
          }),
        );

        const gitlab = yield* GitLab;
        const project = yield* gitlab.getProject(PROJECT);

        assert.strictEqual(project.default_branch, "main");
      }),
    );

    it.effect("fails with ProjectNotFound on 404", () =>
      Effect.gen(function* () {
        server.use(
          http.get(`${API}/projects/:id`, () =>
            HttpResponse.json({ message: "404 Project Not Found" }, { status: 404 }),
          ),
        );

        const gitlab = yield* GitLab;
        const error = yield* gitlab.getProject(PROJECT).pipe(Effect.flip);

        assert.instanceOf(error, ProjectNotFound);
        assert.strictEqual(error.project, PROJECT);
      }),
    );
  });

  describe("listOpenMergeRequests", () => {
    it.effect("asks for opened MRs matching source and target branch", () =>
      Effect.gen(function* () {
        server.use(
          http.get(`${API}/projects/:id/merge_requests`, ({ request }) => {
            const params = new URL(request.url).searchParams;

            if (
              params.get("source_branch") !== "agent/issue-1" ||
              params.get("target_branch") !== "main" ||
              params.get("state") !== "opened"
            ) {
              return new HttpResponse(null, { status: 400 });
            }

            return HttpResponse.json([
              { iid: 3, web_url: `${HOST}/${PROJECT}/-/merge_requests/3` },
            ]);
          }),
        );

        const gitlab = yield* GitLab;
        const mrs = yield* gitlab.listOpenMergeRequests(PROJECT, {
          sourceBranch: "agent/issue-1",
          targetBranch: "main",
        });

        assert.deepStrictEqual(mrs, [
          new MergeRequest({ iid: 3, web_url: `${HOST}/${PROJECT}/-/merge_requests/3` }),
        ]);
      }),
    );
  });

  describe("createMergeRequest", () => {
    const params = {
      title: "Fix issue 1",
      description: "Closes TEST-1",
      sourceBranch: "agent/issue-1",
      targetBranch: "main",
    };

    it.effect("posts the MR in GitLab's field names and returns its iid and URL", () =>
      Effect.gen(function* () {
        server.use(
          http.post(`${API}/projects/:id/merge_requests`, async ({ request }) => {
            const expected = {
              title: "Fix issue 1",
              description: "Closes TEST-1",
              source_branch: "agent/issue-1",
              target_branch: "main",
            };

            if (!isDeepStrictEqual(await request.json(), expected)) {
              return new HttpResponse(null, { status: 400 });
            }

            return HttpResponse.json(
              { iid: 5, web_url: `${HOST}/${PROJECT}/-/merge_requests/5` },
              { status: 201 },
            );
          }),
        );

        const gitlab = yield* GitLab;
        const mr = yield* gitlab.createMergeRequest(PROJECT, params);

        assert.deepStrictEqual(
          mr,
          new MergeRequest({ iid: 5, web_url: `${HOST}/${PROJECT}/-/merge_requests/5` }),
        );
      }),
    );

    it.effect("fails with MergeRequestAlreadyExists on 409", () =>
      Effect.gen(function* () {
        server.use(
          http.post(`${API}/projects/:id/merge_requests`, () =>
            HttpResponse.json(
              {
                message: ["Another open merge request already exists for this source branch: !3"],
              },
              { status: 409 },
            ),
          ),
        );

        const gitlab = yield* GitLab;
        const error = yield* gitlab.createMergeRequest(PROJECT, params).pipe(Effect.flip);

        assert.instanceOf(error, MergeRequestAlreadyExists);
        assert.strictEqual(error.project, PROJECT);
        assert.strictEqual(error.sourceBranch, "agent/issue-1");
      }),
    );
  });
});
