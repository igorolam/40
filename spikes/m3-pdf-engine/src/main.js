// THROWAWAY spike entry. Imports React/ReactDOM eagerly to mimic the real app's initial bundle,
// so the lazy chunks below are measured WITHOUT React (which the app already ships).
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import regularUrl from "../../../assets/fonts/heebo/Heebo-Regular-subset.ttf?url";
import boldUrl from "../../../assets/fonts/heebo/Heebo-Bold-subset.ttf?url";

const status = document.getElementById("status");
createRoot(status).render(createElement("span", null, "ready"));

function toB64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function fetchFonts() {
  const [r, b] = await Promise.all([fetch(regularUrl), fetch(boldUrl)]);
  return { regular: new Uint8Array(await r.arrayBuffer()), bold: new Uint8Array(await b.arrayBuffer()) };
}

async function run(candidate, lang, opts = {}) {
  const t0 = performance.now();
  const { buildReport } = await import("./fixture.js");
  const report = buildReport(lang);
  let out;
  if (candidate === "A") {
    const [{ renderA }, fonts] = await Promise.all([import("./engineA.js"), fetchFonts()]);
    out = await renderA(report, fonts, opts);
  } else {
    const { renderB } = await import("./engineB.js");
    out = await renderB(report, { regular: regularUrl, bold: boldUrl });
  }
  const ms = performance.now() - t0;
  // Download path required by M0 CSP rule: anchor + blob URL, never fetch(blob:).
  const url = URL.createObjectURL(new Blob([out.bytes], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `report-${candidate}-${lang}.pdf`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { ms, b64: toB64(out.bytes), overflow: out.overflow ?? null };
}

// CSP positive controls: prove the served policy is actually enforced in this page.
async function controls() {
  const r = {};
  const wasm = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
  try { await WebAssembly.compile(wasm); r.wasmCompile = "allowed"; } catch (e) { r.wasmCompile = `blocked: ${e.name}`; }
  // eslint-disable-next-line no-new-func -- CSP positive control: this call MUST be blocked by script-src 'self'.
  try { new Function("return 1")(); r.newFunction = "allowed"; } catch (e) { r.newFunction = `blocked: ${e.name}`; }
  try { await fetch("data:application/octet-stream;base64,AAAA"); r.fetchData = "allowed"; } catch (e) { r.fetchData = `blocked: ${e.name}`; }
  const bu = URL.createObjectURL(new Blob(["x"]));
  try { await fetch(bu); r.fetchBlob = "allowed"; } catch (e) { r.fetchBlob = `blocked: ${e.name}`; }
  return r;
}

// The harness only WRITES a request object via page.evaluate and then clicks a real button: code invoked
// directly from page.evaluate runs as DevTools-initiated and bypasses the CSP eval check (observed:
// `new Function` succeeded that way), so every engine/control call must start from a page event handler.
document.getElementById("a").addEventListener("click", () => {
  const q = window.__req;
  window.__result = null;
  run(q.c, q.lang, q.opts).then((r) => { window.__result = r; }, (e) => { window.__result = { error: String(e) }; });
});
document.getElementById("b").addEventListener("click", () => {
  window.__result = null;
  controls().then((r) => { window.__result = r; });
});
