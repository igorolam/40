import { describe, expect, it } from "vitest";
import { ESLint } from "eslint";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const eslint = new ESLint({ cwd: root, overrideConfigFile: path.join(root, "eslint.config.js") });
const VIRTUAL = path.join(root, "apps/web-app/src/__virtual__.tsx");

async function lint(code: string, file = VIRTUAL) {
  const [res] = await eslint.lintText(code, { filePath: file });
  return res!.messages.filter((m) => m.severity === 2);
}
const ids = (m: { ruleId: string | null }[]) => m.map((x) => x.ruleId);

describe("G0-3 negative fixtures: each banned construct must error", () => {
  const bad: Array<[string, string, string]> = [
    ["ml-4 in JSX className", `export const A = () => <div className="ml-4 flex" />;`, "calm/no-physical-direction"],
    ["text-left in JSX className", `export const A = () => <div className="text-left" />;`, "calm/no-physical-direction"],
    ["variant-prefixed md:pr-2", `export const A = () => <div className="md:hover:pr-2" />;`, "calm/no-physical-direction"],
    ["negative -ml-2", `export const A = () => <div className="-ml-2" />;`, "calm/no-physical-direction"],
    ["important !ml-2", `export const A = () => <div className="!ml-2" />;`, "calm/no-physical-direction"],
    ["border-l", `export const A = () => <div className="border-l-2" />;`, "calm/no-physical-direction"],
    ["rounded-tl-lg", `export const A = () => <div className="rounded-tl-lg" />;`, "calm/no-physical-direction"],
    ["clsx() arg", `import clsx from "clsx"; export const x = clsx("p-2", "ml-4");`, "calm/no-physical-direction"],
    ["cn() arg in JSX expression", `export const A = ({a}:{a:boolean}) => <div className={cn("p-2", a && "text-right")} />;`, "calm/no-physical-direction"],
    ["twMerge() arg", `export const x = twMerge("p-2", "pl-3");`, "calm/no-physical-direction"],
    ["cn() object key", `export const x = cn({ "mr-2": true });`, "calm/no-physical-direction"],
    ["template literal className", "export const A = ({s}:{s:string}) => <div className={`flex ${s} float-left`} />;", "calm/no-physical-direction"],
    ["conditional className expression", `export const A = ({a}:{a:boolean}) => <div className={a ? "left-0" : "right-0"} />;`, "calm/no-physical-direction"],
    ["class-named variable", `const buttonClasses = "mr-3 flex";\nexport { buttonClasses };`, "calm/no-physical-direction"],
    ["dangerouslySetInnerHTML", `export const A = () => <div dangerouslySetInnerHTML={{ __html: "x" }} />;`, "react/no-danger"],
    ["el.innerHTML =", `export const f = (el: HTMLElement) => { el.innerHTML = "<b>x</b>"; };`, "no-restricted-syntax"],
    ["el.outerHTML =", `export const f = (el: HTMLElement) => { el.outerHTML = "x"; };`, "no-restricted-syntax"],
    ["insertAdjacentHTML", `export const f = (el: HTMLElement) => { el.insertAdjacentHTML("beforeend", "x"); };`, "no-restricted-syntax"],
    ["document.write", `export const f = () => { document.write("x"); };`, "no-restricted-syntax"],
    ["eval(", `export const f = (s: string) => eval(s);`, "no-eval"],
    ["new Function", `export const f = (s: string) => new Function(s);`, "no-new-func"],
    ["setTimeout(string)", `export const f = () => setTimeout("alert(1)", 0);`, "no-implied-eval"],
  ];
  for (const [name, code, rule] of bad) {
    it(`rejects ${name}`, async () => {
      expect(ids(await lint(code))).toContain(rule);
    });
  }
});

describe("positive fixtures: allowed code produces no errors", () => {
  const good: Array<[string, string]> = [
    ["allowlisted centering idiom", `export const A = () => <div className="absolute left-1/2 -translate-x-1/2" />;`],
    ["logical utilities", `export const A = () => <div className="ms-4 me-2 ps-3 pe-3 text-start text-end border-s rounded-s-lg start-0 end-0" />;`],
    ["lookalikes are not physical", `export const A = () => <div className="border-lime-500 rounded-lg plain left-1/2 text-lg" />;`],
    ["non-class strings containing ml-4", `export const msg = "the ml-4 token in prose";`],
    ["textContent assignment", `export const f = (el: HTMLElement) => { el.textContent = "x"; };`],
  ];
  for (const [name, code] of good) {
    it(`accepts ${name}`, async () => {
      expect(await lint(code)).toEqual([]);
    });
  }
});
