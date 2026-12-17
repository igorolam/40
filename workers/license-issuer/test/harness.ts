// Test harness: real D1 (workerd SQLite via Miniflare) + the Worker module called in-process, so tests can spy on logs.
import { Miniflare } from "miniflare";
import { generateLicenseKeyPair } from "@app/core/license-sign";
import { applyMigrations } from "../test-support/migrations.ts";
import { createWorker, type WorkerOptions } from "../src/worker.ts";
import { createMockPaymentAdapter, signMockWebhook } from "../src/adapters/mockAdapter.ts";
import { createMockDelivery, type MockDelivery } from "../src/adapters/mockDelivery.ts";
import type { AdapterRegistry } from "../src/adapters/types.ts";
import type { D1Like, Env } from "../src/types.ts";

export const SECRET = "whsec_test_only_not_a_real_secret_0123456789";
export const APP = "http://127.0.0.1:4173";

export interface Harness {
  readonly mf: Miniflare;
  readonly db: D1Like;
  readonly env: Env;
  readonly publicKeyB64: string;
  readonly delivery: MockDelivery;
  readonly registry: AdapterRegistry;
  worker(opts?: Partial<WorkerOptions>, registry?: AdapterRegistry): ReturnType<typeof createWorker>;
  dispose(): Promise<void>;
}

export async function harness(envOver: Partial<Env> = {}): Promise<Harness> {
  const mf = new Miniflare({ modules: true, script: "export default { fetch() { return new Response('') } }", d1Databases: ["DB"], compatibilityDate: "2026-07-01" });
  const db = (await mf.getD1Database("DB")) as unknown as D1Like;
  await applyMigrations(db);
  const kp = generateLicenseKeyPair();
  const delivery = createMockDelivery();
  const registry: AdapterRegistry = { payment: createMockPaymentAdapter(), delivery };
  const env: Env = { DB: db, ENVIRONMENT: "staging", WEBHOOK_SECRET: SECRET, LICENSE_SIGNING_KEY: kp.secretKeyB64, LICENSE_KID: "test-k1", APP_ORIGIN: APP, ...envOver };
  return {
    mf,
    db,
    env,
    publicKeyB64: kp.publicKeyB64,
    delivery,
    registry,
    worker: (opts = {}, reg = registry) => createWorker(reg, opts),
    dispose: () => mf.dispose(),
  };
}

export interface PurchaseBody {
  id: string;
  type?: string;
  tier?: string;
  email?: string;
}

export function purchaseBody(p: PurchaseBody): string {
  return JSON.stringify({ id: p.id, type: p.type ?? "purchase.completed", data: { tier: p.tier ?? "paid", email: p.email ?? "buyer@example.test" } });
}

/** A correctly signed mock webhook request (timestamp = `atMs`, default now). */
export async function signedRequest(rawBody: string, opts: { secret?: string; atMs?: number; header?: string } = {}): Promise<Request> {
  const sig = opts.header ?? (await signMockWebhook(rawBody, opts.secret ?? SECRET, Math.floor((opts.atMs ?? Date.now()) / 1000)));
  return new Request("https://issuer.test/webhook", { method: "POST", body: rawBody, headers: { "content-type": "application/json", "x-mock-signature": sig } });
}

export async function rows(db: D1Like): Promise<Array<Record<string, unknown>>> {
  const r = await db.prepare("SELECT * FROM processed_events ORDER BY created_at").all();
  return r.results as Array<Record<string, unknown>>;
}
