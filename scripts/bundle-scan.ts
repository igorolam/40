/**
 * G5-8 static bundle scan: no tracker / pixel / analytics SDK, no external script or CDN font, and no dev/e2e license
 * key in a production-flavour build. Usage: node --experimental-strip-types scripts/bundle-scan.ts <dist> [<dist>...]
 * Text assets only (js, mjs, css, html, json, webmanifest, txt, svg, map); binaries are skipped.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEV_PUBLIC_KEYS } from "../packages/core/src/devLicenseKeys.ts";

export interface Signature {
  readonly name: string;
  readonly patterns: readonly RegExp[];
}

const host = (h: string) => new RegExp(h.replace(/[.]/g, "\\.").replace(/\*/g, "[\\w-]+"), "i");
/** SDK call shapes are word-bounded so `debug(` / `hold` never match. */
const call = (fn: string) => new RegExp(`(?<![\\w$.])${fn.replace(/[.$]/g, "\\$&")}\\s*\\(`);
/**
 * Short global SDK functions (`ga`, `hj`, `ym`, `fbq`, `gtag`, `twq`) collide with minifier identifiers (`function ga(e,t)`),
 * so they only match with the SDK's documented string command as first argument, e.g. `ga('create'`, `fbq("track"`.
 */
const command = (fn: string, cmds: readonly string[]) => new RegExp(`(?<![\\w$.])${fn}\\s*\\(\\s*['"\`](?:${cmds.join("|")})['"\`]`);
const ymCall = /(?<![\w$.])ym\s*\(\s*\d+\s*,\s*['"`](?:init|hit|reachGoal|params|userParams)['"`]/;

export const TRACKER_SIGNATURES: readonly Signature[] = [
  { name: "Google Analytics", patterns: [host("google-analytics.com"), host("analytics.google.com"), command("ga", ["create", "send", "set", "require"]), /\bGoogleAnalyticsObject\b/, /\bgtag\/js\b/] },
  { name: "Google Tag Manager", patterns: [host("googletagmanager.com"), command("gtag", ["js", "config", "event", "set", "consent"]), /\bdataLayer\.push\s*\(/] },
  { name: "Google Ads / DoubleClick", patterns: [host("doubleclick.net"), host("googleadservices.com"), host("googlesyndication.com")] },
  { name: "Meta Pixel", patterns: [host("connect.facebook.net"), host("facebook.com/tr"), command("fbq", ["init", "track", "trackCustom", "consent"])] },
  { name: "TikTok", patterns: [host("analytics.tiktok.com"), call("ttq.track"), call("ttq.load")] },
  { name: "LinkedIn Insight", patterns: [host("snap.licdn.com"), host("px.ads.linkedin.com"), /_linkedin_partner_id/] },
  { name: "Pinterest Tag", patterns: [host("ct.pinterest.com"), host("s.pinimg.com/ct"), call("pintrk")] },
  { name: "X/Twitter Pixel", patterns: [host("static.ads-twitter.com"), host("analytics.twitter.com"), command("twq", ["init", "config", "track", "event"])] },
  { name: "Snap Pixel", patterns: [host("sc-static.net"), call("snaptr")] },
  { name: "Hotjar", patterns: [host("static.hotjar.com"), host("*.hotjar.io"), command("hj", ["identify", "event", "trigger", "stateChange"]), /\b_hjSettings\b/] },
  { name: "Microsoft Clarity", patterns: [host("clarity.ms")] },
  { name: "Segment", patterns: [host("cdn.segment.com"), host("api.segment.io")] },
  { name: "Mixpanel", patterns: [host("mixpanel.com"), call("mixpanel.init"), call("mixpanel.track")] },
  { name: "Amplitude", patterns: [host("amplitude.com"), call("amplitude.init"), call("amplitude.getInstance")] },
  { name: "PostHog", patterns: [host("posthog.com"), call("posthog.init"), call("posthog.capture")] },
  { name: "Heap", patterns: [host("heapanalytics.com"), call("heap.load")] },
  { name: "FullStory", patterns: [host("fullstory.com"), /_fs_org/] },
  { name: "LogRocket", patterns: [host("logrocket.com"), host("lr-ingest.io"), call("LogRocket.init")] },
  { name: "Sentry", patterns: [host("sentry.io"), host("sentry-cdn.com"), call("Sentry.init")] },
  { name: "Datadog RUM", patterns: [host("datadoghq.com"), host("browser-intake-datadoghq.com"), /\bDD_RUM\b/] },
  { name: "New Relic", patterns: [host("nr-data.net"), /\bNREUM\b/] },
  { name: "Bugsnag", patterns: [host("bugsnag.com"), call("Bugsnag.start")] },
  { name: "Plausible", patterns: [host("plausible.io")] },
  { name: "Matomo", patterns: [host("matomo.cloud"), /\b_paq\.push\s*\(/, /matomo\.js/] },
  { name: "Fathom", patterns: [host("usefathom.com")] },
  { name: "Umami", patterns: [host("umami.is"), /data-website-id/] },
  { name: "Intercom", patterns: [host("widget.intercom.io"), host("intercomcdn.com")] },
  { name: "Yandex Metrica", patterns: [host("mc.yandex.ru"), ymCall] },
  { name: "Google Fonts CDN", patterns: [host("fonts.googleapis.com"), host("fonts.gstatic.com")] },
  { name: "external script tag", patterns: [/<script[^>]+src=["']?(?:https?:)?\/\//i] },
  { name: "dev license public key", patterns: Object.values(DEV_PUBLIC_KEYS).map((k) => new RegExp(k.replace(/[+/=]/g, "\\$&"))) },
  { name: "staging e2e license kid", patterns: [/["']e2e-[a-z0-9-]+["']\s*:/] },
];

export interface Finding {
  readonly file: string;
  readonly signature: string;
  readonly match: string;
}

const TEXT = /\.(m?js|css|html|json|webmanifest|txt|svg|map)$/i;

export function scanBundle(dir: string, signatures: readonly Signature[] = TRACKER_SIGNATURES): Finding[] {
  const findings: Finding[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (TEXT.test(e.name)) {
        const text = fs.readFileSync(p, "utf8");
        for (const s of signatures) {
          for (const re of s.patterns) {
            const m = re.exec(text);
            if (m) {
              findings.push({ file: path.relative(dir, p), signature: s.name, match: m[0].slice(0, 80) });
              break;
            }
          }
        }
      }
    }
  };
  walk(dir);
  return findings;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const dirs = process.argv.slice(2);
  if (dirs.length === 0) {
    console.error("usage: bundle-scan.ts <dist> [<dist>...]");
    process.exit(2);
  }
  let total = 0;
  for (const d of dirs) {
    if (!fs.existsSync(d)) {
      console.error(`[bundle-scan] missing ${d}`);
      process.exit(2);
    }
    const files = (function count(x: string): number {
      return fs.readdirSync(x, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? count(path.join(x, e.name)) : TEXT.test(e.name) ? 1 : 0), 0);
    })(d);
    const f = scanBundle(d);
    total += f.length;
    console.log(`[bundle-scan] ${d}: ${files} text assets, ${TRACKER_SIGNATURES.length} signatures, ${f.length} findings`);
    for (const x of f) console.log(`  ${x.signature}: ${x.file} :: ${x.match}`);
  }
  process.exit(total === 0 ? 0 : 1);
}
