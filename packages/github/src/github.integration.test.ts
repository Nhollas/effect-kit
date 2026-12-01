import { isDeepStrictEqual } from "node:util";

import { describe, expect, layer } from "@effect/vitest";
import { Effect, Layer, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";
import { HttpResponse, http } from "msw";

import { server } from "../test-support/msw.ts";
import { GITHUB_API, GitHub } from "./github.ts";

const REPO = "test-owner/test-repo";

const TestLayer = GitHub.layer({ token: Redacted.make("test-token") }).pipe(
  Layer.provide(FetchHttpClient.layer),
);

layer(TestLayer)("GitHub", (it) => {
  describe("getRepo", () => {
    it.effect("returns the repo's default branch", () =>
      Effect.gen(function* () {
        server.use(
          http.get(`${GITHUB_API}/repos/${REPO}`, () =>
            HttpResponse.json({ default_branch: "develop", id: 1 }),
          ),
        );

        const github = yield* GitHub;
        const repo = yield* github.getRepo(REPO);

        expect(repo.default_branch).toBe("develop");
      }),
    );

    it.effect("sends the token and GitHub API headers", () =>
      Effect.gen(function* () {
        server.use(
          http.get(`${GITHUB_API}/repos/${REPO}`, ({ request }) => {
            const headers = request.headers;
            if (
              headers.get("authorization") !== "Bearer test-token" ||
              headers.get("accept") !== "application/vnd.github+json" ||
              headers.get("x-github-api-version") !== "2022-11-28"
            ) {
              return new HttpResponse(null, { status: 401 });
            }
            return HttpResponse.json({ default_branch: "main" });
          }),
        );

        const github = yield* GitHub;
        const repo = yield* github.getRepo(REPO);

        expect(repo.default_branch).toBe("main");
      }),
    );

    it.effect("fails with RepoNotFound on 404", () =>
      Effect.gen(function* () {
        server.use(
          http.get(`${GITHUB_API}/repos/${REPO}`, () =>
            HttpResponse.json({ message: "Not Found" }, { status: 404 }),
          ),
        );

        const github = yield* GitHub;
        const error = yield* github.getRepo(REPO).pipe(Effect.flip);

        expect(error).toMatchObject({ _tag: "RepoNotFound", repo: REPO });
      }),
    );

    it.effect("fails with GitHubError when the body does not decode", () =>
      Effect.gen(function* () {
        server.use(
          http.get(`${GITHUB_API}/repos/${REPO}`, () => HttpResponse.json({ default_branch: "" })),
        );

        const github = yield* GitHub;
        const error = yield* github.getRepo(REPO).pipe(Effect.flip);

        expect(error._tag).toBe("GitHubError");
      }),
    );

    it.effect("fails with GitHubError on an unhandled status", () =>
      Effect.gen(function* () {
        server.use(
          http.get(`${GITHUB_API}/repos/${REPO}`, () => new HttpResponse(null, { status: 401 })),
        );

        const github = yield* GitHub;
        const error = yield* github.getRepo(REPO).pipe(Effect.flip);

        expect(error._tag).toBe("GitHubError");
      }),
    );
  });

  describe("listOpenPullRequests", () => {
    it.effect("asks for open PRs matching head and base", () =>
      Effect.gen(function* () {
        server.use(
          http.get(`${GITHUB_API}/repos/${REPO}/pulls`, ({ request }) => {
            const params = new URL(request.url).searchParams;
            if (
              params.get("head") !== "test-owner:agent/issue-1" ||
              params.get("base") !== "main" ||
              params.get("state") !== "open"
            ) {
              return new HttpResponse(null, { status: 400 });
            }
            return HttpResponse.json([
              { number: 3, html_url: `https://github.com/${REPO}/pull/3` },
            ]);
          }),
        );

        const github = yield* GitHub;
        const pulls = yield* github.listOpenPullRequests(REPO, {
          head: "test-owner:agent/issue-1",
          base: "main",
        });

        expect(pulls).toEqual([{ number: 3, html_url: `https://github.com/${REPO}/pull/3` }]);
      }),
    );
  });

  describe("createPullRequest", () => {
    it.effect("posts the PR as JSON and returns its number and URL", () =>
      Effect.gen(function* () {
        const params = {
          title: "Fix issue 1",
          body: "Closes TEST-1",
          head: "agent/issue-1",
          base: "main",
        };
        server.use(
          http.post(`${GITHUB_API}/repos/${REPO}/pulls`, async ({ request }) => {
            if (!isDeepStrictEqual(await request.json(), params)) {
              return new HttpResponse(null, { status: 400 });
            }
            return HttpResponse.json(
              { number: 5, html_url: `https://github.com/${REPO}/pull/5` },
              { status: 201 },
            );
          }),
        );

        const github = yield* GitHub;
        const pr = yield* github.createPullRequest(REPO, params);

        expect(pr).toEqual({
          number: 5,
          html_url: `https://github.com/${REPO}/pull/5`,
        });
      }),
    );
  });
});
