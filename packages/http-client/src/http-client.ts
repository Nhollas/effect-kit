import {
	Duration,
	Effect,
	Exit,
	flow,
	identity,
	Metric,
	Schedule,
	type Schema,
} from "effect";
import {
	HttpClient,
	HttpClientRequest,
	HttpClientResponse,
	type HttpClientError as PlatformHttpClientError,
} from "effect/http";
import {
	type HttpClientError,
	HttpParseError,
	HttpServiceError,
} from "./errors.ts";

export type MakeHttpClientOptions = {
	/** Name of the remote service. Used for span names and the `peer.service` metric attribute. */
	readonly service: string;
	/** Prepended to every request URL. */
	readonly baseUrl?: string;
	/** Applied to every request, after the base URL. Use it for auth and default headers. */
	readonly mapRequest?: (
		request: HttpClientRequest.HttpClientRequest,
	) => HttpClientRequest.HttpClientRequest;
	/** Bound on each call, retries included. Defaults to 30 seconds. */
	readonly timeout?: Duration.Input;
	/** Retry policy for transient failures (network errors, 408, 429, 5xx). */
	readonly retry?: {
		readonly times: number;
		readonly schedule: Schedule.Schedule<unknown, unknown>;
	};
};

const defaultRetry = {
	times: 2,
	schedule: Schedule.exponential(Duration.seconds(1)),
};

/**
 * A base HTTP client for talking to one remote service.
 *
 * Returns `http`, an `HttpClient` that fails only with `HttpServiceError`, and
 * `instrument`, which wraps a call in a span and request metrics.
 */
export const makeHttpClient = Effect.fnUntraced(function* (
	options: MakeHttpClientOptions,
) {
	const base = yield* HttpClient.HttpClient;
	const { service } = options;
	const timeout = options.timeout ?? Duration.seconds(30);
	const retry = options.retry ?? defaultRetry;

	const http = base.pipe(
		HttpClient.mapRequest(
			flow(
				options.baseUrl
					? HttpClientRequest.prependUrl(options.baseUrl)
					: identity,
				options.mapRequest ?? identity,
			),
		),
		HttpClient.filterStatusOk,
		HttpClient.retryTransient(retry),
		HttpClient.transform((effect, request) =>
			effect.pipe(
				Effect.timeoutOrElse({
					duration: timeout,
					orElse: () =>
						Effect.fail(
							new HttpServiceError({
								message: `request timed out after ${Duration.format(Duration.fromInputUnsafe(timeout))}`,
								method: request.method,
								url: request.url,
							}),
						),
				}),
			),
		),
		HttpClient.catchTag("HttpClientError", (error) =>
			Effect.fail(toServiceError(error)),
		),
	);

	const instrument =
		(endpoint: string, attributes: Record<string, string> = {}) =>
		<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> => {
			const metricAttributes = { "peer.service": service, endpoint };
			return effect.pipe(
				Effect.trackDuration(
					Metric.withAttributes(requestDuration, metricAttributes),
					Duration.toMillis,
				),
				Effect.onExit((exit) =>
					Metric.update(
						Metric.withAttributes(requestTotal, {
							...metricAttributes,
							outcome: Exit.isSuccess(exit) ? "ok" : "error",
						}),
						1,
					),
				),
				Effect.withSpan(`${service}.${endpoint}`, {
					attributes: {
						"peer.service": service,
						"http.endpoint": endpoint,
						...attributes,
					},
				}),
			);
		};

	return { http, instrument };
});

/**
 * Decodes a JSON response body with `schema`.
 *
 * A body that does not match fails with `HttpParseError`; a body that cannot
 * be read fails with `HttpServiceError`.
 */
export const parseResponseBody =
	<S extends Schema.Decoder<unknown>>(schema: S) =>
	<E, R>(
		response: Effect.Effect<HttpClientResponse.HttpClientResponse, E, R>,
	): Effect.Effect<S["Type"], E | HttpClientError, R | S["DecodingServices"]> =>
		response.pipe(
			Effect.flatMap((res) =>
				HttpClientResponse.schemaBodyJson(schema)(res).pipe(
					Effect.catchTags({
						SchemaError: (error) =>
							Effect.fail(
								new HttpParseError({
									message: error.message,
									method: res.request.method,
									url: res.request.url,
									cause: error,
								}),
							),
						HttpClientError: (error) => Effect.fail(toServiceError(error)),
					}),
				),
			),
		);

const toServiceError = (
	error: PlatformHttpClientError.HttpClientError,
): HttpServiceError => {
	const status = error.response?.status;
	return new HttpServiceError({
		message: error.message,
		method: error.request.method,
		url: error.request.url,
		...(status === undefined ? {} : { status }),
		cause: error,
	});
};

const requestDuration = Metric.histogram("http.client.request.duration_ms", {
	description:
		"Outbound HTTP request latency in milliseconds, by peer.service and endpoint.",
	boundaries: Metric.exponentialBoundaries({ start: 10, factor: 2, count: 12 }),
});

const requestTotal = Metric.counter("http.client.requests_total", {
	description: "Outbound HTTP requests, by peer.service, endpoint and outcome.",
	incremental: true,
});
