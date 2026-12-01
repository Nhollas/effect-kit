import { createHmac, timingSafeEqual } from "node:crypto";

import { Effect, Redacted } from "effect";
import type { HttpClientRequest } from "effect/http";

export type Secret = Redacted.Redacted<string>;

export type Secrets = Secret | ReadonlyArray<Secret>;

export type Body = Uint8Array | string;

export const hmacSha256Hex = (secret: Secret, message: ReadonlyArray<Body>): string => {
  const hmac = createHmac("sha256", Redacted.value(secret));
  for (const part of message) {
    hmac.update(part);
  }
  return hmac.digest("hex");
};

export const isHexSha256 = (value: string) => /^[0-9a-f]{64}$/.test(value);

export const anySignatureMatches = (
  secrets: Secrets,
  signatures: ReadonlyArray<string>,
  message: ReadonlyArray<Body>,
): boolean =>
  toArray(secrets).some((secret) => {
    const expected = Buffer.from(hmacSha256Hex(secret, message), "hex");
    return signatures.some((signature) => {
      const actual = Buffer.from(signature, "hex");
      return actual.length === expected.length && timingSafeEqual(expected, actual);
    });
  });

export const requestBodyBytes = (
  request: HttpClientRequest.HttpClientRequest,
): Effect.Effect<Uint8Array> => {
  const body = request.body;
  switch (body._tag) {
    case "Uint8Array":
      return Effect.succeed(body.body);
    case "Empty":
      return Effect.succeed(new Uint8Array());
    default:
      return Effect.die(new Error(`Cannot sign a ${body._tag} request body`));
  }
};

const toArray = (secrets: Secrets): ReadonlyArray<Secret> =>
  Redacted.isRedacted(secrets) ? [secrets] : secrets;
