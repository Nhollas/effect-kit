import { Schema } from "effect";

export class Project extends Schema.Class<Project>("Project")({
  default_branch: Schema.NonEmptyString,
}) {}

export class MergeRequest extends Schema.Class<MergeRequest>("MergeRequest")({
  iid: Schema.Number,
  web_url: Schema.String,
}) {}
