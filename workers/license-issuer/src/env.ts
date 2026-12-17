export type Environment = "production" | "staging" | "development";

/** M5-D5 agent call 5: fails closed — anything but the exact strings "staging" / "development" is production. */
export function resolveEnvironment(raw: string | undefined): Environment {
  return raw === "staging" || raw === "development" ? raw : "production";
}
