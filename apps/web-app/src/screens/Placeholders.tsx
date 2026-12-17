import { ScreenTitle } from "../ui/Heading.tsx";
import { useT } from "../ui/i18n.tsx";
import { card } from "../ui/styles.ts";

/** M3 placeholder (M2-D1): calm, no fake functionality. */
export function ReportPlaceholder() {
  const { t } = useT();
  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle>{t("report.title")}</ScreenTitle>
      <p className={`${card} text-base text-ink`}>{t("report.body")}</p>
    </section>
  );
}

/** M4 placeholder (M2-D1). */
export function VaultPlaceholder() {
  const { t } = useT();
  return (
    <section className="flex flex-col gap-4">
      <ScreenTitle>{t("vault.title")}</ScreenTitle>
      <p className={`${card} text-base text-ink`}>{t("vault.body")}</p>
      <p className="text-base text-muted">{t("vault.local")}</p>
    </section>
  );
}
