/**
 * fontkit auto-detects the script of every string it lays out and REVERSES the glyphs of RTL (Hebrew) text;
 * pdf-lib passes no direction. Our lines are already in visual order, so the object handed to the PUBLIC
 * `PDFDocument.registerFontkit()` API is wrapped to always lay out with direction 'ltr' (spike finding 1).
 */
interface LayoutFont {
  layout(text: string, features?: unknown, script?: unknown, language?: unknown, direction?: string): unknown;
}
interface FontkitLike<F> {
  create(buffer: Uint8Array, postscriptName?: string): F;
}

export function ltrPinnedFontkit<F extends LayoutFont, K extends FontkitLike<F>>(fontkit: K): K {
  return {
    ...fontkit,
    create(buffer: Uint8Array, postscriptName?: string): F {
      const font = fontkit.create(buffer, postscriptName);
      const layout = font.layout.bind(font);
      font.layout = (text, features) => layout(text, features, undefined, undefined, "ltr");
      return font;
    },
  };
}
