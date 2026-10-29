import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    exclude: ["**/node_modules/**", "**/dist/**", "**/cypress/**", "**/.{idea,git,cache,output,temp}/**", "**/.agents/**", "**/.claude/**"],
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
