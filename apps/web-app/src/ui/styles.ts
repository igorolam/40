/** Shared calm class lists (logical properties only; 48px minimum targets). */
export const btnPrimary =
  "inline-flex min-h-12 min-w-12 items-center justify-center rounded-2xl bg-sage-strong px-5 text-base font-bold text-on-sage";
export const btnSecondary =
  "inline-flex min-h-12 min-w-12 items-center justify-center rounded-2xl border border-field bg-surface px-5 text-base text-ink";
export const btnQuiet = "inline-flex min-h-12 min-w-12 items-center justify-center rounded-2xl px-4 text-base text-sage underline underline-offset-4";
/** A <label> wrapping a visually hidden native radio/checkbox. */
export const chip =
  "relative flex min-h-12 min-w-12 cursor-pointer select-none items-center justify-center rounded-xl border border-field bg-surface px-3 py-2 text-center text-base text-ink " +
  "has-checked:border-sage-strong has-checked:bg-sage-strong has-checked:text-on-sage " +
  "has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-sage " +
  "has-disabled:cursor-default has-disabled:border-decor has-disabled:text-muted";
export const rowChoice = chip.replace("justify-center", "justify-start").replace("text-center", "text-start") + " w-full gap-3 px-4";
export const card = "rounded-2xl border border-decor bg-raised p-4";
export const field = "min-h-12 w-full rounded-xl border border-field bg-surface px-3 text-base text-ink";
export const legend = "mb-2 text-base font-bold text-ink";
export const h1 = "text-2xl font-bold text-ink outline-none";
/** Native radio/checkbox stretched transparently over its <label>: keyboard, screen reader and pointer all hit the real input. */
export const hiddenInput = "absolute inset-0 m-0 size-full cursor-pointer appearance-none opacity-0";
