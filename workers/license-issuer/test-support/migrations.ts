/** Applies migrations/*.sql in order to a D1 database (tests + local Worker; production uses `wrangler d1 migrations apply`). */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { D1Like } from "../src/types.ts";

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../migrations");

export async function applyMigrations(db: D1Like): Promise<void> {
  for (const f of fs.readdirSync(DIR).filter((n) => n.endsWith(".sql")).sort()) {
    const sql = fs.readFileSync(path.join(DIR, f), "utf8");
    for (const stmt of sql.split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(stmt).run();
  }
}
