import type { AttributeValue } from "@aws-sdk/client-dynamodb";
import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";
import { DynamoDBService } from "@effect-aws/client-dynamodb";
import { Effect, Option, Schema } from "effect";

import { type RecordStore, StoreError } from "./record-store.ts";
import { makeRecordStore, type Versioned } from "./versioned-storage.ts";

export type DynamoRecordStoreOptions<A, I> = {
  /** A table whose partition key is the string attribute `key`, with no sort key. */
  readonly tableName: string;
  readonly schema: Schema.Codec<A, I>;
};

const StoredItem = Schema.Struct({ value: Schema.Unknown, version: Schema.Int });

/** `key` is a [reserved word](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ReservedWords.html), so expressions name attributes through placeholders. */
const placeholders = {
  key: { "#key": "key" },
  version: { "#version": "version" },
};

const toStoreError = (cause: unknown) => new StoreError({ cause });

export const dynamoRecordStore = Effect.fnUntraced(function* <A, I>(
  options: DynamoRecordStoreOptions<A, I>,
): Effect.fn.Return<RecordStore<A>, never, DynamoDBService> {
  const dynamo = yield* DynamoDBService;
  const TableName = options.tableName;

  const item = (key: string, value: unknown, version: number) =>
    marshall({ key, value, version }, { removeUndefinedValues: true });

  const decodeStoredItem = (Item: Record<string, AttributeValue>) =>
    Schema.decodeUnknownEffect(StoredItem)(unmarshall(Item)).pipe(Effect.mapError(toStoreError));

  const conditionalPut = (
    Item: Record<string, AttributeValue>,
    ConditionExpression: string,
    ExpressionAttributeNames: Record<string, string>,
    values?: Record<string, AttributeValue>,
  ) =>
    dynamo
      .putItem({
        TableName,
        Item,
        ConditionExpression,
        ExpressionAttributeNames,
        ...(values && { ExpressionAttributeValues: values }),
      })
      .pipe(
        Effect.as(true),
        Effect.catchTag("ConditionalCheckFailedException", () => Effect.succeed(false)),
        Effect.mapError(toStoreError),
      );

  const read = Effect.fnUntraced(function* (
    key: string,
  ): Effect.fn.Return<Option.Option<Versioned>, StoreError> {
    const { Item } = yield* dynamo
      .getItem({ TableName, Key: { key: { S: key } }, ConsistentRead: true })
      .pipe(Effect.mapError(toStoreError));
    if (Item === undefined) return Option.none();
    return Option.some(yield* decodeStoredItem(Item));
  });

  return makeRecordStore(options.schema, {
    read,
    insert: (key, value) =>
      conditionalPut(item(key, value, 1), "attribute_not_exists(#key)", placeholders.key),
    replace: (key, value, version) =>
      conditionalPut(item(key, value, version + 1), "#version = :version", placeholders.version, {
        ":version": { N: String(version) },
      }),
  });
});
