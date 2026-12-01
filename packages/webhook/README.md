# @kit/webhook

Proves an inbound webhook came from the vendor and was not tampered with, then lets the handler run. Supports GitHub and Stripe.

Out of scope, and left to the app:

- Routing, queueing, or acknowledging now and working later: use [`@kit/queue`](../queue).
- Handling the same delivery twice: `create` the delivery id in [`@kit/record-store`](../record-store).
- Event payload schemas: declare the payload the endpoint cares about on the endpoint.

## Usage

Attach the middleware to an `HttpApi` endpoint or group. A bad signature gets a 401 before the handler runs; a good one reaches the handler with the payload decoded and the verified delivery headers provided.

```ts
import { GitHubDelivery, GitHubWebhook } from "@kit/webhook";
import { Config, Effect, Layer, Schema } from "effect";
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

const Api = HttpApi.make("app").add(
  HttpApiGroup.make("webhooks").add(
    HttpApiEndpoint.post("github", "/webhooks/github", {
      payload: Schema.Struct({ action: Schema.String }),
    }).middleware(GitHubWebhook),
  ),
);

const WebhooksLive = HttpApiBuilder.group(Api, "webhooks", (handlers) =>
  handlers.handle("github", ({ payload }) =>
    Effect.gen(function* () {
      const { event, deliveryId } = yield* GitHubDelivery;
      yield* Effect.log(`${event} ${payload.action}`, deliveryId);
    }),
  ),
).pipe(
  Layer.provideMerge(GitHubWebhook.layer({ secret: Config.Redacted("GITHUB_WEBHOOK_SECRET") })),
);
```

| Vendor | Middleware | Provides | Signed header |
| --- | --- | --- | --- |
| GitHub | `GitHubWebhook` | `GitHubDelivery`: `event`, `deliveryId` | `X-Hub-Signature-256: sha256=<hex>`, HMAC-SHA256 of the raw body |
| Stripe | `StripeWebhook` | `StripeDelivery`: `timestamp` | `Stripe-Signature: t=<ts>,v1=<hex>[,v1=...]`, HMAC-SHA256 of `<ts>.<body>` |

Stripe sends the event id and type in the body, not in headers, so they belong in the endpoint's payload schema.

`StripeWebhook.layer` also takes `tolerance` (default 5 minutes). A timestamp further than that from now, in either direction, is rejected.

### Rotating secrets

Pass more than one secret, and a signature from any of them passes:

```ts
GitHubWebhook.layer({
  secret: Config.all([
    Config.Redacted("GITHUB_WEBHOOK_SECRET"),
    Config.Redacted("GITHUB_WEBHOOK_SECRET_PREVIOUS"),
  ]),
});
```

### Without HttpApi

`verify` works on raw bytes and headers, for a bare Lambda, an `HttpRouter` route or a test. It returns the verified delivery.

```ts
const delivery = yield * GitHubWebhook.verify({ secret, body: rawBody, headers: event.headers });
const stripeDelivery =
  yield * StripeWebhook.verify({ secret, body: rawBody, headers, tolerance: "10 minutes" });
```

Verify the exact bytes the vendor sent. Parsing and re-serialising JSON first changes them.

## Errors

`WebhookVerificationError`, a 401, with a `reason`:

- `InvalidHeaders`: a header is missing or malformed.
- `SignatureMismatch`: no secret produces a matching signature. Comparison is constant-time.
- `TimestampOutsideTolerance`: Stripe only. The signature is valid but too old or too far in the future.

## Testing

`sign` produces the header value a vendor would send:

```ts
GitHubWebhook.sign({ secret, body });
StripeWebhook.sign({ secret, body, timestamp: DateTime.makeUnsafe(Date.now()) });
```

With `HttpApiTest`, provide `layerClient` and the test client signs every request it sends to an endpoint with that middleware:

```ts
const makeClient = HttpApiTest.groups(Api, ["webhooks"]);

it.effect("handles a pull request", () =>
  Effect.gen(function* () {
    const client = yield* makeClient;
    yield* client.webhooks.github({ payload: { action: "opened" } });
  }).pipe(
    Effect.provide(
      GitHubWebhook.layerClient({ secret, event: "pull_request", deliveryId: "delivery-1" }),
    ),
  ),
);
```

`StripeWebhook.layerClient({ secret })` signs with the current time from `Clock`.

### This package's tests

- [`github.test.ts`](./src/github.test.ts): against the example secret, payload and signature in [GitHub's docs](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries#testing-the-webhook-payload-validation).
- [`stripe.test.ts`](./src/stripe.test.ts): against headers from Stripe's SDK (`generateTestHeaderString`), and `sign` checked by the SDK's `constructEvent`.
- [`middleware.test.ts`](./src/middleware.test.ts): both middlewares through `HttpApiTest`.
