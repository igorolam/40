/**
 * Best-effort local network check (G4-1). Started in the entry module so it observes from boot: counts resource
 * requests this page made to other origins (Resource Timing) and `securitypolicyviolation` events (requests the CSP
 * blocked before they left). It sees only what this page can observe — labelled as such in the UI.
 */
export function isForeignRequest(url: string, origin: string): boolean {
  if (url.startsWith("blob:") || url.startsWith("data:")) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return u.origin !== origin;
}

export interface NetStats {
  readonly foreign: number;
  readonly blocked: number;
}

let stats: NetStats = { foreign: 0, blocked: 0 };
const listeners = new Set<() => void>();
let started = false;
const foreignUrls: string[] = [];
const blockedUrls: string[] = [];

/**
 * Browsers may also log a Resource Timing entry for a load the CSP blocked; such a request never left the device, so
 * it counts as "blocked", not as "sent to another site" (each blocked URI cancels one matching entry).
 */
function recompute() {
  const pending = [...blockedUrls];
  let foreign = 0;
  for (const u of foreignUrls) {
    const i = pending.indexOf(u);
    if (i >= 0) pending.splice(i, 1);
    else foreign++;
  }
  stats = { foreign, blocked: blockedUrls.length };
  for (const l of listeners) l();
}

export function startNetWatch(): void {
  if (started) return;
  started = true;
  document.addEventListener("securitypolicyviolation", (e) => {
    blockedUrls.push(e.blockedURI);
    recompute();
  });
  if (typeof PerformanceObserver === "function") {
    try {
      new PerformanceObserver((list) => {
        const urls = list.getEntries().map((e) => e.name).filter((u) => isForeignRequest(u, location.origin));
        if (urls.length === 0) return;
        foreignUrls.push(...urls);
        recompute();
      }).observe({ type: "resource", buffered: true });
    } catch {
      /* Resource Timing unavailable: the counter stays best-effort */
    }
  }
}

export const getNetStats = (): NetStats => stats;
export function subscribeNetStats(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
