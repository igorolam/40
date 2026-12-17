/**
 * Production Key Ceremony helper (M5-D2). RUN BY THE FOUNDER on a trusted machine — never in CI or an agent session.
 *
 *   node --experimental-strip-types scripts/keygen.ts --kid prod-k1 --out /path/OUTSIDE/the/repo
 *
 * Writes `<out>/<kid>.ed25519.private.key` (JSON, mode 0600, refuses paths inside this repository, never overwrites)
 * and prints ONLY public material: the `BUNDLED_PUBLIC_KEYS` snippet and the exact `wrangler secret put` steps.
 * The private key is never printed to stdout (terminal scrollback, CI logs and chat transcripts are not secret stores).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generateLicenseKeyPair, isIssuableKid } from "../packages/core/src/licenseSign.ts";

export const KEYGEN_WARNING =
  "NEVER commit the private key file, paste it into chat, CI logs or tickets, or store it inside this repository.";

export interface KeygenOptions {
  readonly kid: string;
  readonly outDir: string;
  readonly repoRoot: string;
  /** Tests only: allow kids like `test-k1`. Production ceremonies use `prod-k<N>`. */
  readonly allowNonProdKid?: boolean;
  readonly random?: (n: number) => Uint8Array;
  readonly now?: Date;
}

export interface KeygenResult {
  readonly kid: string;
  readonly keyFile: string;
  readonly publicKeyB64: string;
  readonly stdout: string;
}

/** True when `target` is the repository root or anything below it (symlinks resolved where they exist). */
export function isInsideRepo(target: string, repoRoot: string): boolean {
  const real = (p: string) => {
    let cur = path.resolve(p);
    const tail: string[] = [];
    while (!fs.existsSync(cur)) {
      tail.unshift(path.basename(cur));
      const up = path.dirname(cur);
      if (up === cur) break;
      cur = up;
    }
    return path.join(fs.realpathSync(cur), ...tail);
  };
  const rel = path.relative(real(repoRoot), real(target));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

export function runKeygen(o: KeygenOptions): KeygenResult {
  if (!isIssuableKid(o.kid)) throw new Error(`[keygen] invalid kid '${o.kid}' (lowercase letters, digits, '-'; max 32)`);
  if (!o.allowNonProdKid && /^(dev|e2e|test)-/.test(o.kid)) throw new Error(`[keygen] kid '${o.kid}' is reserved for dev/test keys; use prod-k<N>`);
  if (isInsideRepo(o.outDir, o.repoRoot)) throw new Error(`[keygen] refusing to write a private key inside the repository (${o.outDir})`);
  fs.mkdirSync(o.outDir, { recursive: true, mode: 0o700 });
  const keyFile = path.join(path.resolve(o.outDir), `${o.kid}.ed25519.private.key`);
  if (fs.existsSync(keyFile)) throw new Error(`[keygen] ${keyFile} already exists; never overwrite a key (rotate to a new kid instead)`);
  const kp = generateLicenseKeyPair(o.random);
  const body = { kid: o.kid, alg: "Ed25519", secretKeyB64: kp.secretKeyB64, publicKeyB64: kp.publicKeyB64, createdAt: (o.now ?? new Date()).toISOString() };
  fs.writeFileSync(keyFile, `${JSON.stringify(body, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  fs.chmodSync(keyFile, 0o600);
  const stdout = [
    `Ed25519 license key pair created for kid "${o.kid}".`,
    "",
    `Private key file (mode 0600): ${keyFile}`,
    `!! ${KEYGEN_WARNING}`,
    "!! Make an encrypted offline backup in TWO separate places (e.g. password manager + hardware-encrypted drive).",
    "",
    "1) Public key -> packages/core/src/licenseVerify.ts (commit ONLY this public value):",
    "",
    "   export const BUNDLED_PUBLIC_KEYS: Readonly<Record<string, string>> = Object.freeze({",
    `     "${o.kid}": "${kp.publicKeyB64}",`,
    "   });",
    "",
    "2) Worker secret + kid (from workers/license-issuer; the secret is read from your terminal, not from Git):",
    "",
    `   node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).secretKeyB64)' "${keyFile}" | npx wrangler secret put LICENSE_SIGNING_KEY --env production`,
    `   # then set LICENSE_KID = "${o.kid}" under [env.production.vars] in workers/license-issuer/wrangler.toml (public, not secret)`,
    "",
    "3) Offline minting (Open Door / support keys), from the repo root:",
    "",
    `   LICENSE_SIGNING_KEY_FILE="${keyFile}" node --experimental-strip-types scripts/issue-license.ts --tier open_door --app-origin https://<frozen-app-origin>`,
    "",
    "4) Verify: production build passes the key guard WITHOUT ALLOW_EMPTY_PROD_KEYS; a minted token activates on a real device.",
  ].join("\n");
  return { kid: o.kid, keyFile, publicKeyB64: kp.publicKeyB64, stdout };
}

function arg(argv: readonly string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const argv = process.argv.slice(2);
  const kid = arg(argv, "--kid");
  const out = arg(argv, "--out");
  if (!kid || !out) {
    console.error("usage: node --experimental-strip-types scripts/keygen.ts --kid prod-k1 --out /path/outside/the/repo");
    process.exit(1);
  }
  try {
    console.log(runKeygen({ kid, outDir: out, repoRoot: path.resolve(import.meta.dirname, "..") }).stdout);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
