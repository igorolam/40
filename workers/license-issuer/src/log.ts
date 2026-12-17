/**
 * Structured, PII-free logging (G5-7). The ONLY fields that can ever be logged are the ones in LogEvent: no email, no
 * token, no raw body, no provider event id (only an 8-hex prefix of its SHA-256), no error messages from adapters.
 */
import type { Tier } from "./adapters/types.ts";

export type Outcome =
  | "delivered"
  | "duplicate"
  | "ignored"
  | "unauthorized"
  | "not_wired"
  | "bad_request"
  | "too_large"
  | "mock_refused"
  | "misconfigured"
  | "sign_failed"
  | "delivery_failed";

export interface LogEvent {
  readonly evt: "webhook";
  readonly outcome: Outcome;
  readonly status: number;
  readonly provider?: string;
  readonly tier?: Tier;
  /** First 8 hex chars of event_id_hash (correlation without the provider id). */
  readonly id?: string;
}

export interface Logger {
  event(e: LogEvent): void;
}

const ALLOWED: ReadonlyArray<keyof LogEvent> = ["evt", "outcome", "status", "provider", "tier", "id"];

/** Writes one JSON line per request through console.log (Workers Logs), re-filtering fields at runtime too. */
export function createConsoleLogger(): Logger {
  return {
    event(e) {
      const safe: Record<string, unknown> = {};
      for (const k of ALLOWED) if (e[k] !== undefined) safe[k] = e[k];
      console.log(JSON.stringify(safe));
    },
  };
}
