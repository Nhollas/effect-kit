import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "record-store",
    include: ["src/**/*.test.ts"],
    globalSetup: ["@abstraction-library/aws-emulator/global-setup"],
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
