// G5-1: Lighthouse mobile, median of 3 runs per page, against the production-headers static server.
// Profile: Lighthouse default mobile emulation (Moto G Power-class viewport) + SIMULATED throttling
// (150 ms RTT, 1.6 Mbps down, 4x CPU slowdown). Chromium headless on the local machine (documented in DECISIONS).
// Fails (exit 1) unless every category median >= 95 and LCP <= 2.0 s, TBT <= 150 ms, CLS <= 0.05.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import lighthouse from "lighthouse";
import * as chromeLauncher from "chrome-launcher";
import { createServer } from "./serve.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.LH_PORT ?? 4175);
const RUNS = Number(process.env.LH_RUNS ?? 3);
const PAGES = (process.env.LH_PAGES ?? "/,/en/").split(",");
const CATS = ["performance", "accessibility", "best-practices", "seo"];
const LIMITS = { score: 95, lcpMs: 2000, tbtMs: 150, cls: 0.05 };
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

const server = createServer().listen(PORT, "127.0.0.1");
const chrome = await chromeLauncher.launch({ chromePath: process.env.CHROME_PATH || "/opt/pw-browsers/chromium", chromeFlags: ["--headless=new", "--no-sandbox"] });
const summary = { lighthouseVersion: null, chromium: null, throttling: null, runs: RUNS, pages: {} };
let ok = true;
try {
  for (const p of PAGES) {
    const runs = [];
    const invalid = [];
    // A run whose trace failed (lhr.runtimeError, e.g. NO_NAVSTART on a cold headless Chrome) has no metrics: it is a
    // tool failure, not a page score. It is recorded in `invalid` and repeated (max RUNS extra attempts).
    for (let attempt = 0; runs.length < RUNS && attempt < RUNS * 2; attempt++) {
      const r = await lighthouse(`http://127.0.0.1:${PORT}${p}`, { port: chrome.port, output: "json", logLevel: "error", onlyCategories: CATS });
      const lhr = r.lhr;
      summary.lighthouseVersion = lhr.lighthouseVersion;
      summary.chromium = lhr.environment.hostUserAgent;
      summary.throttling = { method: lhr.configSettings.throttlingMethod, formFactor: lhr.configSettings.formFactor, ...lhr.configSettings.throttling };
      if (lhr.runtimeError) {
        invalid.push({ attempt, runtimeError: lhr.runtimeError.code });
        continue;
      }
      runs.push({
        scores: Object.fromEntries(CATS.map((c) => [c, Math.round(lhr.categories[c].score * 100)])),
        lcpMs: lhr.audits["largest-contentful-paint"].numericValue,
        tbtMs: lhr.audits["total-blocking-time"].numericValue,
        cls: lhr.audits["cumulative-layout-shift"].numericValue,
        fcpMs: lhr.audits["first-contentful-paint"].numericValue,
        runtimeError: lhr.runtimeError?.code ?? null,
        metricErrors: ["largest-contentful-paint", "first-contentful-paint", "total-blocking-time"].map((id) => lhr.audits[id].errorMessage).filter(Boolean),
        failed: Object.values(lhr.audits).filter((a) => a.score !== null && a.score < 1 && a.scoreDisplayMode === "binary").map((a) => a.id),
      });
    }
    if (runs.length < RUNS) throw new Error(`only ${runs.length}/${RUNS} valid Lighthouse runs for ${p}: ${JSON.stringify(invalid)}`);
    const med = {
      scores: Object.fromEntries(CATS.map((c) => [c, median(runs.map((r) => r.scores[c]))])),
      lcpMs: Math.round(median(runs.map((r) => r.lcpMs))),
      tbtMs: Math.round(median(runs.map((r) => r.tbtMs))),
      cls: Number(median(runs.map((r) => r.cls)).toFixed(4)),
      fcpMs: Math.round(median(runs.map((r) => r.fcpMs))),
    };
    const pass = CATS.every((c) => med.scores[c] >= LIMITS.score) && med.lcpMs <= LIMITS.lcpMs && med.tbtMs <= LIMITS.tbtMs && med.cls <= LIMITS.cls;
    ok &&= pass;
    summary.pages[p] = { median: med, pass, runs, invalid };
    console.log(`${pass ? "PASS" : "FAIL"} ${p} median`, JSON.stringify(med), invalid.length ? `(discarded tool-failure runs: ${JSON.stringify(invalid)})` : "");
  }
} finally {
  await chrome.kill();
  server.close();
}
const out = path.join(here, "../lighthouse-results");
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(summary, null, 2));
console.log(`profile: ${JSON.stringify(summary.throttling)} | lighthouse ${summary.lighthouseVersion} | ${summary.chromium}`);
process.exit(ok ? 0 : 1);
