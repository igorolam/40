/** CSV export with formula-injection escaping (SDD §11 E, G1-16). Input is the already-redacted ExportPayload. */
import { formatRational } from "./rational.ts";
import type { ExportPayload } from "./schema.ts";

const FORMULA_LEAD = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]/;

/** Prefix risky leading characters with `'`, then RFC 4180-quote if needed. */
export function escapeCsvCell(value: string): string {
  const safe = FORMULA_LEAD.test(value) ? `'${value}` : value;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** UTF-8 BOM so spreadsheet apps read Hebrew correctly; CRLF line endings (RFC 4180). */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return "\uFEFF" + rows.map((r) => r.map(escapeCsvCell).join(",") + "\r\n").join("");
}

const opt = (v: string | number | boolean | undefined): string => (v === undefined ? "" : String(v));

export function checkInsToCsv(p: ExportPayload): string {
  const header = ["date", "symptoms", "nightWakingsCount", "wokeAround3am", "bleedingIntensity", "bleedingClots", "bleedingPain", "adherence", "freeNote", "updatedAt"];
  const rows = p.checkIns.map((c) => [
    c.date,
    Object.entries(c.symptoms).map(([k, v]) => `${k}=${v}`).join(";"),
    opt(c.nightWakingsCount),
    opt(c.wokeAround3am),
    c.bleeding.intensity,
    opt(c.bleeding.clots),
    opt(c.bleeding.pain),
    c.adherence.map((a) => `${a.regimenItemId}:${a.status}${a.patchSiteUsed ? `@${a.patchSiteUsed}` : ""}`).join(";"),
    opt(c.freeNote),
    c.updatedAt,
  ]);
  return toCsv([header, ...rows]);
}

export function doseEventsToCsv(p: ExportPayload): string {
  const items = new Map(p.regimenItems.map((i) => [i.id, i] as const));
  const header = ["id", "regimenItemId", "itemName", "category", "effectiveDate", "changeType", "dose", "doseUnit", "form", "route", "scheduleType", "correctsEventId", "voidsEventId", "note", "createdAt"];
  const rows = p.doseEvents.map((e) => {
    const item = items.get(e.regimenItemId);
    const s = e.snapshot;
    return [
      e.id,
      e.regimenItemId,
      opt(item?.brandOrName),
      opt(item?.category),
      e.effectiveDate,
      e.changeType,
      s ? formatRational({ num: s.doseNumerator, den: s.doseDenominator }) : "",
      opt(s?.doseUnit),
      opt(s?.form),
      opt(s?.route),
      opt(s?.scheduleType),
      opt(e.correctsEventId),
      opt(e.voidsEventId),
      opt(e.note),
      e.createdAt,
    ];
  });
  return toCsv([header, ...rows]);
}
