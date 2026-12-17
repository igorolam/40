import fs from "node:fs";
import { validateState } from "./stateSchema.ts";

const file = process.argv[2] ?? "docs/project-state.json";
const res = validateState(JSON.parse(fs.readFileSync(file, "utf8")));
if (!res.ok) {
  console.error(`INVALID ${file}:\n - ${res.errors.join("\n - ")}`);
  process.exit(1);
}
const summary = res.state.milestones.map((m) => `${m.id}:${m.status}(${m.gates.filter((g) => g.passed).length}/${m.gates.length})`).join(" ");
console.log(`OK ${file} — active ${res.state.activeMilestone} — ${summary}`);
