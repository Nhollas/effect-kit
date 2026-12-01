# @abstraction-library/queue

A message queue the app owns, with Amazon SQS behind it. App code depends on `MessageQueue<A>`; only the composition root knows about AWS.

## Usage

Define the app's queue once, with one layer per implementation:

```ts
import { type MessageQueue, memoryQueue, sqsQueue } from "@abstraction-library/queue";
import { Context, Layer, Schema } from "effect";

const Job = Schema.Struct({ id: Schema.String, createdAt: Schema.Date });

export class JobQueue extends Context.Service<JobQueue, MessageQueue<typeof Job.Type>>()(
  "app/JobQueue",
) {
  static readonly layerSqs = (queueUrl: string) =>
    Layer.effect(JobQueue, sqsQueue({ queueUrl, schema: Job }));
  static readonly layerMemory = Layer.effect(JobQueue, memoryQueue({ schema: Job }));
}
```

App code sees no AWS:

```ts
const program = Effect.gen(function* () {
  const jobs = yield* JobQueue;
  yield* jobs.send({ id: "job-1", createdAt: new Date() });

  yield* jobs.process((job) => runJob(job), { concurrency: 4 });
});
```

The composition root provides SQS:

```ts
import { SQSService } from "@effect-aws/client-sqs";

const Live = JobQueue.layerSqs(queueUrl).pipe(
  Layer.provide(SQSService.layer({ region: "eu-west-2" })),
);
```

## Delivery

- At least once: a message can reach a handler more than once, so make handlers idempotent.
- A message is deleted when its handler succeeds.
- On SQS each worker (one per unit of `concurrency`) receives one message at a time, so a slow handler never holds other messages in flight while their visibility timeout runs.
- When the handler fails, dies or is interrupted, the message stays and comes back: after the queue's visibility timeout on SQS, straight away in memory. Set up a dead-letter queue in SQS so a message that never succeeds stops coming back.
- Messages are JSON, encoded and decoded with the queue's schema. A body that doesn't decode is logged and left for the dead-letter queue.

## Observability

Both queues emit the same two spans through Effect, named after the [OpenTelemetry messaging conventions](https://opentelemetry.io/docs/specs/semconv/messaging/). Provide a tracer in the app (e.g. `@effect/opentelemetry`) and they show up; provide none and they cost nothing.

- `MessageQueue.send` (producer) and `MessageQueue.process` (consumer), with `messaging.system`, `messaging.destination.name` and `messaging.operation.*`; SQS adds `messaging.message.id`.
- The trace context travels as a W3C `traceparent` message attribute, so `process` is a child of `send` and one trace runs from sender to handler. A message without one (e.g. sent by another system) starts a new trace.
- Failed handling is logged at warning level with its cause.

## Testing

App code depends on the app's own queue service (`JobQueue` above), so a test swaps the layer.

To run the real send-and-process flow without AWS, provide `layerMemory`. It passes the same suite as SQS, so code that works against it works against SQS:

```ts
it.effect("runs a sent job", () =>
  Effect.gen(function* () {
    const jobs = yield* JobQueue;
    yield* jobs.process(runJob).pipe(Effect.forkScoped);
    yield* jobs.send({ id: "job-1", createdAt: new Date() });
    // assert on what runJob did
  }).pipe(Effect.provide(JobQueue.layerMemory)),
);
```

To check what code sent, mock the service. `Layer.mock` takes only the methods the test needs; calling one left out fails the test:

```ts
const sent: Array<Job> = [];
const JobQueueTest = Layer.mock(JobQueue, {
  send: (job) =>
    Effect.sync(() => {
      sent.push(job);
    }),
});
```

### This package's tests

[`message-queue.suite.ts`](./src/message-queue.suite.ts) holds `describeMessageQueue`, the behaviour every `MessageQueue` must have. It runs against both implementations:

- [`memory-queue.test.ts`](./src/memory-queue.test.ts): in memory.
- [`sqs-queue.integration.test.ts`](./src/sqs-queue.integration.test.ts): against [AWS Emulator](https://github.com/aws/aws-emulator), started in Docker by [`aws-emulator.global-setup.ts`](./test-support/aws-emulator.global-setup.ts) from [its Dockerfile](./test-support/aws-emulator/Dockerfile).

The SQS tests need Docker. The first run builds the emulator image (about 1.3 GB).
