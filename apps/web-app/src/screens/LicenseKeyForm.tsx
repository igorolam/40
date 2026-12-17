import { useId, useState, type FormEvent } from "react";
import { useVault } from "../state/vault.tsx";
import { useT } from "../ui/i18n.tsx";
import { btnPrimary, field } from "../ui/styles.ts";

/** Manual key paste (G4-7): an Open Door code from an email/message, or a whole activation link. Verified offline. */
export function LicenseKeyForm() {
  const { t } = useT();
  const vault = useVault();
  const id = useId();
  const [value, setValue] = useState("");
  const [result, setResult] = useState<"ok" | "invalid" | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await vault.activateLicense(value);
    vault.clearLicenseNotice(); // shown inline here instead of the global banner
    setResult(ok ? "ok" : "invalid");
    if (ok) setValue("");
  };
  return (
    <form className="flex flex-col gap-2" onSubmit={(e) => void submit(e)}>
      <label htmlFor={`${id}-key`} className="text-base text-ink">
        {t("license.key.label")}
      </label>
      <p id={`${id}-hint`} className="text-base text-muted">
        {t("license.key.hint")}
      </p>
      <input
        id={`${id}-key`}
        type="text"
        dir="ltr"
        autoComplete="off"
        spellCheck={false}
        className={field}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        aria-describedby={`${id}-hint ${id}-status`}
      />
      <button type="submit" className={`${btnPrimary} self-start`}>
        {t("license.key.activate")}
      </button>
      <p id={`${id}-status`} role="status" className="min-h-6 text-base text-ink">
        {result === "ok" ? t("license.activated") : result === "invalid" ? t("license.invalid") : ""}
      </p>
    </form>
  );
}
