import { Layer } from "effect";

import { memoryRecordStore } from "./memory-record-store.ts";
import { describeRecordStore } from "./record-store.suite.ts";

describeRecordStore({
  name: "memoryRecordStore",
  layer: Layer.empty,
  makeStore: (schema) => memoryRecordStore({ schema }),
});
