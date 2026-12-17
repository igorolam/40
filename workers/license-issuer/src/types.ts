/** Minimal D1 surface used by the Worker (structurally compatible with Cloudflare's D1Database; no workers-types dep). */
export interface D1Result<T = Record<string, unknown>> {
  readonly results: T[];
  readonly meta: { readonly changes?: number };
}
export interface D1Stmt {
  bind(...values: unknown[]): D1Stmt;
  run(): Promise<D1Result>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
}
export interface D1Like {
  prepare(sql: string): D1Stmt;
  exec(sql: string): Promise<unknown>;
}

/** Worker bindings. Secrets: WEBHOOK_SECRET, LICENSE_SIGNING_KEY (`wrangler secret put`). Vars: ENVIRONMENT, LICENSE_KID, APP_ORIGIN, PAYMENT_PROVIDER. */
export interface Env {
  readonly DB: D1Like;
  readonly ENVIRONMENT?: string | undefined;
  readonly WEBHOOK_SECRET?: string | undefined;
  readonly LICENSE_SIGNING_KEY?: string | undefined;
  readonly LICENSE_KID?: string | undefined;
  readonly APP_ORIGIN?: string | undefined;
  readonly PAYMENT_PROVIDER?: string | undefined;
}
