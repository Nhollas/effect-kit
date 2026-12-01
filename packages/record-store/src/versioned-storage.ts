import { Effect, Option, Schema } from "effect";

import { type RecordStore, StoreError } from "./record-store.ts";

/** A stored value in its encoded JSON form, with the version that last wrote it. */
export type Versioned = { readonly value: unknown; readonly version: number };

/** What a backend provides. Every implementation shares the logic in `makeRecordStore`. */
export interface VersionedStorage {
  readonly read: (key: string) => Effect.Effect<Option.Option<Versioned>, StoreError>;
  /** Writes at version 1 if `key` is absent. */
  readonly insert: (key: string, value: unknown) => Effect.Effect<boolean, StoreError>;
  /** Writes at `version + 1` if the stored version is still `version`. */
  readonly replace: (
    key: string,
    value: unknown,
    version: number,
  ) => Effect.Effect<boolean, StoreError>;
}

const toStoreError = (cause: unknown) => Effect.fail(new StoreError({ cause }));

export const makeRecordStore = <A, I>(
  schema: Schema.Codec<A, I>,
  storage: VersionedStorage,
): RecordStore<A> => {
  const json = Schema.toCodecJson(schema);
  const encode = Schema.encodeEffect(json);
  const decode = Schema.decodeUnknownEffect(json);

  const get = Effect.fn("RecordStore.get")(
    function* (key: string) {
      const stored = yield* storage.read(key);
      if (Option.isNone(stored)) return Option.none<A>();

      const value = yield* decode(stored.value.value);
      return Option.some(value);
    },
    Effect.catchTag("SchemaError", toStoreError),
  );

  const create = Effect.fn("RecordStore.create")(
    function* (key: string, value: A) {
      const encoded = yield* encode(value);
      return yield* storage.insert(key, encoded);
    },
    Effect.catchTag("SchemaError", toStoreError),
  );

  const transition = Effect.fn("RecordStore.transition")(
    function* (key: string, decide: (current: A) => Option.Option<A>) {
      while (true) {
        const stored = yield* storage.read(key);
        if (Option.isNone(stored)) return "missing" as const;

        const current = yield* decode(stored.value.value);
        const next = decide(current);
        if (Option.isNone(next)) return "rejected" as const;

        const encoded = yield* encode(next.value);
        const written = yield* storage.replace(key, encoded, stored.value.version);
        if (written) return "updated" as const;
      }
    },
    Effect.catchTag("SchemaError", toStoreError),
  );

  return { get, create, transition };
};
