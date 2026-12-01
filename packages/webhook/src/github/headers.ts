import { Schema } from "effect";

import { isHexSha256 } from "../hmac.ts";

export const SIGNATURE_PREFIX = "sha256=";

export const GitHubHeaders = Schema.Struct({
  "x-hub-signature-256": Schema.String.check(
    Schema.makeFilter(
      (value: string) =>
        value.startsWith(SIGNATURE_PREFIX) && isHexSha256(value.slice(SIGNATURE_PREFIX.length)),
    ),
  ),
  "x-github-event": Schema.NonEmptyString,
  "x-github-delivery": Schema.NonEmptyString,
});
