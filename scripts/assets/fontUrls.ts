/**
 * The URLs the pixel fonts are served at. A deployment may cache `/fonts/` as immutable, so fonts
 * whose bytes change must change URL too: every reference carries `?v=` + `FONT_URL_VERSION`, the
 * start of a hash over the generated files.
 *
 * Stylesheets and HTML cannot import this constant, so they spell the version out;
 * `scripts/check-font-urls.ts` (run by `npm run build`) fails if the version no longer matches the
 * fonts being shipped, or if any reference in the build lacks it.
 *
 * Imports nothing on purpose, so build-time scripts can use it without pulling in the app.
 */

/** `fontContentVersion` (scripts/check-font-urls.ts) of the fonts the generator writes. */
export const FONT_URL_VERSION = '15a18ebf3e';

/** The versioned URL of a font, by its file stem (`PIXEL_FONTS[n].file`). */
export function fontUrl(file: string): string {
  return `/fonts/${file}.ttf?v=${FONT_URL_VERSION}`;
}

/** Every font URL in `text` that does not carry the current version, as written. */
export function unversionedFontUrls(text: string): string[] {
  return [...text.matchAll(/\/fonts\/[\w.-]+\.ttf(?:\?[^"')\s]*)?/g)]
    .map((match) => match[0])
    .filter((url) => !url.endsWith(`.ttf?v=${FONT_URL_VERSION}`));
}
