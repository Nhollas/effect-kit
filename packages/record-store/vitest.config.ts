import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "record-store",
    include: ["src/**/*.test.ts"],
    globalSetup: ["../queue/test-support/aws-emulator.global-setup.ts"],
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
