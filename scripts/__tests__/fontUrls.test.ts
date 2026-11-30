import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { setupOutputPath, skipWithoutSetup } from '../../src/test/helpers/setupAssets';
import { FONT_URL_VERSION, fontUrl, unversionedFontUrls } from '../assets/fontUrls';
import { PIXEL_FONTS } from '../assets/generateFonts';
import { checkFontUrls, fontContentVersion } from '../check-font-urls';

const root = process.cwd();
const read = (file: string) => readFileSync(path.join(root, file), 'utf-8');
const fontRefs = (text: string) => [...text.matchAll(/\/fonts\/([\w.-]+)\.ttf/g)].map((match) => match[1]);

describe('font URLs', () => {
  it('flags a reference with no version or another one, and accepts the current one', () => {
    const text = `url("/fonts/A.ttf") url('/fonts/B.ttf?v=0000000000') href="${fontUrl('C')}"`;
    expect(unversionedFontUrls(text)).toEqual(['/fonts/A.ttf', '/fonts/B.ttf?v=0000000000']);
  });

  it.each([
    ['index.html', PIXEL_FONTS.length],
    ['src/index.css', PIXEL_FONTS.length],
  ])('%s references every font it loads at the current version', (file, count) => {
    const text = read(file);
    expect(fontRefs(text)).toHaveLength(count);
    expect(unversionedFontUrls(text)).toEqual([]);
  });
});

describe.skipIf(skipWithoutSetup('fonts'))('font URL version, on the generated fonts', () => {
  const fontDir = path.dirname(setupOutputPath('fonts'));
  let dist: string | null = null;
  afterEach(() => {
    if (dist) rmSync(dist, { recursive: true, force: true });
    dist = null;
  });

  it('is the hash of the fonts the generator wrote', () => {
    expect(fontContentVersion(fontDir)).toBe(FONT_URL_VERSION);
  });

  it('finds a stale reference anywhere in a build, and passes one that versions them all', () => {
    dist = mkdtempSync(path.join(tmpdir(), 'font-urls-'));
    cpSync(fontDir, path.join(dist, 'fonts'), { recursive: true });
    mkdirSync(path.join(dist, 'assets'));
    writeFileSync(path.join(dist, 'index.html'), `<link rel="preload" href="${fontUrl('RuneScape-Plain-12')}">`);
    writeFileSync(path.join(dist, 'assets', 'ui.css'), `@font-face{src:url(${fontUrl('RuneScape-Small')})}`);
    expect(checkFontUrls(dist)).toEqual([]);

    writeFileSync(path.join(dist, 'assets', 'old.css'), '@font-face{src:url(/fonts/RuneScape-Small.ttf)}');
    expect(checkFontUrls(dist)).toEqual(['assets/old.css references /fonts/RuneScape-Small.ttf']);

    writeFileSync(path.join(dist, 'fonts', 'RuneScape-Small.ttf'), 'changed');
    expect(checkFontUrls(dist)[0]).toMatch(/hash to \w+, not FONT_URL_VERSION/);
  });
});
