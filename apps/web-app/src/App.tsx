import { useEffect, useState } from "react";
import { DEFAULT_LOCALE, DIRECTION, LOCALES, brandConfig, t, type Locale } from "@app/core";
import { useVault, VaultProvider } from "./state/vault.tsx";
import { LocaleContext } from "./ui/i18n.tsx";
import { Onboarding } from "./screens/Onboarding.tsx";
import { Tabs } from "./screens/Tabs.tsx";
import { Recovery, StorageNotice, VersionPrompt } from "./screens/StorageStates.tsx";

export function App() {
  return (
    <VaultProvider>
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
        {vault.status === "recovery" ? (
          <Recovery />
        ) : vault.status === "loading" ? null : vault.profile ? (
          <Tabs profile={vault.profile} />
        ) : (
          <Onboarding locale={locale} />
        )}
      </div>
    </LocaleContext.Provider>
  );
}
