import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const wfDir = path.join(root, ".github/workflows");
const workflows = fs.readdirSync(wfDir).filter((f) => /\.ya?ml$/.test(f)).map((f) => [f, fs.readFileSync(path.join(wfDir, f), "utf8")] as const);

describe("G0-11 CI hygiene", () => {
  it("has at least one workflow", () => expect(workflows.length).toBeGreaterThan(0));
  for (const [name, text] of workflows) {
    it(`${name}: every 'uses:' is pinned to a 40-char commit SHA`, () => {
      const uses = [...text.matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)].map((m) => m[1]!);
      expect(uses.length).toBeGreaterThan(0);
      for (const u of uses) expect(u, u).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
    });
    it(`${name}: installs with --frozen-lockfile --ignore-scripts and never plain install`, () => {
      const installs = text.split("\n").filter((l) => /pnpm install/.test(l));
      expect(installs.length).toBeGreaterThan(0);
      for (const l of installs) {
        expect(l).toMatch(/--frozen-lockfile/);
        expect(l).toMatch(/--ignore-scripts/);
      }
    });
    it(`${name}: least-privilege permissions and gitleaks step`, () => {
      expect(text).toMatch(/permissions:\s*\n\s+contents: read/);
      expect(text).toMatch(/gitleaks/);
    });
  }
  it(".npmrc forces ignore-scripts; lockfile committed", () => {
    expect(fs.readFileSync(path.join(root, ".npmrc"), "utf8")).toMatch(/^ignore-scripts=true$/m);
    expect(fs.existsSync(path.join(root, "pnpm-lock.yaml"))).toBe(true);
  });
  it("dependabot covers npm and github-actions", () => {
    const d = fs.readFileSync(path.join(root, ".github/dependabot.yml"), "utf8");
    expect(d).toMatch(/package-ecosystem: npm/);
    expect(d).toMatch(/package-ecosystem: github-actions/);
  });
});
