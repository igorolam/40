/**
 * Gentle backup reminder (G4-4, M4 agent call 4): due only when something was written after the last backup AND
 * at least 7 civil days have passed since that backup (or since the first day of use when there is none).
 */
import { diffDays, type CivilDate } from "./civilDate.ts";

export const BACKUP_REMINDER_DAYS = 7;

export interface LastBackup {
  readonly on: CivilDate;
  readonly at: string;
}

export function isBackupReminderDue(o: { today: CivilDate; trialStartedAt: CivilDate; lastBackup: LastBackup | null; latestEntryAt: string | null }): boolean {
  if (o.latestEntryAt === null) return false;
  const latest = Date.parse(o.latestEntryAt);
  if (Number.isNaN(latest)) return false;
  if (o.lastBackup) {
    const at = Date.parse(o.lastBackup.at);
    if (Number.isNaN(at) || latest <= at) return false;
  }
  return diffDays(o.lastBackup?.on ?? o.trialStartedAt, o.today) >= BACKUP_REMINDER_DAYS;
}

/** ISO instants compare correctly as strings only when well-formed, so compare parsed values. */
export function latestEntryAt(checkIns: readonly { updatedAt: string }[], events: readonly { createdAt: string }[]): string | null {
  let best: string | null = null;
  for (const s of [...checkIns.map((c) => c.updatedAt), ...events.map((e) => e.createdAt)]) {
    if (best === null || Date.parse(s) > Date.parse(best)) best = s;
  }
  return best;
}
