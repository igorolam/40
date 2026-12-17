import { useEffect, useMemo, useRef, useState } from "react";
import {
  BLEEDING_INTENSITIES,
  countGraphemes,
  deriveItemState,
  dueItemsOn,
  emptyCheckIn,
  nextPatchSite,
  PATCH_SITES,
  SEVERITY_LEVELS,
  SYMPTOMS,
  symptomLabel,
  withAdherence,
  withAllTaken,
  withBleeding,
  withNightWakings,
  withNote,
  withSeverity,
  withWoke3am,
  type DailyCheckIn,
  type HrtRegimenItem,
  type PatchSite,
  type Severity,
  type UserProfile,
} from "@app/core";
import { createAutosaver, type Autosaver } from "../lib/autosave.ts";
import { useCivilToday } from "../state/useCivilToday.ts";
import { useVault } from "../state/vault.tsx";
import { DoseText } from "../ui/DoseText.tsx";
import { ScreenTitle } from "../ui/Heading.tsx";
import { formatCivil, useT } from "../ui/i18n.tsx";
import { btnPrimary, btnSecondary, card, chip, field, legend, hiddenInput } from "../ui/styles.ts";

type SaveState = "idle" | "saving" | "saved";
const ADHERENCE = ["taken", "late", "missed"] as const;

const isPatchItem = (item: HrtRegimenItem, form: string | undefined) => form === "patch" || item.patchDays !== undefined;

/** The 5-second check-in (SDD §5.2, G2-1/G2-5/G2-9). */
export function Today({ profile }: { profile: UserProfile }) {
  const { t, tk, f, locale } = useT();
  const vault = useVault();
  const date = useCivilToday();
  const [draft, setDraft] = useState<DailyCheckIn | null>(null);
  const draftRef = useRef<DailyCheckIn | null>(null);
  const [extraIds, setExtraIds] = useState<string[]>([]);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [siteChoice, setSiteChoice] = useState<Record<string, PatchSite>>({});

  const { saveCheckIn, loadCheckIn, reportIssue, clearIssue } = vault; // stable identities
  const [saver] = useState<Autosaver<DailyCheckIn>>(() =>
    createAutosaver<DailyCheckIn>({
      save: (c) => saveCheckIn({ ...c, updatedAt: new Date().toISOString() }),
      onSaved: () => {
        setSaveState("saved");
        clearIssue();
      },
      onError: (e) => {
        setSaveState("idle");
        reportIssue(e);
      },
    }),
  );

  // Flush immediately when the page is hidden or unloaded (mobile tab switch, app swipe-away).
  useEffect(() => {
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
    };
  }, [saver]);

  // Load the day's record; on midnight rollover flush the previous day first.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await saver.flush();
      const existing = await loadCheckIn(date);
      if (cancelled) return;
      const next = existing ?? emptyCheckIn(date, new Date().toISOString());
      draftRef.current = next;
      setDraft(next);
      setExtraIds([]);
      setSiteChoice({});
      setSaveState(existing ? "saved" : "idle");
    })();
    return () => {
      cancelled = true;
    };
  }, [date, saver, loadCheckIn]);

  const update = (fn: (c: DailyCheckIn) => DailyCheckIn) => {
    const cur = draftRef.current;
    if (!cur) return;
    const next = fn(cur);
    if (next === cur) return;
    draftRef.current = next;
    setDraft(next);
    setSaveState("saving");
    saver.schedule(next);
  };

  const due = useMemo(() => (profile.isOnHrt ? dueItemsOn({ items: vault.items, events: vault.events }, date) : []), [profile.isOnHrt, vault.items, vault.events, date]);

  if (!draft) {
    // Same element path (section > div > h1) as the loaded screen, so React keeps the SAME <h1>: a remount would
    // re-run ScreenTitle's focus effect after the async load and pull keyboard focus away mid-interaction.
    return (
      <section className="flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <ScreenTitle>{t("today.title")}</ScreenTitle>
        </div>
      </section>
    );
  }

  const shown = [...profile.trackedSymptomIds, ...extraIds, ...Object.keys(draft.symptoms)].filter((id, i, a) => a.indexOf(id) === i);
  const addable = SYMPTOMS.filter((s) => !shown.includes(s.id));
  const snapshotOf = (item: HrtRegimenItem) => {
    const s = deriveItemState(vault.events, item.id, date);
    return s.status === "active" ? s.snapshot : undefined;
  };
  const siteFor = (item: HrtRegimenItem): PatchSite =>
    draft.adherence.find((a) => a.regimenItemId === item.id)?.patchSiteUsed ?? siteChoice[item.id] ?? nextPatchSite(item.lastPatchSite);
  const rememberSite = (item: HrtRegimenItem, site: PatchSite) => {
    if (item.lastPatchSite !== site) void vault.updateItem({ ...item, lastPatchSite: site });
  };
  const markAllTaken = () => {
    const list = due.map((item) => ({ id: item.id, site: isPatchItem(item, snapshotOf(item)?.form) ? siteFor(item) : undefined }));
    update((c) => withAllTaken(c, list));
    for (const item of due) {
      const l = list.find((x) => x.id === item.id);
      if (l?.site) rememberSite(item, l.site);
    }
  };
  const wakings = draft.nightWakingsCount ?? 0;
  const noteLen = countGraphemes(draft.freeNote ?? "");

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <ScreenTitle>{t("today.title")}</ScreenTitle>
        <p className="text-base text-muted" data-civil-date={date}>
          {formatCivil(locale, date, "long")}
        </p>
        <p role="status" className="min-h-6 text-sm text-muted">
          {saveState === "saved" ? t("today.saved") : saveState === "saving" ? t("today.saving") : ""}
        </p>
      </div>

      <section aria-labelledby="symptoms-h" className="flex flex-col gap-4">
        <h2 id="symptoms-h" className="text-lg font-bold text-ink">
          {t("today.symptoms.title")}
        </h2>
        {shown.length === 0 && <p className="text-base text-muted">{t("today.symptoms.empty")}</p>}
        {shown.map((id) => (
          <fieldset key={id}>
            <legend className={legend}>{symptomLabel(locale, id)}</legend>
            <div className="grid grid-cols-4 gap-2">
              {SEVERITY_LEVELS.map((lvl) => (
                <label key={lvl} className={chip}>
                  <input
                    type="radio"
                    name={`sev-${id}`}
                    className={hiddenInput}
                    checked={draft.symptoms[id] === lvl}
                    onChange={() => update((c) => withSeverity(c, id, lvl as Severity))}
                  />
                  <span>{tk(`clinical.severity.${lvl}`)}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        {addable.length > 0 && (
          <div className="flex flex-col gap-2">
            <label htmlFor="add-symptom" className="text-base text-ink">
              {t("today.addSymptom")}
            </label>
            <select
              id="add-symptom"
              className={field}
              value=""
              onChange={(e) => {
                const v = e.target.value;
                if (v) setExtraIds((x) => [...x, v]);
              }}
            >
              <option value="">{t("today.addSymptom.choose")}</option>
              {addable.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label[locale]}
                </option>
              ))}
            </select>
          </div>
        )}
      </section>

      <fieldset className="flex flex-col gap-3">
        <legend className={legend}>{t("today.bleeding.legend")}</legend>
        <div className="flex flex-wrap gap-2">
          {BLEEDING_INTENSITIES.map((b) => (
            <label key={b} className={chip}>
              <input type="radio" name="bleeding" className={hiddenInput} checked={draft.bleeding.intensity === b} onChange={() => update((c) => withBleeding(c, b))} />
              <span>{tk(`today.bleeding.${b}`)}</span>
            </label>
          ))}
        </div>
        {draft.bleeding.intensity !== "none" && (
          <>
            <label className={`${chip} self-start`}>
              <input
                type="checkbox"
                className={hiddenInput}
                checked={draft.bleeding.clots === true}
                onChange={(e) => update((c) => withBleeding(c, c.bleeding.intensity, { clots: e.target.checked }))}
              />
              <span>{t("today.bleeding.clots")}</span>
            </label>
            <fieldset>
              <legend className={legend}>{t("today.bleeding.pain")}</legend>
              <div className="grid grid-cols-4 gap-2">
                {SEVERITY_LEVELS.map((lvl) => (
                  <label key={lvl} className={chip}>
                    <input
                      type="radio"
                      name="pain"
                      className={hiddenInput}
                      checked={draft.bleeding.pain === lvl}
                      onChange={() => update((c) => withBleeding(c, c.bleeding.intensity, { pain: lvl as Severity }))}
                    />
                    <span>{tk(`clinical.severity.${lvl}`)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className={legend}>{t("today.night.legend")}</legend>
        <div className="flex items-center gap-3">
          <button type="button" className={btnSecondary} aria-label={t("today.night.fewer")} disabled={wakings === 0} onClick={() => update((c) => withNightWakings(c, wakings - 1))}>
            −
          </button>
          <p className="min-w-24 text-center text-base text-ink">
            <span className="block text-2xl font-bold" aria-live="polite">
              {wakings}
            </span>
            {t("today.night.wakings")}
          </p>
          <button type="button" className={btnSecondary} aria-label={t("today.night.more")} onClick={() => update((c) => withNightWakings(c, wakings + 1))}>
            +
          </button>
        </div>
        <label className={`${chip} self-start`}>
          <input type="checkbox" className={hiddenInput} checked={draft.wokeAround3am === true} onChange={(e) => update((c) => withWoke3am(c, e.target.checked))} />
          <span>{t("today.night.woke3am")}</span>
        </label>
      </fieldset>

      {profile.isOnHrt && (
        <section aria-labelledby="hrt-h" className="flex flex-col gap-3">
          <h2 id="hrt-h" className="text-lg font-bold text-ink">
            {t("today.hrt.title")}
          </h2>
          {vault.items.length === 0 ? (
            <p className="text-base text-muted">{t("today.hrt.noItems")}</p>
          ) : due.length === 0 ? (
            <p className="text-base text-muted">{t("today.hrt.nothing")}</p>
          ) : (
            <>
              <button type="button" className={`${btnPrimary} self-start`} onClick={markAllTaken}>
                {t("today.hrt.allTaken")}
              </button>
              {due.map((item) => {
                const snap = snapshotOf(item);
                const patch = isPatchItem(item, snap?.form);
                const status = draft.adherence.find((a) => a.regimenItemId === item.id)?.status;
                const options = patch ? [...ADHERENCE, "patch_fell" as const] : ADHERENCE;
                const site = siteFor(item);
                return (
                  <fieldset key={item.id} className={card}>
                    <legend className="sr-only">{item.brandOrName}</legend>
                    <p className="mb-3 text-base font-bold text-ink" aria-hidden="true">
                      <bdi>{item.brandOrName}</bdi> {snap && <DoseText snapshot={snap} />}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {options.map((s) => (
                        <label key={s} className={chip}>
                          <input
                            type="radio"
                            name={`adh-${item.id}`}
                            className={hiddenInput}
                            checked={status === s}
                            onChange={() => {
                              update((c) => withAdherence(c, item.id, s, patch && s === "taken" ? site : undefined));
                              if (patch && s === "taken") rememberSite(item, site);
                            }}
                          />
                          <span>{tk(`adherence.${s}`)}</span>
                        </label>
                      ))}
                    </div>
                    {patch && (
                      <div className="mt-3 flex flex-col gap-1">
                        <label htmlFor={`site-${item.id}`} className="text-base text-ink">
                          {t("today.hrt.site")}
                        </label>
                        <select
                          id={`site-${item.id}`}
                          className={field}
                          value={site}
                          aria-describedby={`site-hint-${item.id}`}
                          onChange={(e) => {
                            const v = e.target.value as PatchSite;
                            setSiteChoice((m) => ({ ...m, [item.id]: v }));
                            if (status === undefined) return; // choosing a site never marks anything as taken
                            update((c) => withAdherence(c, item.id, status, v));
                            if (status === "taken") rememberSite(item, v);
                          }}
                        >
                          {PATCH_SITES.map((p) => (
                            <option key={p} value={p}>
                              {tk(`site.${p}`)}
                            </option>
                          ))}
                        </select>
                        <p id={`site-hint-${item.id}`} className="text-sm text-muted">
                          {t("today.hrt.siteHint")}
                        </p>
                      </div>
                    )}
                  </fieldset>
                );
              })}
            </>
          )}
        </section>
      )}

      <div className="flex flex-col gap-2">
        <label htmlFor="note" className="text-base text-ink">
          {t("today.note")}
        </label>
        <textarea
          id="note"
          dir="auto"
          rows={3}
          className={`${field} py-2`}
          value={draft.freeNote ?? ""}
          onChange={(e) => update((c) => withNote(c, e.target.value))}
          aria-describedby="note-count"
        />
        <p id="note-count" className="text-sm text-muted">
          <bdi dir="ltr">{f("today.note.count", { count: noteLen })}</bdi>
        </p>
      </div>
    </section>
  );
}
