// THROWAWAY spike harness (G3-1). Serves dist/ with the EXACT production apps/web-app/public/_headers
// through the app's own scripts/serve-dist.mjs, then drives both candidates in Chromium.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const dist = path.join(here, "dist");
const out = path.join(here, "out");
fs.mkdirSync(out, { recursive: true });
const headersFile = process.env.HEADERS_FILE ?? path.join(repo, "apps/web-app/public/_headers");
fs.copyFileSync(headersFile, path.join(dist, "_headers"));
process.env.DIST_DIR = dist;
const { createServer } = await import(path.join(repo, "apps/web-app/scripts/serve-dist.mjs"));
const server = createServer();
await new Promise((r) => server.listen(4181, "127.0.0.1", r));
const ORIGIN = "http://127.0.0.1:4181";

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require(path.join(repo, "apps/web-app/node_modules/@playwright/test"))); }
const browser = await chromium.launch();
const tag = process.env.TAG ?? "prod-csp";
const results = [];

async function session(fn) {
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const log = { csp: [], consoleCsp: [], foreign: [], pageErrors: [], downloads: [] };
  await page.addInitScript(() => {
    window.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) =>
      window.__csp.push({ directive: e.violatedDirective, blocked: e.blockedURI, sample: e.sample }));
  });
  page.on("console", (m) => { if (/Content Security Policy|CSP|wasm/i.test(m.text())) log.consoleCsp.push(m.text().slice(0, 300)); });
  page.on("pageerror", (e) => log.pageErrors.push(String(e).slice(0, 300)));
  page.on("request", (r) => { const u = r.url(); if (!u.startsWith(ORIGIN) && !u.startsWith("blob:") && !u.startsWith("data:")) log.foreign.push(u); });
  page.on("download", (d) => log.downloads.push(d.suggestedFilename()));
  const resp = await page.goto(ORIGIN + "/");
  log.cspHeader = resp.headers()["content-security-policy"];
  await page.waitForFunction(() => document.getElementById("status")?.textContent === "ready");
  try { await fn(page, log); } finally {
    await page.waitForTimeout(300);
    log.csp = await page.evaluate(() => window.__csp);
    await ctx.close();
  }
  return log;
}

function inspectPdf(file, prefix) {
  const info = execFileSync("pdfinfo", [file]).toString();
  const pages = Number(/Pages:\s+(\d+)/.exec(info)?.[1]);
  const size = /Page size:\s+([^\n]+)/.exec(info)?.[1]?.trim();
  execFileSync("pdftoppm", ["-r", "110", "-png", file, prefix]);
  let text = "";
  try { text = execFileSync("pdftotext", ["-layout", file, "-"]).toString(); } catch { /* optional */ }
  return { pages, size, text };
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

async function viaClick(page, btn, req) {
  await page.evaluate((q) => { window.__req = q; window.__result = undefined; }, req);
  await page.click(btn);
  await page.waitForFunction(() => window.__result, null, { timeout: 60000 });
  const r = await page.evaluate(() => window.__result);
  if (r.error) throw new Error(r.error);
  return r;
}
const controls = await session(async (page, log) => { log.controls = await viaClick(page, "#b", {}); });
results.push({ name: "csp-positive-controls", ...controls });

const runs = [
  { c: "A", lang: "he" }, { c: "A", lang: "en" },
  { c: "B", lang: "he" }, { c: "B", lang: "en" },
  { c: "A", lang: "he", opts: { pinLtr: false }, name: "A-he-NEGATIVE-no-ltr-pin" },
  { c: "A", lang: "he", cpu: 4, name: "A-he-cpu4x" },
  { c: "B", lang: "he", cpu: 4, name: "B-he-cpu4x" },
  ...(process.env.COLD_SAMPLES ? Array.from({ length: Number(process.env.COLD_SAMPLES) }, (_, i) => ({ c: "A", lang: "he", cpu: 4, name: `A-he-cpu4x-cold-${i}` })) : []),
];
for (const r of runs) {
  const name = r.name ?? `${r.c}-${r.lang}`;
  const log = await session(async (page, log) => {
    if (r.cpu) { const cdp = await page.context().newCDPSession(page); await cdp.send("Emulation.setCPUThrottlingRate", { rate: r.cpu }); }
    try {
      const req = { c: r.c, lang: r.lang, opts: r.opts ?? {} };
      const cold = await viaClick(page, "#a", req);
      log.coldMs = Math.round(cold.ms);
      log.overflow = cold.overflow;
      const warm = [];
      for (let i = 0; i < 5; i++) warm.push((await viaClick(page, "#a", req)).ms);
      log.warmMedianMs = Math.round(median(warm));
      const file = path.join(out, `${tag}-${name}.pdf`);
      fs.writeFileSync(file, Buffer.from(cold.b64, "base64"));
      log.bytes = fs.statSync(file).size;
      Object.assign(log, inspectPdf(file, path.join(out, `${tag}-${name}`)));
    } catch (e) { log.error = String(e).slice(0, 400); }
  });
  results.push({ name, ...log, text: undefined, textHead: log.text?.split("\n").slice(0, 6).join("\n") });
}
fs.writeFileSync(path.join(out, `${tag}-results.json`), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
await browser.close();
server.close();
