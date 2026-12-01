import { Schema } from "effect";

/** Messages travel as JSON strings, encoded and decoded with the queue's schema. */
export const messageCodec = <A, I>(schema: Schema.Codec<A, I>) => {
  const json = Schema.fromJsonString(Schema.toCodecJson(schema));

  return {
    encode: Schema.encodeEffect(json),
    decode: Schema.decodeUnknownEffect(json),
  };
};
