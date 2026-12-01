import { awsEmulatorClientConfig } from "@abstraction-library/aws-emulator";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBService } from "@effect-aws/client-dynamodb";

/** A `DynamoDBService` pointed at the emulator started by the global setup. */
export const DynamoDBEmulated = DynamoDBService.baseLayer(
  () => new DynamoDBClient(awsEmulatorClientConfig()),
);
