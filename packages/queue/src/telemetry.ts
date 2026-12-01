import { Effect, Option, type Tracer } from "effect";
import { Headers, HttpTraceContext } from "effect/http";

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

export const producerSpan = (destination: Destination): Tracer.SpanOptionsNoTrace => ({
  kind: "producer",
  attributes: attributesOf(destination, "send"),
});

/**
 * A consumer span that continues the sender's trace, or starts a new one when
 * the message carries no trace context.
 */
export const consumerSpan = (
  destination: Destination,
  delivery: Delivery,
): Tracer.SpanOptionsNoTrace => ({
  kind: "consumer",
  attributes: {
    ...attributesOf(destination, "process"),
    ...(delivery.messageId ? { "messaging.message.id": delivery.messageId } : {}),
  },
  ...Option.match(senderOf(delivery), {
    onNone: () => ({ root: true }),
    onSome: (parent) => ({ parent }),
  }),
});

/** The current span's W3C trace context, to put on an outgoing message. */
export const currentTraceparent: Effect.Effect<string> = Effect.currentSpan.pipe(
  Effect.map((span) => HttpTraceContext.toHeaders(span)["traceparent"] ?? ""),
  Effect.orDie,
);

const attributesOf = (destination: Destination, operation: string) => ({
  "messaging.system": destination.system,
  "messaging.destination.name": destination.name,
  "messaging.operation.name": operation,
  "messaging.operation.type": operation,
});

const senderOf = (delivery: Delivery) =>
  Option.fromNullishOr(delivery.traceparent).pipe(
    Option.flatMap((traceparent) =>
      HttpTraceContext.w3c(Headers.fromRecordUnsafe({ traceparent })),
    ),
  );
