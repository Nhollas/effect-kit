import { Agent } from "node:https";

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

/** AWS SDK client config pointed at the emulator started by the global setup. */
export const awsEmulatorClientConfig = () => {
  const emulator = inject("awsEmulator");

  return {
    endpoint: emulator.endpoint,
    region: emulator.region,
    credentials: {
      accessKeyId: emulator.accessKeyId,
      secretAccessKey: emulator.secretAccessKey,
    },
    requestHandler: new NodeHttpHandler({
      httpsAgent: new Agent({ ca: emulator.ca }),
    }),
  };
};
