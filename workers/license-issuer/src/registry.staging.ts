/** Staging adapters: mock payment + mock delivery (refused in production at build time AND at runtime). */
import { createMockPaymentAdapter } from "./adapters/mockAdapter.ts";
import { createMockDelivery, type MockDelivery } from "./adapters/mockDelivery.ts";
import type { AdapterRegistry } from "./adapters/types.ts";

export function stagingRegistry(): AdapterRegistry & { readonly delivery: MockDelivery } {
  return { payment: createMockPaymentAdapter(), delivery: createMockDelivery() };
}
