// Physical-direction Tailwind utilities are banned; logical equivalents are required (RTL/LTR from day one).
// Allowlist: `left-1/2` / `right-1/2` (+ translate-x) is the symmetric centering idiom and is direction-neutral.

const PHYSICAL = [
  /^(?:m|p|scroll-m|scroll-p)[lr]-/, //                   ml-4 pr-2 scroll-ml-3
  /^(?:left|right)-/, //                                  left-0 right-4
  /^text-(?:left|right)$/, //                             text-left
  /^float-(?:left|right)$/,
  /^clear-(?:left|right)$/,
  /^border-[lr](?:-|$)/, //                               border-l border-r-2 (not border-lime-500)
  /^rounded-(?:l|r|tl|tr|bl|br)(?:-|$)/, //               rounded-l-lg (not rounded-lg)
  /^origin-(?:left|right|top-left|top-right|bottom-left|bottom-right)$/,
  /^(?:divide|space)-x-reverse$/, //                      direction-dependent
];

const ALLOWED = new Set(["left-1/2", "right-1/2"]);

/** Strip variants (`md:`, `hover:`, `[&>*]:`), important `!`, and a leading negative `-`. */
export function baseUtility(token) {
  let t = token;
  // split on ':' that are not inside [...] arbitrary variants
  let depth = 0;
  let last = -1;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === "[") depth++;
    else if (c === "]") depth = Math.max(0, depth - 1);
    else if (c === ":" && depth === 0) last = i;
  }
  if (last >= 0) t = t.slice(last + 1);
  t = t.replace(/^!/, "").replace(/!$/, "");
  return t.replace(/^-/, "");
}

/** @returns {string[]} offending class tokens found in a raw class string */
export function findPhysicalTokens(text) {
  const out = [];
  for (const raw of text.split(/\s+/)) {
    if (!raw) continue;
    const base = baseUtility(raw);
    if (ALLOWED.has(base)) continue;
    if (PHYSICAL.some((re) => re.test(base))) out.push(raw);
  }
  return out;
}
