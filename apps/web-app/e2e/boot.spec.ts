import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { trackCspViolations } from "./helpers";

const BASE_ORIGIN = "http://127.0.0.1:4173";

test.describe("@network 0 cross-origin requests on boot", () => {
  test("every request stays on the app origin", async ({ page }) => {
    const seen: string[] = [];
    page.on("request", (r) => seen.push(r.url()));
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForLoadState("networkidle");
    await page.reload();
    await page.waitForLoadState("networkidle");
    expect(seen.length).toBeGreaterThan(3);
    const foreign = seen.filter((u) => !u.startsWith(BASE_ORIGIN + "/") && !u.startsWith("data:") && !u.startsWith("blob:"));
    expect(foreign).toEqual([]);
    // fonts must be same-origin WOFF2 (no data: inlining, no CDN)
    expect(seen.some((u) => u.endsWith(".woff2"))).toBe(true);
  });
});

test.describe("@layout 390x844 without horizontal overflow", () => {
  for (const [lng, label, dir] of [["he", "עברית", "rtl"], ["en", "English", "ltr"]] as const) {
    test(`${lng} (${dir})`, async ({ page }) => {
      await page.goto("/");
      await page.getByRole("button", { name: label }).click();
      await expect(page.locator("html")).toHaveAttribute("dir", dir);
      await expect(page.locator("html")).toHaveAttribute("lang", lng);
      const m = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        cw: document.documentElement.clientWidth,
        bw: document.body.scrollWidth,
        inner: window.innerWidth,
        h1Font: getComputedStyle(document.querySelector("h1")!).fontFamily,
      }));
      expect(m.inner).toBe(390);
      expect(m.sw).toBeLessThanOrEqual(m.cw);
      expect(m.bw).toBeLessThanOrEqual(m.cw);
      expect(m.h1Font).toContain("Heebo");
      // 48px touch targets (calm UX rule 8)
      for (const b of await page.getByRole("button").all()) {
        const box = await b.boundingBox();
        expect(box!.height).toBeGreaterThanOrEqual(48);
        expect(box!.width).toBeGreaterThanOrEqual(48);
      }
    });
  }
  test("logical layout actually mirrors: brand sits at inline-start", async ({ page }) => {
    await page.goto("/");
    const brandX = async () => (await page.locator("header p").boundingBox())!.x;
    const heX = await brandX();
    await page.getByRole("button", { name: "English" }).click();
    const enX = await brandX();
    expect(heX).toBeGreaterThan(195); // RTL: right half
    expect(enX).toBeLessThan(195); // LTR: left half
  });
});

test.describe("@pwa installable and offline", () => {
  test("manifest valid, SW active, offline reload renders shell", async ({ page, context, request }) => {
    await page.goto("/");
    const href = await page.evaluate(() => document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.getAttribute("href"));
    expect(href).toBe("/manifest.webmanifest");
    const manifest = await (await request.get("/manifest.webmanifest")).json();
    for (const k of ["id", "scope", "start_url", "name", "short_name", "display", "icons", "background_color", "theme_color"]) {
      expect(manifest[k], k).toBeTruthy();
    }
    expect(manifest.display).toBe("standalone");
    const sizes = manifest.icons.map((i: { sizes: string; purpose?: string }) => `${i.sizes}:${i.purpose}`);
    expect(sizes).toEqual(expect.arrayContaining(["192x192:any", "512x512:any", "512x512:maskable"]));
    for (const i of manifest.icons) expect((await request.get(i.src)).status()).toBe(200);

    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect
      .poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state))
      .toBe("activated");
    await page.reload(); // controlled by SW from here on
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "English" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("A clear picture for your doctor");
    await context.setOffline(false);
  });
});

test.describe("@csp delivered by HTTP header, no violations", () => {
  test("CSP header on document and sw.js; strict policy; zero violations on boot", async ({ page, request }) => {
    const violations = await trackCspViolations(page);
    const consoleCsp: string[] = [];
    page.on("console", (m) => { if (/content security policy/i.test(m.text())) consoleCsp.push(m.text()); });
    const resp = await page.goto("/");
    const csp = resp!.headers()["content-security-policy"]!;
    expect(csp).toBeTruthy();
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    // spike outcomes (FD / ADR-001 note): neither is needed on boot, so neither ships.
    expect(csp).not.toMatch(/style-src[^;]*'unsafe-inline'/);
    expect(csp).not.toMatch(/connect-src[^;]*blob:/);
    expect(csp).not.toContain("'unsafe-eval'");
    const sw = await request.get("/sw.js");
    expect(sw.headers()["content-security-policy"]).toBe(csp);
    for (const h of ["referrer-policy", "x-content-type-options", "permissions-policy"]) expect(sw.headers()[h], h).toBeTruthy();
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "English" }).click();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForLoadState("networkidle");
    expect(await violations()).toEqual([]);
    expect(consoleCsp).toEqual([]);
    // no <meta http-equiv=CSP> shortcut, no inline scripts/styles/handlers in served HTML
    const html = await (await request.get("/")).text();
    expect(html).not.toMatch(/http-equiv=["']content-security-policy/i);
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
    expect(html).not.toMatch(/<style[\s>]/i);
    expect(html).not.toMatch(/\son\w+=/i);
  });

  test("spike: policy is really enforced (positive controls) and blob: is not needed for downloads", async ({ page }) => {
    const violations = await trackCspViolations(page);
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const r = await page.evaluate(async () => {
      const out: Record<string, string> = {};
      // 1. inline <style> must be blocked without 'unsafe-inline'
      const s = document.createElement("style"); s.textContent = "body{outline:5px solid red}"; document.head.append(s);
      out.inlineStyleApplied = String(getComputedStyle(document.body).outlineStyle === "solid");
      // 2. inline style attribute must be blocked
      const d = document.createElement("div"); d.setAttribute("style", "width:123px"); document.body.append(d); 
      out.styleAttrApplied = String(d.getBoundingClientRect().width === 123);
      // 3. fetch(blob:) is governed by connect-src
      const url = URL.createObjectURL(new Blob(["x"], { type: "text/plain" }));
      try { await fetch(url); out.fetchBlob = "allowed"; } catch { out.fetchBlob = "blocked"; }
      // 4. anchor download of a blob URL is not governed by connect-src
      const a = document.createElement("a"); a.href = url; a.download = "x.txt"; document.body.append(a);
      out.anchorDownload = "constructed";
      // 5. cross-origin fetch blocked
      try { await fetch("https://example.invalid/x"); out.crossOrigin = "allowed"; } catch { out.crossOrigin = "blocked"; }
      return out;
    });
    expect(r.inlineStyleApplied).toBe("false");
    expect(r.styleAttrApplied).toBe("false");
    expect(r.fetchBlob).toBe("blocked"); // => M3 must not fetch() blob URLs, or must add blob: to connect-src with an ADR note
    expect(r.crossOrigin).toBe("blocked");
    const v = await violations();
    expect(v.some((x) => x.startsWith("style-src"))).toBe(true);
    expect(v.some((x) => x.startsWith("connect-src"))).toBe(true);
    // a real anchor-download of a blob URL raises no connect-src violation
    const before = (await violations()).length;
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.evaluate(() => { const a = document.querySelector<HTMLAnchorElement>("a[download]")!; a.click(); }),
    ]);
    expect(download.suggestedFilename()).toBe("x.txt");
    expect((await violations()).length).toBe(before);
  });
});

test.describe("@headers revalidation", () => {
  test("index.html and sw.js are no-cache; hashed assets are immutable", async ({ request, page }) => {
    for (const p of ["/", "/index.html", "/sw.js", "/registerSW.js", "/manifest.webmanifest"]) {
      const r = await request.get(p);
      expect(r.status(), p).toBe(200);
      expect(r.headers()["cache-control"], p).toBe("no-cache");
    }
    const res: string[] = [];
    page.on("response", (r) => { if (r.url().includes("/assets/")) res.push(r.headers()["cache-control"] ?? ""); });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    expect(res.length).toBeGreaterThan(0);
    for (const c of res) expect(c).toContain("immutable");
  });
});

test.describe("@a11y axe-core boot screen", () => {
  for (const scheme of ["light", "dark"] as const) {
    for (const [lng, label] of [["he", "עברית"], ["en", "English"]] as const) {
      test(`${scheme} / ${lng}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto("/");
        await page.getByRole("button", { name: label }).click();
        await page.evaluate(() => document.fonts.ready);
        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
        const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
        expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
        // sanity: the clay (disclaimer) text was actually evaluated for contrast
        const evaluated = results.passes.find((p) => p.id === "color-contrast")?.nodes.length ?? 0;
        expect(evaluated).toBeGreaterThanOrEqual(3);
      });
    }
  }
});
