import { Effect } from "effect";
import { HttpClientRequest } from "effect/http";
import { makeHttpClient, parseResponseBody } from "../../src/index.ts";
import {
	GitHubPullRequest,
	GitHubPullRequests,
	GitHubRepo,
} from "./schemas.ts";

export const GITHUB_API = "https://api.github.com";

export type GitHubClientOptions = {
	readonly token: string;
	readonly baseUrl?: string;
};

/**
 * Example: a small GitHub REST client built on `makeHttpClient`.
 *
 * Every call gets the base URL, auth headers, retries, timeout, error mapping,
 * a span and request metrics from the base client. Each method only says
 * which endpoint to hit and how to decode the answer.
 */
export const makeGitHubClient = Effect.fnUntraced(function* (
	options: GitHubClientOptions,
) {
	const { http, instrument } = yield* makeHttpClient({
		service: "github",
		baseUrl: options.baseUrl ?? GITHUB_API,
		mapRequest: (request) =>
			request.pipe(
				HttpClientRequest.bearerToken(options.token),
				HttpClientRequest.setHeaders({
					Accept: "application/vnd.github+json",
					"X-GitHub-Api-Version": "2022-11-28",
				}),
			),
	});

	const getRepo = (repo: string) =>
		http
			.get(`/repos/${repo}`)
			.pipe(
				parseResponseBody(GitHubRepo),
				instrument("getRepo", { "github.repo": repo }),
			);

	const listPullRequests = (
		repo: string,
		params: { readonly head: string; readonly base: string },
	) =>
		http
			.get(`/repos/${repo}/pulls`, {
				urlParams: { head: params.head, base: params.base, state: "open" },
			})
			.pipe(
				parseResponseBody(GitHubPullRequests),
				instrument("listPullRequests", { "github.repo": repo }),
			);

	const createPullRequest = (
		repo: string,
		params: {
			readonly title: string;
			readonly body: string;
			readonly head: string;
			readonly base: string;
		},
	) =>
		HttpClientRequest.post(`/repos/${repo}/pulls`).pipe(
			HttpClientRequest.bodyJsonUnsafe(params),
			http.execute,
			parseResponseBody(GitHubPullRequest),
			instrument("createPullRequest", { "github.repo": repo }),
		);

	return { getRepo, listPullRequests, createPullRequest };
});

export type GitHubClient = Effect.Success<ReturnType<typeof makeGitHubClient>>;
