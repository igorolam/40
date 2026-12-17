/** `navigator.storage.persist()` on boot (G4-2); the UI shows the browser's real answer, never an assumption. */
export type PersistState = "pending" | "granted" | "denied" | "unsupported";

let state: PersistState = "pending";
const listeners = new Set<() => void>();
const set = (s: PersistState) => {
  state = s;
  for (const l of listeners) l();
};

export function requestPersist(): void {
  const storage = typeof navigator === "undefined" ? undefined : navigator.storage;
  if (!storage || typeof storage.persist !== "function") return set("unsupported");
  storage.persist().then(
    (granted) => set(granted ? "granted" : "denied"),
    () => set("unsupported"),
  );
}

export const getPersistState = (): PersistState => state;
export function subscribePersist(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
