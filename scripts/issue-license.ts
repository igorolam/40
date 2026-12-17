/**
 * Offline license minting (ADR-006, M5-D2). RUN BY THE FOUNDER; the private key never enters Git.
 *
 *   LICENSE_SIGNING_KEY_FILE=/outside/repo/prod-k1.ed25519.private.key \
 *     node --experimental-strip-types scripts/issue-license.ts --tier open_door [--issued-at YYYY-MM-DD] [--app-origin https://app.example]
 *   # or: LICENSE_SIGNING_KEY=<base64 seed> LICENSE_KID=prod-k1 node --experimental-strip-types scripts/issue-license.ts --tier paid
 *
 * Prints the canonical signed token and the fragment-only activation link (`#license=`, never `?license=`).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { civilDateUtc, isIssuableKid, parseSecretKey, publicKeyFromSecretKey, signLicenseToken } from "../packages/core/src/licenseSign.ts";
import { isCivilDate, type CivilDate } from "../packages/core/src/civilDate.ts";
import { isInsideRepo } from "./keygen.ts";

export interface SigningKey {
  readonly kid: string;
  readonly secretKey: Uint8Array;
  readonly publicKeyB64: string;
}

/** Reads the key from LICENSE_SIGNING_KEY_FILE (keygen JSON, outside the repo) or LICENSE_SIGNING_KEY + LICENSE_KID. */
export function loadSigningKey(env: Readonly<Record<string, string | undefined>>, repoRoot: string): SigningKey {
  let kid: string | undefined;
  let secretB64: string | undefined;
  let declaredPublic: string | undefined;
  if (env.LICENSE_SIGNING_KEY_FILE) {
    const file = env.LICENSE_SIGNING_KEY_FILE;
    if (isInsideRepo(file, repoRoot)) throw new Error(`[issue-license] refusing a private key file inside the repository (${file})`);
    const j = JSON.parse(fs.readFileSync(file, "utf8")) as { kid?: unknown; secretKeyB64?: unknown; publicKeyB64?: unknown };
    if (typeof j.kid !== "string" || typeof j.secretKeyB64 !== "string") throw new Error("[issue-license] key file must contain kid and secretKeyB64");
    if (env.LICENSE_KID && env.LICENSE_KID !== j.kid) throw new Error(`[issue-license] kid mismatch: LICENSE_KID=${env.LICENSE_KID} but key file is ${j.kid}`);
    kid = j.kid;
    secretB64 = j.secretKeyB64;
    declaredPublic = typeof j.publicKeyB64 === "string" ? j.publicKeyB64 : undefined;
  } else if (env.LICENSE_SIGNING_KEY) {
    if (!env.LICENSE_KID) throw new Error("[issue-license] LICENSE_KID is required with LICENSE_SIGNING_KEY");
    kid = env.LICENSE_KID;
    secretB64 = env.LICENSE_SIGNING_KEY;
  } else {
    throw new Error("[issue-license] set LICENSE_SIGNING_KEY_FILE (preferred) or LICENSE_SIGNING_KEY + LICENSE_KID");
  }
  if (!isIssuableKid(kid)) throw new Error(`[issue-license] invalid kid '${kid}'`);
  const secretKey = parseSecretKey(secretB64);
  const publicKeyB64 = publicKeyFromSecretKey(secretKey);
  if (declaredPublic !== undefined && declaredPublic !== publicKeyB64) throw new Error("[issue-license] key file publicKeyB64 does not match its secret key");
  return { kid, secretKey, publicKeyB64 };
}

export interface IssueOptions {
  readonly tier: "paid" | "open_door";
  readonly issuedAt?: string;
  readonly key: SigningKey;
  readonly appOrigin?: string;
}

export function issueLicense(o: IssueOptions): { token: string; activationUrl: string | null } {
  if (o.tier !== "paid" && o.tier !== "open_door") throw new Error(`[issue-license] tier must be paid | open_door`);
  const issuedAt = o.issuedAt ?? civilDateUtc(new Date());
  if (!isCivilDate(issuedAt)) throw new Error(`[issue-license] --issued-at must be a real YYYY-MM-DD date`);
  let origin: string | null = null;
  if (o.appOrigin !== undefined) {
    const u = new URL(o.appOrigin);
    if (u.protocol !== "https:") throw new Error("[issue-license] --app-origin must be https");
    origin = u.origin;
  }
  const token = signLicenseToken({ v: 1, kid: o.key.kid, tier: o.tier, issuedAt: issuedAt as CivilDate }, o.key.secretKey);
  return { token, activationUrl: origin ? `${origin}/#license=${token}` : null };
}

function arg(argv: readonly string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const argv = process.argv.slice(2);
  try {
    const key = loadSigningKey(process.env, path.resolve(import.meta.dirname, ".."));
    const tier = arg(argv, "--tier") as IssueOptions["tier"];
    const issuedAt = arg(argv, "--issued-at");
    const appOrigin = arg(argv, "--app-origin");
    const out = issueLicense({ tier, key, ...(issuedAt ? { issuedAt } : {}), ...(appOrigin ? { appOrigin } : {}) });
    console.log(`kid: ${key.kid}  tier: ${tier}`);
    console.log(`token: ${out.token}`);
    if (out.activationUrl) console.log(`activation link (fragment only): ${out.activationUrl}`);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
