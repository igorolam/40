/**
 * MOCK license delivery — staging/tests ONLY (G5-5). Keeps the delivered activation links in isolate memory so the
 * E2E can open them (`GET /__mock/outbox`, staging entry only). NEVER keeps the email (G5-7).
 */
import { MOCK_ADAPTER_MARKER } from "./mockAdapter.ts";
import type { LicenseDeliveryAdapter, Tier } from "./types.ts";

export interface MockDelivery extends LicenseDeliveryAdapter {
  readonly marker: string;
  readonly outbox: Array<{ readonly activationUrl: string; readonly tier: Tier }>;
}

export function createMockDelivery(): MockDelivery {
  const outbox: Array<{ activationUrl: string; tier: Tier }> = [];
  return {
    provider: "mock",
    isMock: true,
    marker: MOCK_ADAPTER_MARKER,
    outbox,
    async deliver(d) {
      outbox.push({ activationUrl: d.activationUrl, tier: d.tier });
    },
  };
}
