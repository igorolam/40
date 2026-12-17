/**
 * MOCK payment webhook adapter — staging/tests ONLY (G5-5: refused by the production build check and at runtime).
 * Test-only scheme (M5-D4 agent call 6): `x-mock-signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<rawBody>")>`.
 */
import { z } from "zod";
import { hexToBytes, hmacSha256Hex, verifyHmacSha256 } from "../hmac.ts";
import { MAX_AGE_SECONDS, MAX_FUTURE_SKEW_SECONDS, type PaymentWebhookAdapter, type PurchaseEvent, type VerifyResult } from "./types.ts";

/** Build-time marker: a production bundle containing this string fails the build (scripts/build.ts). */
export const MOCK_ADAPTER_MARKER = "mock-adapter:never-in-production";
const HEADER = "x-mock-signature";

const Payload = z.strictObject({
  id: z.string().min(1).max(200),
  type: z.string().min(1).max(100),
  data: z.strictObject({ tier: z.enum(["paid", "open_door"]), email: z.email().max(320) }),
});
const Envelope = z.object({ type: z.string().min(1).max(100) });

export async function signMockWebhook(rawBody: string, secret: string, unixSeconds: number): Promise<string> {
  return `t=${unixSeconds},v1=${await hmacSha256Hex(secret, `${unixSeconds}.${rawBody}`)}`;
}

export function createMockPaymentAdapter(): PaymentWebhookAdapter & { readonly marker: string } {
  return {
    provider: "mock",
    isMock: true,
    marker: MOCK_ADAPTER_MARKER,
    async verifySignature(rawBody: string, headers: Headers, secret: string, nowMs: number = Date.now()): Promise<VerifyResult> {
      const h = headers.get(HEADER);
      if (h === null || h === "") return { ok: false, reason: "missing_signature" };
      const m = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/i.exec(h.trim());
      const sig = m ? hexToBytes(m[2]!) : null;
      if (!m || !sig) return { ok: false, reason: "malformed_signature" };
      const t = Number(m[1]);
      const now = Math.floor(nowMs / 1000);
      // Constant-time HMAC check FIRST, so timing never tells an attacker which part failed.
      const valid = await verifyHmacSha256(secret, `${m[1]}.${rawBody}`, sig);
      if (!valid) return { ok: false, reason: "bad_signature" };
      if (now - t > MAX_AGE_SECONDS) return { ok: false, reason: "stale_timestamp" };
      if (t - now > MAX_FUTURE_SKEW_SECONDS) return { ok: false, reason: "future_timestamp" };
      return { ok: true };
    },
    parsePurchaseEvent(payload: unknown): PurchaseEvent | "ignored" | null {
      const env = Envelope.safeParse(payload);
      if (!env.success) return null;
      if (env.data.type !== "purchase.completed") return "ignored";
      const p = Payload.safeParse(payload);
      return p.success ? { eventId: p.data.id, tier: p.data.data.tier, buyerEmail: p.data.data.email } : null;
    },
  };
}
