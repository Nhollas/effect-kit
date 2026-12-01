import { Effect, Schema } from "effect";
import { Headers } from "effect/http";

import { WebhookVerificationError } from "../errors.ts";
import {
  anySignatureMatches,
  type Body,
  hmacSha256Hex,
  type Secret,
  type Secrets,
} from "../hmac.ts";
import { GitHubDelivery } from "./delivery.ts";
import { GitHubHeaders, SIGNATURE_PREFIX } from "./headers.ts";

export type GitHubVerifyRequest = {
  readonly secret: Secrets;
  readonly body: Body;
  readonly headers: Headers.Input;
};

export const verify = Effect.fnUntraced(function* (request: GitHubVerifyRequest) {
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

export const sign = (options: { readonly secret: Secret; readonly body: Body }): string =>
  `${SIGNATURE_PREFIX}${hmacSha256Hex(options.secret, [options.body])}`;
