/** Production adapters: provider stubs only until real wiring (scope lock). NO mock code may be imported here. */
import { createLemonSqueezyStub } from "./adapters/lemonSqueezyStub.ts";
import { createPaddleStub } from "./adapters/paddleStub.ts";
import { createUnwiredDelivery } from "./adapters/unwiredDelivery.ts";
import type { AdapterRegistry } from "./adapters/types.ts";
import type { Env } from "./types.ts";

export function productionRegistry(env: Pick<Env, "PAYMENT_PROVIDER">): AdapterRegistry {
  switch (env.PAYMENT_PROVIDER) {
    case "paddle":
      return { payment: createPaddleStub(), delivery: createUnwiredDelivery() };
    case "lemonsqueezy":
      return { payment: createLemonSqueezyStub(), delivery: createUnwiredDelivery() };
    default:
      throw new Error("unknown payment provider");
  }
}
