// THROWAWAY: initial-bundle impact = gzip(entry with lazy PDF wiring) - gzip(entry without it).
import { build } from "vite";
import fs from "node:fs";
import zlib from "node:zlib";
const base = `import { createElement } from "react"; import { createRoot } from "react-dom/client";
createRoot(document.getElementById("status")).render(createElement("span", null, "ready"));`;
fs.writeFileSync("src/_baseline.js", base);
async function entryGzip(input) {
  const out = await build({ logLevel: "silent", configFile: false, build: { write: false, assetsInlineLimit: 0, rollupOptions: { input } } });
  const o = (Array.isArray(out) ? out[0] : out).output;
  const entry = o.find((c) => c.type === "chunk" && c.isEntry);
  const statics = [entry, ...entry.imports.map((f) => o.find((c) => c.fileName === f))];
  const code = statics.map((c) => c.code).join("");
  return { gz: zlib.gzipSync(code).length, lazy: entry.dynamicImports };
}
const a = await entryGzip("src/_baseline.js");
const b = await entryGzip("src/main.js");
fs.rmSync("src/_baseline.js");
console.log({ baselineGzipB: a.gz, withPdfWiringGzipB: b.gz, deltaB: b.gz - a.gz, lazyChunks: b.lazy });
