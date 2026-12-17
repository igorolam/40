/**
 * Paddle adapter STUB (scope lock M5-D6: no live provider wiring). Refuses every webhook with `not_wired` (HTTP 501).
 * Wiring (RENAME_AND_WIRE_CHECKLIST §4): implement verifySignature against Paddle's CURRENT webhook-signature docs
 * (raw body, constant-time crypto.subtle.verify, <= 5 min replay window) and parsePurchaseEvent with Zod, plus
 * contract tests on Paddle's documented sample payloads. The agent has NOT verified Paddle's scheme.
 */
import type { PaymentWebhookAdapter } from "./types.ts";

export function createPaddleStub(): PaymentWebhookAdapter {
  return {
    provider: "paddle",
    isMock: false,
    async verifySignature() {
      return { ok: false, reason: "not_wired" };
    },
    parsePurchaseEvent() {
      return null;
    },
  };
}
