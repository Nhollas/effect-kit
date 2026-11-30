import { Schema } from "effect";

/** The remote service could not be reached, timed out, or answered with a non-2xx status. */
export class HttpServiceError extends Schema.TaggedError<HttpServiceError>()(
	"HttpServiceError",
	{
		message: Schema.String,
		method: Schema.String,
		url: Schema.String,
		status: Schema.optionalKey(Schema.Number),
		cause: Schema.optionalKey(Schema.Defect()),
	},
) {}

/** The remote service answered 2xx, but the body did not match the expected schema. */
export class HttpParseError extends Schema.TaggedError<HttpParseError>()(
	"HttpParseError",
	{
		message: Schema.String,
		method: Schema.String,
		url: Schema.String,
		cause: Schema.optionalKey(Schema.Defect()),
	},
) {}

export type HttpClientError = HttpServiceError | HttpParseError;
