/**
 * License issuer request flow (SDD §9, M5-D4):
 *   POST /webhook -> size cap -> RAW body -> payment.verifySignature (constant-time, replay window) -> JSON.parse ->
 *   parsePurchaseEvent (Zod) -> D1 INSERT .. ON CONFLICT DO NOTHING on event_id_hash (duplicate -> same 200, no mint)
 *   -> Ed25519 token (Worker secret) -> delivery.deliver({ buyerEmail, activationUrl, token, tier }) -> 200.
 * buyerEmail and the token live in memory only; logs carry outcome codes (log.ts). Mock adapters are refused when
 * ENVIRONMENT resolves to production (G5-5 runtime half; the build-time half is scripts/build.ts).
 */
import { civilDateUtc, isIssuableKid, parseSecretKey, signLicenseToken } from "@app/core/license-sign";
import type { AdapterRegistry, Tier } from "./adapters/types.ts";
import { resolveEnvironment } from "./env.ts";
import { sha256Hex } from "./hmac.ts";
import { createConsoleLogger, type Logger, type Outcome } from "./log.ts";
import type { Env } from "./types.ts";

export const MAX_BODY_BYTES = 64 * 1024;

export interface WorkerOptions {
  readonly now: () => number;
  readonly logger: Logger;
  /** Non-production extras (e.g. the staging mock outbox). Absent from the production entry. */
  readonly extraRoutes: Readonly<Record<string, (req: Request, env: Env) => Response | Promise<Response>>>;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const OK = () => json(200, { received: true });

interface Config {
  readonly secret: string;
  readonly signingKey: Uint8Array;
  readonly kid: string;
  readonly appOrigin: string;
}

/** Validates bindings; production additionally requires an https, non-placeholder app origin and a non-dev kid. */
function config(env: Env, production: boolean): Config | null {
  if (!env.WEBHOOK_SECRET || !env.LICENSE_SIGNING_KEY || !env.LICENSE_KID || !env.APP_ORIGIN) return null;
  if (!isIssuableKid(env.LICENSE_KID)) return null;
  let origin: URL;
  let signingKey: Uint8Array;
  try {
    origin = new URL(env.APP_ORIGIN);
    signingKey = parseSecretKey(env.LICENSE_SIGNING_KEY);
  } catch {
    return null;
  }
  if (production && (origin.protocol !== "https:" || origin.hostname.endsWith("example.invalid") || /^(dev|e2e)-/.test(env.LICENSE_KID))) return null;
  return { secret: env.WEBHOOK_SECRET, signingKey, kid: env.LICENSE_KID, appOrigin: origin.origin };
}

export function createWorker(registry: AdapterRegistry | ((env: Env) => AdapterRegistry), opts: Partial<WorkerOptions> = {}) {
  const now = opts.now ?? (() => Date.now());
  const logger = opts.logger ?? createConsoleLogger();
  const extra = opts.extraRoutes ?? {};

  async function webhook(request: Request, env: Env): Promise<Response> {
    const done = (status: number, outcome: Outcome, res: Response, extraFields: { provider?: string; tier?: Tier; id?: string } = {}) => {
      logger.event({ evt: "webhook", outcome, status, ...extraFields });
      return res;
    };
    const production = resolveEnvironment(env.ENVIRONMENT) === "production";
    let reg: AdapterRegistry;
    try {
      reg = typeof registry === "function" ? registry(env) : registry;
    } catch {
      return done(503, "misconfigured", json(503, { error: "unavailable" }));
    }
    const provider = reg.payment.provider;
    if (production && (reg.payment.isMock || reg.delivery.isMock)) return done(503, "mock_refused", json(503, { error: "unavailable" }), { provider });
    const cfg = config(env, production);
    if (!cfg) return done(503, "misconfigured", json(503, { error: "unavailable" }), { provider });

    const declared = Number(request.headers.get("content-length") ?? "0");
    if (declared > MAX_BODY_BYTES) return done(413, "too_large", json(413, { error: "too_large" }), { provider });
    const rawBody = await request.text(); // RAW body first: the signature covers these exact bytes
    if (new TextEncoder().encode(rawBody).length > MAX_BODY_BYTES) return done(413, "too_large", json(413, { error: "too_large" }), { provider });

    const v = await reg.payment.verifySignature(rawBody, request.headers, cfg.secret, now());
    if (!v.ok) {
      if (v.reason === "not_wired") return done(501, "not_wired", json(501, { error: "not_wired" }), { provider });
      return done(401, "unauthorized", json(401, { error: "unauthorized" }), { provider });
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return done(400, "bad_request", json(400, { error: "bad_request" }), { provider });
    }
    const event = reg.payment.parsePurchaseEvent(payload);
    if (event === null) return done(400, "bad_request", json(400, { error: "bad_request" }), { provider });
    if (event === "ignored") return done(200, "ignored", OK(), { provider });

    const hash = await sha256Hex(`${provider}:${event.eventId}`);
    const meta = { provider, tier: event.tier, id: hash.slice(0, 8) };
    const insert = await env.DB.prepare("INSERT INTO processed_events (event_id_hash, tier, created_at) VALUES (?1, ?2, ?3) ON CONFLICT(event_id_hash) DO NOTHING")
      .bind(hash, event.tier, new Date(now()).toISOString())
      .run();
    if ((insert.meta.changes ?? 0) === 0) return done(200, "duplicate", OK(), meta);

    const release = () => env.DB.prepare("DELETE FROM processed_events WHERE event_id_hash = ?1").bind(hash).run();
    let token: string;
    try {
      token = signLicenseToken({ v: 1, kid: cfg.kid, tier: event.tier, issuedAt: civilDateUtc(new Date(now())) }, cfg.signingKey);
    } catch {
      await release();
      return done(500, "sign_failed", json(500, { error: "internal" }), meta);
    }
    try {
      await reg.delivery.deliver({ buyerEmail: event.buyerEmail, activationUrl: `${cfg.appOrigin}/#license=${token}`, token, tier: event.tier });
    } catch {
      await release(); // at-least-once: the provider's retry can deliver; never a silently lost license
      return done(502, "delivery_failed", json(502, { error: "delivery_failed" }), meta);
    }
    return done(200, "delivered", OK(), meta);
  }

  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      const { pathname } = new URL(request.url);
      if (pathname === "/webhook") {
        if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
        return webhook(request, env);
      }
      const route = extra[pathname];
      if (route) return route(request, env);
      return new Response(null, { status: 404 });
    },
  };
}
