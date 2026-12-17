// THROWAWAY: gzip size of each library alone (minified, ESM, tree-shaken to what the spike imports).
import { build } from "vite";
import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";
const tmp = path.resolve("measure-tmp");
const cases = {
  "pdf-lib (PDFDocument,rgb)": `import { PDFDocument, rgb } from "pdf-lib"; globalThis.x = [PDFDocument, rgb];`,
  "@pdf-lib/fontkit": `import f from "@pdf-lib/fontkit"; globalThis.x = f;`,
  "bidi-js": `import b from "bidi-js"; globalThis.x = b;`,
  "@react-pdf/renderer (excl. react)": `import { Document, Page, View, Text, StyleSheet, Font, pdf } from "@react-pdf/renderer"; globalThis.x = [Document, Page, View, Text, StyleSheet, Font, pdf];`,
};
fs.mkdirSync(tmp, { recursive: true });
const rows = [];
for (const [name, code] of Object.entries(cases)) {
  const entry = path.join(tmp, "entry.js");
  fs.writeFileSync(entry, code);
  const out = await build({ logLevel: "silent", configFile: false, build: { write: false, minify: true, rollupOptions: { input: entry, external: ["react", "react-dom"] } } });
  const js = (Array.isArray(out) ? out[0] : out).output.filter((o) => o.type === "chunk").map((o) => o.code).join("");
  rows.push({ name, rawKB: +(js.length / 1000).toFixed(1), gzipKB: +(zlib.gzipSync(js).length / 1000).toFixed(1) });
}
fs.rmSync(tmp, { recursive: true });
console.table(rows);
