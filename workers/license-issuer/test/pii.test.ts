import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { APP, harness, purchaseBody, rows, signedRequest, type Harness } from "./harness.ts";
import { createConsoleLogger } from "../src/log.ts";
import type { AdapterRegistry } from "../src/adapters/types.ts";

let h: Harness;
beforeAll(async () => (h = await harness()));
afterAll(() => h.dispose());

const EMAIL = "pii.canary-7Q2@buyer-domain.test";

describe("G5-7 pii: neither buyerEmail nor the token (or any token part) ever reaches logs or D1", () => {
  it("pii: log spy across success, duplicate, bad signature, invalid payload, failed delivery and prod refusal", async () => {
    const lines: string[] = [];
    const spies = (["log", "info", "warn", "error", "debug", "trace"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void lines.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "))),
    );
    const w = h.worker({ logger: createConsoleLogger() });
    const body = purchaseBody({ id: "evt_pii_1", email: EMAIL, tier: "paid" });
    expect((await w.fetch(await signedRequest(body), h.env)).status).toBe(200);
    expect((await w.fetch(await signedRequest(body), h.env)).status).toBe(200); // duplicate
    expect((await w.fetch(await signedRequest(purchaseBody({ id: "evt_pii_2", email: EMAIL }), { secret: "wrong" }), h.env)).status).toBe(401);
    expect((await w.fetch(await signedRequest(JSON.stringify({ id: "evt_pii_3", type: "purchase.completed", data: { tier: "x", email: EMAIL } })), h.env)).status).toBe(400);
    const failing: AdapterRegistry = { payment: h.registry.payment, delivery: { provider: "f", isMock: true, deliver: async (d) => Promise.reject(new Error(`could not send to ${d.buyerEmail} ${d.token}`)) } };
    expect((await h.worker({ logger: createConsoleLogger() }, failing).fetch(await signedRequest(purchaseBody({ id: "evt_pii_4", email: EMAIL })), h.env)).status).toBe(502);
    expect((await w.fetch(await signedRequest(purchaseBody({ id: "evt_pii_5", email: EMAIL })), { ...h.env, ENVIRONMENT: "production" })).status).toBe(503);
    spies.forEach((s) => s.mockRestore());

    const delivered = h.delivery.outbox.find((o) => o.activationUrl.startsWith(`${APP}/#license=`))!;
    const token = delivered.activationUrl.split("#license=")[1]!;
    const [payloadPart, sigPart] = token.split(".") as [string, string];
    const log = lines.join("\n");
    expect(lines.length).toBeGreaterThanOrEqual(6); // every request produced an outcome line
    for (const needle of [EMAIL, EMAIL.split("@")[0]!, "buyer-domain.test", token, payloadPart, sigPart, "#license=", "evt_pii_1"]) expect(log).not.toContain(needle);
    for (const l of lines) {
      const o = JSON.parse(l) as Record<string, unknown>;
      expect(Object.keys(o).every((k) => ["evt", "outcome", "status", "provider", "tier", "id"].includes(k)), l).toBe(true);
      if (o.id !== undefined) expect(o.id).toMatch(/^[0-9a-f]{8}$/);
    }
  });
  it("pii: D1 has exactly (event_id_hash, tier, created_at) and no stored value contains the email or raw event id", async () => {
    const cols = (await h.db.prepare("PRAGMA table_info(processed_events)").all()).results.map((c) => (c as { name: string }).name);
    expect(cols).toEqual(["event_id_hash", "tier", "created_at"]);
    const all = JSON.stringify(await rows(h.db));
    expect(all).not.toContain(EMAIL);
    expect(all).not.toContain("evt_pii_1");
    for (const r of await rows(h.db)) expect(r.event_id_hash).toMatch(/^[0-9a-f]{64}$/);
  });
  it("pii: the mock outbox keeps activation links only (no email field)", () => {
    for (const o of h.delivery.outbox) expect(Object.keys(o).sort()).toEqual(["activationUrl", "tier"]);
    expect(JSON.stringify(h.delivery.outbox)).not.toContain(EMAIL);
  });
});
