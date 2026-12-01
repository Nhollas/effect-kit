import { Effect, Schema } from "effect";

import { WebhookVerificationError } from "../errors.ts";
import { isHexSha256 } from "../hmac.ts";

export const StripeHeaders = Schema.Struct({
  "stripe-signature": Schema.String,
});

export const parseSignatureHeader = (header: string) => {
  const signatures: Array<string> = [];
  let timestamp: string | undefined;
  for (const element of header.split(",")) {
    const [key, value] = element.split("=", 2);
    if (key === "t" && value !== undefined && /^\d+$/.test(value)) timestamp = value;
    if (key === "v1" && value !== undefined && isHexSha256(value)) signatures.push(value);
  }
  return timestamp === undefined || signatures.length === 0
    ? Effect.fail(new WebhookVerificationError({ reason: "InvalidHeaders" }))
    : Effect.succeed({ timestamp, signatures });
};
