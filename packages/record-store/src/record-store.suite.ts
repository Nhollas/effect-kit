import { randomUUID } from "node:crypto";

import { describe, expect, layer } from "@effect/vitest";
import { Effect, type Layer, Option, Schema, type Scope } from "effect";

import type { RecordStore } from "./record-store.ts";

export type DescribeRecordStoreOptions<R, E> = {
  readonly name: string;
  /** Services `makeStore` needs, built once for the whole suite. */
  readonly layer: Layer.Layer<R, E>;
  /** Creates a new, empty store for one test. */
  readonly makeStore: <A, I>(
    schema: Schema.Codec<A, I>,
  ) => Effect.Effect<RecordStore<A>, never, R | Scope.Scope>;
};

const Task = Schema.Struct({
  issue: Schema.NonEmptyString,
  status: Schema.Literals(["pending", "running"]),
  sessionId: Schema.optionalKey(Schema.String),
  createdAt: Schema.Date,
});
type Task = typeof Task.Type;

const pending: Task = {
  issue: "ISSUE-1",
  status: "pending",
  createdAt: new Date("2026-12-01T12:00:00.000Z"),
};

/** Claims a task until a session is recorded, so a task whose claimant crashed before recording one can be claimed again. */
const claim = (task: Task) =>
  task.sessionId === undefined
    ? Option.some({ ...task, status: "running" as const })
    : Option.none();

const Counter = Schema.Struct({ count: Schema.Int });

const layerOptions = {
  excludeTestServices: true,
  concurrent: true,
};

/**
 * What every `RecordStore` must do. Run it against each implementation so
 * that tests using the in-memory store can trust it behaves like the real one.
 */
export const describeRecordStore = <R, E>(options: DescribeRecordStoreOptions<R, E>) =>
  layer(options.layer, layerOptions)(options.name, (it) => {
    const key = () => `task-${randomUUID()}`;

    describe("get", () => {
      it.effect("returns None for a key with no record", () =>
        Effect.gen(function* () {
          const store = yield* options.makeStore(Task);

          expect(yield* store.get(key())).toEqual(Option.none());
        }),
      );
    });

    describe("create", () => {
      it.effect("stores a record, decoded with the schema on the way out", () =>
        Effect.gen(function* () {
          const store = yield* options.makeStore(Task);
          const k = key();

          expect(yield* store.create(k, pending)).toBe(true);

          const stored = yield* store.get(k);
          expect(stored).toEqual(Option.some(pending));
          expect(Option.getOrThrow(stored).createdAt).toBeInstanceOf(Date);
        }),
      );

      it.effect("returns false and keeps the first record when the key exists", () =>
        Effect.gen(function* () {
          const store = yield* options.makeStore(Task);
          const k = key();

          yield* store.create(k, pending);
          const again = yield* store.create(k, {
            ...pending,
            issue: "ISSUE-2",
          });

          expect(again).toBe(false);
          expect(yield* store.get(k)).toEqual(Option.some(pending));
        }),
      );

      it.effect("lets exactly one of several concurrent creates win", () =>
        Effect.gen(function* () {
          const store = yield* options.makeStore(Task);
          const k = key();

          const results = yield* Effect.all(
            Array.from({ length: 5 }, () => store.create(k, pending)),
            { concurrency: "unbounded" },
          );

          expect(results.filter(Boolean)).toHaveLength(1);
        }),
      );

      it.effect("fails with StoreError when the schema rejects the value", () =>
        Effect.gen(function* () {
          const store = yield* options.makeStore(Task);
          const k = key();

          const error = yield* store.create(k, { ...pending, issue: "" }).pipe(Effect.flip);

          expect(error._tag).toBe("StoreError");
          expect(yield* store.get(k)).toEqual(Option.none());
        }),
      );
    });

    describe("transition", () => {
      it.effect("writes what f returns", () =>
        Effect.gen(function* () {
          const store = yield* options.makeStore(Task);
          const k = key();
          yield* store.create(k, pending);

          expect(yield* store.transition(k, claim)).toBe("updated");
          expect(yield* store.get(k)).toEqual(Option.some({ ...pending, status: "running" }));
        }),
      );

      it.effect("leaves the record when f returns None", () =>
        Effect.gen(function* () {
          const store = yield* options.makeStore(Task);
          const k = key();
          const recorded: Task = {
            ...pending,
            status: "running",
            sessionId: "s-1",
          };
          yield* store.create(k, recorded);

          expect(yield* store.transition(k, claim)).toBe("rejected");
          expect(yield* store.get(k)).toEqual(Option.some(recorded));
        }),
      );

      it.effect("returns missing without calling f when the key has no record", () =>
        Effect.gen(function* () {
          const store = yield* options.makeStore(Task);
          let called = false;

          const result = yield* store.transition(key(), (task) => {
            called = true;
            return Option.some(task);
          });

          expect(result).toBe("missing");
          expect(called).toBe(false);
        }),
      );

      it.effect(
        "fails with StoreError and keeps the record when the schema rejects the new value",
        () =>
          Effect.gen(function* () {
            const store = yield* options.makeStore(Task);
            const k = key();
            yield* store.create(k, pending);

            const error = yield* store
              .transition(k, (task) => Option.some({ ...task, issue: "" }))
              .pipe(Effect.flip);

            expect(error._tag).toBe("StoreError");
            expect(yield* store.get(k)).toEqual(Option.some(pending));
          }),
      );

      it.effect("lets exactly one of several concurrent claims win", () =>
        Effect.gen(function* () {
          const store = yield* options.makeStore(Task);
          const k = key();
          yield* store.create(k, pending);
          const claimOnce = (sessionId: string) =>
            store.transition(k, (task) =>
              task.sessionId === undefined
                ? Option.some({
                    ...task,
                    status: "running" as const,
                    sessionId,
                  })
                : Option.none(),
            );

          const results = yield* Effect.all(
            Array.from({ length: 5 }, (_, i) => claimOnce(`s-${i}`)),
            { concurrency: "unbounded" },
          );

          expect(results.filter((r) => r === "updated")).toHaveLength(1);
          expect(results.filter((r) => r === "rejected")).toHaveLength(4);
        }),
      );

      it.effect("applies every concurrent transition, none overwriting another", () =>
        Effect.gen(function* () {
          const store = yield* options.makeStore(Counter);
          const k = key();
          yield* store.create(k, { count: 0 });

          yield* Effect.all(
            Array.from({ length: 10 }, () =>
              store.transition(k, ({ count }) => Option.some({ count: count + 1 })),
            ),
            { concurrency: "unbounded" },
          );

          expect(yield* store.get(k)).toEqual(Option.some({ count: 10 }));
        }),
      );
    });
  });
