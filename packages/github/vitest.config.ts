import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "github",
    include: ["src/**/*.test.ts"],
    setupFiles: ["test-support/msw-setup.ts"],
  },
});
