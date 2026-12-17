// G1-4: run the full packages/core suite with TZ set BEFORE process start (TEST_PLAN.md §2).
// EXPECT_TZ lets dst.test.ts assert that the zone really took effect.
import { spawnSync } from "node:child_process";

const ZONES = ["Asia/Jerusalem", "America/Los_Angeles", "Pacific/Auckland", "UTC"];
const results = [];
for (const tz of ZONES) {
  const r = spawnSync("pnpm", ["--filter", "@app/core", "test"], { env: { ...process.env, TZ: tz, EXPECT_TZ: tz }, encoding: "utf8" });
  const out = `${r.stdout}${r.stderr}`;
  const tests = /Tests\s+(.+)/.exec(out)?.[1]?.trim() ?? "no summary";
  results.push({ tz, ok: r.status === 0, tests });
  if (r.status !== 0) process.stdout.write(out);
}
for (const { tz, ok, tests } of results) console.log(`${ok ? "PASS" : "FAIL"}  TZ=${tz.padEnd(20)} ${tests}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
