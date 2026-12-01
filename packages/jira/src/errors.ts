import { Schema } from "effect";

export class IssueNotFound extends Schema.TaggedError<
  IssueNotFound,
  { readonly brand: unique symbol }
>()("IssueNotFound", {
  key: Schema.String,
}) {}

/** The issue's workflow has no transition into the requested status from where it is now. */
export class TransitionNotFound extends Schema.TaggedError<
  TransitionNotFound,
  { readonly brand: unique symbol }
>()("TransitionNotFound", {
  key: Schema.String,
  toStatus: Schema.String,
  available: Schema.Array(Schema.String),
}) {}

/** Anything unexpected: network failure, timeout, unhandled status, or a body that doesn't decode. */
export class JiraError extends Schema.TaggedError<JiraError, { readonly brand: unique symbol }>()(
  "JiraError",
  {
    cause: Schema.Defect(),
  },
) {}
