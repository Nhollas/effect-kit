import { describe, expect, layer } from "@effect/vitest";
import { Effect } from "effect";
import { FetchHttpClient } from "effect/http";
import { HttpResponse, http } from "msw";
import { server } from "../../test-support/msw.ts";
import { GITHUB_API, makeGitHubClient } from "./github-client.ts";

const REPO = "test-owner/test-repo";

layer(FetchHttpClient.layer)("GitHub client", (it) => {
	describe("getRepo", () => {
		it.effect("returns the repo's default branch", () =>
			Effect.gen(function* () {
				server.use(
					http.get(`${GITHUB_API}/repos/${REPO}`, () =>
						HttpResponse.json({ default_branch: "develop", id: 1 }),
					),
				);

				const github = yield* makeGitHubClient({ token: "test-token" });
				const repo = yield* github.getRepo(REPO);

				expect(repo.default_branch).toBe("develop");
			}),
		);

		it.effect("sends the token and GitHub API headers", () =>
			Effect.gen(function* () {
				let headers: Headers | undefined;
				server.use(
					http.get(`${GITHUB_API}/repos/${REPO}`, ({ request }) => {
						headers = request.headers;
						return HttpResponse.json({ default_branch: "main" });
					}),
				);

				const github = yield* makeGitHubClient({ token: "test-token" });
				yield* github.getRepo(REPO);

				expect(headers?.get("authorization")).toBe("Bearer test-token");
				expect(headers?.get("accept")).toBe("application/vnd.github+json");
				expect(headers?.get("x-github-api-version")).toBe("2022-11-28");
			}),
		);

		it.effect(
			"fails with HttpParseError when the default branch is empty",
			() =>
				Effect.gen(function* () {
					server.use(
						http.get(`${GITHUB_API}/repos/${REPO}`, () =>
							HttpResponse.json({ default_branch: "" }),
						),
					);

					const github = yield* makeGitHubClient({ token: "test-token" });
					const error = yield* github.getRepo(REPO).pipe(Effect.flip);

					expect(error._tag).toBe("HttpParseError");
				}),
		);

		it.effect("fails with HttpServiceError when the repo does not exist", () =>
			Effect.gen(function* () {
				server.use(
					http.get(`${GITHUB_API}/repos/${REPO}`, () =>
						HttpResponse.json({ message: "Not Found" }, { status: 404 }),
					),
				);

				const github = yield* makeGitHubClient({ token: "test-token" });
				const error = yield* github.getRepo(REPO).pipe(Effect.flip);

				expect(error).toMatchObject({ _tag: "HttpServiceError", status: 404 });
			}),
		);
	});

	describe("listPullRequests", () => {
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

				const github = yield* makeGitHubClient({ token: "test-token" });
				const pulls = yield* github.listPullRequests(REPO, {
					head: "test-owner:agent/issue-1",
					base: "main",
				});

				expect(pulls).toEqual([
					{ number: 3, html_url: `https://github.com/${REPO}/pull/3` },
				]);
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
				let received: unknown;
				server.use(
					http.post(
						`${GITHUB_API}/repos/${REPO}/pulls`,
						async ({ request }) => {
							received = await request.json();
							return HttpResponse.json(
								{ number: 5, html_url: `https://github.com/${REPO}/pull/5` },
								{ status: 201 },
							);
						},
					),
				);

				const github = yield* makeGitHubClient({ token: "test-token" });
				const pr = yield* github.createPullRequest(REPO, params);

				expect(received).toEqual(params);
				expect(pr).toEqual({
					number: 5,
					html_url: `https://github.com/${REPO}/pull/5`,
				});
			}),
		);
	});
});
