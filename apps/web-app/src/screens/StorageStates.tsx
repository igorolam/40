import { lazy, Suspense } from "react";
import { useVault } from "../state/vault.tsx";
import { ScreenTitle } from "../ui/Heading.tsx";
import { useT } from "../ui/i18n.tsx";
import { btnPrimary, card } from "../ui/styles.ts";

const reload = () => window.location.reload();
const RecoveryExport = lazy(() => import("./RecoveryExport.tsx"));

/** A newer tab upgraded the database: our connection is closed (SDD §6). Calm, never an alert. */
export function VersionPrompt() {
  const { t } = useT();
  return (
    <div role="status" className={`${card} flex flex-col gap-3 border-sage`}>
      <p className="text-base text-ink">{t("storage.versionchange")}</p>
      <button type="button" className={`${btnPrimary} self-start`} onClick={reload}>
        {t("storage.reload")}
      </button>
    </div>
  );
}

/** Quota / write failures: calm text, committed data is untouched. */
export function StorageNotice() {
  const { t } = useT();
  const { storageIssue } = useVault();
  return (
    <div role="status" className={storageIssue ? `${card} text-base text-clay` : "sr-only"}>
      {storageIssue === "quota" ? t("storage.quota") : storageIssue === "other" ? t("storage.error") : ""}
    </div>
  );
}

/** The database could not be opened (e.g. VersionError). Nothing is deleted. */
export function Recovery() {
  const { t } = useT();
  return (
    <main className="flex flex-col gap-4 pb-8">
      <ScreenTitle>{t("recovery.title")}</ScreenTitle>
      <p className="text-base text-ink">{t("recovery.body")}</p>
      <button type="button" className={`${btnPrimary} self-start`} onClick={reload}>
        {t("storage.reload")}
      </button>
      <Suspense fallback={null}>
        <RecoveryExport />
      </Suspense>
    </main>
  );
}
