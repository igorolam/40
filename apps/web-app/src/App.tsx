import { useEffect, useState } from "react";
import { DEFAULT_LOCALE, DIRECTION, LOCALES, brandConfig, t, type Locale } from "@app/core";

export function App() {
  const [locale, setLocale] = useState<Locale>(DEFAULT_LOCALE);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = DIRECTION[locale];
    document.title = brandConfig.displayName[locale];
  }, [locale]);

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col gap-6 px-6 py-8">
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
      <main className="flex flex-1 flex-col gap-4">
        <h1 className="text-3xl font-bold text-ink">{t(locale, "boot.tagline")}</h1>
        <p className="text-lg text-muted">{t(locale, "boot.body")}</p>
        <p className="rounded-2xl border border-decor bg-raised p-4 text-base text-clay">
          {t(locale, "boot.disclaimer")}
        </p>
      </main>
    </div>
  );
}
