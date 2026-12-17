import { brandConfig } from "@app/core";
import { useT } from "../ui/i18n.tsx";
import { card } from "../ui/styles.ts";
import { LicenseKeyForm } from "./LicenseKeyForm.tsx";

/** Day 15+ without a key (G4-6): calm, guilt-free; gates ONLY a new PDF download. No modal, no countdown. */
export function UnlockCard() {
  const { t } = useT();
  const [before = "", after = ""] = t("unlock.openDoor").split("{email}");
  return (
    <section aria-labelledby="unlock-title" className={`${card} flex flex-col gap-3`}>
      <h2 id="unlock-title" className="text-lg font-bold text-ink">
        {t("unlock.title")}
      </h2>
      <p className="text-base text-ink">{t("unlock.body")}</p>
      {/* brandConfig.checkoutMode is 'license_only' until M5 wires a checkout (ADR-007); other modes add their own copy then. */}
      <p className="text-base text-muted">{t("unlock.checkout.license_only")}</p>
      <LicenseKeyForm />
      <p className="text-base text-muted">
        {before}
        <bdi dir="ltr">{brandConfig.supportEmail}</bdi>
        {after}
      </p>
    </section>
  );
}
