import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { expandIndex, OFFLINE_CACHE, openPack } from '../../src/offline/offlineFiles';
import { withdrawOffline, writeOfflineFiles } from '../build-offline';

let dist: string;
const write = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(dist, file)), { recursive: true });
  writeFileSync(path.join(dist, file), text);
};
beforeEach(() => {
  dist = mkdtempSync(path.join(tmpdir(), 'scimgg-build-offline-'));
  write('index.html', 'page');
  write('legal/index.html', 'legal page');
  write('assets/index-abc.js', 'script');
  write('assets/items/4151.png', 'whip');
  write('assets/items/28338.png', 'axe');
  write('osrs-cache/cache.pack', 'pack');
  write('osrs-cache/manifest.json', '{}');
  write('osrs-cache/.unpacked/disk.zip', 'left by setup');
  write('licenses.txt', 'notices');
  write('bzip2.wasm', 'node only');
  write('offline-reset.html', 'recovery page');
});
afterEach(() => rmSync(dist, { recursive: true, force: true }));

it('lists what the game loads, with small files packed', async () => {
  const { files, packs } = expandIndex(writeOfflineFiles(dist));
  expect(Object.keys(files)).toEqual(['/assets/index-abc.js', '/licenses.txt', '/osrs-cache/cache.pack']);
  expect(files['/osrs-cache/cache.pack'].url).toBe(`/osrs-cache/cache.pack?v=${files['/osrs-cache/cache.pack'].hash}`);
  expect(Object.keys(packs).sort()).toEqual(['items-1', 'items-7', 'shell']);
  const shell = await openPack(new Blob([readFileSync(path.join(dist, packs.shell.url))]));
  expect(await shell('/index.html')?.text()).toBe('page');
  expect(await shell('/legal/index.html')?.text()).toBe('legal page');
  expect(shell('/missing')).toBeNull();
});

it('keeps every other hash when one item icon changes, and the same index when nothing does', () => {
  const before = expandIndex(writeOfflineFiles(dist));
  expect(expandIndex(writeOfflineFiles(dist))).toEqual(before);
  write('assets/items/28338.png', 'new axe');
  const after = expandIndex(writeOfflineFiles(dist));
  expect(after.files).toEqual(before.files);
  expect(after.packs['items-1']).toEqual(before.packs['items-1']);
  expect(after.packs.shell).toEqual(before.packs.shell);
  expect(after.packs['items-7'].hash).not.toBe(before.packs['items-7'].hash);
});

it('leaves out nothing but what the browser never loads', async () => {
  write('assets/a-new-folder/a.gif', 'image');
  const { files, packs } = expandIndex(writeOfflineFiles(dist));
  const listed = new Set(Object.keys(files));
  for (const { url } of Object.values(packs)) {
    const header = readFileSync(path.join(dist, url));
    const entries = JSON.parse(header.subarray(4, 4 + header.readUInt32BE(0)).toString()) as Record<string, unknown>;
    for (const file of Object.keys(entries)) listed.add(file);
  }
  expect([...listed].sort()).toEqual([
    '/assets/a-new-folder/a.gif',
    '/assets/index-abc.js',
    '/assets/items/28338.png',
    '/assets/items/4151.png',
    '/index.html',
    '/legal/index.html',
    '/licenses.txt',
    '/osrs-cache/cache.pack',
    '/osrs-cache/manifest.json',
  ]);
});

it('leaves out network-only paths, and tells the worker about them', async () => {
  write('legal-notes.txt', 'notes');
  write('assets/tool-abc.js', 'a tool of the host');
  const { files, packs, networkOnly } = expandIndex(writeOfflineFiles(dist, ['/legal', '/assets/tool']));
  expect(networkOnly).toEqual(['/offline-reset', '/legal', '/assets/tool']);
  expect(Object.keys(files)).toEqual(['/assets/index-abc.js', '/licenses.txt', '/osrs-cache/cache.pack']);
  const shell = await openPack(new Blob([readFileSync(path.join(dist, packs.shell.url))]));
  expect(shell('/legal/index.html')).toBeNull();
  expect(shell('/offline-reset.html')).toBeNull();
  expect(() => writeOfflineFiles(dist, ['api'])).toThrow('starts with /');
});

it('refuses a file it has no content type for, unless the server keeps it', () => {
  write('assets/data.bin', 'plain bytes on purpose');
  write('assets/model.glb', 'model');
  expect(() => writeOfflineFiles(dist)).toThrow('/assets/model.glb has no content type');
  expect(Object.keys(writeOfflineFiles(dist, ['/assets/model.glb']).files)).toContain('/assets/data.bin');
});

it('refuses a build without the game cache', () => {
  rmSync(path.join(dist, 'osrs-cache'), { recursive: true });
  expect(() => writeOfflineFiles(dist)).toThrow('npm run setup');
});

it('withdraws with a worker that deletes the copy and itself, and serves nothing', async () => {
  withdrawOffline(dist);
  expect(readFileSync(path.join(dist, 'sw.js'), 'utf-8')).not.toMatch(/\/[/*]/);
  const listeners = new Map<string, (event: { waitUntil(work: Promise<unknown>): void }) => void>();
  const done: string[] = [];
  const run = new Function(
    'addEventListener',
    'skipWaiting',
    'caches',
    'registration',
    readFileSync(path.join(dist, 'sw.js'), 'utf-8'),
  );
  run(
    (type: string, listener: () => void) => listeners.set(type, listener),
    () => done.push('skipWaiting'),
    {
      delete: async (name: string) => {
        done.push(`delete ${name}`);
        throw new Error('storage is broken');
      },
    },
    { unregister: async () => done.push('unregister') },
  );
  expect([...listeners.keys()]).toEqual(['install', 'activate']);
  let work: Promise<unknown> = Promise.resolve();
  for (const listener of listeners.values()) {
    listener({
      waitUntil: (promise) => {
        work = promise;
      },
    });
  }
  await expect(work).rejects.toThrow('storage is broken');
  expect(done).toEqual(['skipWaiting', `delete ${OFFLINE_CACHE}`, 'unregister']);
});

it('runs last in the build, once every file is final', () => {
  const steps = (JSON.parse(readFileSync('package.json', 'utf-8')).scripts.build as string).split(' && ');
  expect(steps.at(-1)).toBe('tsx scripts/build-offline.ts');
});
