// Static server for apps/landing/dist that applies public/_headers exactly like Cloudflare Pages (same parser as the
// web-app e2e server). Folder URLs (`/en/`, `/privacy/`) serve their index.html; unknown paths are 404 (no SPA fallback).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { headersFor, parseHeaders } from "../../web-app/scripts/serve-dist.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(process.env.DIST_DIR ?? path.join(here, "../dist"));
const PORT = Number(process.env.PORT ?? 4174);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".pdf": "application/pdf", ".svg": "image/svg+xml" };

export function createServer() {
  const rules = parseHeaders(fs.readFileSync(path.join(DIST, "_headers"), "utf8"));
  return http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    let file = path.join(DIST, pathname);
    if (!file.startsWith(DIST)) return void res.writeHead(400).end();
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    const headers = Object.fromEntries(headersFor(rules, pathname));
    if (!fs.existsSync(file)) {
      const notFound = path.join(DIST, "404.html");
      res.writeHead(404, { ...headers, "Content-Type": TYPES[".html"] });
      return void (fs.existsSync(notFound) ? fs.createReadStream(notFound).pipe(res) : res.end("Not found"));
    }
    headers["Content-Type"] = TYPES[path.extname(file)] ?? "application/octet-stream";
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createServer().listen(PORT, "127.0.0.1", () => console.log(`serving ${DIST} on http://127.0.0.1:${PORT}`));
}
