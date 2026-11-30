import { Schema } from "effect";

export const GitHubRepo = Schema.Struct({
	default_branch: Schema.NonEmptyString,
});

export const GitHubPullRequest = Schema.Struct({
	number: Schema.Number,
	html_url: Schema.String,
});

export const GitHubPullRequests = Schema.Array(GitHubPullRequest);
