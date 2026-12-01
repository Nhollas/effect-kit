import { Schema } from "effect";

export class Repo extends Schema.Class<Repo>("Repo")({
  default_branch: Schema.NonEmptyString,
}) {}

export class PullRequest extends Schema.Class<PullRequest>("PullRequest")({
  number: Schema.Number,
  html_url: Schema.String,
}) {}
