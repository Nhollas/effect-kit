import { Layer } from "effect";
import { memoryQueue } from "./memory-queue.ts";
import { messageQueueContract } from "./testing/message-queue-contract.ts";

messageQueueContract({
	name: "memoryQueue",
	layer: Layer.empty,
	makeQueue: (schema) => memoryQueue({ schema }),
	redeliveryDelay: 0,
});
