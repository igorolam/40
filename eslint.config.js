import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import calm from "./tools/eslint-plugin-calm/src/index.js";

const bannedSyntax = [
  { selector: "AssignmentExpression[left.property.name=/^(innerHTML|outerHTML)$/]", message: "innerHTML/outerHTML assignment is banned (XSS). Render text via React." },
  { selector: "CallExpression[callee.property.name=/^(insertAdjacentHTML|write|writeln)$/]", message: "insertAdjacentHTML/document.write are banned (XSS)." },
  { selector: "Property[key.name=/^(innerHTML|outerHTML)$/]", message: "innerHTML/outerHTML are banned (XSS)." },
];

export default tseslint.config(
  { ignores: ["**/dist/**", "**/dist-ssr/**", "**/dist-scan/**", "**/lighthouse-results/**", "**/node_modules/**", "**/coverage/**", "**/playwright-report/**", "**/test-results/**", "**/dev-dist/**", "assets/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2023, sourceType: "module", globals: { ...globals.browser, ...globals.node } },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-restricted-syntax": ["error", ...bannedSyntax],
      "@typescript-eslint/no-explicit-any": "error",
      // `_`-prefixed bindings and rest-siblings are intentional (e.g. stripping pinHash/licenseToken from exports).
      "@typescript-eslint/no-unused-vars": ["error", { varsIgnorePattern: "^_", argsIgnorePattern: "^_", ignoreRestSiblings: true }],
    },
  },
  {
    files: ["**/*.{jsx,tsx}"],
    plugins: { react, "react-hooks": reactHooks, calm },
    settings: { react: { version: "19" } },
    rules: {
      ...react.configs.recommended.rules,
      ...react.configs["jsx-runtime"].rules,
      ...reactHooks.configs.recommended.rules,
      "react/no-danger": "error",
      "react/no-danger-with-children": "error",
      "react/prop-types": "off",
    },
  },
  {
    // physical-direction ban applies to every JS/TS source (clsx/cn/twMerge calls live in .ts too)
    files: ["**/*.{js,jsx,ts,tsx}"],
    plugins: { calm },
    rules: { "calm/no-physical-direction": "error" },
  },
);
