/**
 * Vault & licensing (SDD §5.5, M4). LAZY chunk (M4-D2): exports, `.enc` crypto, restore and license entry load only
 * when this tab opens. Every export is free forever (ADR-006); nothing here is gated.
 */
import { useCallback, useEffect, useId, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import {
  addDays,
  buildExportPayload,
  checkInsToCsv,
  doseEventsToCsv,
  exportEnc,
  exportJson,
  isAcceptablePassphrase,
  isBackupReminderDue,
  isValidPin,
  type LastBackup,
  type UserProfile,
  type VaultCrypto,
} from "@app/core";
import { getLastBackup, getLatestEntryAt, readSnapshot, setLastBackup } from "@app/storage";
import { downloadBlob } from "../lib/download.ts";
import { exportFileName } from "../lib/files.ts";
import { getNetStats, subscribeNetStats } from "../lib/netWatch.ts";
import { getPersistState, subscribePersist } from "../lib/persist.ts";
import { useCivilToday } from "../state/useCivilToday.ts";
import { useVault } from "../state/vault.tsx";
import { ScreenTitle } from "../ui/Heading.tsx";
import { formatCivil, useT } from "../ui/i18n.tsx";
import { btnPrimary, btnSecondary, card, field } from "../ui/styles.ts";
import { LicenseKeyForm } from "./LicenseKeyForm.tsx";
import { PassphraseField } from "./PassphraseField.tsx";
import RestorePanel from "./RestorePanel.tsx";

const webCrypto = () => crypto as unknown as VaultCrypto;

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={`${card} flex flex-col gap-3`}>
      <h2 id={id} className="text-lg font-bold text-ink">
        {title}
      </h2>
      {children}
    </section>
  );
}

export default function Vault({ profile }: { profile: UserProfile }) {
  const { t } = useT();
  const vault = useVault();
  const today = useCivilToday();
  const [lastBackup, setLast] = useState<LastBackup | null | undefined>(undefined);
  const [latestEntry, setLatestEntry] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const { getDb } = vault;
  useEffect(() => {
    const db = getDb();
    if (!db) return;
    let cancelled = false;
    void Promise.all([getLastBackup(db), getLatestEntryAt(db)]).then(([lb, le]) => {
      if (cancelled) return;
      setLast(lb);
      setLatestEntry(le);
    });
    return () => {
      cancelled = true;
    };
  }, [getDb, tick]);
  const reload = useCallback(async () => setTick((n) => n + 1), []);

  const reminder = lastBackup !== undefined && isBackupReminderDue({ today, trialStartedAt: profile.trialStartedAt, lastBackup, latestEntryAt: latestEntry });

  return (
    <section className="flex flex-col gap-6">
      <ScreenTitle>{t("vault.title")}</ScreenTitle>
      <p className="text-base text-ink">{t("vault.body")}</p>
      <div role="status" className={reminder ? `${card} border-sage text-base text-ink` : "sr-only"}>
        {reminder ? t("vault.reminder") : ""}
      </div>
      <LicenseSection profile={profile} />
      <BackupSection lastBackup={lastBackup ?? null} onBackedUp={reload} />
      <ExportSection />
      <PinSection profile={profile} />
      <PersistSection />
      <NetworkSection />
      <p className="text-base text-muted">{t("vault.local")}</p>
    </section>
  );
}

function LicenseSection({ profile }: { profile: UserProfile }) {
  const { t, f, locale } = useT();
  const { licenseStatus } = useVault();
  const line =
    licenseStatus === "licensed_paid"
      ? t("vault.license.paid")
      : licenseStatus === "licensed_open_door"
        ? t("vault.license.openDoor")
        : licenseStatus === "trial_expired"
          ? t("vault.license.expired")
          : f("vault.license.trial", { date: formatCivil(locale, addDays(profile.trialStartedAt, 13), "short") });
  return (
    <Section title={t("vault.license.title")}>
      <p className="text-base text-ink">{line}</p>
      <LicenseKeyForm />
    </Section>
  );
}

type Job = "idle" | "working" | "done" | "error" | "tooShort";

function BackupSection({ lastBackup, onBackedUp }: { lastBackup: LastBackup | null; onBackedUp: () => Promise<void> }) {
  const { t, f, locale } = useT();
  const vault = useVault();
  const today = useCivilToday();
  const [passphrase, setPassphrase] = useState("");
  const [job, setJob] = useState<Job>("idle");
  const id = useId();

  const download = async (e: FormEvent) => {
    e.preventDefault();
    const db = vault.getDb();
    if (!db || job === "working") return;
    if (!isAcceptablePassphrase(passphrase)) return setJob("tooShort");
    setJob("working");
    try {
      const now = new Date();
      const env = await exportEnc(await readSnapshot(db), now.toISOString(), passphrase, webCrypto());
      downloadBlob(new Blob([env], { type: "application/octet-stream" }), exportFileName("backup", today, "enc"));
      await setLastBackup(db, { on: today, at: now.toISOString() });
      setJob("done");
      await onBackedUp();
    } catch {
      setJob("error");
    }
  };

  const msg: Record<Job, string> = { idle: "", working: t("vault.backup.working"), done: t("vault.backup.done"), error: t("vault.backup.error"), tooShort: t("vault.backup.tooShort") };
  return (
    <Section title={t("vault.backup.title")}>
      <p className="text-base text-ink">{lastBackup ? f("vault.backup.last", { date: formatCivil(locale, lastBackup.on, "short") }) : t("vault.backup.never")}</p>
      <p className="text-base text-clay">{t("vault.backup.notice")}</p>
      <form className="flex flex-col gap-3" onSubmit={(e) => void download(e)}>
        <PassphraseField id={`${id}-pass`} value={passphrase} onChange={setPassphrase} />
        <button type="submit" className={`${btnPrimary} self-start`} aria-busy={job === "working"}>
          {t("vault.backup.download")}
        </button>
        <p role="status" className="min-h-6 text-base text-ink">
          {msg[job]}
        </p>
      </form>
      <RestorePanel headingLevel={3} />
    </Section>
  );
}

function ExportSection() {
  const { t } = useT();
  const vault = useVault();
  const today = useCivilToday();
  const [done, setDone] = useState(false);
  const run = async (kind: "json" | "csvCheckIns" | "csvDoses") => {
    const db = vault.getDb();
    if (!db) return;
    const snap = await readSnapshot(db);
    const at = new Date().toISOString();
    if (kind === "json") downloadBlob(new Blob([exportJson(snap, at)], { type: "application/json" }), exportFileName("export", today, "json"));
    else {
      const payload = buildExportPayload(snap, at);
      const csv = kind === "csvCheckIns" ? checkInsToCsv(payload) : doseEventsToCsv(payload);
      downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), exportFileName(kind === "csvCheckIns" ? "check-ins" : "dose-changes", today, "csv"));
    }
    setDone(true);
  };
  return (
    <Section title={t("vault.export.title")}>
      <p className="text-base text-muted">{t("vault.export.body")}</p>
      <div className="flex flex-col gap-2">
        {(["json", "csvCheckIns", "csvDoses"] as const).map((k) => (
          <button key={k} type="button" className={`${btnSecondary} self-start`} onClick={() => void run(k)}>
            {t(`vault.export.${k}`)}
          </button>
        ))}
      </div>
      <p role="status" className="min-h-6 text-base text-ink">
        {done ? t("vault.export.done") : ""}
      </p>
    </Section>
  );
}

function PinSection({ profile }: { profile: UserProfile }) {
  const { t } = useT();
  const vault = useVault();
  const [pin, setPin] = useState("");
  const [invalid, setInvalid] = useState(false);
  const id = useId();
  const on = profile.pinHash !== undefined;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isValidPin(pin)) return setInvalid(true);
    setInvalid(false);
    if (await vault.setPin(pin)) setPin("");
  };
  return (
    <Section title={t("vault.pin.title")}>
      <p className="text-base text-clay">{t("vault.pin.notEncryption")}</p>
      <p role="status" className="text-base text-ink">
        {on ? t("vault.pin.on") : t("vault.pin.off")}
      </p>
      {on ? (
        <button type="button" className={`${btnSecondary} self-start`} onClick={() => void vault.clearPin()}>
          {t("vault.pin.remove")}
        </button>
      ) : (
        <form className="flex flex-col gap-3" onSubmit={(e) => void submit(e)}>
          <label htmlFor={`${id}-pin`} className="text-base text-ink">
            {t("vault.pin.new")}
          </label>
          <input
            id={`${id}-pin`}
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            maxLength={4}
            dir="ltr"
            className={`${field} max-w-48`}
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            aria-describedby={`${id}-err`}
          />
          <button type="submit" className={`${btnPrimary} self-start`}>
            {t("vault.pin.set")}
          </button>
          <p id={`${id}-err`} className="min-h-6 text-base text-clay">
            {invalid ? t("vault.pin.invalid") : ""}
          </p>
        </form>
      )}
    </Section>
  );
}

function PersistSection() {
  const { t } = useT();
  const state = useSyncExternalStore(subscribePersist, getPersistState);
  return (
    <Section title={t("vault.persist.title")}>
      <p className="text-base text-ink">{t(`vault.persist.${state}`)}</p>
      <p className="text-base text-muted">{t("vault.atRest")}</p>
    </Section>
  );
}

function NetworkSection() {
  const { t, f } = useT();
  const stats = useSyncExternalStore(subscribeNetStats, getNetStats);
  return (
    <Section title={t("vault.network.title")}>
      <p className="text-base text-muted">{t("vault.network.body")}</p>
      <p className="text-base text-ink">{f("vault.network.foreign", { count: stats.foreign })}</p>
      <p className="text-base text-ink">{f("vault.network.blocked", { count: stats.blocked })}</p>
      <details className="flex flex-col gap-2">
        <summary className="flex min-h-12 cursor-pointer items-center text-base font-bold text-sage">{t("vault.network.airplane.title")}</summary>
        <ol className="flex list-decimal flex-col gap-2 ps-6 text-base text-ink">
          {([1, 2, 3, 4] as const).map((n) => (
            <li key={n}>{t(`vault.network.airplane.${n}`)}</li>
          ))}
        </ol>
      </details>
    </Section>
  );
}
