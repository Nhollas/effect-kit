import { Schema } from "effect";

export class Project extends Schema.Class<Project, { readonly brand: unique symbol }>("Project")({
  default_branch: Schema.NonEmptyString,
}) {}

export class MergeRequest extends Schema.Class<MergeRequest, { readonly brand: unique symbol }>(
  "MergeRequest",
)({
  iid: Schema.Int,
  web_url: Schema.String,
}) {}
