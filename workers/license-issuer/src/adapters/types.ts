/** Provider-agnostic adapter contracts (ADR-007, M5-D4). Implementations: mock (staging only) + provider stubs. */
export type Tier = "paid" | "open_door";

export interface PurchaseEvent {
  /** Provider event id (hashed before storage; never logged). */
  readonly eventId: string;
  readonly tier: Tier;
  /** PII: in memory only, handed to LicenseDeliveryAdapter.deliver(); never stored, never logged. */
  readonly buyerEmail: string;
}

export type VerifyFailure = "missing_signature" | "malformed_signature" | "bad_signature" | "stale_timestamp" | "future_timestamp" | "not_wired";
export type VerifyResult = { readonly ok: true } | { readonly ok: false; readonly reason: VerifyFailure };

export interface PaymentWebhookAdapter {
  readonly provider: string;
  readonly isMock: boolean;
  /** Verifies the RAW body (before any JSON.parse) with a constant-time comparison and a replay window. */
  verifySignature(rawBody: string, headers: Headers, secret: string, nowMs?: number): Promise<VerifyResult>;
  /** Zod-validated mapping of the parsed payload: a purchase, an event type to acknowledge and ignore, or invalid (null). */
  parsePurchaseEvent(payload: unknown): PurchaseEvent | "ignored" | null;
}

export interface Delivery {
  readonly buyerEmail: string;
  readonly activationUrl: string;
  readonly token: string;
  readonly tier: Tier;
}

export interface LicenseDeliveryAdapter {
  readonly provider: string;
  readonly isMock: boolean;
  deliver(d: Delivery): Promise<void>;
}

export interface AdapterRegistry {
  readonly payment: PaymentWebhookAdapter;
  readonly delivery: LicenseDeliveryAdapter;
}

/** Replay window (G5-3): older than 5 minutes or more than 60 s in the future is rejected. */
export const MAX_AGE_SECONDS = 300;
export const MAX_FUTURE_SKEW_SECONDS = 60;
