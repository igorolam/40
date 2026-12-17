import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      // Explicit exclusion list (G1-1): tests, type-only ambient declarations, the re-export barrel,
      // and the perf harness (exercised by `pnpm bench`, not by unit tests).
      exclude: ["src/**/*.test.ts", "src/**/*.perf.ts", "src/env.d.ts", "src/index.ts", "src/testing/**"],
      thresholds: { branches: 95, lines: 95, functions: 95, statements: 95 },
      reporter: ["text", "json-summary"],
    },
  },
});
