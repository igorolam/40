import { describe, expect, it } from "vitest";
import { checkInsToCsv, doseEventsToCsv, escapeCsvCell, toCsv } from "./csv.ts";
import { buildExportPayload } from "./exportData.ts";
import { makeCheckIn, makeEvent, makeItem, makeProfile, snap } from "./testing/fixtures.ts";

describe("csv: formula-injection escaping (G1-16)", () => {
  it.each(["=", "+", "-", "@", "\t", "\r"])("csv: cell starting with %j is prefixed with '", (lead) => {
    const out = escapeCsvCell(`${lead}SUM(A1:A9)`);
    expect(out.replace(/^"/, "").startsWith(`'${lead}`)).toBe(true);
  });
  it("csv: classic payloads neutralised", () => {
    expect(escapeCsvCell("=HYPERLINK(\"http://x\",\"y\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\",\"\"y\"\")\"");
    expect(escapeCsvCell("@SUM(1)")).toBe("'@SUM(1)");
    expect(escapeCsvCell("-2+3")).toBe("'-2+3");
    expect(escapeCsvCell("+972")).toBe("'+972");
    expect(escapeCsvCell("\tcmd")).toBe("'\tcmd");
    expect(escapeCsvCell("\r=1")).toBe("\"'\r=1\"");
  });
  it("csv: safe cells untouched; RFC 4180 quoting for , \" \\n \\r", () => {
    expect(escapeCsvCell("hello")).toBe("hello");
    expect(escapeCsvCell("")).toBe("");
    expect(escapeCsvCell("a=b")).toBe("a=b");
    expect(escapeCsvCell("שלום, עולם")).toBe('"שלום, עולם"');
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvCell("line1\nline2")).toBe('"line1\nline2"');
  });
  it("csv: toCsv joins with CRLF and starts with a UTF-8 BOM for spreadsheet Hebrew support", () => {
    expect(toCsv([["a", "b"], ["=1", "x,y"]])).toBe("\uFEFFa,b\r\n'=1,\"x,y\"\r\n");
    expect(toCsv([])).toBe("\uFEFF");
  });
  it("csv: check-ins and dose events export with exact rational doses and escaped free text", () => {
    const payload = buildExportPayload(
      {
        profile: makeProfile(),
        regimenItems: [makeItem({ id: "est" })],
        doseEvents: [
          makeEvent({ id: "e1", note: "=cmd|' /C calc'!A0", createdAt: "2026-01-01T08:00:00.000Z" }),
          { id: "s1", regimenItemId: "est", effectiveDate: "2026-02-01" as never, changeType: "stopped", createdAt: "2026-02-01T08:00:00.000Z" },
        ],
        checkIns: [
          makeCheckIn("2026-01-02", {
            symptoms: { hot_flush: 2, sleep: 1 },
            nightWakingsCount: 2,
            wokeAround3am: true,
            bleeding: { intensity: "spotting", clots: false, pain: 1 },
            adherence: [{ regimenItemId: "est", status: "taken" }, { regimenItemId: "est", status: "patch_fell", patchSiteUsed: "thigh_left" }],
            freeNote: "+1 felt fine",
          }),
          makeCheckIn("2026-01-03"),
        ],
      },
      "2026-12-17T10:00:00.000Z",
    );
    expect(checkInsToCsv(payload)).toBe(
      "\uFEFFdate,symptoms,nightWakingsCount,wokeAround3am,bleedingIntensity,bleedingClots,bleedingPain,adherence,freeNote,updatedAt\r\n" +
        "2026-01-02,hot_flush=2;sleep=1,2,true,spotting,false,1,est:taken;est:patch_fell@thigh_left,'+1 felt fine,2026-01-02T20:00:00.000Z\r\n" +
        "2026-01-03,,,,none,,,,,2026-01-03T20:00:00.000Z\r\n",
    );
    expect(doseEventsToCsv(payload)).toBe(
      "\uFEFFid,regimenItemId,itemName,category,effectiveDate,changeType,dose,doseUnit,form,route,scheduleType,correctsEventId,voidsEventId,note,createdAt\r\n" +
        "e1,est,Oestrogel,estrogen,2026-01-01,initiated,3/2,pump,gel,transdermal,daily,,,\"'=cmd|' /C calc'!A0\",2026-01-01T08:00:00.000Z\r\n" +
        "s1,est,Oestrogel,estrogen,2026-02-01,stopped,,,,,,,,,2026-02-01T08:00:00.000Z\r\n",
    );
    void snap;
  });
});
