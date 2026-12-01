import type { PutItemCommandInput } from "@aws-sdk/client-dynamodb";
import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";
import { DynamoDBService } from "@effect-aws/client-dynamodb";
import { Effect, Option, Schema } from "effect";

import { type RecordStore, StoreError } from "./record-store.ts";
import { makeRecordStore } from "./versioned-storage.ts";

export type DynamoRecordStoreOptions<A, I> = {
  /** A table whose partition key is the string attribute `key`, with no sort key. */
  readonly tableName: string;
  readonly schema: Schema.Codec<A, I>;
};

const StoredItem = Schema.Struct({ value: Schema.Unknown, version: Schema.Int });

const decodeStoredItem = Schema.decodeUnknownEffect(StoredItem);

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

  const read = Effect.fnUntraced(function* (key: string) {
    const { Item } = yield* dynamo.getItem({
      TableName,
      Key: { key: { S: key } },
      ConsistentRead: true,
    });
    if (Item === undefined) return Option.none();

    const stored = yield* decodeStoredItem(unmarshall(Item));
    return Option.some(stored);
  }, Effect.mapError(toStoreError));

  const putIf = Effect.fnUntraced(
    function* (put: Omit<PutItemCommandInput, "TableName">) {
      yield* dynamo.putItem({ TableName, ...put });
      return true;
    },
    Effect.catchTag("ConditionalCheckFailedException", () => Effect.succeed(false)),
    Effect.mapError(toStoreError),
  );

  return makeRecordStore(options.schema, {
    read,
    insert: (key, value) =>
      putIf({
        Item: item(key, value, 1),
        ConditionExpression: "attribute_not_exists(#key)",
        ExpressionAttributeNames: placeholders.key,
      }),
    replace: (key, value, version) =>
      putIf({
        Item: item(key, value, version + 1),
        ConditionExpression: "#version = :version",
        ExpressionAttributeNames: placeholders.version,
        ExpressionAttributeValues: { ":version": { N: String(version) } },
      }),
  });
});
