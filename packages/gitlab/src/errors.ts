import { Schema } from "effect";

export class ProjectNotFound extends Schema.TaggedError<
  ProjectNotFound,
  { readonly brand: unique symbol }
>()("ProjectNotFound", {
  project: Schema.String,
}) {}

/** GitLab answers 409 when an open MR already exists for the source branch. */
export class MergeRequestAlreadyExists extends Schema.TaggedError<
  MergeRequestAlreadyExists,
  { readonly brand: unique symbol }
>()("MergeRequestAlreadyExists", { project: Schema.String, sourceBranch: Schema.String }) {}

/** Anything unexpected: network failure, timeout, unhandled status, or a body that doesn't decode. */
export class GitLabError extends Schema.TaggedError<
  GitLabError,
  { readonly brand: unique symbol }
>()("GitLabError", {
  cause: Schema.Defect(),
}) {}
