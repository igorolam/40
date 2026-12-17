/**
 * Minimal ambient declarations for runtime globals that exist in every supported engine
 * (browsers, Node >= 22) but are not part of the ES lib typings. Declared structurally so
 * `packages/core` stays free of DOM / @types/node (ADR-002).
 */
declare class TextEncoder {
  encode(input?: string): Uint8Array<ArrayBuffer>;
}
declare class TextDecoder {
  constructor(label?: string, options?: { fatal?: boolean });
  decode(input?: Uint8Array): string;
}
declare const performance: { now(): number };
/** Used only by the perf harness (`*.perf.ts`) to print measured evidence. */
declare const console: { log(...args: unknown[]): void };
