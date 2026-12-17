import { generatePassphrase } from "@app/core";
import { useT } from "../ui/i18n.tsx";
import { btnSecondary, field } from "../ui/styles.ts";

/** Passphrase input + generator (120 bits). Shown in plain text so it can be written down. */
export function PassphraseField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const { t } = useT();
  return (
    <>
      <label htmlFor={id} className="text-base text-ink">
        {t("vault.backup.passphrase")}
      </label>
      <input id={id} type="text" dir="ltr" autoComplete="off" spellCheck={false} className={field} value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" className={`${btnSecondary} self-start`} onClick={() => onChange(generatePassphrase(crypto))}>
        {t("vault.backup.generate")}
      </button>
    </>
  );
}
