/**
 * Debounced auto-save (SDD §5.2, G2-5): writes the latest value 200 ms after the last change, or immediately
 * on `flush()` (wired to `visibilitychange: hidden` and `pagehide`). Writes are serialized; a failed write
 * keeps the value pending (unless a newer one arrived) so the next flush retries it.
 */
export const AUTOSAVE_DEBOUNCE_MS = 200;

export interface AutosaverOptions<T> {
  readonly save: (value: T) => Promise<void>;
  readonly onSaved?: (value: T) => void;
  readonly onError?: (error: unknown) => void;
  readonly delayMs?: number;
}

export interface Autosaver<T> {
  schedule(value: T): void;
  flush(): Promise<void>;
  hasPending(): boolean;
  dispose(): void;
}

const NONE = Symbol("none");

export function createAutosaver<T>(opts: AutosaverOptions<T>): Autosaver<T> {
  const delay = opts.delayMs ?? AUTOSAVE_DEBOUNCE_MS;
  let pending: T | typeof NONE = NONE;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let chain: Promise<void> = Promise.resolve();

  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  const write = async (value: T): Promise<void> => {
    try {
      await opts.save(value);
      opts.onSaved?.(value);
    } catch (e) {
      if (pending === NONE) pending = value; // keep for retry unless superseded
      opts.onError?.(e);
    }
  };

  /** Captures the pending value NOW (what was on screen when the page was hidden is what gets written). */
  const flush = (): Promise<void> => {
    clear();
    if (pending !== NONE) {
      const value = pending;
      pending = NONE;
      chain = chain.then(() => write(value));
    }
    return chain;
  };

  return {
    schedule(value) {
      pending = value;
      clear();
      timer = setTimeout(() => void flush(), delay);
    },
    flush,
    hasPending: () => pending !== NONE,
    dispose: clear,
  };
}
