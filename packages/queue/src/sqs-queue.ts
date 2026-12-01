import type { Message } from "@aws-sdk/client-sqs";
import { SQSService } from "@effect-aws/client-sqs";
import { Effect, type Schema } from "effect";

import { messageCodec } from "./message-codec.ts";
import { type MessageQueue, QueueError } from "./message-queue.ts";
import { consumerSpan, currentTraceparent, type Destination, producerSpan } from "./telemetry.ts";

export type SqsQueueOptions<A, I> = {
  readonly queueUrl: string;
  readonly schema: Schema.Codec<A, I>;
  /** Long-poll duration for each receive, 0 to 20 seconds. Defaults to 20. */
  readonly waitTimeSeconds?: number;
};

export const sqsQueue = Effect.fnUntraced(function* <A, I>(options: SqsQueueOptions<A, I>) {
  const sqs = yield* SQSService;
  const codec = messageCodec(options.schema);
  const QueueUrl = options.queueUrl;

  const destination: Destination = {
    system: "aws_sqs",
    name: QueueUrl.split("/").pop() ?? QueueUrl,
  };

  const send = Effect.fn("MessageQueue.send", producerSpan(destination))(
    function* (message: A) {
      const traceparent = yield* currentTraceparent;
      const body = yield* codec.encode(message);

      yield* sqs.sendMessage({
        QueueUrl,
        MessageBody: body,
        MessageAttributes: {
          traceparent: { DataType: "String", StringValue: traceparent },
        },
      });
    },
    Effect.mapError((cause) => new QueueError({ cause })),
  );

  const process = <E, R>(
    handler: (message: A) => Effect.Effect<void, E, R>,
    processOptions?: { readonly concurrency?: number },
  ) => {
    const handleOne = Effect.fnUntraced(
      function* (message: Message) {
        const decoded = yield* codec.decode(message.Body);
        yield* handler(decoded);
        yield* sqs.deleteMessage({ QueueUrl, ReceiptHandle: message.ReceiptHandle });
      },
      Effect.withSpan("MessageQueue.process", (message: Message) =>
        consumerSpan(destination, {
          messageId: message.MessageId,
          traceparent: message.MessageAttributes?.["traceparent"]?.StringValue,
        }),
      ),
      Effect.catchCause((cause) => Effect.logWarning("message handler did not succeed", cause)),
    );

    const receiveAndHandle = Effect.gen(function* () {
      const received = yield* sqs.receiveMessage({
        QueueUrl,
        MaxNumberOfMessages: 1,
        MessageAttributeNames: ["traceparent"],
        WaitTimeSeconds: options.waitTimeSeconds ?? 20,
      });

      yield* Effect.forEach(received.Messages ?? [], handleOne, { discard: true });
    }).pipe(Effect.mapError((cause) => new QueueError({ cause })));

    const worker = Effect.forever(receiveAndHandle);

    return Effect.gen(function* () {
      const workers = Array.from({ length: processOptions?.concurrency ?? 1 }, () => worker);
      yield* Effect.all(workers, { concurrency: "unbounded" });

      return yield* Effect.never;
    });
  };

  return { send, process } satisfies MessageQueue<A>;
});
