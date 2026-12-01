# @abstraction-library/aws-emulator

Test tooling, not a library. Runs [AWS Emulator](https://github.com/aws/aws-emulator) in Docker for integration tests against AWS services.

- [`global-setup.ts`](./src/global-setup.ts): a Vitest global setup that builds the image from [its Dockerfile](./image/Dockerfile), starts it once for the test run, and provides its endpoint, credentials and CA to the tests.
- [`index.ts`](./src/index.ts): `awsEmulatorClientConfig()`, AWS SDK client config pointed at that emulator.

```ts
// vitest.config.ts
globalSetup: ["@abstraction-library/aws-emulator/global-setup"],
```

```ts
import { awsEmulatorClientConfig } from "@abstraction-library/aws-emulator";

export const SQSEmulated = SQSService.baseLayer(() => new SQSClient(awsEmulatorClientConfig()));
```

Needs Docker. The first run builds the image (about 1.3 GB).
