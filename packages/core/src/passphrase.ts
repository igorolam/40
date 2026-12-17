/** Recovery passphrase for `.enc` backups (G4-4): 6 × 4 symbols from 32 unambiguous symbols = 120 bits. */
export const PASSPHRASE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const MIN_PASSPHRASE_LENGTH = 10;

/** 256 is a multiple of 32, so `byte % 32` is unbiased. */
export function generatePassphrase(c: { getRandomValues<T extends Uint8Array>(a: T): T }): string {
  const bytes = c.getRandomValues(new Uint8Array(24));
  const chars = Array.from(bytes, (b) => PASSPHRASE_ALPHABET[b % 32]!);
  return [0, 4, 8, 12, 16, 20].map((i) => chars.slice(i, i + 4).join("")).join("-");
}

export const isAcceptablePassphrase = (p: string): boolean => p.trim().length >= MIN_PASSPHRASE_LENGTH;
