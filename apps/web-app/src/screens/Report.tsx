import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  buildReportModel,
  countGraphemes,
  isWithinGraphemeLimit,
  REPORT_LIMITS,
  REPORT_RANGES,
  resolveReportPeriod,
  type DailyCheckIn,
  type ReportBlock,
  type ReportModel,
  type ReportRange,
  type RichText,
  type UserProfile,
} from "@app/core";
import { createAutosaver, type Autosaver } from "../lib/autosave.ts";
import { downloadBlob } from "../lib/download.ts";
import { UnlockCard } from "./UnlockCard.tsx";
import { useCivilToday } from "../state/useCivilToday.ts";
import { useVault } from "../state/vault.tsx";
import { ScreenTitle } from "../ui/Heading.tsx";
import { useT } from "../ui/i18n.tsx";
import { btnPrimary, card, chip, field, hiddenInput, legend } from "../ui/styles.ts";

const NOTE_MAX = 1000; // UserProfileSchema: priorLabNotes / otherMedsAndHistory
const QUESTION_MAX = 280; // UserProfileSchema: doctorQuestions[] (FREE_NOTE_MAX_GRAPHEMES)

interface Notes {
  readonly labs: string;
  readonly meds: string;
  readonly questions: readonly [string, string, string];
}

const notesOf = (p: UserProfile): Notes => ({
  labs: p.priorLabNotes ?? "",
  meds: p.otherMedsAndHistory ?? "",
  questions: [p.doctorQuestions[0] ?? "", p.doctorQuestions[1] ?? "", p.doctorQuestions[2] ?? ""],
});

/** Empty fields are omitted (never stored as ""); empty questions are dropped, the rest keep their order. */
function withNotes(p: UserProfile, n: Notes): UserProfile {
  const { priorLabNotes: _l, otherMedsAndHistory: _m, ...rest } = p;
  return {
    ...rest,
    ...(n.labs !== "" ? { priorLabNotes: n.labs } : {}),
    ...(n.meds !== "" ? { otherMedsAndHistory: n.meds } : {}),
    doctorQuestions: n.questions.filter((q) => q.trim() !== "").slice(0, REPORT_LIMITS.questions),
  };
}

/** `ltr` spans are isolated left-to-right; user free text (`auto`) takes its own first-strong direction (M3-D7). */
function Rich({ rt }: { rt: RichText }) {
  return (
    <>
      {rt.map((s, i) =>
        s.iso === "ltr" ? (
          <bdi key={i} dir="ltr">
            {s.text}
          </bdi>
        ) : s.iso === "auto" ? (
          <bdi key={i}>{s.text}</bdi>
        ) : (
          <Fragment key={i}>{s.text}</Fragment>
        ),
      )}
    </>
  );
}

function Block({ b }: { b: ReportBlock }) {
  switch (b.kind) {
    case "para":
      return (
        <p dir={b.auto ? "auto" : undefined} className={`whitespace-pre-line break-words text-base ${b.tone === "muted" ? "text-muted" : "text-ink"} ${b.tone === "strong" ? "font-bold" : ""}`}>
          <Rich rt={b.text} />
        </p>
      );
    case "subheading":
      return (
        <h3 className="mt-2 text-base font-bold text-ink">
          <Rich rt={b.text} />
        </h3>
      );
    case "fields":
      return (
        <dl className="flex flex-col gap-1 text-base text-ink">
          {b.rows.map((r) => (
            <div key={r.label} className="flex flex-wrap gap-x-2">
              <dt className="font-bold">{r.label}:</dt>
              <dd>
                <Rich rt={r.value} />
              </dd>
            </div>
          ))}
        </dl>
      );
    case "list": {
      const items = b.items.map((it, i) => (
        <li key={i} dir={b.auto ? "auto" : undefined} className="break-words">
          <Rich rt={it} />
        </li>
      ));
      return b.ordered ? <ol className="list-decimal ps-6 text-base text-ink">{items}</ol> : <ul className="list-disc ps-6 text-base text-ink">{items}</ul>;
    }
    case "grid":
      return (
        <ul className="grid grid-cols-1 gap-x-4 gap-y-1 text-base text-ink sm:grid-cols-2">
          {b.items.map((it, i) => (
            <li key={i}>
              <Rich rt={it} />
            </li>
          ))}
        </ul>
      );
    case "table":
      return (
        <table className="w-full table-fixed border-collapse text-sm text-ink">
          <caption className="text-start text-base font-bold">{b.caption}</caption>
          <thead>
            <tr className="border-b border-field">
              {b.head.map((h, i) => (
                <th key={i} scope="col" className="break-words px-1 py-2 text-start align-bottom font-bold">
                  <Rich rt={h} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.rows.map((r, i) => (
              <tr key={i} className="border-b border-decor">
                {r.map((c, j) => (
                  <td key={j} className="whitespace-pre-line break-words px-1 py-2 align-top">
                    <Rich rt={c} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
  }
}

/** Accessible semantic twin of the PDF (ADR-004 §6): the same model, as headings, lists and real tables. */
function Preview({ model, label }: { model: ReportModel; label: string }) {
  return (
    <section aria-labelledby="report-preview-label" className={`${card} flex flex-col gap-4`}>
      <p id="report-preview-label" className="text-sm font-bold uppercase tracking-wide text-muted">
        {label}
      </p>
      {model.sections.map((s) => (
        <div key={s.id} className="flex flex-col gap-2">
          <h2 className={s.id === "header" ? "text-xl font-bold text-ink" : "border-b border-field pb-1 text-lg font-bold text-ink"}>
            <Rich rt={s.title} />
          </h2>
          {s.blocks.map((b, i) => (
            <Block key={i} b={b} />
          ))}
        </div>
      ))}
      <p className="border-t border-field pt-3 text-base font-bold text-ink">
        <Rich rt={model.safetyFooter} />
      </p>
    </section>
  );
}

function Counter({ id, count, max }: { id: string; count: number; max: number }) {
  const { f } = useT();
  return (
    <p id={id} className="text-sm text-muted">
      <bdi dir="ltr">{f("report.edit.count", { count, max })}</bdi>
    </p>
  );
}

type PdfState = "idle" | "generating" | "downloaded" | "error";

const loadPdfModule = () => import("../pdf/pdf.ts");

/** Doctor Report (SDD §5.4, ADR-004): range, notes to bring, semantic preview, lazy 1-page PDF. */
export function Report({ profile }: { profile: UserProfile }) {
  const { t, tk, locale } = useT();
  const vault = useVault();
  const today = useCivilToday();
  const [range, setRange] = useState<ReportRange>("90d");
  const [notes, setNotes] = useState<Notes>(() => notesOf(profile));
  const [checkIns, setCheckIns] = useState<readonly DailyCheckIn[] | null>(null);
  const [pdf, setPdf] = useState<PdfState>("idle");

  const { saveProfile, loadCheckInsBetween } = vault;
  // The autosaver is created once; it reads the latest profile + save function through this ref (set in an effect).
  const latest = useRef({ profile, saveProfile });
  useEffect(() => {
    latest.current = { profile, saveProfile };
  }, [profile, saveProfile]);
  const saverRef = useRef<Autosaver<Notes> | null>(null);
  useEffect(() => {
    const saver = createAutosaver<Notes>({
      save: async (n) => {
        const { profile: p, saveProfile: save } = latest.current;
        if (!(await save(withNotes(p, n)))) throw new Error("profile not saved");
      },
    });
    saverRef.current = saver;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") void saver.flush();
    };
    const onPageHide = () => void saver.flush();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      void saver.flush(); // leaving the tab
      saverRef.current = null;
    };
  }, []);

  // Warm the lazy engine + fonts while the person reads the preview (still lazy: only once this tab is open).
  useEffect(() => {
    const warm = () => void loadPdfModule().then((m) => m.preloadFonts()).catch(() => undefined);
    if (typeof requestIdleCallback === "function") {
      const id = requestIdleCallback(warm, { timeout: 1500 });
      return () => cancelIdleCallback(id);
    }
    const id = setTimeout(warm, 300);
    return () => clearTimeout(id);
  }, []);

  const period = useMemo(() => resolveReportPeriod(range, today, vault.events), [range, today, vault.events]);
  useEffect(() => {
    let cancelled = false;
    void loadCheckInsBetween(period.from, period.to).then(
      (rows) => !cancelled && setCheckIns(rows),
      () => !cancelled && setCheckIns([]),
    );
    return () => {
      cancelled = true;
    };
  }, [period.from, period.to, loadCheckInsBetween]);

  const model = useMemo(
    () =>
      checkIns === null
        ? null
        : buildReportModel({ locale, today, range, profile: withNotes(profile, notes), items: vault.items, events: vault.events, checkIns }),
    [checkIns, locale, today, range, profile, notes, vault.items, vault.events],
  );

  const edit = (next: Notes) => {
    setNotes(next);
    saverRef.current?.schedule(next);
  };
  const setNote = (key: "labs" | "meds", value: string) => {
    if (isWithinGraphemeLimit(value, NOTE_MAX)) edit({ ...notes, [key]: value });
  };
  const setQuestion = (i: 0 | 1 | 2, value: string) => {
    if (!isWithinGraphemeLimit(value, QUESTION_MAX)) return;
    const q = [...notes.questions] as [string, string, string];
    q[i] = value;
    edit({ ...notes, questions: q });
  };

  const download = async () => {
    if (!model || pdf === "generating" || gated) return;
    setPdf("generating");
    try {
      void saverRef.current?.flush();
      downloadBlob(await (await loadPdfModule()).generateReportPdf(model), model.fileName);
      setPdf("downloaded");
    } catch {
      setPdf("error");
    }
  };

  const gated = vault.licenseStatus === "trial_expired"; // G4-6: only a NEW PDF download is gated
  const status: Record<PdfState, string> = { idle: "", generating: t("report.generating"), downloaded: t("report.downloaded"), error: t("report.error") };

  return (
    <section className="flex flex-col gap-6">
      <ScreenTitle>{t("report.title")}</ScreenTitle>

      <fieldset className="flex flex-col">
        <legend className={legend}>{t("report.range.legend")}</legend>
        <div className="grid grid-cols-2 gap-2">
          {REPORT_RANGES.map((r) => (
            <label key={r} className={chip}>
              <input type="radio" name="report-range" value={r} checked={range === r} onChange={() => setRange(r)} className={hiddenInput} />
              {tk(`report.range.${r}`)}
            </label>
          ))}
        </div>
        {period.fallback && <p className="mt-2 text-base text-muted">{t("report.range.sinceChangeFallback")}</p>}
      </fieldset>

      <div className={`${card} flex flex-col gap-4`}>
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-bold text-ink">{t("report.edit.title")}</h2>
          <p className="text-base text-muted">{t("report.edit.hint")}</p>
        </div>
        {(["labs", "meds"] as const).map((k) => (
          <div key={k} className="flex flex-col gap-2">
            <label htmlFor={`report-${k}`} className="text-base text-ink">
              {t(k === "labs" ? "report.notes.labs" : "report.notes.meds")}
            </label>
            <textarea
              id={`report-${k}`}
              dir="auto"
              rows={3}
              className={`${field} py-2`}
              value={notes[k]}
              onChange={(e) => setNote(k, e.target.value)}
              aria-describedby={`report-${k}-count`}
            />
            <Counter id={`report-${k}-count`} count={countGraphemes(notes[k])} max={NOTE_MAX} />
          </div>
        ))}
        <fieldset className="flex flex-col gap-3">
          <legend className={legend}>{t("report.notes.questions")}</legend>
          {([0, 1, 2] as const).map((i) => (
            <div key={i} className="flex flex-col gap-2">
              <label htmlFor={`report-q${i + 1}`} className="text-base text-ink">
                {t("report.edit.question").replace("{n}", String(i + 1))}
              </label>
              <input
                id={`report-q${i + 1}`}
                type="text"
                dir="auto"
                className={field}
                value={notes.questions[i]}
                onChange={(e) => setQuestion(i, e.target.value)}
                aria-describedby={`report-q${i + 1}-count`}
              />
              <Counter id={`report-q${i + 1}-count`} count={countGraphemes(notes.questions[i])} max={QUESTION_MAX} />
            </div>
          ))}
        </fieldset>
      </div>

      {gated ? (
        <UnlockCard />
      ) : (
        <div className="flex flex-col gap-2">
          <button type="button" className={btnPrimary} onClick={() => void download()} disabled={!model} aria-busy={pdf === "generating"}>
            {t("report.download")}
          </button>
          <p role="status" className="min-h-6 text-base text-ink">
            {status[pdf]}
          </p>
        </div>
      )}

      {model && <Preview model={model} label={t("report.preview.title")} />}
    </section>
  );
}

