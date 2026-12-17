/**
 * `#license=<token>` capture (ADR-006, G4-7). Runs in the entry module BEFORE React renders: any `#license…`
 * fragment is removed from the URL with `history.replaceState` (path + query kept, no new history entry), so the
 * token is never left in the address bar, history, bookmarks or Referer. `?license=` is ignored on purpose.
 */
import { extractLicenseFromFragment } from "@app/core";

interface Loc {
  readonly hash: string;
  readonly pathname: string;
  readonly search: string;
}
interface Hist {
  readonly state: unknown;
  replaceState(data: unknown, unused: string, url?: string): void;
}

export function captureLicenseFragment(location: Loc, history: Hist): string | null {
  if (!location.hash.startsWith("#license")) return null;
  const token = extractLicenseFromFragment(location.hash);
  history.replaceState(history.state, "", location.pathname + location.search);
  return token;
}
