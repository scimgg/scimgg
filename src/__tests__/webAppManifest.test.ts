import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf-8');

// Installed, the app runs in its own window, the one place the browser lets the page cancel
// tab and window keys such as Ctrl+W (useAppHotkeys does).
describe('web app manifest', () => {
  it('is linked from the game page', () => {
    expect(read('index.html')).toContain('<link rel="manifest" href="/manifest.json" />');
  });

  it('installs the game page as its own fullscreen app', () => {
    const manifest = JSON.parse(read('public/manifest.json'));
    expect(manifest).toMatchObject({ start_url: '/', scope: '/', display: 'fullscreen' });
    expect(manifest.name).toEqual(expect.any(String));
    expect(manifest.short_name).toEqual(expect.any(String));
  });

  it('has the 192 and 512 px icons a browser needs to offer the install', () => {
    const { icons } = JSON.parse(read('public/manifest.json')) as { icons: { src: string; sizes: string }[] };
    for (const size of [192, 512]) {
      const icon = icons.find(({ sizes }) => sizes === `${size}x${size}`);
      // A PNG's width, from its header.
      expect(readFileSync(path.join(process.cwd(), 'public', icon!.src)).readUInt32BE(16)).toBe(size);
    }
  });
});
