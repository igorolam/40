import { lazy, Suspense, useState } from "react";
import { civilDateFromLocal, CONTRACEPTION_PRESETS, MAX_TRACKED_SYMPTOMS, SYMPTOMS, t as tr, toggleTrackedSymptom, type Locale, type UserProfile } from "@app/core";
import { useVault } from "../state/vault.tsx";
import { ScreenTitle } from "../ui/Heading.tsx";
import { useT } from "../ui/i18n.tsx";
import { btnPrimary, btnQuiet, btnSecondary, chip, field, legend, rowChoice, hiddenInput } from "../ui/styles.ts";

type Uterus = "yes" | "no" | "unsure" | null;
/** New device: restore an `.enc` backup instead of starting fresh (lazy chunk, M4 agent call 2). */
const RestorePanel = lazy(() => import("./RestorePanel.tsx"));
const TOTAL = 3;

const isIos = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** < 30 s, skippable after the 18+ confirmation (SDD §5.1). */
export function Onboarding({ locale }: { locale: Locale }) {
  const { t, f } = useT();
  const vault = useVault();
  const [step, setStep] = useState(0);
  const [tracked, setTracked] = useState<string[]>([]);
  const [onHrt, setOnHrt] = useState<boolean | null>(null);
  const [uterus, setUterus] = useState<Uterus>(null);
  const [contraception, setContraception] = useState("");
  const [birthYear, setBirthYear] = useState("");
  const [restoring, setRestoring] = useState(false);

  const finish = async () => {
    const now = new Date();
    const year = Number(birthYear);
    const profile: UserProfile = {
      id: "singleton",
      locale,
      trackedSymptomIds: tracked,
      doctorQuestions: [],
      isOnHrt: onHrt === true,
      trialStartedAt: civilDateFromLocal(now),
      lastSeenAt: now.toISOString(),
      licenseStatus: "trial",
      ...(uterus === null ? {} : { hasUterus: uterus === "yes" ? true : uterus === "no" ? false : "unsure" }),
      ...(contraception.trim() ? { hormonalContraception: contraception.trim() } : {}),
      ...(Number.isInteger(year) && year >= 1900 && year <= now.getFullYear() ? { birthYear: year } : {}),
    };
    await vault.saveProfile(profile);
  };

  const stepLabel = step > 0 ? <p className="text-base text-muted">{f("onboarding.step", { n: step, total: TOTAL })}</p> : null;
  const nav = (next: () => void, nextLabel: string) => (
    <div className="flex flex-wrap items-center gap-3 pt-2">
      <button type="button" className={btnPrimary} onClick={next}>
        {nextLabel}
      </button>
      {step > 1 && (
        <button type="button" className={btnSecondary} onClick={() => setStep(step - 1)}>
          {t("onboarding.back")}
        </button>
      )}
      <button type="button" className={btnQuiet} onClick={() => void finish()}>
        {t("onboarding.skip")}
      </button>
    </div>
  );

  if (step === 0) {
    return (
      <main className="flex flex-1 flex-col gap-4 pb-8">
        <ScreenTitle>{t("boot.tagline")}</ScreenTitle>
        <p className="text-lg text-muted">{t("boot.body")}</p>
        <p className="rounded-2xl border border-decor bg-raised p-4 text-base text-clay">{t("boot.disclaimer")}</p>
        {isIos() && <p className="text-base text-ink">{t("onboarding.iosHint")}</p>}
        <p className="text-base text-muted">{t("onboarding.welcome.hint")}</p>
        <button type="button" className={`${btnPrimary} self-start`} onClick={() => setStep(1)}>
          {t("onboarding.welcome.start")}
        </button>
        {restoring ? (
          <div className="rounded-2xl border border-decor bg-raised p-4">
            <Suspense fallback={null}>
              <RestorePanel />
            </Suspense>
          </div>
        ) : (
          <button type="button" className={`${btnQuiet} self-start`} onClick={() => setRestoring(true)}>
            {t("onboarding.restore")}
          </button>
        )}
      </main>
    );
  }

  if (step === 1) {
    const full = tracked.length >= MAX_TRACKED_SYMPTOMS;
    return (
      <main className="flex flex-1 flex-col gap-4 pb-8">
        {stepLabel}
        <ScreenTitle>{t("onboarding.symptoms.title")}</ScreenTitle>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-base text-muted">{t("onboarding.symptoms.hint")}</legend>
          {SYMPTOMS.map((s) => {
            const checked = tracked.includes(s.id);
            return (
              <label key={s.id} className={rowChoice}>
                <input
                  type="checkbox"
                  className={hiddenInput}
                  checked={checked}
                  disabled={!checked && full}
                  onChange={() => setTracked((cur) => toggleTrackedSymptom(cur, s.id))}
                />
                <span>{s.label[locale]}</span>
              </label>
            );
          })}
        </fieldset>
        <p className="text-base text-muted" aria-live="polite">
          {f("onboarding.symptoms.count", { count: tracked.length })}
        </p>
        {nav(() => setStep(2), t("onboarding.continue"))}
      </main>
    );
  }

  if (step === 2) {
    return (
      <main className="flex flex-1 flex-col gap-4 pb-8">
        {stepLabel}
        <ScreenTitle>{t("onboarding.hrt.title")}</ScreenTitle>
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">{t("onboarding.hrt.title")}</legend>
          {([true, false] as const).map((v) => (
            <label key={String(v)} className={rowChoice}>
              <input type="radio" name="onHrt" className={hiddenInput} checked={onHrt === v} onChange={() => setOnHrt(v)} />
              <span>{t(v ? "onboarding.hrt.yes" : "onboarding.hrt.notYet")}</span>
            </label>
          ))}
        </fieldset>
        <p className="text-base text-muted">{t("onboarding.hrt.hint")}</p>
        {nav(() => setStep(3), t("onboarding.continue"))}
      </main>
    );
  }

  return (
    <main className="flex flex-1 flex-col gap-4 pb-8">
      {stepLabel}
      <ScreenTitle>{t("onboarding.about.title")}</ScreenTitle>
      <p className="text-base text-muted">{t("onboarding.about.hint")}</p>
      <fieldset>
        <legend className={legend}>{t("onboarding.uterus.legend")}</legend>
        <div className="grid grid-cols-3 gap-2">
          {(["yes", "no", "unsure"] as const).map((v) => (
            <label key={v} className={chip}>
              <input type="radio" name="uterus" className={hiddenInput} checked={uterus === v} onChange={() => setUterus(v)} />
              <span>{t(`onboarding.uterus.${v}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-col gap-2">
        <label htmlFor="contraception" className={legend}>
          {t("onboarding.contraception.label")}
        </label>
        <input id="contraception" dir="auto" className={field} value={contraception} maxLength={80} onChange={(e) => setContraception(e.target.value)} />
        <p className="text-base text-muted">{t("onboarding.contraception.quick")}</p>
        <div className="flex flex-wrap gap-2">
          {CONTRACEPTION_PRESETS.map((p) => (
            <button key={p.id} type="button" className={btnSecondary} aria-pressed={contraception === p.name} onClick={() => setContraception(p.name)}>
              <bdi>{p.name}</bdi>
            </button>
          ))}
        </div>
        <p className="text-base text-muted">{t("onboarding.contraception.note")}</p>
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="birthYear" className={legend}>
          {t("onboarding.birthYear")}
        </label>
        <input id="birthYear" inputMode="numeric" dir="ltr" className={`${field} max-w-40`} value={birthYear} maxLength={4} onChange={(e) => setBirthYear(e.target.value.replace(/\D/g, ""))} />
      </div>
      {nav(() => void finish(), tr(locale, "onboarding.finish"))}
    </main>
  );
}
