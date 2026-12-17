// Static server for dist/ that applies public/_headers exactly like Cloudflare Pages (merge all matching rules).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(process.env.DIST_DIR ?? path.join(here, "../dist"));
const PORT = Number(process.env.PORT ?? 4173);

export function parseHeaders(text) {
  const rules = [];
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    if (!/^\s/.test(raw)) { cur = { pattern: raw.trim(), headers: [] }; rules.push(cur); continue; }
    const i = raw.indexOf(":");
    if (cur && i > 0) cur.headers.push([raw.slice(0, i).trim(), raw.slice(i + 1).trim()]);
  }
  return rules;
}
const toRegex = (p) => new RegExp("^" + p.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("(.*)") + "$");

export function headersFor(rules, pathname) {
  const out = new Map();
  for (const r of rules) {
    if (!toRegex(r.pattern).test(pathname)) continue;
    for (const [k, v] of r.headers) out.set(k, out.has(k) ? `${out.get(k)}, ${v}` : v);
  }
  return out;
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".txt": "text/plain; charset=utf-8" };

export function createServer() {
  const rules = parseHeaders(fs.readFileSync(path.join(DIST, "_headers"), "utf8"));
  return http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    let file = path.join(DIST, pathname === "/" ? "index.html" : pathname);
    if (!file.startsWith(DIST)) { res.writeHead(400).end(); return; }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      if (path.extname(pathname)) { res.writeHead(404, Object.fromEntries(headersFor(rules, pathname))).end("Not found"); return; }
      file = path.join(DIST, "index.html"); // SPA fallback
    }
    const headers = Object.fromEntries(headersFor(rules, pathname));
    headers["Content-Type"] = TYPES[path.extname(file)] ?? "application/octet-stream";
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createServer().listen(PORT, "127.0.0.1", () => console.log(`serving ${DIST} on http://127.0.0.1:${PORT}`));
}
