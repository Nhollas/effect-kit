import { defineProject } from "vitest/config";

export default defineProject({
	test: {
		name: "http-client",
		include: ["src/**/*.test.ts", "examples/**/*.test.ts"],
		setupFiles: ["test-support/msw-setup.ts"],
	},
});
