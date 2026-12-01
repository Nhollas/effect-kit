import { Effect, Option, type Tracer } from "effect";
import { Headers, HttpTraceContext } from "effect/http";

/**
 * Spans shared by every `MessageQueue`, named after the OpenTelemetry
 * messaging conventions so tracing tools treat them as queue operations.
 * Nothing is exported anywhere: the app decides that by providing a tracer
 * (e.g. `@effect/opentelemetry`).
 */

export type Destination = {
	/** `messaging.system`, e.g. `aws_sqs`. */
	readonly system: string;
	/** `messaging.destination.name`, the queue's name. */
	readonly name: string;
};

/** What a queue carries alongside each message body. */
export type Delivery = {
	readonly messageId?: string | undefined;
	/** W3C trace context of the span that sent the message. */
	readonly traceparent?: string | undefined;
};

/**
 * Runs `send` inside a producer span, giving it that span's trace context to
 * put on the message.
 */
export const withProducerSpan = <A, E, R>(
	destination: Destination,
	send: (traceparent: string) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
	Effect.orDie(Effect.currentSpan).pipe(
		Effect.flatMap((span) => send(traceparentOf(span))),
		Effect.withSpan("MessageQueue.send", {
			kind: "producer",
			attributes: attributesOf(destination, "send"),
		}),
	);

/** Runs `handle` inside a consumer span that continues the sender's trace. */
export const withConsumerSpan =
	(destination: Destination, delivery: Delivery) =>
	<E, R>(handle: Effect.Effect<void, E, R>): Effect.Effect<void, E, R> =>
		handle.pipe(
			Effect.withSpan("MessageQueue.process", {
				kind: "consumer",
				attributes: {
					...attributesOf(destination, "process"),
					...(delivery.messageId
						? { "messaging.message.id": delivery.messageId }
						: {}),
				},
				// Without the sender's context, start a new trace rather than
				// hanging every message off the long-running worker.
				...Option.match(senderOf(delivery), {
					onNone: () => ({ root: true }),
					onSome: (parent) => ({ parent }),
				}),
			}),
		);

const attributesOf = (destination: Destination, operation: string) => ({
	"messaging.system": destination.system,
	"messaging.destination.name": destination.name,
	"messaging.operation.name": operation,
	"messaging.operation.type": operation,
});

const traceparentOf = (span: Tracer.Span): string =>
	HttpTraceContext.toHeaders(span)["traceparent"] ?? "";

const senderOf = (delivery: Delivery) =>
	Option.fromNullishOr(delivery.traceparent).pipe(
		Option.flatMap((traceparent) =>
			HttpTraceContext.w3c(Headers.fromRecordUnsafe({ traceparent })),
		),
	);
