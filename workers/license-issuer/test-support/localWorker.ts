/**
 * Runs the STAGING Worker bundle in workerd (Miniflare) on 127.0.0.1 with a real local D1 — used by the workerd test
 * and the @purchase-flow E2E (G5-6). Test/staging only: keys and secrets are ephemeral values passed in memory.
 */
import { Miniflare } from "miniflare";
import fs from "node:fs";
import { buildWorker } from "../scripts/build.ts";
import type { D1Like } from "../src/types.ts";
import { applyMigrations } from "./migrations.ts";

export interface LocalWorkerOptions {
  readonly environment: "staging";
  readonly signingKeyB64: string;
  readonly kid: string;
  readonly webhookSecret: string;
  readonly appOrigin: string;
}

export interface LocalWorker {
  /** Base URL with a trailing slash. */
  readonly url: string;
  readonly db: D1Like;
  readonly mf: Miniflare;
  dispose(): Promise<void>;
}

export async function startLocalWorker(o: LocalWorkerOptions): Promise<LocalWorker> {
  const { outfile } = await buildWorker({ environment: o.environment });
  const mf = new Miniflare({
    modules: true,
    script: fs.readFileSync(outfile, "utf8"),
    compatibilityDate: "2026-07-01",
    host: "127.0.0.1",
    port: 0,
    d1Databases: ["DB"],
    bindings: { ENVIRONMENT: o.environment, WEBHOOK_SECRET: o.webhookSecret, LICENSE_SIGNING_KEY: o.signingKeyB64, LICENSE_KID: o.kid, APP_ORIGIN: o.appOrigin },
  });
  const url = (await mf.ready).toString();
  const db = (await mf.getD1Database("DB")) as unknown as D1Like;
  await applyMigrations(db);
  return { url: url.endsWith("/") ? url : `${url}/`, db, mf, dispose: () => mf.dispose() };
}
