import { Agent } from "node:https";

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBService } from "@effect-aws/client-dynamodb";
import { NodeHttpHandler } from "@smithy/node-http-handler";
import { inject } from "vitest";

import "../../queue/test-support/aws-emulator.ts";

/** A `DynamoDBService` pointed at the emulator started by the queue package's global setup. */
export const DynamoDBEmulated = DynamoDBService.baseLayer(() => {
  const emulator = inject("awsEmulator");
  return new DynamoDBClient({
    endpoint: emulator.endpoint,
    region: emulator.region,
    credentials: {
      accessKeyId: emulator.accessKeyId,
      secretAccessKey: emulator.secretAccessKey,
    },
    requestHandler: new NodeHttpHandler({
      httpsAgent: new Agent({ ca: emulator.ca }),
    }),
  });
});
