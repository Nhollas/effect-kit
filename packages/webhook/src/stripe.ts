import { type Config, DateTime, Duration, Effect, Layer, Schema } from "effect";
import { Headers, HttpClientRequest, HttpServerRequest } from "effect/http";
import { HttpApiMiddleware } from "effect/http-api";

import { WebhookVerificationError } from "./errors.ts";
import {
  anySignatureMatches,
  type Body,
  hmacSha256Hex,
  isHexSha256,
  requestBodyBytes,
  type Secret,
  type Secrets,
} from "./hmac.ts";

const StripeHeaders = Schema.Struct({
  "stripe-signature": Schema.String,
});

const invalidHeaders = () => new WebhookVerificationError({ reason: "InvalidHeaders" });

const parseSignatureHeader = (header: string) => {
  const signatures: Array<string> = [];
  let timestamp: string | undefined;
  for (const element of header.split(",")) {
    const [key, value] = element.split("=", 2);
    if (key === "t" && value !== undefined && /^\d+$/.test(value)) timestamp = value;
    if (key === "v1" && value !== undefined && isHexSha256(value)) signatures.push(value);
  }
  return timestamp === undefined || signatures.length === 0
    ? Effect.fail(invalidHeaders())
    : Effect.succeed({ timestamp, signatures });
};

export class StripeWebhook extends HttpApiMiddleware.Service<StripeWebhook>()(
  "@kit/webhook/StripeWebhook",
  { error: WebhookVerificationError },
) {
  static readonly verify = Effect.fnUntraced(function* (request: {
    readonly secret: Secrets;
    readonly body: Body;
    readonly headers: Headers.Input;
    readonly tolerance?: Duration.Input | undefined;
  }) {
    const headers = yield* Schema.decodeUnknownEffect(StripeHeaders)(
      Headers.fromInput(request.headers),
    ).pipe(Effect.mapError(() => invalidHeaders()));

    const { timestamp, signatures } = yield* parseSignatureHeader(headers["stripe-signature"]);

    if (!anySignatureMatches(request.secret, signatures, [`${timestamp}.`, request.body])) {
      return yield* new WebhookVerificationError({ reason: "SignatureMismatch" });
    }

    const signedAt = DateTime.makeUnsafe(Number(timestamp) * 1000);
    const now = yield* DateTime.now;
    const age = Math.abs(Duration.toMillis(DateTime.distance(signedAt, now)));

    if (age > Duration.toMillis(request.tolerance ?? Duration.minutes(5))) {
      return yield* new WebhookVerificationError({ reason: "TimestampOutsideTolerance" });
    }
  });

  static readonly sign = (options: {
    readonly secret: Secret;
    readonly body: Body;
    readonly timestamp: DateTime.DateTime;
  }): string => {
    const seconds = Math.floor(DateTime.toEpochSeconds(options.timestamp));
    return `t=${seconds},v1=${hmacSha256Hex(options.secret, [`${seconds}.`, options.body])}`;
  };

  static readonly layer = (options: {
    readonly secret: Config.Config<Secrets>;
    readonly tolerance?: Duration.Input | undefined;
  }) =>
    Layer.effect(
      StripeWebhook,
      Effect.gen(function* () {
        const secret = yield* options.secret;

        return StripeWebhook.of((httpEffect) =>
          Effect.gen(function* () {
            const request = yield* HttpServerRequest.HttpServerRequest;
            const body = new Uint8Array(yield* Effect.orDie(request.arrayBuffer));
            yield* StripeWebhook.verify({
              secret,
              body,
              headers: request.headers,
              tolerance: options.tolerance,
            });

            return yield* httpEffect;
          }),
        );
      }),
    );

  static readonly layerClient = (options: { readonly secret: Secret }) =>
    HttpApiMiddleware.layerClient(StripeWebhook, ({ request, next }) =>
      Effect.gen(function* () {
        const body = yield* requestBodyBytes(request);
        const timestamp = yield* DateTime.now;

        return yield* next(
          HttpClientRequest.setHeader(
            request,
            "stripe-signature",
            StripeWebhook.sign({ secret: options.secret, body, timestamp }),
          ),
        );
      }),
    );
}
