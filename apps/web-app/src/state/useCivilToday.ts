import { useEffect, useState } from "react";
import { civilDateFromLocal, type CivilDate } from "@app/core";
import { msUntilNextLocalMidnight } from "../lib/midnight.ts";

/**
 * The LOCAL civil date, refreshed at local midnight (G2-9), plus a 60 s safety check and on return to the
 * tab (sleeping devices can skip timers).
 */
export function useCivilToday(): CivilDate {
  const [today, setToday] = useState<CivilDate>(() => civilDateFromLocal(new Date()));
  useEffect(() => {
    const check = () => setToday((prev) => {
      const now = civilDateFromLocal(new Date());
      return now === prev ? prev : now;
    });
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => {
      timer = setTimeout(() => {
        check();
        arm();
      }, msUntilNextLocalMidnight(new Date()) + 50);
    };
    arm();
    const interval = setInterval(check, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
    };
  }, []);
  return today;
}
