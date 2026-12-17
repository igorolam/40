import { useId, useState, type FormEvent } from "react";
import type { VaultCrypto } from "@app/core";
import { restoreFromEnc } from "@app/storage";
import { isLicenseValid } from "../license/verify.ts";
import { useVault } from "../state/vault.tsx";
import { useT } from "../ui/i18n.tsx";
import { btnPrimary, field } from "../ui/styles.ts";

type State = "idle" | "working" | "done" | "failed" | "needFile";

/**
 * 1-tap atomic restore (ADR-003, G4-4): decrypt -> size cap -> Zod `.strict()` -> single Dexie transaction, all in
 * the M1/M2 modules. Any failure leaves IndexedDB untouched. Used in the Vault and on the onboarding welcome screen.
 */
export default function RestorePanel({ headingLevel = 2 }: { headingLevel?: 2 | 3 }) {
  const { t } = useT();
  const vault = useVault();
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const [state, setState] = useState<State>("idle");
  const H = headingLevel === 2 ? "h2" : "h3";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const db = vault.getDb();
    if (!file) return setState("needFile");
    if (!db || state === "working") return;
    setState("working");
    try {
      const text = await file.text();
      const r = await restoreFromEnc(db, text, passphrase, crypto as unknown as VaultCrypto, { now: new Date(), isLicenseValid });
      if (!r.ok) return setState("failed");
      setState("done");
      setPassphrase("");
      await vault.refresh();
    } catch {
      setState("failed");
    }
  };

  const msg: Record<State, string> = { idle: "", working: t("restore.working"), done: t("restore.done"), failed: t("restore.failed"), needFile: t("restore.needFile") };
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => void submit(e)} aria-labelledby={`${id}-h`}>
      <H id={`${id}-h`} className="text-lg font-bold text-ink">
        {t("restore.title")}
      </H>
      <p className="text-base text-muted">{t("restore.replaces")}</p>
      <label htmlFor={`${id}-file`} className="text-base text-ink">
        {t("restore.file")}
      </label>
      <input
        id={`${id}-file`}
        type="file"
        accept=".enc,application/octet-stream,application/json"
        className={`${field} py-2`}
        onChange={(e) => setFile(e.target.files?.[0] ?? null)}
      />
      <label htmlFor={`${id}-pass`} className="text-base text-ink">
        {t("restore.passphrase")}
      </label>
      <input id={`${id}-pass`} type="password" autoComplete="off" dir="auto" className={field} value={passphrase} onChange={(e) => setPassphrase(e.target.value)} />
      <button type="submit" className={`${btnPrimary} self-start`} aria-busy={state === "working"}>
        {t("restore.action")}
      </button>
      <p role="status" className="min-h-6 text-base text-ink">
        {msg[state]}
      </p>
    </form>
  );
}
