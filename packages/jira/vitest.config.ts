import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "jira",
    include: ["src/**/*.test.ts"],
    setupFiles: ["test-support/msw-setup.ts"],
  },
});
