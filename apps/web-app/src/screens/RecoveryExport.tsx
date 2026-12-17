/**
 * M2 debt (M4-D5): the VersionError recovery screen offers a copy of whatever this device can still read — raw
 * IndexedDB read without a version (storage `readRawSnapshot`), exported through the same redacting M1 functions
 * (no pinHash / licenseToken). Lazy chunk: only loaded on the recovery screen.
 */
import { useId, useState, type FormEvent } from "react";
import { civilDateFromLocal, exportEnc, exportJson, isAcceptablePassphrase, type VaultCrypto } from "@app/core";
import { readRawSnapshot } from "@app/storage";
import { downloadBlob } from "../lib/download.ts";
import { exportFileName } from "../lib/files.ts";
import { useT } from "../ui/i18n.tsx";
import { btnPrimary, btnSecondary, card } from "../ui/styles.ts";
import { PassphraseField } from "./PassphraseField.tsx";

type Job = "idle" | "working" | "done" | "error" | "tooShort";

export default function RecoveryExport() {
  const { t } = useT();
  const id = useId();
  const [passphrase, setPassphrase] = useState("");
  const [job, setJob] = useState<Job>("idle");
  const today = civilDateFromLocal(new Date());

  const json = async () => {
    try {
      const snap = await readRawSnapshot();
      downloadBlob(new Blob([exportJson(snap, new Date().toISOString())], { type: "application/json" }), exportFileName("export", today, "json"));
      setJob("done");
    } catch {
      setJob("error");
    }
  };
  const enc = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAcceptablePassphrase(passphrase)) return setJob("tooShort");
    setJob("working");
    try {
      const env = await exportEnc(await readRawSnapshot(), new Date().toISOString(), passphrase, crypto as unknown as VaultCrypto);
      downloadBlob(new Blob([env], { type: "application/octet-stream" }), exportFileName("backup", today, "enc"));
      setJob("done");
    } catch {
      setJob("error");
    }
  };
  const msg: Record<Job, string> = { idle: "", working: t("vault.backup.working"), done: t("vault.export.done"), error: t("vault.backup.error"), tooShort: t("vault.backup.tooShort") };
  return (
    <section aria-labelledby={`${id}-h`} className={`${card} flex flex-col gap-3`}>
      <h2 id={`${id}-h`} className="text-lg font-bold text-ink">
        {t("recovery.export.title")}
      </h2>
      <p className="text-base text-muted">{t("recovery.export.body")}</p>
      <button type="button" className={`${btnSecondary} self-start`} onClick={() => void json()}>
        {t("recovery.export.json")}
      </button>
      <form className="flex flex-col gap-3" onSubmit={(e) => void enc(e)}>
        <PassphraseField id={`${id}-pass`} value={passphrase} onChange={setPassphrase} />
        <button type="submit" className={`${btnPrimary} self-start`} aria-busy={job === "working"}>
          {t("recovery.export.enc")}
        </button>
      </form>
      <p role="status" className="min-h-6 text-base text-ink">
        {msg[job]}
      </p>
    </section>
  );
}
