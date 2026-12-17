import { randomBytes } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { trackCspViolations } from "./helpers";
import { L, onboard, readStore } from "./m2.helpers";
import { downloadPdf, expectOneA4Page, openReport, trackRequests } from "./m3.helpers";
import { ORIGIN } from "./m4.helpers";
import { e2eLicenseKey } from "./purchase.keys";
import { startLocalWorker } from "../../../workers/license-issuer/test-support/localWorker.ts";
import { signMockWebhook } from "../../../workers/license-issuer/src/adapters/mockAdapter.ts";

const DAY = 86_400_000; // test-side clock arithmetic only (app code uses civil-day math)
const profile = async (page: Page) => (await readStore<{ licenseStatus: string; licenseToken?: string }>(page, "profile"))[0]!;

test("@purchase-flow G5-6 signed mock webhook -> D1 row -> Ed25519 token -> mock delivery link -> offline activation -> fragment stripped -> day-15 PDF unlocks", async ({ page, context }, info) => {
  test.setTimeout(180_000);
  const key = e2eLicenseKey();
  const webhookSecret = randomBytes(24).toString("hex");
  const worker = await startLocalWorker({ environment: "staging", signingKeyB64: key.secretKeyB64, kid: key.kid, webhookSecret, appOrigin: ORIGIN });
  try {
    const csp = await trackCspViolations(page);
    const req = trackRequests(page, ORIGIN);
    // 1. A trial user on day 15: new PDF gated.
    const t0 = Date.now();
    await page.clock.install({ time: t0 });
    await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: true });
    await page.clock.setSystemTime(t0 + 15 * DAY);
    await page.reload();
    await expect.poll(async () => (await profile(page)).licenseStatus).toBe("trial_expired");
    await openReport(page, "en");
    await expect(page.getByRole("button", { name: L("en", "report.download") })).toHaveCount(0);
    await expect(page.getByRole("region", { name: L("en", "unlock.title") })).toBeVisible();

    // 2. The payment provider (mock) posts a signed webhook to the local Worker.
    const eventId = `evt_e2e_${randomBytes(6).toString("hex")}`;
    const buyerEmail = `buyer+${randomBytes(4).toString("hex")}@example.test`;
    const body = JSON.stringify({ id: eventId, type: "purchase.completed", data: { tier: "paid", email: buyerEmail } });
    const post = async () =>
      fetch(`${worker.url}webhook`, { method: "POST", body, headers: { "content-type": "application/json", "x-mock-signature": await signMockWebhook(body, webhookSecret, Math.floor(Date.now() / 1000)) } });
    const res = await post();
    expect(res.status).toBe(200);

    // 3. D1 holds exactly one zero-PII row.
    const rows = (await worker.db.prepare("SELECT * FROM processed_events").all()).results as Record<string, unknown>[];
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]!).sort()).toEqual(["created_at", "event_id_hash", "tier"]);
    expect(rows[0]!.tier).toBe("paid");
    expect(JSON.stringify(rows)).not.toContain(buyerEmail);
    expect(JSON.stringify(rows)).not.toContain(eventId);

    // 4. Mock delivery produced a fragment-only activation link on the app origin.
    const outbox = (await (await fetch(`${worker.url}__mock/outbox`)).json()) as { activationUrl: string; tier: string }[];
    expect(outbox).toHaveLength(1);
    const link = outbox[0]!.activationUrl;
    expect(link).toMatch(new RegExp(`^${ORIGIN.replace(/[.]/g, "\\.")}/#license=[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$`));
    const token = link.split("#license=")[1]!;
    expect(JSON.stringify(outbox)).not.toContain(buyerEmail);

    // The provider retries the same event: idempotent, nothing new minted or delivered.
    expect((await post()).status).toBe(200);
    expect((await worker.db.prepare("SELECT COUNT(*) AS n FROM processed_events").first()) as { n: number }).toEqual({ n: 1 });
    expect(((await (await fetch(`${worker.url}__mock/outbox`)).json()) as unknown[]).length).toBe(1);

    // 5. The buyer opens the emailed link with the device OFFLINE (served by the service worker).
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await context.setOffline(true);
    await page.goto("about:blank");
    await page.goto(link);
    await expect(page.getByRole("status").filter({ hasText: L("en", "license.activated") })).toBeVisible();
    expect(page.url()).toBe(`${ORIGIN}/`);
    expect(await page.evaluate(() => location.hash)).toBe("");
    await expect.poll(async () => (await profile(page)).licenseStatus).toBe("licensed_paid");
    expect((await profile(page)).licenseToken).toBe(token);

    // 6. Still day 15, still offline: the new PDF download is unlocked and is one A4 page.
    await openReport(page, "en");
    await expect(page.getByRole("region", { name: L("en", "unlock.title") })).toHaveCount(0);
    const { bytes } = await downloadPdf(page, "en", info, "purchase-flow");
    await expectOneA4Page(bytes);

    expect(await csp()).toEqual([]);
    expect(req.crossOrigin()).toEqual([]);
    expect(req.urls.filter((u) => u.includes("license="))).toEqual([]);
    await context.setOffline(false);
  } finally {
    await worker.dispose();
  }
});
