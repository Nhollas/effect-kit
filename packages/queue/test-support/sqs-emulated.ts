import { awsEmulatorClientConfig } from "@abstraction-library/aws-emulator";
import { SQSClient } from "@aws-sdk/client-sqs";
import { SQSService } from "@effect-aws/client-sqs";

/** An `SQSService` pointed at the emulator started by the global setup. */
export const SQSEmulated = SQSService.baseLayer(
  () => new SQSClient({ ...awsEmulatorClientConfig(), disableHostPrefix: true }),
);
