import { type Config, DateTime, type Duration, Effect, Layer } from "effect";
import { HttpClientRequest, HttpServerRequest } from "effect/http";
import { HttpApiMiddleware } from "effect/http-api";

import { WebhookVerificationError } from "../errors.ts";
import { requestBodyBytes, type Secret, type Secrets } from "../hmac.ts";
import { StripeDelivery } from "./delivery.ts";
import { sign, verify } from "./signature.ts";

export class StripeWebhook extends HttpApiMiddleware.Service<
  StripeWebhook,
  { provides: StripeDelivery }
>()("@kit/webhook/StripeWebhook", {
  error: WebhookVerificationError,
}) {
  static readonly verify = verify;

  static readonly sign = sign;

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
            const delivery = yield* verify({
              secret,
              body,
              headers: request.headers,
              tolerance: options.tolerance,
            });

            return yield* Effect.provideService(httpEffect, StripeDelivery, delivery);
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
            sign({ secret: options.secret, body, timestamp }),
          ),
        );
      }),
    );
}
