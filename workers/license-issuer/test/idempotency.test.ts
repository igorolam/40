import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verifyLicenseToken } from "@app/core";
import { APP, harness, purchaseBody, rows, signedRequest, type Harness } from "./harness.ts";
import type { AdapterRegistry } from "../src/adapters/types.ts";

let h: Harness;
beforeAll(async () => (h = await harness()));
afterAll(() => h.dispose());
const quiet = { logger: { event: () => {} } };

describe("G5-4 idempotency: duplicate event id -> D1 primary key hit -> same 200, no second mint/delivery", () => {
  it("idempotency: first delivery mints a verifying token and delivers a fragment-only activation link", async () => {
    const res = await h.worker(quiet).fetch(await signedRequest(purchaseBody({ id: "evt_1", tier: "open_door" })), h.env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true });
    const last = h.delivery.outbox.at(-1)!;
    expect(last.tier).toBe("open_door");
    expect(last.activationUrl.startsWith(`${APP}/#license=`)).toBe(true);
    const token = last.activationUrl.slice(`${APP}/#license=`.length);
    expect(verifyLicenseToken(token, { "test-k1": h.publicKeyB64 })).toMatchObject({ ok: true, payload: { v: 1, kid: "test-k1", tier: "open_door" } });
  });
  it("idempotency: the same event id again -> identical 200 body, exactly one D1 row, nothing re-minted or re-delivered", async () => {
    const before = h.delivery.outbox.length;
    const rowsBefore = (await rows(h.db)).length;
    const body = purchaseBody({ id: "evt_dup" });
    const a = await h.worker(quiet).fetch(await signedRequest(body), h.env);
    const b = await h.worker(quiet).fetch(await signedRequest(body), h.env);
    const c = await h.worker(quiet).fetch(await signedRequest(purchaseBody({ id: "evt_dup", tier: "open_door", email: "other@example.test" })), h.env);
    expect([a.status, b.status, c.status]).toEqual([200, 200, 200]);
    expect([await a.text(), await b.text(), await c.text()]).toEqual(Array(3).fill(JSON.stringify({ received: true })));
    expect(h.delivery.outbox.length).toBe(before + 1);
    const all = await rows(h.db);
    expect(all.length).toBe(rowsBefore + 1);
    expect(all.at(-1)).toMatchObject({ tier: "paid" }); // the first (paid) event won; the later duplicate changed nothing
  });
  it("idempotency: D1 really enforces UNIQUE(event_id_hash) (direct duplicate insert fails)", async () => {
    const hash = "a".repeat(64);
    await h.db.prepare("INSERT INTO processed_events (event_id_hash, tier, created_at) VALUES (?1, 'paid', '2026-12-17T00:00:00.000Z')").bind(hash).run();
    await expect(h.db.prepare("INSERT INTO processed_events (event_id_hash, tier, created_at) VALUES (?1, 'paid', '2026-12-17T00:00:00.000Z')").bind(hash).run()).rejects.toThrow(/UNIQUE|constraint/i);
  });
  it("idempotency: distinct event ids -> distinct rows and deliveries", async () => {
    const before = (await rows(h.db)).length;
    for (const id of ["evt_a", "evt_b", "evt_c"]) expect((await h.worker(quiet).fetch(await signedRequest(purchaseBody({ id })), h.env)).status).toBe(200);
    expect((await rows(h.db)).length).toBe(before + 3);
  });
  it("idempotency: a failed delivery releases the row (502) so the provider's retry delivers exactly once", async () => {
    let fail = true;
    const sent: string[] = [];
    const flaky: AdapterRegistry = {
      payment: h.registry.payment,
      delivery: { provider: "flaky", isMock: true, deliver: async (d) => (fail ? Promise.reject(new Error("smtp down")) : void sent.push(d.activationUrl)) },
    };
    const body = purchaseBody({ id: "evt_retry" });
    const first = await h.worker(quiet, flaky).fetch(await signedRequest(body), h.env);
    expect(first.status).toBe(502);
    const n = (await rows(h.db)).length;
    fail = false;
    const retry = await h.worker(quiet, flaky).fetch(await signedRequest(body), h.env);
    expect(retry.status).toBe(200);
    expect((await rows(h.db)).length).toBe(n + 1);
    const again = await h.worker(quiet, flaky).fetch(await signedRequest(body), h.env);
    expect(again.status).toBe(200);
    expect(sent).toHaveLength(1);
  });
  it("idempotency: non-purchase event types are acknowledged (200) without a row or a license", async () => {
    const before = (await rows(h.db)).length;
    const sent = h.delivery.outbox.length;
    const res = await h.worker(quiet).fetch(await signedRequest(purchaseBody({ id: "evt_refund", type: "refund.created" })), h.env);
    expect(res.status).toBe(200);
    expect((await rows(h.db)).length).toBe(before);
    expect(h.delivery.outbox.length).toBe(sent);
  });
  it.each([
    ["missing email", JSON.stringify({ id: "evt_x", type: "purchase.completed", data: { tier: "paid" } })],
    ["bad tier", JSON.stringify({ id: "evt_x", type: "purchase.completed", data: { tier: "gold", email: "a@b.test" } })],
    ["bad email", JSON.stringify({ id: "evt_x", type: "purchase.completed", data: { tier: "paid", email: "nope" } })],
    ["extra field", JSON.stringify({ id: "evt_x", type: "purchase.completed", data: { tier: "paid", email: "a@b.test" }, x: 1 })],
  ])("idempotency: signed but invalid purchase payload (%s) -> 400, nothing stored", async (_n, body) => {
    const before = (await rows(h.db)).length;
    expect((await h.worker(quiet).fetch(await signedRequest(body), h.env)).status).toBe(400);
    expect((await rows(h.db)).length).toBe(before);
  });
});
