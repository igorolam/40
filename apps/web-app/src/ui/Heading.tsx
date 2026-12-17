import { useEffect, useRef, type ReactNode } from "react";
import { h1 } from "./styles.ts";

let initialScreenShown = false;

/**
 * Screen title. On every screen change AFTER the first one it receives focus, so keyboard and screen-reader
 * users never land on <body>. The very first screen keeps the natural document start.
 */
export function ScreenTitle({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (initialScreenShown) ref.current?.focus();
    initialScreenShown = true;
  }, []);
  return (
    <h1 ref={ref} tabIndex={-1} className={h1}>
      {children}
    </h1>
  );
}
