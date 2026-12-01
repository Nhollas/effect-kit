import { assert, describe, it } from "@effect/vitest";
import { Effect, Redacted } from "effect";

import { GitHubWebhook } from "./middleware.ts";

const docsSecret = Redacted.make("It's a Secret to Everybody");
const docsBody = "Hello, World!!";
const docsSignature = "sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17";

const deliveryHeaders = (signature: string) => ({
  "X-Hub-Signature-256": signature,
  "X-GitHub-Event": "issues",
  "X-GitHub-Delivery": "72d3162e-cc78-11e3-81ab-4c9367dc0958",
});

const reasonFor = (effect: ReturnType<typeof GitHubWebhook.verify>) =>
  effect.pipe(
    Effect.flip,
    Effect.map((error) => error.reason),
  );

describe("GitHubWebhook.verify", () => {
  it.effect("accepts GitHub's documented example delivery", () =>
    Effect.gen(function* () {
      const delivery = yield* GitHubWebhook.verify({
        secret: docsSecret,
        body: docsBody,
        headers: deliveryHeaders(docsSignature),
      });

      assert.deepStrictEqual(
        { event: delivery.event, deliveryId: delivery.deliveryId },
        { event: "issues", deliveryId: "72d3162e-cc78-11e3-81ab-4c9367dc0958" },
      );
    }),
  );

  it.effect("accepts the body as bytes", () =>
    GitHubWebhook.verify({
      secret: docsSecret,
      body: new TextEncoder().encode(docsBody),
      headers: deliveryHeaders(docsSignature),
    }),
  );

  it("signs GitHub's documented example the same way GitHub does", () => {
    assert.strictEqual(GitHubWebhook.sign({ secret: docsSecret, body: docsBody }), docsSignature);
  });

  it.effect("rejects a tampered body", () =>
    Effect.gen(function* () {
      const reason = yield* reasonFor(
        GitHubWebhook.verify({
          secret: docsSecret,
          body: "Hello, World?",
          headers: deliveryHeaders(docsSignature),
        }),
      );

      assert.strictEqual(reason, "SignatureMismatch");
    }),
  );

  it.effect("rejects the wrong secret", () =>
    Effect.gen(function* () {
      const reason = yield* reasonFor(
        GitHubWebhook.verify({
          secret: Redacted.make("not the secret"),
          body: docsBody,
          headers: deliveryHeaders(docsSignature),
        }),
      );

      assert.strictEqual(reason, "SignatureMismatch");
    }),
  );

  it.effect("rejects missing or malformed headers", () =>
    Effect.gen(function* () {
      const cases = [
        {},
        { "X-GitHub-Event": "issues", "X-GitHub-Delivery": "1" },
        deliveryHeaders("757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17"),
        deliveryHeaders("sha1=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17"),
        deliveryHeaders("sha256=757107"),
        deliveryHeaders("sha256=zz7107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17"),
        { "X-Hub-Signature-256": docsSignature, "X-GitHub-Delivery": "1" },
        { "X-Hub-Signature-256": docsSignature, "X-GitHub-Event": "issues" },
      ];

      for (const headers of cases) {
        const reason = yield* reasonFor(
          GitHubWebhook.verify({ secret: docsSecret, body: docsBody, headers }),
        );
        assert.strictEqual(reason, "InvalidHeaders", JSON.stringify(headers));
      }
    }),
  );

  it.effect("accepts the old or the new secret during rotation", () =>
    Effect.gen(function* () {
      const newSecret = Redacted.make("new secret");
      const secret = [newSecret, docsSecret];

      yield* GitHubWebhook.verify({
        secret,
        body: docsBody,
        headers: deliveryHeaders(docsSignature),
      });
      yield* GitHubWebhook.verify({
        secret,
        body: docsBody,
        headers: deliveryHeaders(GitHubWebhook.sign({ secret: newSecret, body: docsBody })),
      });
    }),
  );
});
