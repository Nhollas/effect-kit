import { describe, expect, layer } from "@effect/vitest";
import {
  Deferred,
  Duration,
  Effect,
  type Layer,
  Queue,
  Ref,
  Schema,
  type Scope,
  type Tracer,
} from "effect";

import type { MessageQueue } from "./message-queue.ts";

export type DescribeMessageQueueOptions<R, E> = {
  readonly name: string;
  /** Services `makeQueue` needs, built once for the whole suite. */
  readonly layer: Layer.Layer<R, E>;
  /** Creates a new, empty queue for one test. */
  readonly makeQueue: <A, I>(
    schema: Schema.Codec<A, I>,
  ) => Effect.Effect<MessageQueue<A>, unknown, R | Scope.Scope>;
  /**
   * How long a message whose handler failed takes to come back. For SQS this
   * is the queue's visibility timeout; for an in-memory queue, about zero.
   */
  readonly redeliveryDelay: Duration.Input;
};

const Job = Schema.Struct({
  id: Schema.NonEmptyString,
  createdAt: Schema.Date,
});
type Job = typeof Job.Type;

const job = (id: string): Job => ({
  id,
  createdAt: new Date("2026-11-30T12:00:00.000Z"),
});

/** One call of the handler, as `recordDeliveries` saw it. */
type Delivery = {
  readonly message: Job;
  /** 1 the first time this message (by `id`) reaches the handler, 2 the next, and so on. */
  readonly attempt: number;
  /** The span the handler ran in. */
  readonly span: Tracer.Span;
};

/**
 * Starts `queue` processing in the background and records every delivery.
 * `handler` then decides how each delivery goes; by default it succeeds.
 */
const recordDeliveries = Effect.fnUntraced(function* (
  queue: MessageQueue<Job>,
  handler: (delivery: Delivery) => Effect.Effect<void, unknown> = () => Effect.void,
  processOptions?: { readonly concurrency?: number },
) {
  const recorded = yield* Ref.make<ReadonlyArray<Delivery>>([]);
  const unread = yield* Queue.unbounded<Delivery>();

  yield* queue
    .process(
      (message) =>
        Effect.gen(function* () {
          const span = yield* Effect.orDie(Effect.currentSpan);
          const delivery = yield* Ref.modify(recorded, (all) => {
            const attempt = all.filter((d) => d.message.id === message.id).length + 1;
            const delivery = { message, attempt, span };
            return [delivery, [...all, delivery]];
          });
          yield* Queue.offer(unread, delivery);
          yield* handler(delivery);
        }),
      processOptions,
    )
    .pipe(Effect.forkScoped);

  return {
    /** Waits for the next delivery, failing the test after 10 seconds. */
    next: Queue.take(unread).pipe(
      Effect.timeoutOrElse({
        duration: Duration.seconds(10),
        orElse: () => Effect.die("no message delivered in time"),
      }),
    ),
    all: Ref.get(recorded),
  };
});

const layerOptions = {
  // Real queues deliver in real time.
  excludeTestServices: true,
  // Each test makes its own queue, and the SQS tests mostly wait on timeouts.
  concurrent: true,
};

/**
 * What every `MessageQueue` must do. Run it against each implementation so
 * that tests using the in-memory queue can trust it behaves like the real one.
 */
export const describeMessageQueue = <R, E>(options: DescribeMessageQueueOptions<R, E>) =>
  layer(options.layer, layerOptions)(options.name, (it) => {
    describe("send and process", () => {
      it.effect("delivers a sent message to the handler, decoded with the schema", () =>
        Effect.gen(function* () {
          const queue = yield* options.makeQueue(Job);
          const deliveries = yield* recordDeliveries(queue);

          yield* queue.send(job("job-1"));

          const { message } = yield* deliveries.next;
          expect(message).toEqual(job("job-1"));
          expect(message.createdAt).toBeInstanceOf(Date);
        }),
      );

      it.effect("fails with QueueError when the schema rejects the message", () =>
        Effect.gen(function* () {
          const queue = yield* options.makeQueue(Job);

          const error = yield* queue.send(job("")).pipe(Effect.flip);

          expect(error._tag).toBe("QueueError");
        }),
      );
    });

    describe("acknowledgement", () => {
      /** Past the point a message whose handler failed would have come back. */
      const afterRedeliveryDelay = Effect.sleep(
        Duration.sum(Duration.fromInputUnsafe(options.redeliveryDelay), Duration.seconds(1)),
      );

      it.effect("does not deliver a message again once its handler succeeds", () =>
        Effect.gen(function* () {
          const queue = yield* options.makeQueue(Job);
          const deliveries = yield* recordDeliveries(queue);

          yield* queue.send(job("job-1"));
          yield* deliveries.next;
          yield* afterRedeliveryDelay;

          expect(yield* deliveries.all).toHaveLength(1);
        }),
      );

      it.effect("delivers a message again when its handler fails", () =>
        Effect.gen(function* () {
          const queue = yield* options.makeQueue(Job);
          const deliveries = yield* recordDeliveries(queue, ({ attempt }) =>
            attempt === 1 ? Effect.fail("boom") : Effect.void,
          );

          yield* queue.send(job("job-1"));

          expect(yield* deliveries.next).toMatchObject({
            message: job("job-1"),
            attempt: 1,
          });
          expect(yield* deliveries.next).toMatchObject({
            message: job("job-1"),
            attempt: 2,
          });
        }),
      );

      it.effect("delivers a message again when its handler dies", () =>
        Effect.gen(function* () {
          const queue = yield* options.makeQueue(Job);
          const deliveries = yield* recordDeliveries(queue, ({ attempt }) =>
            attempt === 1 ? Effect.die("boom") : Effect.void,
          );

          yield* queue.send(job("job-1"));

          expect(yield* deliveries.next).toMatchObject({
            message: job("job-1"),
            attempt: 1,
          });
          expect(yield* deliveries.next).toMatchObject({
            message: job("job-1"),
            attempt: 2,
          });
        }),
      );
    });

    describe("concurrency", () => {
      it.effect("handles messages in parallel up to the concurrency limit", () =>
        Effect.gen(function* () {
          const queue = yield* options.makeQueue(Job);
          const release = yield* Deferred.make<void>();
          const deliveries = yield* recordDeliveries(queue, () => Deferred.await(release), {
            concurrency: 2,
          });

          yield* queue.send(job("job-1"));
          yield* queue.send(job("job-2"));

          const first = yield* deliveries.next;
          const second = yield* deliveries.next;
          expect([first.message.id, second.message.id].sort()).toEqual(["job-1", "job-2"]);
        }),
      );
    });

    describe("tracing", () => {
      it.effect("handles a message in the sender's trace", () =>
        Effect.gen(function* () {
          const queue = yield* options.makeQueue(Job);
          const deliveries = yield* recordDeliveries(queue);
          const sender = yield* Effect.makeSpanScoped("sender");

          yield* queue.send(job("job-1")).pipe(Effect.withParentSpan(sender));

          const { span } = yield* deliveries.next;
          expect(span.traceId).toBe(sender.traceId);
        }),
      );
    });
  });
