import { useState, type FormEvent } from "react";
import { verifyPin } from "@app/core";
import { ScreenTitle } from "../ui/Heading.tsx";
import { useT } from "../ui/i18n.tsx";
import { btnPrimary, field } from "../ui/styles.ts";

/** PIN privacy screen (G4-3): hides the journal; explicitly NOT encryption. */
export function LockScreen({ pinHash, onUnlock }: { pinHash: string; onUnlock: () => void }) {
  const { t } = useT();
  const [pin, setPin] = useState("");
  const [wrong, setWrong] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await verifyPin(pin, pinHash, crypto)) onUnlock();
    else {
      setWrong(true);
      setPin("");
    }
  };
  return (
    <main className="flex flex-1 flex-col gap-4 pb-8">
      <ScreenTitle>{t("lock.title")}</ScreenTitle>
      <p className="text-base text-ink">{t("lock.body")}</p>
      <form className="flex flex-col gap-3" onSubmit={(e) => void submit(e)}>
        <label htmlFor="lock-pin" className="text-base text-ink">
          {t("lock.pin")}
        </label>
        <input
          id="lock-pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={4}
          dir="ltr"
          className={`${field} max-w-48`}
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          aria-describedby="lock-status"
        />
        <button type="submit" className={`${btnPrimary} self-start`}>
          {t("lock.unlock")}
        </button>
        <p id="lock-status" role="status" className="min-h-6 text-base text-clay">
          {wrong ? t("lock.wrong") : ""}
        </p>
      </form>
      <p className="text-base text-muted">{t("lock.note")}</p>
    </main>
  );
}
