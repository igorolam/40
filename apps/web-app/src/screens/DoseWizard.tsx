import { useState } from "react";
import {
  applyPreset,
  CYCLICAL_MODES,
  defaultRouteForForm,
  defaultUnitForForm,
  deriveItemState,
  DOSE_FORMS,
  DOSE_UNIT_PROFILES,
  DOSE_UNITS,
  formatDoseAmount,
  isCivilDate,
  parseDoseInput,
  REGIMEN_CATEGORIES,
  REGIMEN_PRESET_GROUPS,
  ROUTES,
  stepDose,
  suggestPatchDays,
  weekdayOf,
  type CivilDate,
  type DoseChangeEvent,
  type DoseSnapshot,
  type HrtRegimenItem,
  type RegimenCategory,
} from "@app/core";
import { useCivilToday } from "../state/useCivilToday.ts";
import { useVault } from "../state/vault.tsx";
import { ScreenTitle } from "../ui/Heading.tsx";
import { useT } from "../ui/i18n.tsx";
import { btnPrimary, btnSecondary, chip, field, legend, rowChoice, hiddenInput } from "../ui/styles.ts";

export type WizardMode =
  | { kind: "new"; category?: RegimenCategory }
  | { kind: "change"; item: HrtRegimenItem }
  | { kind: "correct"; item: HrtRegimenItem; event: DoseChangeEvent };

type Form = DoseSnapshot["form"];
type Route = DoseSnapshot["route"];
type Unit = DoseSnapshot["doseUnit"];
type Schedule = DoseSnapshot["scheduleType"];
type CyclicalMode = (typeof CYCLICAL_MODES)[number];
const SCHEDULES: readonly Schedule[] = ["daily", "twice_weekly", "cyclical", "continuous", "as_needed"];

export const newId = (): string => crypto.randomUUID();

/** Strictly increasing audit timestamps (references must point to earlier-created events). */
export function nextCreatedAt(events: readonly DoseChangeEvent[], now: Date = new Date()): string {
  const last = events.reduce((m, e) => Math.max(m, Date.parse(e.createdAt)), Number.NEGATIVE_INFINITY);
  return new Date(Math.max(now.getTime(), last + 1)).toISOString();
}

interface Draft {
  brandOrName: string;
  category: RegimenCategory | null;
  form: Form;
  route: Route;
  unit: Unit;
  amount: string;
  schedule: Schedule;
  patchDays: [number, number];
  cyclicalMode: CyclicalMode;
  cyclicalStart: string;
  cyclicalDays: string;
  date: string;
  note: string;
}
type ErrorKey = "wizard.error.category" | "wizard.error.name" | "wizard.error.amount" | "wizard.error.date" | "wizard.error.cyclical" | "wizard.error.nochange";

const initialAmount = (unit: Unit) => formatDoseAmount(DOSE_UNIT_PROFILES[unit].initial, unit);

function initialDraft(mode: WizardMode, snapshot: DoseSnapshot | undefined, today: CivilDate): Draft {
  const item = mode.kind === "new" ? undefined : mode.item;
  const base: Draft = {
    brandOrName: item?.brandOrName ?? "",
    category: item?.category ?? (mode.kind === "new" ? (mode.category ?? null) : null),
    form: "other",
    route: "other",
    unit: "other",
    amount: initialAmount("other"),
    schedule: "daily",
    patchDays: item?.patchDays ?? suggestPatchDays(weekdayOf(today)),
    cyclicalMode: item?.cyclicalMode ?? "calendar_days",
    cyclicalStart: String(item?.cyclicalStartDay ?? 1),
    cyclicalDays: String(item?.cyclicalDurationDays ?? 14),
    date: mode.kind === "correct" ? mode.event.effectiveDate : today,
    note: "",
  };
  if (!snapshot) return base;
  return {
    ...base,
    form: snapshot.form,
    route: snapshot.route,
    unit: snapshot.doseUnit,
    amount: formatDoseAmount({ num: snapshot.doseNumerator, den: snapshot.doseDenominator }, snapshot.doseUnit),
    schedule: snapshot.scheduleType,
  };
}

/** Regimen + dose-change wizard: appends ONE DoseChangeEvent per save; history is never edited (G2-3). */
export function DoseWizard({ mode, onDone }: { mode: WizardMode; onDone: () => void }) {
  const { t, tk } = useT();
  const vault = useVault();
  const today = useCivilToday();
  const current = mode.kind === "change" ? deriveItemState(vault.events, mode.item.id) : undefined;
  const baseSnapshot = mode.kind === "correct" ? mode.event.snapshot : current?.status === "active" ? current.snapshot : undefined;
  const [d, setD] = useState<Draft>(() => initialDraft(mode, baseSnapshot, today));
  const [error, setError] = useState<ErrorKey | null>(null);
  const set = (patch: Partial<Draft>) => {
    setD((x) => ({ ...x, ...patch }));
    setError(null);
  };
  const setForm = (form: Form) => {
    const unit = defaultUnitForForm(form);
    set({ form, route: defaultRouteForForm(form), unit, amount: initialAmount(unit) });
  };
  const step = (dir: 1 | -1) => {
    const cur = parseDoseInput(d.amount) ?? DOSE_UNIT_PROFILES[d.unit].initial;
    set({ amount: formatDoseAmount(stepDose(d.unit, cur, dir), d.unit) });
  };

  const save = async () => {
    const isNew = mode.kind === "new";
    if (isNew && !d.brandOrName.trim()) return setError("wizard.error.name");
    if (isNew && d.category === null) return setError("wizard.error.category");
    const dose = parseDoseInput(d.amount);
    if (!dose) return setError("wizard.error.amount");
    if (!isCivilDate(d.date)) return setError("wizard.error.date");
    const cs = Number(d.cyclicalStart);
    const cd = Number(d.cyclicalDays);
    const cyclical = d.schedule === "cyclical";
    if (cyclical && !(Number.isInteger(cs) && Number.isInteger(cd) && cs >= 1 && cs <= 28 && cd >= 1 && cd <= 28)) return setError("wizard.error.cyclical");

    const snapshot: DoseSnapshot = { doseNumerator: dose.num, doseDenominator: dose.den, doseUnit: d.unit, form: d.form, route: d.route, scheduleType: d.schedule };
    const prevItem = isNew ? undefined : mode.item;
    const { patchDays: _p, cyclicalStartDay: _s, cyclicalDurationDays: _d, cyclicalMode: _m, ...keep } = prevItem ?? ({} as Partial<HrtRegimenItem>);
    const item: HrtRegimenItem = {
      ...keep,
      id: prevItem?.id ?? newId(),
      category: prevItem?.category ?? d.category!,
      brandOrName: prevItem?.brandOrName ?? d.brandOrName.trim(),
      ...(d.schedule === "twice_weekly" ? { patchDays: d.patchDays } : {}),
      ...(cyclical ? { cyclicalStartDay: cs, cyclicalDurationDays: cd, cyclicalMode: d.cyclicalMode } : {}),
    };
    const note = d.note.trim() ? { note: d.note.trim() } : {};
    const createdAt = nextCreatedAt(vault.events);
    const date = d.date as CivilDate;

    if (mode.kind === "new") {
      if (await vault.addItem(item, { id: newId(), regimenItemId: item.id, effectiveDate: date, changeType: "initiated", snapshot, ...note, createdAt })) onDone();
      return;
    }
    const metaChanged = JSON.stringify(item) !== JSON.stringify(mode.item);
    if (mode.kind === "correct") {
      if (metaChanged && !(await vault.updateItem(item))) return;
      const e = mode.event;
      if (await vault.appendEvent({ id: newId(), regimenItemId: item.id, effectiveDate: date, changeType: e.changeType, snapshot, correctsEventId: e.id, ...note, createdAt })) onDone();
      return;
    }
    const prev = baseSnapshot;
    const doseChanged = !prev || JSON.stringify(prev) !== JSON.stringify(snapshot);
    if (!doseChanged && !metaChanged) return setError("wizard.error.nochange");
    if (metaChanged && !(await vault.updateItem(item))) return;
    if (doseChanged) {
      const formChanged = !prev || prev.form !== snapshot.form || prev.route !== snapshot.route || prev.doseUnit !== snapshot.doseUnit;
      const changeType = formChanged ? "form_changed" : "dose_changed";
      if (!(await vault.appendEvent({ id: newId(), regimenItemId: item.id, effectiveDate: date, changeType, snapshot, ...note, createdAt }))) return;
    }
    onDone();
  };

  const title = mode.kind === "new" ? t("wizard.title.new") : mode.kind === "change" ? t("wizard.title.change") : t("wizard.title.correct");
  return (
    <section className="flex flex-col gap-5">
      <ScreenTitle>{title}</ScreenTitle>
      {mode.kind === "new" ? (
        <>
          <section aria-labelledby="quick-h" className="flex flex-col gap-3">
            <h2 id="quick-h" className="text-lg font-bold text-ink">
              {t("wizard.quick")}
            </h2>
            <p className="text-base text-muted">{t("wizard.presetNote")}</p>
            {REGIMEN_PRESET_GROUPS.map((g) => (
              <div key={g.list} className="flex flex-col gap-2">
                <h3 className="text-base font-bold text-ink">{tk(`wizard.group.${g.list}`)}</h3>
                <div className="flex flex-wrap gap-2">
                  {g.presets.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`${btnSecondary} aria-pressed:border-sage-strong aria-pressed:bg-sage-strong aria-pressed:text-on-sage`}
                      aria-pressed={d.brandOrName === p.name}
                      onClick={() => {
                        const next = applyPreset({ brandOrName: d.brandOrName, form: d.form }, p);
                        if (next.form !== d.form) setForm(next.form);
                        set({ brandOrName: next.brandOrName });
                      }}
                    >
                      <bdi>{p.name}</bdi>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </section>
          <div className="flex flex-col gap-2">
            <label htmlFor="w-name" className={legend}>
              {t("wizard.name")}
            </label>
            <input id="w-name" dir="auto" className={field} value={d.brandOrName} maxLength={80} onChange={(e) => set({ brandOrName: e.target.value })} />
          </div>
          <fieldset>
            <legend className={legend}>{t("wizard.category")}</legend>
            <div className="grid grid-cols-2 gap-2">
              {REGIMEN_CATEGORIES.map((c) => (
                <label key={c} className={chip}>
                  <input type="radio" name="category" className={hiddenInput} checked={d.category === c} onChange={() => set({ category: c })} />
                  <span>{tk(`category.${c}`)}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </>
      ) : (
        <p className="text-lg font-bold text-ink">
          <bdi>{mode.item.brandOrName}</bdi> · {tk(`category.${mode.item.category}`)}
        </p>
      )}

      <div className="grid gap-4">
        <Select id="w-form" label={t("wizard.form")} value={d.form} options={DOSE_FORMS} optionLabel={(v) => tk(`form.${v}`)} onChange={(v) => setForm(v)} />
        <Select id="w-route" label={t("wizard.route")} value={d.route} options={ROUTES} optionLabel={(v) => tk(`route.${v}`)} onChange={(v) => set({ route: v })} />
        <Select
          id="w-unit"
          label={t("wizard.unit")}
          value={d.unit}
          options={DOSE_UNITS}
          optionLabel={(v) => tk(`unitName.${v}`)}
          onChange={(v) => set({ unit: v, amount: initialAmount(v) })}
        />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className={legend}>{t("wizard.dose")}</legend>
        <div className="flex items-end gap-3">
          <button type="button" className={`${btnSecondary} text-xl`} aria-label={t("wizard.decrease")} onClick={() => step(-1)}>
            −
          </button>
          <div className="flex flex-1 flex-col gap-1">
            <label htmlFor="w-amount" className="text-base text-ink">
              {t("wizard.amount")}
            </label>
            <input id="w-amount" dir="ltr" inputMode="decimal" className={`${field} text-center`} value={d.amount} onChange={(e) => set({ amount: e.target.value })} />
          </div>
          <button type="button" className={`${btnSecondary} text-xl`} aria-label={t("wizard.increase")} onClick={() => step(1)}>
            +
          </button>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className={legend}>{t("wizard.schedule")}</legend>
        <div className="flex flex-col gap-2">
          {SCHEDULES.map((s) => (
            <label key={s} className={rowChoice}>
              <input type="radio" name="schedule" className={hiddenInput} checked={d.schedule === s} onChange={() => set({ schedule: s })} />
              <span>{tk(`schedule.${s}`)}</span>
            </label>
          ))}
        </div>
        {d.schedule === "twice_weekly" && (
          <div className="grid gap-3">
            <Select
              id="w-pd1"
              label={t("wizard.patchDay1")}
              value={String(d.patchDays[0])}
              options={["0", "1", "2", "3", "4", "5", "6"] as const}
              optionLabel={(v) => tk(`weekday.${v}`)}
              onChange={(v) => set({ patchDays: suggestPatchDays(Number(v)) })}
            />
            <Select
              id="w-pd2"
              label={t("wizard.patchDay2")}
              value={String(d.patchDays[1])}
              options={(["0", "1", "2", "3", "4", "5", "6"] as const).filter((v) => Number(v) !== d.patchDays[0])}
              optionLabel={(v) => tk(`weekday.${v}`)}
              onChange={(v) => set({ patchDays: [d.patchDays[0], Number(v)] })}
            />
            <p className="text-base text-muted">{t("wizard.patchHint")}</p>
          </div>
        )}
        {d.schedule === "cyclical" && (
          <div className="flex flex-col gap-3">
            <fieldset>
              <legend className={legend}>{t("wizard.cyclical.mode")}</legend>
              <div className="flex flex-col gap-2">
                {(["cycle_days", "calendar_days"] as const).map((m) => (
                  <label key={m} className={rowChoice}>
                    <input type="radio" name="cyclicalMode" className={hiddenInput} checked={d.cyclicalMode === m} onChange={() => set({ cyclicalMode: m })} />
                    <span>{tk(`wizard.cyclical.${m}`)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid grid-cols-2 gap-3">
              <NumberField id="w-cs" label={t("wizard.cyclical.start")} value={d.cyclicalStart} onChange={(v) => set({ cyclicalStart: v })} />
              <NumberField id="w-cd" label={t("wizard.cyclical.days")} value={d.cyclicalDays} onChange={(v) => set({ cyclicalDays: v })} />
            </div>
          </div>
        )}
      </fieldset>

      <div className="flex flex-col gap-2">
        <label htmlFor="w-date" className={legend}>
          {mode.kind === "new" ? t("wizard.date.start") : t("wizard.date.effective")}
        </label>
        <input id="w-date" type="date" dir="ltr" className={field} value={d.date} max="2100-12-31" onChange={(e) => set({ date: e.target.value })} />
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="w-note" className={legend}>
          {t("wizard.note")}
        </label>
        <textarea id="w-note" dir="auto" rows={2} maxLength={280} className={`${field} py-2`} value={d.note} onChange={(e) => set({ note: e.target.value })} />
      </div>

      <p role="status" className="min-h-6 text-base text-clay">
        {error ? t(error) : ""}
      </p>
      <div className="flex flex-wrap gap-3">
        <button type="button" className={btnPrimary} onClick={() => void save()}>
          {t("wizard.save")}
        </button>
        <button type="button" className={btnSecondary} onClick={onDone}>
          {t("wizard.cancel")}
        </button>
      </div>
    </section>
  );
}

function Select<T extends string>(p: { id: string; label: string; value: T; options: readonly T[]; optionLabel: (v: T) => string; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={p.id} className="text-base text-ink">
        {p.label}
      </label>
      <select id={p.id} className={field} value={p.value} onChange={(e) => p.onChange(e.target.value as T)}>
        {p.options.map((o) => (
          <option key={o} value={o}>
            {p.optionLabel(o)}
          </option>
        ))}
      </select>
    </div>
  );
}

function NumberField(p: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={p.id} className="text-base text-ink">
        {p.label}
      </label>
      <input id={p.id} type="number" min={1} max={28} inputMode="numeric" dir="ltr" className={field} value={p.value} onChange={(e) => p.onChange(e.target.value)} />
    </div>
  );
}

