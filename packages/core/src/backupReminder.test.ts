import { describe, expect, it } from "vitest";
import { BACKUP_REMINDER_DAYS, isBackupReminderDue, latestEntryAt } from "./backupReminder.ts";
import type { CivilDate } from "./civilDate.ts";

const d = (s: string) => s as CivilDate;
const base = { today: d("2026-12-20"), trialStartedAt: d("2026-12-01") };

describe("backup reminder (G4-4, M4 agent call 4)", () => {
  it("reminder: threshold is 7 days", () => expect(BACKUP_REMINDER_DAYS).toBe(7));
  it("reminder: never due without entries", () => {
    expect(isBackupReminderDue({ ...base, lastBackup: null, latestEntryAt: null })).toBe(false);
  });
  it("reminder: never backed up, entries, >= 7 days since first use -> due", () => {
    expect(isBackupReminderDue({ ...base, lastBackup: null, latestEntryAt: "2026-12-19T10:00:00.000Z" })).toBe(true);
  });
  it("reminder: never backed up, first use 6 days ago -> not yet", () => {
    expect(isBackupReminderDue({ today: d("2026-12-07"), trialStartedAt: d("2026-12-01"), lastBackup: null, latestEntryAt: "2026-12-06T10:00:00.000Z" })).toBe(false);
    expect(isBackupReminderDue({ today: d("2026-12-08"), trialStartedAt: d("2026-12-01"), lastBackup: null, latestEntryAt: "2026-12-06T10:00:00.000Z" })).toBe(true);
  });
  it("reminder: day 6 / 7 boundary after a backup with newer entries", () => {
    const lastBackup = { on: d("2026-12-10"), at: "2026-12-10T08:00:00.000Z" };
    expect(isBackupReminderDue({ ...base, today: d("2026-12-16"), lastBackup, latestEntryAt: "2026-12-12T08:00:00.000Z" })).toBe(false);
    expect(isBackupReminderDue({ ...base, today: d("2026-12-17"), lastBackup, latestEntryAt: "2026-12-12T08:00:00.000Z" })).toBe(true);
  });
  it("reminder: no new entries since the last backup -> never due, however old", () => {
    const lastBackup = { on: d("2026-01-10"), at: "2026-01-10T08:00:00.000Z" };
    expect(isBackupReminderDue({ ...base, lastBackup, latestEntryAt: "2026-01-10T08:00:00.000Z" })).toBe(false);
    expect(isBackupReminderDue({ ...base, lastBackup, latestEntryAt: "2026-01-09T08:00:00.000Z" })).toBe(false);
  });
  it("reminder: unparseable timestamps never produce a reminder", () => {
    expect(isBackupReminderDue({ ...base, lastBackup: { on: d("2026-12-01"), at: "x" }, latestEntryAt: "y" })).toBe(false);
  });
  it("latestEntryAt: max of check-in updatedAt and dose event createdAt; null when empty", () => {
    expect(latestEntryAt([], [])).toBeNull();
    expect(latestEntryAt([{ updatedAt: "2026-12-01T10:00:00.000Z" }, { updatedAt: "2026-12-03T10:00:00.000Z" }], [{ createdAt: "2026-12-02T10:00:00.000Z" }])).toBe("2026-12-03T10:00:00.000Z");
    expect(latestEntryAt([{ updatedAt: "2026-12-01T10:00:00.000Z" }], [{ createdAt: "2026-12-05T10:00:00.000Z" }])).toBe("2026-12-05T10:00:00.000Z");
  });
});
