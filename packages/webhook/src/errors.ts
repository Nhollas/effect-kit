import { Schema } from "effect";

export class WebhookVerificationError extends Schema.TaggedError<
  WebhookVerificationError,
  { readonly brand: unique symbol }
>()(
  "WebhookVerificationError",
  {
    reason: Schema.Literals(["InvalidHeaders", "SignatureMismatch", "TimestampOutsideTolerance"]),
  },
  { httpApiStatus: 401 },
) {}
