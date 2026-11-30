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
});
