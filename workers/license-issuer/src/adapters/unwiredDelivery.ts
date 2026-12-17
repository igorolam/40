/** Production delivery placeholder until a transactional email provider is wired (RENAME_AND_WIRE_CHECKLIST §5). */
import type { LicenseDeliveryAdapter } from "./types.ts";

export function createUnwiredDelivery(): LicenseDeliveryAdapter {
  return {
    provider: "unwired",
    isMock: false,
    async deliver() {
      throw new Error("delivery adapter not wired");
    },
  };
}
