import { type Effect, Schema } from "effect";

/** Delivery is at least once, so handlers should be idempotent. */
export interface MessageQueue<A> {
  readonly send: (message: A) => Effect.Effect<void, QueueError>;

  /**
   * Runs `handler` for every message, forever. A message is removed when its
   * handler succeeds. When the handler fails, dies or is interrupted, the
   * message stays on the queue and is delivered again later.
   */
  readonly process: <E, R>(
    handler: (message: A) => Effect.Effect<void, E, R>,
    options?: { readonly concurrency?: number },
  ) => Effect.Effect<never, QueueError, R>;
}

/** The queue itself failed: unreachable, misconfigured, or rejected a request. */
export class QueueError extends Schema.TaggedError<QueueError, { readonly brand: unique symbol }>()(
  "QueueError",
  {
    cause: Schema.Defect(),
  },
) {}
