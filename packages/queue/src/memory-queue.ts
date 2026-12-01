import { Effect, Queue, type Schema } from "effect";

import { messageCodec } from "./message-codec.ts";
import { type MessageQueue, QueueError } from "./message-queue.ts";
import { consumerSpan, currentTraceparent, type Destination, producerSpan } from "./telemetry.ts";

type Envelope = { readonly body: string; readonly traceparent: string };

/** Encodes like `sqsQueue`, so a message that wouldn't survive SQS won't survive here either. */
export const memoryQueue = Effect.fnUntraced(function* <A, I>(options: {
  readonly schema: Schema.Codec<A, I>;
}) {
  const codec = messageCodec(options.schema);
  const queue = yield* Queue.unbounded<Envelope>();
  yield* Effect.addFinalizer(() => Queue.shutdown(queue));

  const destination: Destination = {
    system: "memory",
    name: "memory",
  };

  const send = Effect.fn("MessageQueue.send", producerSpan(destination))(
    function* (message: A) {
      const traceparent = yield* currentTraceparent;
      const body = yield* codec.encode(message);
      yield* Queue.offer(queue, { body, traceparent });
    },
    Effect.mapError((cause) => new QueueError({ cause })),
  );

  const process = <E, R>(
    handler: (message: A) => Effect.Effect<void, E, R>,
    processOptions?: { readonly concurrency?: number },
  ) => {
    const handleOne = Effect.fnUntraced(
      function* (envelope: Envelope) {
        const message = yield* codec.decode(envelope.body);
        yield* handler(message);
      },
      Effect.withSpan("MessageQueue.process", (envelope: Envelope) =>
        consumerSpan(destination, { traceparent: envelope.traceparent }),
      ),
      (handled, envelope) => Effect.onError(handled, () => Queue.offer(queue, envelope)),
      Effect.catchCause((cause) => Effect.logWarning("message handler did not succeed", cause)),
    );

    const takeAndHandle = Effect.gen(function* () {
      const envelope = yield* Queue.take(queue);
      yield* handleOne(envelope);
    });

    const worker = Effect.forever(takeAndHandle);

    return Effect.gen(function* () {
      const workers = Array.from({ length: processOptions?.concurrency ?? 1 }, () => worker);
      yield* Effect.all(workers, { concurrency: "unbounded" });

      return yield* Effect.never;
    });
  };

  return { send, process } satisfies MessageQueue<A>;
});
