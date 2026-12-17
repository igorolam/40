/**
 * Lemon Squeezy adapter STUB (scope lock M5-D6). Refuses every webhook with `not_wired` (HTTP 501).
 * Wiring: implement against Lemon Squeezy's CURRENT signing docs (raw body, constant-time verify) and add a timestamp /
 * replay guard if the provider's payload offers one; contract tests on documented samples. Not verified by the agent.
 */
import type { PaymentWebhookAdapter } from "./types.ts";

export function createLemonSqueezyStub(): PaymentWebhookAdapter {
  return {
    provider: "lemonsqueezy",
    isMock: false,
    async verifySignature() {
      return { ok: false, reason: "not_wired" };
    },
    parsePurchaseEvent() {
      return null;
    },
  };
}
