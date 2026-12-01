import { Schema } from "effect";

export class Repo extends Schema.Class<Repo, { readonly brand: unique symbol }>("Repo")({
  default_branch: Schema.NonEmptyString,
}) {}

export class PullRequest extends Schema.Class<PullRequest, { readonly brand: unique symbol }>(
  "PullRequest",
)({
  number: Schema.Int,
  html_url: Schema.String,
}) {}
