import { DateTime, Duration, Effect, Schema } from "effect";
import { Headers } from "effect/http";

import { WebhookVerificationError } from "../errors.ts";
import {
  anySignatureMatches,
  type Body,
  hmacSha256Hex,
  type Secret,
  type Secrets,
} from "../hmac.ts";
import { StripeDelivery } from "./delivery.ts";
import { parseSignatureHeader, StripeHeaders } from "./headers.ts";

export type StripeVerifyRequest = {
  readonly secret: Secrets;
  readonly body: Body;
  readonly headers: Headers.Input;
  readonly tolerance?: Duration.Input | undefined;
};

export const STRIPE_DEFAULT_TOLERANCE = Duration.minutes(5);

export const verify = Effect.fnUntraced(function* (request: StripeVerifyRequest) {
  const headers = yield* Schema.decodeUnknownEffect(StripeHeaders)(
    Headers.fromInput(request.headers),
  ).pipe(Effect.mapError(() => new WebhookVerificationError({ reason: "InvalidHeaders" })));

  const { timestamp, signatures } = yield* parseSignatureHeader(headers["stripe-signature"]);

  if (!anySignatureMatches(request.secret, signatures, [`${timestamp}.`, request.body])) {
    return yield* new WebhookVerificationError({ reason: "SignatureMismatch" });
  }

  const signedAt = DateTime.makeUnsafe(Number(timestamp) * 1000);
  const now = yield* DateTime.now;
  const age = Math.abs(Duration.toMillis(DateTime.distance(signedAt, now)));

  if (age > Duration.toMillis(request.tolerance ?? STRIPE_DEFAULT_TOLERANCE)) {
    return yield* new WebhookVerificationError({ reason: "TimestampOutsideTolerance" });
  }

  return StripeDelivery.of({ timestamp: signedAt });
});

export const sign = (options: {
  readonly secret: Secret;
  readonly body: Body;
  readonly timestamp: DateTime.DateTime;
}): string => {
  const seconds = Math.floor(DateTime.toEpochSeconds(options.timestamp));
  return `t=${seconds},v1=${hmacSha256Hex(options.secret, [`${seconds}.`, options.body])}`;
};
