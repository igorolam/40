/** Production Worker entry: provider stubs only; no mock code, no mock routes (build-checked by scripts/build.ts). */
import { productionRegistry } from "./registry.production.ts";
import { createWorker } from "./worker.ts";

export default createWorker((env) => productionRegistry(env));
