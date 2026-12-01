import { Agent } from "node:https";

import { SQSClient } from "@aws-sdk/client-sqs";
import { SQSService } from "@effect-aws/client-sqs";
import { NodeHttpHandler } from "@smithy/node-http-handler";
import { inject } from "vitest";

export type AwsEmulator = {
  readonly endpoint: string;
  readonly region: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  /** The emulator's self-signed CA, regenerated on every start. */
  readonly ca: string;
};

declare module "vitest" {
  export interface ProvidedContext {
    awsEmulator: AwsEmulator;
  }
}

/** An `SQSService` pointed at the emulator started by the global setup. */
export const SQSEmulated = () => {
  const emulator = inject("awsEmulator");
  return SQSService.baseLayer(
    () =>
      new SQSClient({
        endpoint: emulator.endpoint,
        region: emulator.region,
        credentials: {
          accessKeyId: emulator.accessKeyId,
          secretAccessKey: emulator.secretAccessKey,
        },
        disableHostPrefix: true,
        requestHandler: new NodeHttpHandler({
          httpsAgent: new Agent({ ca: emulator.ca }),
        }),
      }),
  );
};
