/** Brand-independent export file names: `journal-<kind>-YYYY-MM-DD.<ext>` (civil date of the device). */
export const exportFileName = (kind: "backup" | "export" | "check-ins" | "dose-changes", today: string, ext: "enc" | "json" | "csv") =>
  `journal-${kind}-${today}.${ext}`;
