import { expect, layer } from "@effect/vitest";
import { Duration, Effect, Metric, Schedule, Schema } from "effect";
import { FetchHttpClient, HttpClientRequest } from "effect/http";
import { delay, HttpResponse, http } from "msw";
import { server } from "../test-support/msw.ts";
import {
	HttpParseError,
	HttpServiceError,
	makeHttpClient,
	parseResponseBody,
} from "./index.ts";

const BASE_URL = "https://api.example.test";
const Thing = Schema.Struct({ id: Schema.Number });

const fastRetry = { times: 2, schedule: Schedule.spaced(Duration.millis(1)) };

const makeClient = (
	overrides: Partial<Parameters<typeof makeHttpClient>[0]> = {},
) =>
	makeHttpClient({
		service: "example",
		baseUrl: BASE_URL,
		retry: fastRetry,
		...overrides,
	});

// Live clock: retries and timeouts here race a real (mocked) network.
layer(FetchHttpClient.layer, { excludeTestServices: true })(
	"makeHttpClient",
	(it) => {
		it.effect(
			"prepends the base URL and applies mapRequest to every request",
			() =>
				Effect.gen(function* () {
					let seen: { url: string; auth: string | null } | undefined;
					server.use(
						http.get(`${BASE_URL}/things/1`, ({ request }) => {
							seen = {
								url: request.url,
								auth: request.headers.get("authorization"),
							};
							return HttpResponse.json({ id: 1 });
						}),
					);

					const { http: client } = yield* makeClient({
						mapRequest: HttpClientRequest.bearerToken("secret"),
					});
					const thing = yield* client
						.get("/things/1")
						.pipe(parseResponseBody(Thing));

					expect(thing).toEqual({ id: 1 });
					expect(seen).toEqual({
						url: `${BASE_URL}/things/1`,
						auth: "Bearer secret",
					});
				}),
		);

		it.effect(
			"fails with HttpServiceError carrying the status for a non-2xx response",
			() =>
				Effect.gen(function* () {
					let calls = 0;
					server.use(
						http.get(`${BASE_URL}/things/404`, () => {
							calls++;
							return new HttpResponse(null, { status: 404 });
						}),
					);

					const { http: client } = yield* makeClient();
					const error = yield* client.get("/things/404").pipe(Effect.flip);

					expect(error).toBeInstanceOf(HttpServiceError);
					expect(error).toMatchObject({
						method: "GET",
						url: `${BASE_URL}/things/404`,
						status: 404,
					});
					expect(calls).toBe(1);
				}),
		);

		it.effect(
			"retries transient failures and succeeds once the service recovers",
			() =>
				Effect.gen(function* () {
					let calls = 0;
					server.use(
						http.get(`${BASE_URL}/flaky`, () => {
							calls++;
							return calls < 3
								? new HttpResponse(null, { status: 503 })
								: HttpResponse.json({ id: 7 });
						}),
					);

					const { http: client } = yield* makeClient();
					const thing = yield* client
						.get("/flaky")
						.pipe(parseResponseBody(Thing));

					expect(thing).toEqual({ id: 7 });
					expect(calls).toBe(3);
				}),
		);

		it.effect(
			"gives up after the configured retries with the last status",
			() =>
				Effect.gen(function* () {
					let calls = 0;
					server.use(
						http.get(`${BASE_URL}/down`, () => {
							calls++;
							return new HttpResponse(null, { status: 503 });
						}),
					);

					const { http: client } = yield* makeClient();
					const error = yield* client.get("/down").pipe(Effect.flip);

					expect(error).toMatchObject({
						_tag: "HttpServiceError",
						status: 503,
					});
					expect(calls).toBe(3);
				}),
		);

		it.effect(
			"fails with HttpServiceError when the call exceeds the timeout",
			() =>
				Effect.gen(function* () {
					server.use(
						http.get(`${BASE_URL}/slow`, async () => {
							await delay(1_000);
							return HttpResponse.json({ id: 1 });
						}),
					);

					const { http: client } = yield* makeClient({
						timeout: Duration.millis(50),
					});
					const error = yield* client.get("/slow").pipe(Effect.flip);

					expect(error).toBeInstanceOf(HttpServiceError);
					expect(error.message).toContain("timed out");
					expect(error.status).toBeUndefined();
				}),
		);

		it.effect(
			"fails with HttpParseError when the body does not match the schema",
			() =>
				Effect.gen(function* () {
					server.use(
						http.get(`${BASE_URL}/things/bad`, () =>
							HttpResponse.json({ id: "not-a-number" }),
						),
					);

					const { http: client } = yield* makeClient();
					const error = yield* client
						.get("/things/bad")
						.pipe(parseResponseBody(Thing), Effect.flip);

					expect(error).toBeInstanceOf(HttpParseError);
					expect(error).toMatchObject({
						method: "GET",
						url: `${BASE_URL}/things/bad`,
					});
				}),
		);

		it.effect("instrument counts calls by service, endpoint and outcome", () =>
			Effect.gen(function* () {
				server.use(
					http.get(`${BASE_URL}/things/1`, () => HttpResponse.json({ id: 1 })),
					http.get(
						`${BASE_URL}/things/2`,
						() => new HttpResponse(null, { status: 404 }),
					),
				);

				const { http: client, instrument } = yield* makeClient({
					service: "metrics-test",
				});
				const getThing = (id: number) =>
					client
						.get(`/things/${id}`)
						.pipe(parseResponseBody(Thing), instrument("getThing"));

				yield* getThing(1);
				yield* getThing(1);
				yield* getThing(2).pipe(Effect.ignore);

				const snapshot = yield* Metric.snapshot;
				const count = (outcome: string) =>
					snapshot.find(
						(m) =>
							m.id === "http.client.requests_total" &&
							m.attributes?.["peer.service"] === "metrics-test" &&
							m.attributes?.["endpoint"] === "getThing" &&
							m.attributes?.["outcome"] === outcome,
					)?.state;

				expect(count("ok")).toMatchObject({ count: 2 });
				expect(count("error")).toMatchObject({ count: 1 });
			}),
		);
	},
);
