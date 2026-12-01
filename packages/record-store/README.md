# @abstraction-library/record-store

Records by key that stay correct when the same work arrives twice or at the same time: a redelivered message, a retried webhook, two workers racing. DynamoDB sits behind it. App code depends on `RecordStore<A>`; only the composition root knows about AWS.

It has three operations:

- `get(key)`: the record, or `None`.
- `create(key, value)`: writes only if `key` has no record. Returns `false` if it already had one.
- `transition(key, decide)`: writes `decide(current)`, or nothing if `decide` returns `None`. Returns `"updated"`, `"rejected"` or `"missing"`.

It is not a database for listing or searching. It has no queries, secondary indexes, deletes or expiry.

## Usage

Define the app's store once, with one layer per implementation:

```ts
import {
  dynamoRecordStore,
  memoryRecordStore,
  type RecordStore,
} from "@abstraction-library/record-store";
import { Context, Layer, Schema } from "effect";

const Task = Schema.Struct({
  status: Schema.Literals(["pending", "running", "failed"]),
  sessionId: Schema.optionalKey(Schema.String),
  error: Schema.optionalKey(Schema.String),
});

export class Tasks extends Context.Service<Tasks, RecordStore<typeof Task.Type>>()("app/Tasks") {
  static readonly layerDynamo = (tableName: string) =>
    Layer.effect(Tasks, dynamoRecordStore({ tableName, schema: Task }));
  static readonly layerMemory = Layer.effect(Tasks, memoryRecordStore({ schema: Task }));
}
```

The composition root provides DynamoDB:

```ts
import { DynamoDBService } from "@effect-aws/client-dynamodb";

const Live = Tasks.layerDynamo(tableName).pipe(
  Layer.provide(DynamoDBService.layer({ region: "eu-west-2" })),
);
```

The table needs a string partition key named `key` and no sort key.

## Recipes

The store decides whether a write lands. The app decides what a valid change is, as a plain function.

**Ignore a duplicate.** The first delivery creates the record; a repeat gets `false` and stops.

```ts
const handle = Effect.gen(function* () {
  const tasks = yield* Tasks;
  const isNew = yield* tasks.create(taskId, { status: "pending" });
  if (!isNew) return;
});
```

**Pick one winner.** Of several workers handling the same task, one gets `"updated"`. This also lets a task be claimed again if a worker crashed before it recorded a session.

```ts
const run = Effect.gen(function* () {
  const tasks = yield* Tasks;
  const claimed = yield* tasks.transition(taskId, (task) =>
    task.status !== "failed" && task.sessionId === undefined
      ? Option.some({ ...task, status: "running" })
      : Option.none(),
  );
  if (claimed !== "updated") return;
});
```

**Write once.** The first failure is kept and later ones are ignored.

```ts
const fail = Effect.gen(function* () {
  const tasks = yield* Tasks;
  yield* tasks.transition(taskId, (task) =>
    task.status === "failed" ? Option.none() : Option.some({ ...task, status: "failed", error }),
  );
});
```

## Behaviour

- Every write is conditional on the version the writer read. `transition` reads, calls `decide`, and writes only if the record hasn't changed since. If it has, it reads again and calls `decide` again, so `decide` must be pure.
- Reads are strongly consistent.
- Values are encoded and decoded with the store's schema. A value the schema rejects, on the way in or out, fails with `StoreError`, and nothing is written.
- In DynamoDB each item holds `key`, the encoded value as a map in `value`, and `version`.

## Testing

App code depends on the app's own store service (`Tasks` above), so a test swaps the layer. `layerMemory` passes the same suite as DynamoDB, so code that works against it works against DynamoDB.

```ts
it.effect("ignores a redelivered task", () =>
  Effect.gen(function* () {
    yield* handle(task);
    yield* handle(task);
    // assert the work ran once
  }).pipe(Effect.provide(Tasks.layerMemory)),
);
```

### This package's tests

[`record-store.suite.ts`](./src/record-store.suite.ts) holds `describeRecordStore`, the behaviour every `RecordStore` must have. It runs against both implementations:

- [`memory-record-store.test.ts`](./src/memory-record-store.test.ts): in memory.
- [`dynamo-record-store.integration.test.ts`](./src/dynamo-record-store.integration.test.ts): against [AWS Emulator](https://github.com/aws/aws-emulator), started in Docker by the queue package's [global setup](../queue/test-support/aws-emulator.global-setup.ts).

The DynamoDB tests need Docker.
