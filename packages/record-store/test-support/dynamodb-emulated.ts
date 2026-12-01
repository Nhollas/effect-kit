import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBService } from "@effect-aws/client-dynamodb";
import { awsEmulatorClientConfig } from "@kit/aws-emulator";

/** A `DynamoDBService` pointed at the emulator started by the global setup. */
export const DynamoDBEmulated = DynamoDBService.baseLayer(
  () => new DynamoDBClient(awsEmulatorClientConfig()),
);
