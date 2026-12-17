import { useEffect, useState } from "react";
import { LockScreen } from "./screens/LockScreen.tsx";
import { btnQuiet, card } from "./ui/styles.ts";
import { DEFAULT_LOCALE, DIRECTION, LOCALES, brandConfig, t, type Locale } from "@app/core";
import { useVault, VaultProvider } from "./state/vault.tsx";
import { LocaleContext, useT } from "./ui/i18n.tsx";
import { Onboarding } from "./screens/Onboarding.tsx";
import { Tabs } from "./screens/Tabs.tsx";
import { Recovery, StorageNotice, VersionPrompt } from "./screens/StorageStates.tsx";

export function App({ pendingLicense = null }: { pendingLicense?: string | null }) {
  return (
    <VaultProvider pendingLicense={pendingLicense}>
      <Shell />
    </VaultProvider>
  );
}

function Shell() {
  const vault = useVault();
  const [chosenLocale, setChosenLocale] = useState<Locale>(DEFAULT_LOCALE);
  const locale = vault.profile?.locale ?? chosenLocale;

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = DIRECTION[locale];
    document.title = brandConfig.displayName[locale];
  }, [locale]);

  // Privacy screen (G4-3): blur on every hide (app-switcher snapshots); with a PIN, lock on hide and on boot.
  const pinHash = vault.profile?.pinHash;
  const [locked, setLocked] = useState<boolean | null>(null);
  const ready = vault.status !== "loading";
  // Decided once, when the database first answers (state adjusted during render, not in an effect).
  if (ready && locked === null) setLocked(pinHash !== undefined);
  useEffect(() => {
    const onVisibility = () => {
      const hidden = document.visibilityState === "hidden";
      document.documentElement.classList.toggle("privacy-blur", hidden);
      if (hidden && pinHash !== undefined) setLocked(true);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [pinHash]);
  const showLock = pinHash !== undefined && locked !== false;

  const setLocale = (l: Locale) => {
    setChosenLocale(l);
    if (vault.profile && vault.profile.locale !== l) void vault.saveProfile({ ...vault.profile, locale: l });
  };

  return (
    <LocaleContext.Provider value={locale}>
      <div className="mx-auto flex min-h-dvh max-w-xl flex-col gap-4 px-6 pt-6">
        <header className="flex items-center justify-between gap-4">
          <p className="text-lg font-bold text-sage">{brandConfig.displayName[locale]}</p>
          <nav aria-label={t(locale, "boot.locale.label")} className="flex gap-2">
            {LOCALES.map((l) => (
              <button
                key={l}
                type="button"
                lang={l}
                aria-pressed={l === locale}
                onClick={() => setLocale(l)}
                className="min-h-12 min-w-12 rounded-xl border border-field px-4 text-base text-ink aria-pressed:border-sage-strong aria-pressed:bg-sage-strong aria-pressed:text-on-sage"
              >
                {t(l, l === "he" ? "boot.locale.he" : "boot.locale.en")}
              </button>
            ))}
          </nav>
        </header>
        {vault.versionChanged && <VersionPrompt />}
        <StorageNotice />
        <LicenseNotice />
        {vault.status === "recovery" ? (
          <Recovery />
        ) : vault.status === "loading" ? null : showLock && pinHash !== undefined ? (
          <LockScreen pinHash={pinHash} onUnlock={() => setLocked(false)} />
        ) : vault.profile ? (
          <Tabs profile={vault.profile} />
        ) : (
          <Onboarding locale={locale} />
        )}
      </div>
    </LocaleContext.Provider>
  );
}

/** Calm result of a `#license=` link or pasted key (never an alert or modal). */
function LicenseNotice() {
  const vault = useVault();
  const { t: tr } = useT();
  const n = vault.licenseNotice;
  return (
    <div role="status" className={n ? `${card} flex flex-wrap items-center justify-between gap-3 text-base text-ink` : "sr-only"}>
      {n && <p>{tr(n === "activated" ? "license.activated" : "license.invalid")}</p>}
      {n && (
        <button type="button" className={btnQuiet} onClick={vault.clearLicenseNotice}>
          {tr("license.dismiss")}
        </button>
      )}
    </div>
  );
}
