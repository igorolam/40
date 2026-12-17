/** User free text is limited by grapheme clusters (what a person perceives as characters), via Intl.Segmenter. */
export const FREE_NOTE_MAX_GRAPHEMES = 280;

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function countGraphemes(s: string): number {
  let n = 0;
  for (const _ of segmenter.segment(s)) n++;
  return n;
}

export function isWithinGraphemeLimit(s: string, max: number = FREE_NOTE_MAX_GRAPHEMES): boolean {
  return countGraphemes(s) <= max;
}
