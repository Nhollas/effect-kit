import { Effect, Option, type Schema } from "effect";

import type { RecordStore } from "./record-store.ts";
import { makeRecordStore, type Versioned } from "./versioned-storage.ts";

/** Encodes like `dynamoRecordStore`, so a value that wouldn't survive DynamoDB won't survive here either. */
export const memoryRecordStore = <A, I>(options: {
  readonly schema: Schema.Codec<A, I>;
}): Effect.Effect<RecordStore<A>> =>
  Effect.sync(() => {
    const records = new Map<string, Versioned>();

    return makeRecordStore(options.schema, {
      read: (key) => Effect.sync(() => Option.fromNullishOr(records.get(key))),
      insert: (key, value) =>
        Effect.sync(() => {
          if (records.has(key)) return false;

          records.set(key, { value, version: 1 });
          return true;
        }),
      replace: (key, value, version) =>
        Effect.sync(() => {
          if (records.get(key)?.version !== version) return false;

          records.set(key, { value, version: version + 1 });
          return true;
        }),
    });
  });
