import { Effect, Queue, type Schema } from "effect";
import { messageCodec } from "./message-codec.ts";
import { type MessageQueue, QueueError } from "./message-queue.ts";
import {
	type Destination,
	withConsumerSpan,
	withProducerSpan,
} from "./telemetry.ts";

type Envelope = { readonly body: string; readonly traceparent: string };

/**
 * An in-memory `MessageQueue`. Messages go through the same JSON encoding as
 * `sqsQueue`, so a message that wouldn't survive SQS won't survive here either.
 * A message whose handler doesn't succeed is put back at once.
 */
export const memoryQueue = Effect.fnUntraced(function* <A, I>(options: {
	readonly schema: Schema.Codec<A, I>;
}) {
	const codec = messageCodec(options.schema);
	const queue = yield* Queue.unbounded<Envelope>();
	const destination: Destination = {
		system: "memory",
		name: "memory",
	};

	const send = (message: A) =>
		withProducerSpan(destination, (traceparent) =>
			codec.encode(message).pipe(
				Effect.flatMap((body) => Queue.offer(queue, { body, traceparent })),
				Effect.asVoid,
				Effect.mapError((cause) => new QueueError({ cause })),
			),
		);

	const process = <E, R>(
		handler: (message: A) => Effect.Effect<void, E, R>,
		processOptions?: { readonly concurrency?: number },
	) => {
		const handleOne = (envelope: Envelope) =>
			codec.decode(envelope.body).pipe(
				Effect.flatMap(handler),
				withConsumerSpan(destination, { traceparent: envelope.traceparent }),
				Effect.onExit((exit) =>
					exit._tag === "Success" ? Effect.void : Queue.offer(queue, envelope),
				),
				// Failures and defects alike: log, and keep the worker alive.
				Effect.catchCause((cause) =>
					Effect.logWarning("message handler did not succeed", cause),
				),
			);

		const worker = Queue.take(queue).pipe(
			Effect.flatMap(handleOne),
			Effect.forever,
		);

		return Effect.all(
			Array.from({ length: processOptions?.concurrency ?? 1 }, () => worker),
			{
				concurrency: "unbounded",
			},
		).pipe(Effect.flatMap(() => Effect.never));
	};

	return { send, process } satisfies MessageQueue<A>;
});
