import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  encodePack,
  OFFLINE_CACHE,
  type OfflineFile,
  type OfflineIndex,
  packGroupOf,
  storedKey,
} from '../offlineFiles';
import {
  answerRequest,
  createOfflineReader,
  downloadMissing,
  offlinePathOf,
  pruneStored,
  replaceStored,
} from '../offlineStore';
import { createFakeCaches } from './fakeCaches';

const bytesOf = (text: string) => new TextEncoder().encode(text);
const server = new Map<string, Uint8Array>();
const requested: string[] = [];

/** Publishes `bytes` at `url` and returns the index entry for it. */
function publish(url: string, bytes: Uint8Array): OfflineFile {
  server.set(url, bytes);
  return { url, hash: createHash('sha256').update(bytes).digest('hex'), size: bytes.length };
}

function release(script: string, icon = 'icon 4151'): OfflineIndex {
  return {
    files: {
      [`/assets/${script}.js`]: publish(`/assets/${script}.js`, bytesOf(script)),
      '/osrs-cache/cache.pack': publish('/osrs-cache/cache.pack?v=1', bytesOf('the game cache')),
    },
    packs: {
      shell: publish(`/shell-${script}.bin`, encodePack([['/index.html', bytesOf(`page of ${script}`)]])),
      'items-1': publish(`/items-${icon}.bin`, encodePack([['/assets/items/4151.png', bytesOf(icon)]])),
    },
    networkOnly: ['/offline-reset', '/api'],
  };
}

const progress = vi.fn();
const read = async (index: OfflineIndex, path: string) => (await createOfflineReader(index)(path))?.text() ?? null;

beforeEach(() => {
  vi.stubGlobal('caches', createFakeCaches());
  vi.stubGlobal('fetch', async (url: string) => {
    requested.push(url);
    const bytes = server.get(url);
    return bytes ? new Response(bytes.slice()) : new Response(null, { status: 404 });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  progress.mockReset();
  server.clear();
  requested.length = 0;
});

describe('the offline copy', () => {
  it('serves every file of the version it downloaded, packed or not', async () => {
    const index = release('v1');
    await downloadMissing(index, progress);
    expect(await read(index, '/index.html')).toBe('page of v1');
    expect(await read(index, '/assets/items/4151.png')).toBe('icon 4151');
    expect(await read(index, '/osrs-cache/cache.pack')).toBe('the game cache');
    const icon = await createOfflineReader(index)('/assets/items/4151.png');
    expect(icon?.headers.get('Content-Type')).toBe('image/png');
    expect(progress.mock.lastCall?.[0]).toBe(progress.mock.lastCall?.[1]);
  });

  it('opens a page of the build as itself, and every other route as the game', async () => {
    const index: OfflineIndex = {
      files: {},
      packs: {
        shell: publish(
          '/shell.bin',
          encodePack([
            ['/index.html', bytesOf('the game')],
            ['/yama/index.html', bytesOf('the Yama page')],
          ]),
        ),
      },
      networkOnly: [],
    };
    await downloadMissing(index, progress);
    const open = (path: string) => read(index, offlinePathOf(index, new URL(path, 'http://localhost'), true)!);
    expect(await open('/yama')).toBe('the Yama page');
    expect(await open('/yama/?popout=1')).toBe('the Yama page');
    expect(await open('/inferno/')).toBe('the game');
    expect(await open('/')).toBe('the game');
    // Not a route, so the network decides what it is.
    expect(await open('/legal/terms.html')).toBeNull();
  });

  it('downloads only what a new release changed, then drops what only the old one used', async () => {
    const old = release('v1');
    await downloadMissing(old, progress);
    requested.length = 0;
    const next = release('v2');
    await downloadMissing(next, progress);
    expect(requested).toEqual(['/assets/v2.js', '/shell-v2.bin']);
    // The running version keeps working until the new one takes over.
    expect(await read(old, '/index.html')).toBe('page of v1');
    await pruneStored(next);
    const kept = (await (await caches.open(OFFLINE_CACHE)).keys()).map((request) => new URL(request.url).pathname);
    expect(kept.sort()).toEqual(
      [...Object.values(next.files), ...Object.values(next.packs)].map((file) => storedKey(file.hash)).sort(),
    );
    expect(await read(next, '/osrs-cache/cache.pack')).toBe('the game cache');
  });

  it('carries on after an interrupted download', async () => {
    const index = release('v1');
    const page = server.get('/shell-v1.bin');
    server.delete('/shell-v1.bin');
    await expect(downloadMissing(index, progress)).rejects.toThrow('/shell-v1.bin: 404');
    requested.length = 0;
    server.set('/shell-v1.bin', page!);
    await downloadMissing(index, progress);
    expect(requested).toEqual(['/shell-v1.bin', '/items-icon 4151.bin']);
  });

  it('never stores bytes that are not the published ones', async () => {
    const index = release('v1');
    server.set('/assets/v1.js', bytesOf('another deploy'));
    await expect(downloadMissing(index, progress)).rejects.toThrow('does not match');
    expect(requested).toEqual(['/assets/v1.js', '/assets/v1.js']);
    const stored = await caches.open(OFFLINE_CACHE);
    expect(await stored.match(storedKey(index.files['/assets/v1.js'].hash))).toBeUndefined();
  });

  it('does not report a finished copy when it was turned off meanwhile', async () => {
    progress.mockImplementation((received: number) => {
      if (received > 0) void caches.delete(OFFLINE_CACHE);
    });
    await expect(downloadMissing(release('v1'), progress)).rejects.toThrow('removed while downloading');
  });

  it('answers nothing, and recreates nothing, once deleted', async () => {
    const index = release('v1');
    await downloadMissing(index, progress);
    await caches.delete(OFFLINE_CACHE);
    expect(await read(index, '/index.html')).toBeNull();
    expect(await caches.has(OFFLINE_CACHE)).toBe(false);
  });

  it('uses a game cache the page stored beforehand', async () => {
    const index = release('v1');
    const pack = index.files['/osrs-cache/cache.pack'];
    await (await caches.open(OFFLINE_CACHE)).put(storedKey(pack.hash), new Response('the game cache'));
    await downloadMissing(index, progress);
    expect(requested).not.toContain(pack.url);
  });
});

describe('reading a damaged file', () => {
  const store = async (file: OfflineFile, text: string) =>
    (await caches.open(OFFLINE_CACHE)).put(storedKey(file.hash), new Response(text));
  const stored = async (file: OfflineFile) =>
    (await (await caches.open(OFFLINE_CACHE)).match(storedKey(file.hash)))?.text();

  it('downloads a blank script and page again, and keeps the good copies', async () => {
    const index = release('v1');
    await downloadMissing(index, progress);
    await store(index.files['/assets/v1.js'], '');
    await store(index.packs.shell, '');
    requested.length = 0;
    expect(await read(index, '/assets/v1.js')).toBe('v1');
    expect(await read(index, '/index.html')).toBe('page of v1');
    expect(requested).toEqual(['/assets/v1.js', '/shell-v1.bin']);
    expect(await stored(index.files['/assets/v1.js'])).toBe('v1');
    expect(await read(index, '/index.html')).toBe('page of v1');
    expect(requested).toHaveLength(2);
  });

  it('downloads a missing file again, and leaves the request to the network when it cannot', async () => {
    const index = release('v1');
    await downloadMissing(index, progress);
    await (await caches.open(OFFLINE_CACHE)).delete(storedKey(index.packs.shell.hash));
    const open = createOfflineReader(index);
    const page = server.get('/shell-v1.bin')!;
    server.delete('/shell-v1.bin');
    await expect(open('/index.html')).rejects.toThrow('404');
    server.set('/shell-v1.bin', page);
    expect(await (await open('/index.html'))?.text()).toBe('page of v1');
  });

  it('serves the good bytes when there is no room to keep them', async () => {
    const index = release('v1');
    await downloadMissing(index, progress);
    await store(index.files['/assets/v1.js'], '');
    const cache = await caches.open(OFFLINE_CACHE);
    vi.stubGlobal('caches', {
      has: async () => true,
      open: async () => ({ ...cache, put: () => Promise.reject(new Error('quota')) }),
    });
    expect(await read(index, '/assets/v1.js')).toBe('v1');
  });

  it('checks a pack once, not for every icon in it', async () => {
    const index = release('v1');
    await downloadMissing(index, progress);
    const digest = vi.spyOn(crypto.subtle, 'digest');
    const open = createOfflineReader(index);
    await Promise.all([open('/assets/items/4151.png'), open('/assets/items/4151.png')]);
    await open('/assets/items/4152.png');
    expect(digest).toHaveBeenCalledOnce();
    digest.mockRestore();
  });

  it('downloads again when the browser cannot read its storage', async () => {
    const index = release('v1');
    vi.stubGlobal('caches', { has: () => Promise.reject(new Error('storage is broken')) });
    expect(await read(index, '/assets/v1.js')).toBe('v1');
  });

  describe('when the server has only wrong bytes', () => {
    const answer = async (path: string, isNavigation = false) => {
      const index = release('v1');
      await downloadMissing(index, progress);
      for (const file of [...Object.values(index.files), ...Object.values(index.packs)]) await store(file, '');
      for (const url of server.keys()) server.set(url, bytesOf(''));
      vi.stubGlobal('fetch', async (request: string | Request) =>
        typeof request === 'string' ? new Response('') : new Response('from the network'),
      );
      return answerRequest(createOfflineReader(index), path, new Request(`http://localhost${path}`), isNavigation);
    };

    it.each(['/assets/v1.js', '/assets/items/4151.png'])('answers %s with an error, not with those', async (path) => {
      expect((await answer(path)).type).toBe('error');
    });

    it('opens a page from the network, and leaves the game cache to the page', async () => {
      expect(await (await answer('/index.html', true)).text()).toBe('from the network');
      expect(await (await answer('/osrs-cache/cache.pack')).text()).toBe('');
    });
  });

  it('asks the network for what is not in the copy, and for everything once it is off', async () => {
    const index = release('v1');
    await downloadMissing(index, progress);
    vi.stubGlobal('fetch', async () => new Response('from the network'));
    const answer = async (path: string) =>
      (await answerRequest(createOfflineReader(index), path, new Request(`http://localhost${path}`), false)).text();
    expect(await answer('/assets/items/4152.png')).toBe('from the network');
    await caches.delete(OFFLINE_CACHE);
    expect(await answer('/assets/v1.js')).toBe('from the network');
  });

  it('leaves the game cache to the page, which checks it itself', async () => {
    const index = release('v1');
    await downloadMissing(index, progress);
    await store(index.files['/osrs-cache/cache.pack'], 'damaged');
    expect(await read(index, '/osrs-cache/cache.pack')).toBe('damaged');
  });
});

it('sends the headers a page and its files need', async () => {
  const index = release('v1');
  await downloadMissing(index, progress);
  const open = createOfflineReader(index);
  for (const path of ['/index.html', '/assets/v1.js', '/assets/items/4151.png', '/osrs-cache/cache.pack']) {
    const { headers } = (await open(path))!;
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.get('Referrer-Policy')).toBe('same-origin');
    expect(headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
    expect(headers.get('Content-Security-Policy')).toBe(path === '/index.html' ? "frame-ancestors 'self'" : null);
  }
});

describe('replacing a damaged file', () => {
  const damaged = async () => {
    const index = release('v1');
    await downloadMissing(index, progress);
    const pack = index.files['/osrs-cache/cache.pack'];
    await (await caches.open(OFFLINE_CACHE)).put(storedKey(pack.hash), new Response('damaged'));
    return { pack, stored: () => read(index, '/osrs-cache/cache.pack') };
  };

  it('stores the published bytes in its place', async () => {
    const { pack, stored } = await damaged();
    await replaceStored(pack, new Response('the game cache'));
    expect(await stored()).toBe('the game cache');
  });

  it('stores neither other bytes nor an error page', async () => {
    const { pack, stored } = await damaged();
    await replaceStored(pack, new Response('another cache'));
    await replaceStored(pack, new Response('the game cache', { status: 503 }));
    expect(await stored()).toBe('damaged');
  });

  it('does not bring back a copy that was turned off', async () => {
    const { pack } = await damaged();
    await caches.delete(OFFLINE_CACHE);
    await replaceStored(pack, new Response('the game cache'));
    expect(await caches.has(OFFLINE_CACHE)).toBe(false);
  });
});

describe('offlinePathOf', () => {
  const index = release('v1');
  const at = (path: string, navigation = false) => offlinePathOf(index, new URL(path, 'http://localhost'), navigation);

  it('opens a route as its own page, and a file opened in a tab as itself', () => {
    expect(at('/', true)).toBe('/index.html');
    expect(at('/inferno?popout=1', true)).toBe('/inferno/index.html');
    expect(at('/inferno/', true)).toBe('/inferno/index.html');
    expect(at('/licenses.txt', true)).toBeNull();
    expect(at('/legal/terms.html', true)).toBe('/legal/terms.html');
  });

  it('leaves a game cache of another version to the network', () => {
    const { hash } = index.files['/osrs-cache/cache.pack'];
    expect(at(`/osrs-cache/cache.pack?v=${hash}`)).toBe('/osrs-cache/cache.pack');
    expect(at(`/osrs-cache/cache.pack?v=${hash}&retry=1`)).toBe('/osrs-cache/cache.pack');
    expect(at('/osrs-cache/cache.pack')).toBe('/osrs-cache/cache.pack');
    expect(at('/osrs-cache/cache.pack?v=another')).toBeNull();
    // A file whose `?v=` is not one of the index's hashes.
    expect(at('/assets/v1.js?v=15a18ebf3e')).toBe('/assets/v1.js');
  });

  it('leaves network-only paths alone, opened or requested', () => {
    for (const path of ['/api', '/api/status', '/offline-reset', '/offline-reset.html']) {
      expect(at(path, true)).toBeNull();
      expect(at(path)).toBeNull();
    }
    expect(at('/yama/api', true)).toBe('/yama/api/index.html');
  });

  it('leaves alone what this version does not hold', () => {
    expect(at('/assets/v0.js')).toBeNull();
    expect(at('/fonts/Any.ttf')).toBeNull();
    expect(at('/assets/v1.js')).toBe('/assets/v1.js');
  });
});

it('splits item icons by id, so a new item changes one pack', () => {
  expect(packGroupOf('/assets/items/4151.png')).toBe('items-1');
  expect(packGroupOf('/assets/items/28338.png')).toBe('items-7');
  expect(packGroupOf('/osrs-cache/cache.pack')).toBeNull();
  expect(packGroupOf('/osrs-cache/manifest.json')).toBe('shell');
  expect(packGroupOf('/manifest.json')).toBe('shell');
  expect(packGroupOf('/yama/index.html')).toBe('shell');
  // Not in the shell, which every release downloads again.
  expect(packGroupOf('/icons/icon-512.png')).toBe('icons');
});
