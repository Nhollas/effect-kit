import { assert, describe, layer } from "@effect/vitest";
import { Config, ConfigProvider, DateTime, Effect, Layer, Redacted, Schema } from "effect";
import { HttpServer } from "effect/http";
import {
  HttpApi,
  HttpApiBuilder,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiTest,
} from "effect/http-api";
import { TestClock } from "effect/testing";

import { WebhookVerificationError } from "./errors.ts";
import { GitHubDelivery, GitHubWebhook } from "./github.ts";
import { StripeDelivery, StripeWebhook } from "./stripe.ts";

const Webhooks = HttpApiGroup.make("webhooks")
  .add(
    HttpApiEndpoint.post("github", "/webhooks/github", {
      payload: Schema.Struct({ action: Schema.String }),
      success: Schema.Struct({
        event: Schema.String,
        deliveryId: Schema.String,
        action: Schema.String,
      }),
    }).middleware(GitHubWebhook),
  )
  .add(
    HttpApiEndpoint.post("stripe", "/webhooks/stripe", {
      payload: Schema.Struct({ type: Schema.String }),
      success: Schema.Struct({ type: Schema.String, signedAt: Schema.Finite }),
    }).middleware(StripeWebhook),
  );

const Api = HttpApi.make("app").add(Webhooks);

const WebhooksLive = HttpApiBuilder.group(Api, "webhooks", (handlers) =>
  handlers
    .handle("github", ({ payload }) =>
      Effect.gen(function* () {
        const delivery = yield* GitHubDelivery;
        return { event: delivery.event, deliveryId: delivery.deliveryId, action: payload.action };
      }),
    )
    .handle("stripe", ({ payload }) =>
      Effect.gen(function* () {
        const delivery = yield* StripeDelivery;
        return { type: payload.type, signedAt: DateTime.toEpochMillis(delivery.timestamp) };
      }),
    ),
);

const secrets = {
  GITHUB_WEBHOOK_SECRET: "github-secret",
  STRIPE_WEBHOOK_SECRET: "whsec_stripe",
};

const Middleware = Layer.mergeAll(
  GitHubWebhook.layer({ secret: Config.Redacted("GITHUB_WEBHOOK_SECRET") }),
  StripeWebhook.layer({ secret: Config.Redacted("STRIPE_WEBHOOK_SECRET") }),
).pipe(Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(secrets))));

const makeClient = HttpApiTest.groups(Api, ["webhooks"]);

const signedByGitHub = (secret: string) =>
  GitHubWebhook.layerClient({
    secret: Redacted.make(secret),
    event: "pull_request",
    deliveryId: "delivery-1",
  });

const signedByStripe = (secret: string) =>
  StripeWebhook.layerClient({ secret: Redacted.make(secret) });

layer(Layer.mergeAll(WebhooksLive.pipe(Layer.provideMerge(Middleware)), HttpServer.layerServices))(
  "webhook middleware",
  (it) => {
    describe("GitHubWebhook", () => {
      it.effect("runs the handler with the payload decoded and the delivery provided", () =>
        Effect.gen(function* () {
          const client = yield* makeClient;

          const result = yield* client.webhooks.github({ payload: { action: "opened" } });

          assert.deepStrictEqual(result, {
            event: "pull_request",
            deliveryId: "delivery-1",
            action: "opened",
          });
        }).pipe(Effect.provide(signedByGitHub(secrets.GITHUB_WEBHOOK_SECRET))),
      );

      it.effect("responds 401 to a bad signature", () =>
        Effect.gen(function* () {
          const client = yield* makeClient;

          const response = yield* client.webhooks.github({
            payload: { action: "opened" },
            responseMode: "response-only",
          });
          const error = yield* client.webhooks
            .github({ payload: { action: "opened" } })
            .pipe(Effect.flip);

          assert.strictEqual(response.status, 401);
          assert.instanceOf(error, WebhookVerificationError);
          assert.strictEqual(error.reason, "SignatureMismatch");
        }).pipe(Effect.provide(signedByGitHub("wrong-secret"))),
      );

      it.effect("responds 401 to an unsigned request", () =>
        Effect.gen(function* () {
          const client = yield* makeClient;

          const response = yield* client.webhooks.github({
            payload: { action: "opened" },
            responseMode: "response-only",
          });

          assert.strictEqual(response.status, 401);
        }),
      );
    });

    describe("StripeWebhook", () => {
      it.effect("runs the handler with the payload decoded and the delivery provided", () =>
        Effect.gen(function* () {
          yield* TestClock.setTime(1_700_000_000_000);
          const client = yield* makeClient;

          const result = yield* client.webhooks.stripe({ payload: { type: "invoice.paid" } });

          assert.deepStrictEqual(result, { type: "invoice.paid", signedAt: 1_700_000_000_000 });
        }).pipe(Effect.provide(signedByStripe(secrets.STRIPE_WEBHOOK_SECRET))),
      );

      it.effect("responds 401 to a bad signature", () =>
        Effect.gen(function* () {
          const client = yield* makeClient;

          const response = yield* client.webhooks.stripe({
            payload: { type: "invoice.paid" },
            responseMode: "response-only",
          });

          assert.strictEqual(response.status, 401);
        }).pipe(Effect.provide(signedByStripe("whsec_wrong"))),
      );
    });
  },
);
