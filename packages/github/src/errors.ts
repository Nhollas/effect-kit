import { Schema } from "effect";

export class RepoNotFound extends Schema.TaggedError<
  RepoNotFound,
  { readonly brand: unique symbol }
>()("RepoNotFound", {
  repo: Schema.String,
}) {}

/** Anything unexpected: network failure, timeout, unhandled status, or a body that doesn't decode. */
export class GitHubError extends Schema.TaggedError<
  GitHubError,
  { readonly brand: unique symbol }
>()("GitHubError", {
  cause: Schema.Defect(),
}) {}
