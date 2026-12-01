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
  makeQueue: Effect.fnUntraced(function* (schema) {
    const sqs = yield* SQSService;
    const { QueueUrl } = yield* sqs.createQueue({
      QueueName: `test-${randomUUID()}`,
      Attributes: { VisibilityTimeout: String(VISIBILITY_TIMEOUT_SECONDS) },
    });
    const queueUrl = yield* Effect.fromNullishOr(QueueUrl);

    return yield* sqsQueue({ queueUrl, schema, waitTimeSeconds: 1 });
  }, Effect.orDie),
  redeliveryDelay: `${VISIBILITY_TIMEOUT_SECONDS} seconds`,
});
