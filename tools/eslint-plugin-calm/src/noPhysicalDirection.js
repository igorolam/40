import { findPhysicalTokens } from "./classTokens.js";

const CLASS_ATTRS = new Set(["className", "class"]);
const CLASS_FNS = new Set(["clsx", "cn", "twMerge", "twJoin", "cva", "classNames", "classnames", "cx", "tv"]);
const CLASS_VARS = /(?:class(?:es|name|names)?|cls)$/i;

function calleeName(callee) {
  if (callee.type === "Identifier") return callee.name;
  if (callee.type === "MemberExpression" && callee.property.type === "Identifier") return callee.property.name;
  return null;
}

/** Is `node` (a string Literal / TemplateElement) located in a "class string" context? */
function inClassContext(node, context) {
  const ancestors = context.sourceCode.getAncestors(node);
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i];
    if (a.type === "JSXAttribute" && a.name.type === "JSXIdentifier" && CLASS_ATTRS.has(a.name.name)) return true;
    if (a.type === "CallExpression") {
      const n = calleeName(a.callee);
      if (n && CLASS_FNS.has(n)) return true;
    }
    if (a.type === "VariableDeclarator" && a.id.type === "Identifier" && CLASS_VARS.test(a.id.name)) return true;
  }
  return false;
}

/** @type {import("eslint").Rule.RuleModule} */
export const noPhysicalDirection = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      physical:
        "Physical-direction utility '{{token}}' is banned. Use the logical equivalent (ms-/me-/ps-/pe-/start-/end-/text-start/text-end/border-s/rounded-s).",
    },
  },
  create(context) {
    function check(node, text) {
      if (!text) return;
      const bad = findPhysicalTokens(text);
      if (bad.length === 0) return;
      if (!inClassContext(node, context)) return;
      for (const token of bad) context.report({ node, messageId: "physical", data: { token } });
    }
    return {
      Literal(node) {
        if (typeof node.value === "string") check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.cooked ?? node.value.raw);
      },
    };
  },
};
