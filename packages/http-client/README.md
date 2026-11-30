# @abstraction-library/http-client

A base HTTP client for talking to one remote service, built on Effect v4's `effect/http`.

`makeHttpClient` gives every call:

- a base URL and shared request setup (auth, default headers)
- a failure on any non-2xx status
- retries on transient failures (network errors, 408, 429, 5xx): 2 retries, exponential backoff from 1s
- a timeout on the whole call, retries included: 30s
- one error type for transport and status failures: `HttpServiceError`

`parseResponseBody(schema)` decodes a JSON body and fails with `HttpParseError` when it doesn't match.

`instrument(endpoint, attributes)` wraps a call in a span (`<service>.<endpoint>`) and records:

- `http.client.request.duration_ms` (histogram, by `peer.service` and `endpoint`)
- `http.client.requests_total` (counter, by `peer.service`, `endpoint` and `outcome`)

## Usage

```ts
import { makeHttpClient, parseResponseBody } from "@abstraction-library/http-client";
import { Effect, Schema } from "effect";
import { FetchHttpClient, HttpClientRequest } from "effect/http";

const Repo = Schema.Struct({ default_branch: Schema.NonEmptyString });

const program = Effect.gen(function* () {
	const { http, instrument } = yield* makeHttpClient({
		service: "github",
		baseUrl: "https://api.github.com",
		mapRequest: HttpClientRequest.bearerToken(process.env["GITHUB_TOKEN"] ?? ""),
	});

	return yield* http
		.get("/repos/effect-ts/effect")
		.pipe(parseResponseBody(Repo), instrument("getRepo"));
}).pipe(Effect.provide(FetchHttpClient.layer));
```

`makeHttpClient` needs an `HttpClient` in context. Provide `FetchHttpClient.layer` from `effect/http`, or a platform client such as `@effect/platform-node`.

Override the defaults per service:

```ts
makeHttpClient({
	service: "slow-thing",
	timeout: Duration.minutes(2),
	retry: { times: 5, schedule: Schedule.exponential(Duration.millis(200)) },
});
```

## Examples

- [`examples/github`](./examples/github): a small GitHub REST client (`getRepo`, `listPullRequests`, `createPullRequest`) and its integration test.

## Tests

Integration tests run real requests through `FetchHttpClient` against [MSW](https://mswjs.io). Unhandled requests fail the test.

- [`src/http-client.integration.test.ts`](./src/http-client.integration.test.ts): the base client's behaviour.
- [`examples/github/github-client.integration.test.ts`](./examples/github/github-client.integration.test.ts): the example client.

```bash
pnpm test
```
