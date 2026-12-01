import { type Config, Effect, Layer } from "effect";
import { HttpClientRequest, HttpServerRequest } from "effect/http";
import { HttpApiMiddleware } from "effect/http-api";

import { WebhookVerificationError } from "../errors.ts";
import { requestBodyBytes, type Secret, type Secrets } from "../hmac.ts";
import { GitHubDelivery } from "./delivery.ts";
import { sign, verify } from "./signature.ts";

export class GitHubWebhook extends HttpApiMiddleware.Service<
  GitHubWebhook,
  { provides: GitHubDelivery }
>()("@kit/webhook/GitHubWebhook", {
  error: WebhookVerificationError,
}) {
  static readonly verify = verify;

  static readonly sign = sign;

  static readonly layer = (options: { readonly secret: Config.Config<Secrets> }) =>
    Layer.effect(
      GitHubWebhook,
      Effect.gen(function* () {
        const secret = yield* options.secret;

        return GitHubWebhook.of((httpEffect) =>
          Effect.gen(function* () {
            const request = yield* HttpServerRequest.HttpServerRequest;
            const body = new Uint8Array(yield* Effect.orDie(request.arrayBuffer));
            const delivery = yield* verify({ secret, body, headers: request.headers });

            return yield* Effect.provideService(httpEffect, GitHubDelivery, delivery);
          }),
        );
      }),
    );

  static readonly layerClient = (options: {
    readonly secret: Secret;
    readonly event: string;
    readonly deliveryId: string;
  }) =>
    HttpApiMiddleware.layerClient(GitHubWebhook, ({ request, next }) =>
      Effect.flatMap(requestBodyBytes(request), (body) =>
        next(
          HttpClientRequest.setHeaders(request, {
            "x-hub-signature-256": sign({ secret: options.secret, body }),
            "x-github-event": options.event,
            "x-github-delivery": options.deliveryId,
          }),
        ),
      ),
    );
}
