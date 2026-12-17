import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEV_PUBLIC_KEYS } from "../packages/core/src/devLicenseKeys.ts";
import { scanBundle, TRACKER_SIGNATURES } from "./bundle-scan.ts";

function dist(files: Record<string, string | Uint8Array>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scan-"));
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), body);
  }
  return dir;
}

describe("G5-8 bundle scan (trackers, pixels, analytics SDKs, dev keys)", () => {
  it("bundle-scan: a clean dist has no findings", () => {
    const d = dist({ "index.html": '<script type="module" src="/assets/index-abc.js"></script>', "assets/index-abc.js": "const hold = 1; export { hold };" });
    expect(scanBundle(d)).toEqual([]);
  });
  it("bundle-scan: covers the common tracker / pixel / analytics vendors", () => {
    const names = TRACKER_SIGNATURES.map((s) => s.name).join(" ");
    for (const v of ["Google Analytics", "Google Tag Manager", "Meta Pixel", "TikTok", "Hotjar", "Segment", "Mixpanel", "Amplitude", "PostHog", "Sentry", "Microsoft Clarity", "Plausible", "LinkedIn", "Matomo", "FullStory", "LogRocket"]) {
      expect(names).toContain(v);
    }
  });
  it.each([
    ["googletagmanager.com/gtag/js?id=G-X", "Google Tag Manager"],
    ["https://www.google-analytics.com/g/collect", "Google Analytics"],
    ["fbq('init', '123')", "Meta Pixel"],
    ["https://connect.facebook.net/en_US/fbevents.js", "Meta Pixel"],
    ["analytics.tiktok.com/i18n/pixel", "TikTok"],
    ["static.hotjar.com", "Hotjar"],
    ["cdn.segment.com/analytics.js", "Segment"],
    ["mixpanel.init('x')", "Mixpanel"],
    ["posthog.init('x')", "PostHog"],
    ["o123.ingest.sentry.io", "Sentry"],
    ["www.clarity.ms/tag", "Microsoft Clarity"],
  ])("bundle-scan: flags %s", (snippet, vendor) => {
    const d = dist({ "assets/a.js": `var x = ${JSON.stringify(snippet)};` });
    const f = scanBundle(d);
    expect(f.map((x) => x.signature)).toContain(vendor);
    expect(f[0]!.file).toBe(path.join("assets", "a.js"));
  });
  it("bundle-scan: flags the dev-k1 public key and any e2e- staging kid", () => {
    expect(scanBundle(dist({ "assets/k.js": `const k=${JSON.stringify(DEV_PUBLIC_KEYS["dev-k1"])}` })).map((f) => f.signature)).toContain("dev license public key");
    expect(scanBundle(dist({ "assets/k.js": 'const k={"e2e-ephemeral":"AAAA"}' })).map((f) => f.signature)).toContain("staging e2e license kid");
  });
  it("bundle-scan: flags external script tags / CDN fonts in HTML and CSS", () => {
    const f = scanBundle(dist({ "index.html": '<script src="https://cdn.example.com/x.js"></script>', "assets/a.css": "@import url(https://fonts.googleapis.com/css2?family=Heebo);" }));
    expect(f.map((x) => x.signature).sort()).toEqual(["Google Fonts CDN", "external script tag"]);
  });
  it("bundle-scan: binary assets are skipped, nested folders are walked", () => {
    const d = dist({ "icons/a.png": new Uint8Array([0x67, 0x74, 0x61, 0x67, 0x28]), "assets/deep/x/y.js": "fbq('track')" });
    expect(scanBundle(d).map((f) => f.file)).toEqual([path.join("assets", "deep", "x", "y.js")]);
  });
  it("bundle-scan: matching is word-bounded for short SDK calls (no false positive on 'debug(' or 'hold')", () => {
    expect(scanBundle(dist({ "assets/a.js": "debug('x'); const shj = 1; const hold = 2;" }))).toEqual([]);
  });
});

describe("bundle-scan: short SDK globals vs minified identifiers", () => {
  it("bundle-scan: minifier names like ga(e,t) / hj(a) / ym(b) / fbq(c) are NOT findings", () => {
    expect(scanBundle(dist({ "assets/m.js": "function ga(e,t){return e}ga(e,l);hj(a);ym(b);fbq(c);gtag(d);twq(x);" }))).toEqual([]);
  });
  it.each([
    ["ga('create', 'UA-1', 'auto')", "Google Analytics"],
    ["window.GoogleAnalyticsObject='ga'", "Google Analytics"],
    ['gtag("config", "G-1")', "Google Tag Manager"],
    ["hj('identify', 1)", "Hotjar"],
    ["ym(12345, 'init', {})", "Yandex Metrica"],
    ["twq('config','x')", "X/Twitter Pixel"],
  ])("bundle-scan: still flags the real SDK call %s", (snippet, vendor) => {
    expect(scanBundle(dist({ "assets/a.js": snippet })).map((f) => f.signature)).toContain(vendor);
  });
});
