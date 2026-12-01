import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "queue",
    include: ["src/**/*.test.ts"],
    globalSetup: ["test-support/aws-emulator.global-setup.ts"],
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
