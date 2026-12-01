import { randomUUID } from "node:crypto";

import { SQSService } from "@effect-aws/client-sqs";
import { Effect } from "effect";

import { SQSEmulated } from "../test-support/aws-emulator.ts";
import { describeMessageQueue } from "./message-queue.suite.ts";
import { sqsQueue } from "./sqs-queue.ts";

const VISIBILITY_TIMEOUT_SECONDS = 2;

describeMessageQueue({
  name: "sqsQueue (AWS Emulator)",
  layer: SQSEmulated,
  makeQueue: (schema) =>
    Effect.gen(function* () {
      const sqs = yield* SQSService;
      const { QueueUrl } = yield* sqs.createQueue({
        QueueName: `test-${randomUUID()}`,
        Attributes: { VisibilityTimeout: String(VISIBILITY_TIMEOUT_SECONDS) },
      });
      if (!QueueUrl) return yield* Effect.die("CreateQueue returned no QueueUrl");
      return yield* sqsQueue({
        queueUrl: QueueUrl,
        schema,
        waitTimeSeconds: 1,
      });
    }).pipe(Effect.orDie),
  redeliveryDelay: `${VISIBILITY_TIMEOUT_SECONDS} seconds`,
});
