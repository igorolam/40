/**
 * Pre-signed dev/test license tokens for kid "dev-k1" (M4-D4, agent call 1). The dev-k1 SECRET key was generated in
 * memory by a one-off ceremony and destroyed; it is not in this repository. These tokens are valid ONLY against
 * DEV_PUBLIC_KEYS, which is compiled into staging/preview builds only (never production). New fixtures need a new kid.
 */
export const DEV_LICENSE_TOKENS = Object.freeze({
  /** {"issuedAt":"2026-12-17","kid":"dev-k1","tier":"paid","v":1} */
  paid: "eyJpc3N1ZWRBdCI6IjIwMjYtMTItMTciLCJraWQiOiJkZXYtazEiLCJ0aWVyIjoicGFpZCIsInYiOjF9.68d0XzE0Vg_rsLHBI9lvoxX03m-ewJoplEqEtRr8z3JgZ1b-YhwSao_s6_wexO3bZJNN9hCjP3jDwji-vtF4Bg",
  /** {"issuedAt":"2026-12-17","kid":"dev-k1","tier":"open_door","v":1} */
  openDoor: "eyJpc3N1ZWRBdCI6IjIwMjYtMTItMTciLCJraWQiOiJkZXYtazEiLCJ0aWVyIjoib3Blbl9kb29yIiwidiI6MX0.OcF7Ky1VJVxjXjhtC-mhvoBSi-jpPAJdxNS7rreZAbh8dpIO4PJJ87s-u537o_3QvhKKGnoFuHHVNc7T4lztBQ",
  /** Signed by dev-k1 but claims kid "dev-k9" (unknown kid -> rejected). */
  unknownKid: "eyJpc3N1ZWRBdCI6IjIwMjYtMTItMTciLCJraWQiOiJkZXYtazkiLCJ0aWVyIjoicGFpZCIsInYiOjF9.HX7TDjSZhBte5_M87-r7ne5YXObc2Z59pshmpmU8LBF-hf5o5JQi3ybzyp0Z3EySoawmVciYW3ICH8NawC_sBw",
  /** Valid signature over NON-canonical (unsorted) payload bytes -> rejected. */
  nonCanonical: "eyJ2IjoxLCJraWQiOiJkZXYtazEiLCJ0aWVyIjoicGFpZCIsImlzc3VlZEF0IjoiMjAyNi0xMi0xNyJ9.UzFIWw1H9lDG-DsbnuDka6eqxdvg69_17LfFj2QXn0SeFWqWGtYSkt6AXYlHPewrVgQ7K24yvXIn4M1iFUhjBQ",
});

/** Flips one bit of the signature part (tampered token). */
export function tamperToken(token: string): string {
  const [p, s] = token.split(".") as [string, string];
  const c = s.charAt(5);
  return `${p}.${s.slice(0, 5)}${c === "A" ? "B" : "A"}${s.slice(6)}`;
}
