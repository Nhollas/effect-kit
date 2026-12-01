import { Layer } from "effect";

import { memoryQueue } from "./memory-queue.ts";
import { describeMessageQueue } from "./message-queue.suite.ts";

describeMessageQueue({
  name: "memoryQueue",
  layer: Layer.empty,
  makeQueue: (schema) => memoryQueue({ schema }),
  redeliveryDelay: 0,
});
