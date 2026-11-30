import path from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Integration tests against a real PostgreSQL database (TEST_DATABASE_URL, name must end in "_test").
 * The global setup drops and recreates that database, applies all migrations (including the ledger
 * integrity triggers) and loads reference data. Files run one at a time in a single process.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "server-only": path.resolve(__dirname, "tests/support/server-only.ts"),
    },
  },
  test: {
    include: ["tests/integration/**/*.test.ts"],
    environment: "node",
    globalSetup: ["tests/support/global-setup.ts"],
    setupFiles: ["tests/support/env.ts", "tests/support/integration-env.ts"],
    pool: "forks",
    poolOptions: { forks: { singleFork: true } },
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 180_000,
  },
});
