import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { harness, purchaseBody, rows, SECRET, signedRequest, type Harness } from "./harness.ts";
import { signMockWebhook } from "../src/adapters/mockAdapter.ts";

let h: Harness;
beforeAll(async () => (h = await harness()));
afterAll(() => h.dispose());

const T0 = Date.UTC(2026, 11, 17, 12, 0, 0);
const at = (ms: number) => ({ now: () => ms, logger: { event: () => {} } });

describe("G5-3 webhook signature: HMAC-SHA256 over the RAW body, constant-time verify, 5-min / 60-s window", () => {
  it("hmac: valid signature + fresh timestamp -> 200", async () => {
    const res = await h.worker(at(T0)).fetch(await signedRequest(purchaseBody({ id: "evt_ok" }), { atMs: T0 }), h.env);
    expect(res.status).toBe(200);
  });
  it("hmac: wrong secret -> 401, nothing stored, nothing delivered", async () => {
    const before = (await rows(h.db)).length;
    const sent = h.delivery.outbox.length;
    const res = await h.worker(at(T0)).fetch(await signedRequest(purchaseBody({ id: "evt_badsig" }), { atMs: T0, secret: "another-secret" }), h.env);
    expect(res.status).toBe(401);
    expect((await rows(h.db)).length).toBe(before);
    expect(h.delivery.outbox.length).toBe(sent);
  });
  it("hmac: body tampered after signing -> 401", async () => {
    const body = purchaseBody({ id: "evt_tamper", tier: "paid" });
    const sig = await signMockWebhook(body, SECRET, Math.floor(T0 / 1000));
    const res = await h.worker(at(T0)).fetch(await signedRequest(body.replace('"paid"', '"open_door"'), { header: sig }), h.env);
    expect(res.status).toBe(401);
  });
  it.each([
    ["missing header", null],
    ["empty header", ""],
    ["no v1", "t=1765972800"],
    ["non-hex v1", "t=1765972800,v1=zz"],
    ["short v1", "t=1765972800,v1=abcd"],
    ["non-integer t", "t=12.5,v1=" + "a".repeat(64)],
  ])("hmac: %s -> 401", async (_n, header) => {
    const req = new Request("https://issuer.test/webhook", { method: "POST", body: purchaseBody({ id: "evt_hdr" }), headers: header === null ? {} : { "x-mock-signature": header } });
    expect((await h.worker(at(T0)).fetch(req, h.env)).status).toBe(401);
  });
  it("hmac: timestamp older than 5 minutes (301 s) -> 401; 299 s old -> 200", async () => {
    const stale = await h.worker(at(T0 + 301_000)).fetch(await signedRequest(purchaseBody({ id: "evt_stale" }), { atMs: T0 }), h.env);
    expect(stale.status).toBe(401);
    expect(await stale.json()).toEqual({ error: "unauthorized" });
    const fresh = await h.worker(at(T0 + 299_000)).fetch(await signedRequest(purchaseBody({ id: "evt_299" }), { atMs: T0 }), h.env);
    expect(fresh.status).toBe(200);
  });
  it("hmac: timestamp more than 60 s in the future -> 401; 59 s ahead -> 200", async () => {
    expect((await h.worker(at(T0 - 61_000)).fetch(await signedRequest(purchaseBody({ id: "evt_future" }), { atMs: T0 }), h.env)).status).toBe(401);
    expect((await h.worker(at(T0 - 59_000)).fetch(await signedRequest(purchaseBody({ id: "evt_59" }), { atMs: T0 }), h.env)).status).toBe(200);
  });
  it("hmac: signature is checked BEFORE JSON.parse (non-JSON body: bad sig -> 401, good sig -> 400)", async () => {
    const parse = vi.spyOn(JSON, "parse");
    const bad = await h.worker(at(T0)).fetch(await signedRequest("not json {", { atMs: T0, secret: "wrong" }), h.env);
    expect(bad.status).toBe(401);
    expect(parse.mock.calls.some((c) => c[0] === "not json {")).toBe(false);
    parse.mockRestore();
    const good = await h.worker(at(T0)).fetch(await signedRequest("not json {", { atMs: T0 }), h.env);
    expect(good.status).toBe(400);
  });
  it("hmac: comparison uses crypto.subtle.verify('HMAC', …) (constant-time), never string equality", async () => {
    const verify = vi.spyOn(crypto.subtle, "verify");
    await h.worker(at(T0)).fetch(await signedRequest(purchaseBody({ id: "evt_ct" }), { atMs: T0, secret: "wrong" }), h.env);
    expect(verify).toHaveBeenCalled();
    expect(verify.mock.calls[0]![0]).toBe("HMAC");
    verify.mockRestore();
  });
  it("hmac: only POST /webhook is served; oversize bodies are refused before verification", async () => {
    expect((await h.worker(at(T0)).fetch(new Request("https://issuer.test/webhook"), h.env)).status).toBe(405);
    expect((await h.worker(at(T0)).fetch(new Request("https://issuer.test/other", { method: "POST" }), h.env)).status).toBe(404);
    const big = "x".repeat(70 * 1024);
    expect((await h.worker(at(T0)).fetch(await signedRequest(big, { atMs: T0 }), h.env)).status).toBe(413);
  });
});
