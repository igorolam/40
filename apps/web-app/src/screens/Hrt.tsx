import { useState } from "react";
import {
  byCreatedAt,
  deriveItemState,
  eventStatuses,
  type DoseChangeEvent,
  type HrtRegimenItem,
  type UserProfile,
} from "@app/core";
import { useCivilToday } from "../state/useCivilToday.ts";
import { useVault } from "../state/vault.tsx";
import { DoseText } from "../ui/DoseText.tsx";
import { ScreenTitle } from "../ui/Heading.tsx";
import { formatCivil, useT } from "../ui/i18n.tsx";
import { btnPrimary, btnQuiet, btnSecondary, card } from "../ui/styles.ts";
import { DoseWizard, nextCreatedAt, newId, type WizardMode } from "./DoseWizard.tsx";

/** HRT regimen manager (SDD §5.3). Gentle mode keeps this tab calm and optional (M2-D1). */
export function Hrt({ profile }: { profile: UserProfile }) {
  const { t } = useT();
  const vault = useVault();
  const [wizard, setWizard] = useState<WizardMode | null>(null);

  if (wizard) return <DoseWizard mode={wizard} onDone={() => setWizard(null)} />;

  const startTracking = async () => {
    if (await vault.saveProfile({ ...profile, isOnHrt: true })) setWizard({ kind: "new" });
  };

  return (
    <section className="flex flex-col gap-5">
      <ScreenTitle>{t("hrt.title")}</ScreenTitle>
      {!profile.isOnHrt && (
        <div className={`${card} flex flex-col gap-3`}>
          <p className="text-base text-ink">{t("hrt.gentle.body")}</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className={btnPrimary} onClick={() => void startTracking()}>
              {t("hrt.gentle.start")}
            </button>
            <button type="button" className={btnSecondary} onClick={() => setWizard({ kind: "new", category: "supplement" })}>
              {t("hrt.gentle.supplement")}
            </button>
          </div>
        </div>
      )}
      {profile.isOnHrt && vault.items.length === 0 && <p className="text-base text-muted">{t("hrt.empty")}</p>}
      {vault.items.map((item) => (
        <ItemCard key={item.id} item={item} onWizard={setWizard} />
      ))}
      {profile.isOnHrt && (
        <div className="flex flex-wrap gap-3">
          <button type="button" className={btnPrimary} onClick={() => setWizard({ kind: "new" })}>
            {t("hrt.add")}
          </button>
          <button type="button" className={btnQuiet} onClick={() => void vault.saveProfile({ ...profile, isOnHrt: false })}>
            {t("hrt.gentle.pause")}
          </button>
        </div>
      )}
    </section>
  );
}

function ItemCard({ item, onWizard }: { item: HrtRegimenItem; onWizard: (m: WizardMode) => void }) {
  const { t, tk, f, locale } = useT();
  const vault = useVault();
  const today = useCivilToday();
  const [confirmStop, setConfirmStop] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const state = deriveItemState(vault.events, item.id);
  const nowState = deriveItemState(vault.events, item.id, today);
  const date = (d: string) => formatCivil(locale, d, "short");

  const stop = async () => {
    const e: DoseChangeEvent = { id: newId(), regimenItemId: item.id, effectiveDate: today, changeType: "stopped", createdAt: nextCreatedAt(vault.events) };
    if (await vault.appendEvent(e)) setConfirmStop(false);
  };

  return (
    <article className={`${card} flex flex-col gap-2`} aria-labelledby={`item-${item.id}`}>
      <h2 id={`item-${item.id}`} className="text-lg font-bold text-ink">
        <bdi>{item.brandOrName}</bdi>
      </h2>
      <p className="text-base text-muted">{tk(`category.${item.category}`)}</p>
      {state.status === "active" && (
        <>
          <p className="text-base text-ink">
            <DoseText snapshot={state.snapshot} /> · {tk(`form.${state.snapshot.form}`)} · {tk(`schedule.${state.snapshot.scheduleType}`)}
          </p>
          {state.snapshot.scheduleType === "twice_weekly" && item.patchDays && (
            <p className="text-base text-muted">{f("hrt.patchDays", { days: item.patchDays.map((d) => tk(`weekday.${d}`)).join(", ") })}</p>
          )}
          {state.snapshot.scheduleType === "cyclical" && item.cyclicalStartDay !== undefined && item.cyclicalDurationDays !== undefined && (
            <p className="text-base text-muted">
              {f(item.cyclicalMode === "cycle_days" ? "hrt.cyclical.cycle_days" : "hrt.cyclical.calendar_days", {
                from: item.cyclicalStartDay,
                to: item.cyclicalStartDay + item.cyclicalDurationDays - 1,
              })}
            </p>
          )}
          <p className="text-base text-muted">
            {nowState.status === "not_started" ? f("hrt.startsOn", { date: date(state.since) }) : f("hrt.since", { date: date(state.since) })}
          </p>
        </>
      )}
      {state.status === "stopped" && <p className="text-base text-muted">{f("hrt.stoppedOn", { date: date(state.since) })}</p>}
      <div className="flex flex-wrap gap-2 pt-1">
        {state.status === "active" && (
          <>
            <button type="button" className={btnSecondary} onClick={() => onWizard({ kind: "change", item })}>
              {t("hrt.change")}
            </button>
            <button type="button" className={btnSecondary} onClick={() => setConfirmStop(true)}>
              {t("hrt.stop")}
            </button>
          </>
        )}
        <button type="button" className={btnQuiet} aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>
          {t("hrt.history")}
        </button>
      </div>
      {confirmStop && (
        <div className="flex flex-col gap-2 rounded-xl border border-field p-3" role="group" aria-label={t("hrt.stop.question")}>
          <p className="text-base text-ink">{t("hrt.stop.question")}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} onClick={() => void stop()}>
              {t("hrt.stop.confirm")}
            </button>
            <button type="button" className={btnSecondary} onClick={() => setConfirmStop(false)}>
              {t("hrt.keep")}
            </button>
          </div>
        </div>
      )}
      {showHistory && <History item={item} onWizard={onWizard} />}
    </article>
  );
}

function History({ item, onWizard }: { item: HrtRegimenItem; onWizard: (m: WizardMode) => void }) {
  const { t, tk, f, locale } = useT();
  const vault = useVault();
  const [confirmUndo, setConfirmUndo] = useState<string | null>(null);
  const status = eventStatuses(vault.events);
  const list = vault.events.filter((e) => e.regimenItemId === item.id).sort(byCreatedAt).reverse();

  const undo = async (target: DoseChangeEvent) => {
    const e: DoseChangeEvent = {
      id: newId(),
      regimenItemId: item.id,
      effectiveDate: target.effectiveDate,
      changeType: "stopped", // void events are pure meta-events (no snapshot), M1 convention
      voidsEventId: target.id,
      createdAt: nextCreatedAt(vault.events),
    };
    if (await vault.appendEvent(e)) setConfirmUndo(null);
  };

  return (
    <ol className="flex flex-col gap-2 border-t border-decor pt-3">
      {list.map((e) => {
        const s = status.get(e.id);
        const meta = e.voidsEventId !== undefined;
        const label = meta ? t("hrt.event.void") : e.correctsEventId !== undefined ? t("hrt.event.correction") : tk(`hrt.event.${e.changeType}`);
        return (
          <li key={e.id} className="flex flex-col gap-1 rounded-xl border border-decor p-3">
            <p className="text-base text-ink">
              <span className="font-bold">{label}</span> · {f("hrt.effective", { date: formatCivil(locale, e.effectiveDate, "short") })}
            </p>
            {e.snapshot && (
              <p className="text-base text-ink">
                <DoseText snapshot={e.snapshot} /> · {tk(`form.${e.snapshot.form}`)}
              </p>
            )}
            {s !== "active" && <p className="text-base text-muted">{s === "voided" ? t("hrt.event.voided") : t("hrt.event.superseded")}</p>}
            {e.note && (
              <p className="text-base text-muted" dir="auto">
                {e.note}
              </p>
            )}
            {s === "active" && !meta && (
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btnSecondary} onClick={() => setConfirmUndo(e.id)}>
                  {t("hrt.undo")}
                </button>
                {e.snapshot && (
                  <button type="button" className={btnSecondary} onClick={() => onWizard({ kind: "correct", item, event: e })}>
                    {t("hrt.correct")}
                  </button>
                )}
              </div>
            )}
            {confirmUndo === e.id && (
              <div className="flex flex-col gap-2" role="group" aria-label={t("hrt.undo.question")}>
                <p className="text-base text-ink">{t("hrt.undo.question")}</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={btnPrimary} onClick={() => void undo(e)}>
                    {t("hrt.undo.confirm")}
                  </button>
                  <button type="button" className={btnSecondary} onClick={() => setConfirmUndo(null)}>
                    {t("hrt.keep")}
                  </button>
                </div>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
