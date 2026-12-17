// Progressive enhancement only (M5-D3): the sample-report language toggle. No framework runtime, no network, no storage.
import "./styles.css";

for (const root of document.querySelectorAll<HTMLElement>("[data-sample]")) {
  const buttons = [...root.querySelectorAll<HTMLButtonElement>("[data-sample-toggle] button[data-lang]")];
  const previews = [...root.querySelectorAll<HTMLElement>("[data-sample-preview]")];
  for (const b of buttons) {
    b.addEventListener("click", () => {
      const lang = b.dataset.lang;
      for (const x of buttons) x.setAttribute("aria-pressed", String(x === b));
      for (const p of previews) p.hidden = p.lang !== lang;
    });
  }
}
