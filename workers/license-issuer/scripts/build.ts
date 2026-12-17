/**
 * Worker bundler with the BUILD-TIME mock guard (G5-5): a production bundle that contains any mock-adapter code
 * (marker, mock signature header or mock outbox route) fails the build with "[mock-guard]". The runtime half lives in
 * worker.ts (ENVIRONMENT=production refuses mock adapters with 503).
 *   node --experimental-strip-types scripts/build.ts --env production|staging [--entry src/entry.x.ts] [--outdir dir]
 */
import { build } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MOCK_ADAPTER_MARKER } from "../src/adapters/mockAdapter.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const MOCK_SIGNATURES: readonly string[] = [MOCK_ADAPTER_MARKER, "__mock/outbox", "x-mock-signature"];

export interface BuildOptions {
  readonly environment: "production" | "staging";
  /** Entry relative to the package root. Default: src/entry.<environment>.ts */
  readonly entry?: string;
  /** Default: a fresh temp directory (tests/E2E); the CLI writes to dist/<environment>. */
  readonly outDir?: string;
}

export async function buildWorker(opts: BuildOptions): Promise<{ outfile: string }> {
  const entry = path.resolve(ROOT, opts.entry ?? `src/entry.${opts.environment}.ts`);
  const outDir = opts.outDir ?? fs.mkdtempSync(path.join(os.tmpdir(), `license-issuer-${opts.environment}-`));
  const outfile = path.join(outDir, "worker.js");
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    mainFields: ["module", "main"],
    conditions: ["workerd", "worker", "browser", "import"],
    minify: false,
    legalComments: "none",
    logLevel: "silent",
  });
  if (opts.environment === "production") {
    const code = fs.readFileSync(outfile, "utf8");
    const hits = MOCK_SIGNATURES.filter((s) => code.includes(s));
    if (hits.length > 0) {
      fs.rmSync(outfile, { force: true });
      throw new Error(`[mock-guard] production Worker bundle contains mock adapter code (${hits.join(", ")}); refusing to build.`);
    }
  }
  return { outfile };
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const env = arg("--env");
  if (env !== "production" && env !== "staging") {
    console.error("usage: build.ts --env production|staging [--entry src/entry.x.ts] [--outdir dir]");
    process.exit(2);
  }
  const entry = arg("--entry");
  buildWorker({ environment: env, outDir: arg("--outdir") ?? path.join(ROOT, "dist", env), ...(entry ? { entry } : {}) }).then(
    ({ outfile }) => console.log(`built ${path.relative(ROOT, outfile)} (${env})`),
    (e: unknown) => {
      console.error(e instanceof Error ? e.message : String(e));
      process.exit(1);
    },
  );
}
