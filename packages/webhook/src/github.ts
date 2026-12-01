import { type Config, Context, Effect, Layer, Schema } from "effect";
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

export class GitHubDelivery extends Context.Service<
  GitHubDelivery,
  {
    readonly event: string;
    readonly deliveryId: string;
  }
>()("@kit/webhook/GitHubDelivery") {}

export type GitHubVerifyRequest = {
  readonly secret: Secrets;
  readonly body: Body;
  readonly headers: Headers.Input;
};

const SIGNATURE_PREFIX = "sha256=";

const GitHubHeaders = Schema.Struct({
  "x-hub-signature-256": Schema.String.check(
    Schema.makeFilter(
      (value: string) =>
        value.startsWith(SIGNATURE_PREFIX) && isHexSha256(value.slice(SIGNATURE_PREFIX.length)),
    ),
  ),
  "x-github-event": Schema.NonEmptyString,
  "x-github-delivery": Schema.NonEmptyString,
});

const verify = Effect.fnUntraced(function* (request: GitHubVerifyRequest) {
  const headers = yield* Schema.decodeUnknownEffect(GitHubHeaders)(
    Headers.fromInput(request.headers),
  ).pipe(Effect.mapError(() => new WebhookVerificationError({ reason: "InvalidHeaders" })));

  const signature = headers["x-hub-signature-256"].slice(SIGNATURE_PREFIX.length);

  if (!anySignatureMatches(request.secret, [signature], [request.body])) {
    return yield* new WebhookVerificationError({ reason: "SignatureMismatch" });
  }

  return GitHubDelivery.of({
    event: headers["x-github-event"],
    deliveryId: headers["x-github-delivery"],
  });
});

const sign = (options: { readonly secret: Secret; readonly body: Body }): string =>
  `${SIGNATURE_PREFIX}${hmacSha256Hex(options.secret, [options.body])}`;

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
