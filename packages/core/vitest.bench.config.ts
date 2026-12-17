import { defineConfig } from "vitest/config";

// G1-18 perf gate: runs only *.perf.ts (kept out of coverage/mutation runs).
export default defineConfig({ test: { include: ["src/**/*.perf.ts"], testTimeout: 60_000, silent: false } });
