import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateLicenseKeyPair } from "@app/core/license-sign";
import { verifyLicenseToken } from "@app/core";
import { startLocalWorker, type LocalWorker } from "../test-support/localWorker.ts";
import { signMockWebhook } from "../src/adapters/mockAdapter.ts";
import { purchaseBody } from "./harness.ts";

const kp = generateLicenseKeyPair();
let w: LocalWorker;
beforeAll(async () => (w = await startLocalWorker({ environment: "staging", signingKeyB64: kp.secretKeyB64, kid: "e2e-workerd", webhookSecret: "s3cret-for-test", appOrigin: "http://127.0.0.1:4173" })));
afterAll(() => w.dispose());

describe("built staging bundle on the real workerd runtime (Miniflare) + D1", () => {
  it("workerd: signed webhook over HTTP -> 200, D1 row, mock outbox link with a verifying token", async () => {
    const body = purchaseBody({ id: "evt_workerd", tier: "paid" });
    const res = await fetch(`${w.url}webhook`, { method: "POST", body, headers: { "x-mock-signature": await signMockWebhook(body, "s3cret-for-test", Math.floor(Date.now() / 1000)) } });
    expect(res.status).toBe(200);
    const rows = (await w.db.prepare("SELECT tier FROM processed_events").all()).results;
    expect(rows).toEqual([{ tier: "paid" }]);
    const outbox = (await (await fetch(`${w.url}__mock/outbox`)).json()) as { activationUrl: string }[];
    const token = outbox.at(-1)!.activationUrl.split("#license=")[1]!;
    expect(verifyLicenseToken(token, { "e2e-workerd": kp.publicKeyB64 })).toMatchObject({ ok: true, payload: { tier: "paid", kid: "e2e-workerd" } });
  });
  it("workerd: unsigned request -> 401", async () => {
    expect((await fetch(`${w.url}webhook`, { method: "POST", body: "{}" })).status).toBe(401);
  });
});
