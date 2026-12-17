import fs from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { harness, purchaseBody, rows, signedRequest, type Harness } from "./harness.ts";
import { buildWorker } from "../scripts/build.ts";
import { MOCK_ADAPTER_MARKER } from "../src/adapters/mockAdapter.ts";
import { productionRegistry } from "../src/registry.production.ts";
import { resolveEnvironment } from "../src/env.ts";

let h: Harness;
beforeAll(async () => (h = await harness()));
afterAll(() => h.dispose());
const quiet = { logger: { event: () => {} } };

describe("G5-5 prod-guard (runtime): mock adapters are refused when ENVIRONMENT is production", () => {
  it.each([["production"], [undefined], [""], ["prod"], ["PRODUCTION "]])("prod-guard: ENVIRONMENT=%j is treated as production -> 503, no row, no delivery", async (envName) => {
    const before = (await rows(h.db)).length;
    const sent = h.delivery.outbox.length;
    const res = await h.worker(quiet).fetch(await signedRequest(purchaseBody({ id: `evt_prod_${String(envName)}` })), { ...h.env, ENVIRONMENT: envName });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable" });
    expect((await rows(h.db)).length).toBe(before);
    expect(h.delivery.outbox.length).toBe(sent);
  });
  it("prod-guard: resolveEnvironment fails closed", () => {
    expect(resolveEnvironment("staging")).toBe("staging");
    expect(resolveEnvironment("development")).toBe("development");
    for (const v of [undefined, "", "production", "Staging", "test"]) expect(resolveEnvironment(v)).toBe("production");
  });
  it("prod-guard: staging accepts the mock adapters", async () => {
    expect((await h.worker(quiet).fetch(await signedRequest(purchaseBody({ id: "evt_staging_ok" })), h.env)).status).toBe(200);
  });
  it("prod-guard: production also refuses a placeholder or non-https APP_ORIGIN and missing secrets (503, misconfigured)", async () => {
    const prod = { ...h.env, ENVIRONMENT: "production" };
    const reg = { payment: { ...h.registry.payment, isMock: false }, delivery: { ...h.registry.delivery, isMock: false } };
    for (const over of [{ APP_ORIGIN: "https://app.example.invalid" }, { APP_ORIGIN: "http://app.test" }, { WEBHOOK_SECRET: "" }, { LICENSE_SIGNING_KEY: undefined }, { LICENSE_KID: "dev-k1" }]) {
      const res = await h.worker(quiet, reg).fetch(await signedRequest(purchaseBody({ id: "evt_cfg" })), { ...prod, ...over });
      expect(res.status, JSON.stringify(over)).toBe(503);
    }
    const ok = await h.worker(quiet, reg).fetch(await signedRequest(purchaseBody({ id: "evt_cfg_ok" })), { ...prod, APP_ORIGIN: "https://app.test" });
    expect(ok.status).toBe(200);
  });
  it("prod-guard: the production registry contains no mock adapter; its provider stubs refuse every webhook (501 not wired)", async () => {
    const reg = productionRegistry({ PAYMENT_PROVIDER: "paddle" });
    expect(reg.payment.isMock || reg.delivery.isMock).toBe(false);
    expect(productionRegistry({ PAYMENT_PROVIDER: "lemonsqueezy" }).payment.provider).toBe("lemonsqueezy");
    expect(() => productionRegistry({ PAYMENT_PROVIDER: "mock" })).toThrow(/provider/);
    const res = await h.worker(quiet, reg).fetch(await signedRequest(purchaseBody({ id: "evt_stub" })), { ...h.env, ENVIRONMENT: "production", APP_ORIGIN: "https://app.test" });
    expect(res.status).toBe(501);
  });
  it("prod-guard: the mock outbox route does not exist on a worker created without it", async () => {
    expect((await h.worker(quiet).fetch(new Request("https://issuer.test/__mock/outbox"), h.env)).status).toBe(404);
  });
});

describe("G5-5 prod-guard (build-time): a production bundle containing mock adapter code fails the build", () => {
  it("prod-guard: production build succeeds and contains no mock marker, no mock outbox route", async () => {
    const out = await buildWorker({ environment: "production" });
    const code = fs.readFileSync(out.outfile, "utf8");
    expect(code).not.toContain(MOCK_ADAPTER_MARKER);
    expect(code).not.toContain("__mock/outbox");
    expect(code).not.toContain("x-mock-signature");
  });
  it("prod-guard: staging build contains the mock adapters (marker present)", async () => {
    const out = await buildWorker({ environment: "staging" });
    expect(fs.readFileSync(out.outfile, "utf8")).toContain(MOCK_ADAPTER_MARKER);
  });
  it("prod-guard: a production build wired to the staging (mock) entry is REFUSED", async () => {
    await expect(buildWorker({ environment: "production", entry: "src/entry.staging.ts" })).rejects.toThrow(/mock-guard/);
  });
  it("prod-guard: build CLI exits non-zero for that misconfiguration", async () => {
    const { spawnSync } = await import("node:child_process");
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "scripts/build.ts", "--env", "production", "--entry", "src/entry.staging.ts"], { encoding: "utf8" });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/mock-guard/);
  });
});
