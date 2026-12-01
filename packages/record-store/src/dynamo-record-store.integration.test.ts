import { randomUUID } from "node:crypto";

import { DynamoDBService } from "@effect-aws/client-dynamodb";
import { Effect, Schedule } from "effect";

import { DynamoDBEmulated } from "../test-support/dynamodb-emulated.ts";
import { dynamoRecordStore } from "./dynamo-record-store.ts";
import { describeRecordStore } from "./record-store.suite.ts";

const waitUntilActive = (dynamo: DynamoDBService["Service"], tableName: string) =>
  dynamo.describeTable({ TableName: tableName }).pipe(
    Effect.filterOrFail(({ Table }) => Table?.TableStatus === "ACTIVE"),
    Effect.retry(Schedule.spaced("100 millis")),
  );

describeRecordStore({
  name: "dynamoRecordStore (AWS Emulator)",
  layer: DynamoDBEmulated,
  makeStore: Effect.fnUntraced(function* (schema) {
    const dynamo = yield* DynamoDBService;
    const tableName = `test-${randomUUID()}`;

    yield* dynamo.createTable({
      TableName: tableName,
      AttributeDefinitions: [{ AttributeName: "key", AttributeType: "S" }],
      KeySchema: [{ AttributeName: "key", KeyType: "HASH" }],
      BillingMode: "PAY_PER_REQUEST",
    });
    yield* waitUntilActive(dynamo, tableName);

    return yield* dynamoRecordStore({ tableName, schema });
  }, Effect.orDie),
});
