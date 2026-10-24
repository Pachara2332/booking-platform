import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
