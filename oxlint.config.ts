import { recommended } from "@effect/tsgo/oxlint-presets";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [recommended],
  plugins: ["typescript", "import", "oxc", "node", "unicorn", "vitest", "promise"],
  categories: { correctness: "error" },
  options: { typeAware: true, typeCheck: true },
  ignorePatterns: ["node_modules/**", "coverage/**", "dist/**"],
  rules: {
    "effecttsgo/unstable-api-usage": "off",
    "vitest/no-standalone-expect": [
      "error",
      { additionalTestBlockFunctions: ["it.effect", "it.live"] },
    ],
  },
});
