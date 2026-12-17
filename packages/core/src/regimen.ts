/**
 * Event-sourced regimen (SDD §3.2). The log is append-only; state is a fold over it.
 *
 * Status of each event, resolved newest -> oldest (references only point to earlier events):
 *  - `voided`     : cancelled by a later event whose status is `active` (void of a void = undo).
 *  - `superseded` : replaced by a later correction that is not voided (a chain keeps only the newest).
 *  - `active`     : otherwise.
 * Void events are meta-events: they never contribute regimen state themselves.
 */
import { compareCivil, type CivilDate } from "./civilDate.ts";
import type { DoseChangeEvent, DoseSnapshot } from "./schema.ts";

export type EventStatus = "active" | "voided" | "superseded";

export type ItemState =
  | { status: "not_started" }
  | { status: "active"; snapshot: DoseSnapshot; since: CivilDate; lastEventId: string }
  | { status: "stopped"; since: CivilDate; lastEventId: string };

export const byCreatedAt = (a: DoseChangeEvent, b: DoseChangeEvent) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);

/** Map of event id -> status, in log order. */
export function eventStatuses(log: readonly DoseChangeEvent[]): Map<string, EventStatus> {
  const newestFirst = [...log].sort(byCreatedAt).reverse();
  const status = new Map<string, EventStatus>();
  const voidedBy = new Map<string, boolean>(); // target -> has an active voider
  const correctedBy = new Map<string, boolean>(); // target -> has a non-voided corrector
  for (const e of newestFirst) {
    const s: EventStatus = voidedBy.get(e.id) ? "voided" : correctedBy.get(e.id) ? "superseded" : "active";
    status.set(e.id, s);
    if (e.voidsEventId !== undefined && s === "active") voidedBy.set(e.voidsEventId, true);
    if (e.correctsEventId !== undefined && s !== "voided") correctedBy.set(e.correctsEventId, true);
  }
  return new Map(log.map((e) => [e.id, status.get(e.id)!]));
}

/** Active state-bearing events of one item, ordered by effectiveDate then createdAt. */
export function stateEvents(log: readonly DoseChangeEvent[], regimenItemId: string, asOf?: CivilDate): DoseChangeEvent[] {
  const status = eventStatuses(log);
  return log
    .filter(
      (e) =>
        e.regimenItemId === regimenItemId &&
        e.voidsEventId === undefined &&
        status.get(e.id) === "active" &&
        (asOf === undefined || compareCivil(e.effectiveDate, asOf) <= 0),
    )
    .sort((a, b) => compareCivil(a.effectiveDate, b.effectiveDate) || byCreatedAt(a, b));
}

export function deriveItemState(log: readonly DoseChangeEvent[], regimenItemId: string, asOf?: CivilDate): ItemState {
  const events = stateEvents(log, regimenItemId, asOf);
  const last = events[events.length - 1];
  if (!last) return { status: "not_started" };
  if (last.changeType === "stopped" || last.snapshot === undefined) return { status: "stopped", since: last.effectiveDate, lastEventId: last.id };
  return { status: "active", snapshot: last.snapshot, since: last.effectiveDate, lastEventId: last.id };
}

/** Append-only: returns a new log; refuses duplicate ids. Never mutates or removes history. */
export function appendEvent(log: readonly DoseChangeEvent[], event: DoseChangeEvent): DoseChangeEvent[] {
  if (log.some((e) => e.id === event.id)) throw new Error(`duplicate event id '${event.id}'`);
  return [...log, event];
}
