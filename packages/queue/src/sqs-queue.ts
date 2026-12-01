import type { Message } from "@aws-sdk/client-sqs";
import { SQSService } from "@effect-aws/client-sqs";
import { Effect, type Schema } from "effect";
import { messageCodec } from "./message-codec.ts";
import { type MessageQueue, QueueError } from "./message-queue.ts";
import {
	type Destination,
	withConsumerSpan,
	withProducerSpan,
} from "./telemetry.ts";

export type SqsQueueOptions<A, I> = {
	readonly queueUrl: string;
	readonly schema: Schema.Codec<A, I>;
	/** Long-poll duration for each receive, 0 to 20 seconds. Defaults to 20. */
	readonly waitTimeSeconds?: number;
};

/**
 * A `MessageQueue` backed by an Amazon SQS queue.
 *
 * A message whose handler doesn't succeed is left on the queue and comes back
 * after the queue's visibility timeout. Configure a dead-letter queue on the
 * SQS side to stop a message that never succeeds from coming back forever.
 */
export const sqsQueue = Effect.fnUntraced(function* <A, I>(
	options: SqsQueueOptions<A, I>,
) {
	const sqs = yield* SQSService;
	const codec = messageCodec(options.schema);
	const QueueUrl = options.queueUrl;
	const destination: Destination = {
		system: "aws_sqs",
		name: QueueUrl.split("/").pop() ?? QueueUrl,
	};

	const send = (message: A) =>
		withProducerSpan(destination, (traceparent) =>
			codec.encode(message).pipe(
				Effect.flatMap((body) =>
					sqs.sendMessage({
						QueueUrl,
						MessageBody: body,
						MessageAttributes: {
							traceparent: { DataType: "String", StringValue: traceparent },
						},
					}),
				),
				Effect.asVoid,
				Effect.mapError((cause) => new QueueError({ cause })),
			),
		);

	const process = <E, R>(
		handler: (message: A) => Effect.Effect<void, E, R>,
		processOptions?: { readonly concurrency?: number },
	) => {
		const handleOne = (message: Message) =>
			codec.decode(message.Body).pipe(
				Effect.flatMap(handler),
				Effect.andThen(
					sqs.deleteMessage({ QueueUrl, ReceiptHandle: message.ReceiptHandle }),
				),
				withConsumerSpan(destination, {
					messageId: message.MessageId,
					traceparent: message.MessageAttributes?.["traceparent"]?.StringValue,
				}),
				// Failures and defects alike: log, and leave the message to come back.
				Effect.catchCause((cause) =>
					Effect.logWarning("message handler did not succeed", cause),
				),
			);

		// Each worker receives one message at a time, so a slow handler never
		// holds other messages in flight while their visibility timeout runs.
		const worker = sqs
			.receiveMessage({
				QueueUrl,
				MaxNumberOfMessages: 1,
				MessageAttributeNames: ["traceparent"],
				WaitTimeSeconds: options.waitTimeSeconds ?? 20,
			})
			.pipe(
				Effect.mapError((cause) => new QueueError({ cause })),
				Effect.flatMap((received) =>
					Effect.forEach(received.Messages ?? [], handleOne, { discard: true }),
				),
				Effect.forever,
			);

		return Effect.all(
			Array.from({ length: processOptions?.concurrency ?? 1 }, () => worker),
			{ concurrency: "unbounded" },
		).pipe(Effect.flatMap(() => Effect.never));
	};

	return { send, process } satisfies MessageQueue<A>;
});
