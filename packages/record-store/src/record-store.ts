import { type Effect, type Option, Schema } from "effect";

/**
 * Records by key, where every write is conditional on what the writer last
 * read. Safe to call concurrently and to repeat.
 */
export interface RecordStore<A> {
  readonly get: (key: string) => Effect.Effect<Option.Option<A>, StoreError>;

  /** Writes `value` only if `key` has no record. `false` if it already had one, which is left as it was. */
  readonly create: (key: string, value: A) => Effect.Effect<boolean, StoreError>;

  /**
   * Replaces the record at `key` with `decide(current)`, or leaves it when `decide`
   * returns `None`. If another write lands between the read and the write,
   * it reads again and calls `decide` again, so `decide` must be pure.
   */
  readonly transition: (
    key: string,
    decide: (current: A) => Option.Option<A>,
  ) => Effect.Effect<TransitionResult, StoreError>;
}

/**
 * - `updated`: `decide` returned a value and it was written.
 * - `rejected`: `decide` returned `None`; the record is unchanged.
 * - `missing`: `key` has no record; `decide` was not called.
 */
export type TransitionResult = "updated" | "rejected" | "missing";

/** The store failed: unreachable, misconfigured, or a value didn't match the schema. */
export class StoreError extends Schema.TaggedError<StoreError, { readonly brand: unique symbol }>()(
  "StoreError",
  {
    cause: Schema.Defect(),
  },
) {}
