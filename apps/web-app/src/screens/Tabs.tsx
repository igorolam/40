import { lazy, Suspense, useState, type ReactNode } from "react";
import type { UserProfile } from "@app/core";
import { useT } from "../ui/i18n.tsx";
import { Today } from "./Today.tsx";
import { Hrt } from "./Hrt.tsx";
import { Report } from "./Report.tsx";
import { ScreenTitle } from "../ui/Heading.tsx";

/** Lazy chunk (M4-D2): exports, .enc crypto, restore, PIN setup and license entry stay out of the boot bundle. */
const Vault = lazy(() => import("./Vault.tsx"));

export type TabId = "today" | "hrt" | "report" | "vault";
const TABS: readonly TabId[] = ["today", "hrt", "report", "vault"];

const ICONS: Record<TabId, ReactNode> = {
  today: <path d="M4 7h16M7 3v4m10-4v4M5 5h14v15H5z" />,
  hrt: <path d="M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-4 3-7 6-11z" />,
  report: <path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6m-6 4h6" />,
  vault: <path d="M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 5v2" />,
};

export function Tabs({ profile }: { profile: UserProfile }) {
  const { t, tk } = useT();
  const [tab, setTab] = useState<TabId>("today");
  return (
    <>
      <main className="flex flex-1 flex-col gap-6 pb-32">
        {tab === "today" && <Today profile={profile} />}
        {tab === "hrt" && <Hrt profile={profile} />}
        {tab === "report" && <Report profile={profile} />}
        {tab === "vault" && (
          <Suspense fallback={<VaultLoading />}>
            <Vault profile={profile} />
          </Suspense>
        )}
      </main>
      <nav aria-label={t("nav.label")} className="fixed inset-x-0 bottom-0 border-t border-decor bg-raised pb-[env(safe-area-inset-bottom)]">
        <ul className="mx-auto grid max-w-xl grid-cols-4">
          {TABS.map((id) => (
            <li key={id}>
              <button
                type="button"
                aria-current={tab === id ? "page" : undefined}
                onClick={() => setTab(id)}
                className="flex min-h-16 w-full flex-col items-center justify-center gap-1 px-1 py-2 text-sm text-muted aria-[current=page]:font-bold aria-[current=page]:text-sage"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 fill-none stroke-current stroke-2" strokeLinecap="round" strokeLinejoin="round">
                  {ICONS[id]}
                </svg>
                <span>{tk(`nav.${id}`)}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}

function VaultLoading() {
  const { t } = useT();
  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle>{t("vault.title")}</ScreenTitle>
      <p role="status" className="text-base text-muted">
        {t("vault.loading")}
      </p>
    </section>
  );
}
