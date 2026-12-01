import { Schema } from "effect";

export class Issue extends Schema.Class<Issue, { readonly brand: unique symbol }>("Issue")({
  key: Schema.String,
  fields: Schema.Struct({
    summary: Schema.String,
    description: Schema.optionalKey(Schema.NullOr(Schema.String)),
    labels: Schema.Array(Schema.String),
    status: Schema.Struct({ name: Schema.String }),
  }),
}) {}

export const SearchResult = Schema.Struct({ issues: Schema.Array(Issue) });

export const Transitions = Schema.Struct({
  transitions: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      to: Schema.Struct({ name: Schema.String }),
    }),
  ),
});
