import { Effect, Option, Schema } from "effect";

import { type RecordStore, StoreError, type TransitionResult } from "./record-store.ts";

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

const toStoreError = (cause: unknown) => new StoreError({ cause });

export const makeRecordStore = <A, I>(
  schema: Schema.Codec<A, I>,
  storage: VersionedStorage,
): RecordStore<A> => {
  const json = Schema.toCodecJson(schema);
  const encode = (value: A) => Schema.encodeEffect(json)(value).pipe(Effect.mapError(toStoreError));
  const decode = (value: unknown) =>
    Schema.decodeUnknownEffect(json)(value).pipe(Effect.mapError(toStoreError));

  const get = Effect.fn("RecordStore.get")(function* (
    key: string,
  ): Effect.fn.Return<Option.Option<A>, StoreError> {
    const stored = yield* storage.read(key);
    if (Option.isNone(stored)) return Option.none();
    return Option.some(yield* decode(stored.value.value));
  });

  const create = Effect.fn("RecordStore.create")(function* (key: string, value: A) {
    const encoded = yield* encode(value);
    return yield* storage.insert(key, encoded);
  });

  const transition = Effect.fn("RecordStore.transition")(function* (
    key: string,
    f: (current: A) => Option.Option<A>,
  ): Effect.fn.Return<TransitionResult, StoreError> {
    while (true) {
      const stored = yield* storage.read(key);
      if (Option.isNone(stored)) return "missing";
      const next = f(yield* decode(stored.value.value));
      if (Option.isNone(next)) return "rejected";
      const encoded = yield* encode(next.value);
      const written = yield* storage.replace(key, encoded, stored.value.version);
      if (written) return "updated";
    }
  });

  return { get, create, transition };
};
