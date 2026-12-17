/** Staging Worker entry: mock adapters + the mock outbox route (activation links only, never emails). */
import { stagingRegistry } from "./registry.staging.ts";
import { createWorker } from "./worker.ts";

const registry = stagingRegistry();

export default createWorker(registry, {
  extraRoutes: { "/__mock/outbox": () => new Response(JSON.stringify(registry.delivery.outbox), { headers: { "content-type": "application/json", "cache-control": "no-store" } }) },
});
