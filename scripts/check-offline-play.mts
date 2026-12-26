/**
 * Opt-in browser check of offline play against a finished build: what only a real service worker shows,
 * such as two windows, two releases and damaged storage. Usable as a release gate: it exits 1 when a
 * scenario fails. Loopback only, and the browser reaches no other host; needs Playwright Chromium.
 *
 *   npx tsx scripts/check-offline-play.mts [dist-directory]
 *   npx tsx scripts/check-offline-play.mts --withdrawn [dist-directory]
 *
 * Later releases are the same build with another script, made in memory; `dist` is only read. With
 * `--withdrawn` it checks only that the directory's `sw.js` removes an existing installation.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright';
import {
  contentTypeOf,
  encodePack,
  GAME_CACHE_PATH,
  OFFLINE_CACHE,
  RECOVERY_PAGE,
  storedKey,
} from '../src/offline/offlineFiles';
import { withdrawOffline } from './build-offline';

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: { withdrawn: { type: 'boolean' } },
});
const dist = path.resolve(positionals[0] ?? 'dist');
const distFile = (file: string) => readFileSync(path.join(dist, file));
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const scriptIn = (html: string) => /\/assets\/index-[\w-]+\.js/.exec(html)![0];
/** The script of the build itself, and of a release made from it. */
const V1 = options.withdrawn ? '' : scriptIn(distFile('index.html').toString());
const scriptOf = (release: string) => `/assets/index-${release}.js`;

/** A host serving `dist`, where a release can be published over it and the connection can be cut. */
async function host() {
  /** Files that differ from `dist`; null is one that is gone. */
  const published = new Map<string, Uint8Array | null>();
  let online = true;
  const read = (file: string): Uint8Array | null => {
    const over = published.get(file);
    if (over !== undefined) return over;
    try {
      return distFile(file);
    } catch {
      return null;
    }
  };
  const server = createServer((request, response) => {
    if (!online) return void request.socket.destroy();
    const pathname = path.posix.normalize(new URL(request.url!, 'http://localhost').pathname);
    const file = /\.[^/]+$/.test(pathname) || published.has(pathname) ? pathname : '/index.html';
    const bytes = read(file);
    const fixedName = file === '/sw.js' || file === '/index.html';
    response.writeHead(bytes ? 200 : 404, {
      'Content-Type': file.includes('.') ? contentTypeOf(file) : 'text/plain',
      'Cache-Control': fixedName ? 'no-cache' : 'public, max-age=31536000, immutable',
    });
    response.end(bytes);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    publish: (file: string, content: string | Uint8Array) => published.set(file, Buffer.from(content)),
    /** The next release: `script` in place of the build's, and the page that names it. The last ones are gone. */
    publishRelease(release: string, script = `${distFile(V1)}\n// ${release}\n`) {
      const text = (file: string) => Buffer.from(read(file)!).toString();
      const from = scriptIn(text('/index.html'));
      const to = scriptOf(release);
      const html = text('/index.html').replaceAll(from, to);
      const shellHash = /shell:\[[`"']([0-9a-f]{64})/.exec(text('/sw.js'))![1];
      const shellFile = (hash: string) => `/assets/offline/shell-${hash.slice(0, 10)}.bin`;
      const last = Buffer.from(read(shellFile(shellHash))!);
      const start = 4 + last.readUInt32BE(0);
      const entries = JSON.parse(last.subarray(4, start).toString()) as Record<string, [number, number]>;
      const shell = encodePack(
        Object.entries(entries).map(([file, [begin, end]]) => [
          file,
          file === '/index.html' ? Buffer.from(html) : last.subarray(start + begin, start + end),
        ]),
      );
      const worker = text('/sw.js')
        .replaceAll(from, to)
        .replace(sha256(read(from)!), sha256(Buffer.from(script)))
        .replace(shellHash, sha256(shell));
      published.set(from, null);
      published.set(shellFile(shellHash), null);
      published.set('/index.html', Buffer.from(html));
      published.set(to, Buffer.from(script));
      published.set(shellFile(sha256(shell)), shell);
      published.set('/sw.js', Buffer.from(worker));
    },
    /** As `build-offline.ts --network-only <prefix>` builds it. */
    addNetworkOnly(prefix: string) {
      const worker = distFile('sw.js').toString();
      published.set('/sw.js', Buffer.from(worker.replace('networkOnly:[', `networkOnly:[${JSON.stringify(prefix)},`)));
    },
    goOffline() {
      online = false;
      server.closeAllConnections();
    },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
type Host = Awaited<ReturnType<typeof host>>;

/** Loads the app and waits for it to finish, or fail. */
async function open(page: Page, url: string): Promise<void> {
  if (page.url() === url) await page.reload();
  else await page.goto(url);
  await started(page);
}

async function started(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const screen = document.querySelector('.loading-screen');
      return document.querySelector('.loading-retry-button') || (document.querySelector('.app-container') && !screen);
    },
    undefined,
    { timeout: 60_000 },
  );
  const failure = await page.evaluate(() =>
    document.querySelector('.loading-retry-button')
      ? document.querySelector('.loading-detail-text')?.textContent
      : null,
  );
  assert.equal(failure, null, `the loading screen failed: ${failure}`);
}

const packHash = () => sha256(distFile(GAME_CACHE_PATH));

const versionOf = (page: Page) => page.evaluate(() => document.documentElement.outerHTML).then(scriptIn);

const storedKeys = (page: Page) =>
  page.evaluate(async (name) => {
    if (!(await caches.has(name))) return [];
    return (await (await caches.open(name)).keys()).map((request) => new URL(request.url).pathname).sort();
  }, OFFLINE_CACHE);

/** SHA-256 of what is stored under `key`, or null. */
const storedHash = (page: Page, key: string) =>
  page.evaluate(
    async ([name, at]) => {
      const response = await (await caches.open(name)).match(at);
      if (!response) return null;
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await response.arrayBuffer()));
      return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
    },
    [OFFLINE_CACHE, key],
  );

const until = (page: Page, what: string, test: () => Promise<boolean>, timeout = 20_000) =>
  (async () => {
    for (const end = Date.now() + timeout; !(await test()); await page.waitForTimeout(100)) {
      assert(Date.now() < end, `timed out waiting until ${what}`);
    }
  })();

/** Opens the app with offline play already on, so the service worker answers for it. */
async function openOffline(context: BrowserContext, site: Host): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${site.url}/licenses.txt`);
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
    await navigator.serviceWorker.ready;
  });
  await open(page, `${site.url}/`);
  assert(await page.evaluate(() => navigator.serviceWorker.controller !== null), 'the worker does not answer yet');
  return page;
}

/** Browsers do this after a page load, but not at a moment that can be waited for. */
const checkForUpdate = (page: Page) =>
  page.evaluate(async () => {
    await (await navigator.serviceWorker.getRegistration('/'))!.update();
  });

async function downloadRelease(page: Page, site: Host, release: string, script?: string): Promise<void> {
  site.publishRelease(release, script);
  await checkForUpdate(page);
  await until(page, `${release} is downloaded`, () => updateWaits(page));
}

const CANNOT_START = "throw new Error('this release cannot start');";

/** Puts `text` in place of what is stored for a file. */
const damage = (page: Page, hash: string, text: string) =>
  page.evaluate(
    async ([name, key, content]) => {
      await (await caches.open(name)).put(key, new Response(content));
    },
    [OFFLINE_CACHE, storedKey(hash), text],
  );

/** A worker keeps opened packs in memory until the browser stops it, as it does when idle. */
async function stopWorkers(context: BrowserContext, page: Page): Promise<void> {
  const session = await context.newCDPSession(page);
  await session.send('ServiceWorker.enable');
  await session.send('ServiceWorker.stopAllWorkers');
  await session.detach();
}

/** Checks that `worker` replaces the running one and leaves nothing behind. */
async function assertWithdrawn(page: Page, site: Host, worker: Uint8Array): Promise<void> {
  site.publish('/sw.js', worker);
  await checkForUpdate(page);
  await until(page, 'the worker is gone', () =>
    page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length === 0),
  );
  assert.equal(await page.evaluate((name) => caches.has(name), OFFLINE_CACHE), false, 'the files are still stored');
}

const updateWaits = (page: Page) =>
  page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration('/'))?.waiting));

const scenarios: Record<string, (context: BrowserContext, site: Host) => Promise<void>> = {
  async 'a popout opened while a version waits leaves the first window alone'(context, site) {
    const page = await openOffline(context, site);
    const before = await storedKeys(page);
    await downloadRelease(page, site, 'release2');
    const [popout] = await Promise.all([
      page.waitForEvent('popup'),
      // As the app opens it.
      page.evaluate(() => void window.open('/?popout=1', 'popout', 'popup,width=900,height=700')),
    ]);
    // Long enough for a takeover, had the popout started one, to show.
    await popout.waitForTimeout(2_000);
    await started(popout);
    assert.equal(await versionOf(popout), V1, 'the popout opened another version');
    assert(await updateWaits(page), 'the new version took over');
    const after = new Set(await storedKeys(page));
    assert.deepEqual(
      before.filter((key) => !after.has(key)),
      [],
      'files of the running version were deleted',
    );
    const own = await page.evaluate(async (script) => (await fetch(script)).status, V1);
    assert.equal(own, 200, 'the first window cannot load its own script');
  },

  async 'Reload is refused with two windows, and switches version with one'(context, site) {
    const page = await openOffline(context, site);
    await downloadRelease(page, site, 'release2');
    const popout = await context.newPage();
    await popout.goto(`${site.url}/licenses.txt`);
    const toast = page.locator('.update-toast');
    const reload = toast.getByRole('button', { name: 'Reload' });
    await reload.click();
    await page.waitForTimeout(2_000);
    assert(await updateWaits(page), 'the new version took over with two windows open');
    assert.equal(await versionOf(page), V1, 'the window switched version');
    await toast.getByText('Close other windows first').waitFor({ timeout: 5_000 });
    await popout.close();
    await Promise.all([page.waitForEvent('load'), reload.click()]);
    await started(page);
    assert.equal(await versionOf(page), scriptOf('release2'));
    await until(page, 'files only the old version used are deleted', async () => {
      const keys = await storedKeys(page);
      return !keys.includes(storedKey(sha256(distFile(V1))));
    });
  },

  async 'a damaged game cache in IndexedDB is not reused'(context, site) {
    const page = await context.newPage();
    await open(page, `${site.url}/`);
    const damaged = await page.evaluate(
      () =>
        new Promise<number>((resolve, reject) => {
          const opening = indexedDB.open('osrs-yama-cache');
          opening.onerror = () => reject(opening.error);
          opening.onsuccess = () => {
            const transaction = opening.result.transaction('blobs', 'readwrite');
            let count = 0;
            transaction.objectStore('blobs').openCursor().onsuccess = (event) => {
              const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result;
              if (!cursor) return;
              if (cursor.value.path === 'cache.pack') {
                new Uint8Array(cursor.value.data)[1000] ^= 0xff;
                cursor.update(cursor.value);
                count++;
              }
              cursor.continue();
            };
            transaction.oncomplete = () => {
              opening.result.close();
              resolve(count);
            };
          };
        }),
    );
    assert.equal(damaged, 1, 'found no stored game cache to damage');
    await page.getByRole('checkbox', { name: 'Play offline', includeHidden: true }).dispatchEvent('click');
    await until(page, 'offline play is on', () =>
      page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration('/'))?.active)),
    );
    assert.equal(await storedHash(page, storedKey(packHash())), packHash(), 'the damaged copy was stored');
  },

  async 'a damaged offline game cache is replaced when the game asks again'(context, site) {
    const page = await openOffline(context, site);
    await page.goto(`${site.url}/licenses.txt`);
    await damage(page, packHash(), 'damaged');
    await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const deleting = indexedDB.deleteDatabase('osrs-yama-cache');
          deleting.onsuccess = resolve;
          deleting.onerror = () => reject(deleting.error);
        }),
    );
    await open(page, `${site.url}/`);
    await until(
      page,
      'the stored copy is the published one',
      async () => (await storedHash(page, storedKey(packHash()))) === packHash(),
    );
  },

  async 'deleted files are downloaded again at startup, and then work offline'(context, site) {
    const page = await openOffline(context, site);
    const before = await storedKeys(page);
    await page.evaluate((name) => caches.delete(name), OFFLINE_CACHE);
    await open(page, `${site.url}/`);
    await until(page, 'every file is stored again', async () => {
      const keys = await storedKeys(page);
      return before.every((key) => keys.includes(key));
    });
    site.goOffline();
    await open(page, `${site.url}/`);
    assert.equal(await versionOf(page), V1);
    // Turned on, and not shown as failed for lack of a connection.
    const box = page.getByRole('checkbox', { name: 'Play offline', includeHidden: true });
    await until(page, 'the setting shows on', async () => (await box.getAttribute('aria-checked')) === 'true');
  },

  async 'a blank script, stylesheet and page are downloaded again'(context, site) {
    const page = await openOffline(context, site);
    const worker = distFile('sw.js').toString();
    const damaged = [
      sha256(distFile(V1)),
      sha256(distFile(/\/assets\/[\w-]+\.css/.exec(distFile('index.html').toString())![0])),
      /shell:\[[`"']([0-9a-f]{64})/.exec(worker)![1],
    ];
    for (const hash of damaged) await damage(page, hash, '');
    await stopWorkers(context, page);
    await open(page, `${site.url}/`);
    for (const hash of damaged) assert.equal(await storedHash(page, storedKey(hash)), hash, 'a blank copy is kept');
  },

  async 'a damaged script the server cannot replace leads to the recovery page'(context, site) {
    const page = await openOffline(context, site);
    await damage(page, sha256(distFile(V1)), '');
    site.publish(V1, '');
    const session = await context.newCDPSession(page);
    await session.send('Network.clearBrowserCache');
    await page.reload();
    const link = page.locator('#root').getByRole('link', { name: 'Turn off offline play' });
    await link.waitFor({ timeout: 15_000 });
    site.publishRelease('fixed');
    await link.click();
    await page.waitForURL(`${site.url}${RECOVERY_PAGE}`);
    await page.getByRole('button', { name: 'Turn off offline play' }).click();
    await page.waitForURL(`${site.url}/`);
    await started(page);
    assert.equal(await versionOf(page), scriptOf('fixed'));
  },

  async 'canceling while the game cache is copied leaves nothing behind'(context, site) {
    const page = await context.newPage();
    await open(page, `${site.url}/`);
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/osrs-cache/manifest.json', async (route) => {
      await held;
      await route.continue();
    });
    const box = page.getByRole('checkbox', { name: 'Play offline', includeHidden: true });
    const asked = page.waitForRequest('**/osrs-cache/manifest.json');
    await box.dispatchEvent('click');
    await asked;
    await box.dispatchEvent('click');
    const answered = page.waitForResponse('**/osrs-cache/manifest.json');
    release();
    await answered;
    // Long enough to copy it, had it gone on.
    await page.waitForTimeout(2_000);
    assert.equal(await box.getAttribute('aria-checked'), 'false');
    assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0);
    assert.equal(await page.evaluate((name) => caches.has(name), OFFLINE_CACHE), false, 'files were left behind');
  },

  async 'a version that cannot start leads to the recovery page, which opens a good one'(context, site) {
    const page = await openOffline(context, site);
    await page.evaluate(() => localStorage.setItem('kept', 'yes'));
    await downloadRelease(page, site, 'broken', CANNOT_START);
    await page.locator('.update-toast').getByRole('button', { name: 'Reload' }).click();
    const link = page.locator('#root').getByRole('link', { name: 'Turn off offline play' });
    await link.waitFor({ timeout: 15_000 });
    site.publishRelease('fixed');
    // Downloaded, and still not running however often the page is refreshed.
    await page.reload();
    await link.click();
    await page.waitForURL(`${site.url}${RECOVERY_PAGE}`);
    assert(await page.evaluate(async () => Boolean(await navigator.serviceWorker.getRegistration('/'))));
    await page.getByRole('button', { name: 'Turn off offline play' }).click();
    await page.waitForURL(`${site.url}/`);
    await started(page);
    assert.equal(await versionOf(page), scriptOf('fixed'));
    assert.equal(await page.evaluate(() => navigator.serviceWorker.controller), null, 'a worker still answers');
    assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0);
    assert.deepEqual(await storedKeys(page), []);
    assert.equal(await page.evaluate(() => localStorage.getItem('kept')), 'yes', 'saved data was deleted');
  },

  async 'a network-only path reaches the server'(context, site) {
    site.addNetworkOnly('/api');
    site.publish('/api/status', 'from the server');
    const page = await openOffline(context, site);
    assert.equal(await page.evaluate(async () => (await fetch('/api/status')).text()), 'from the server');
    await page.goto(`${site.url}/another-route`);
    assert.equal(await versionOf(page), V1);
    const answer = await page.goto(`${site.url}/api/status`);
    assert.equal(answer!.fromServiceWorker(), false, 'the worker answered for it');
    assert.equal(await answer!.text(), 'from the server');
  },

  async 'a corrected release replaces a bad one that waits, in a window left open'(context, site) {
    await context.clock.install();
    const page = await openOffline(context, site);
    await downloadRelease(page, site, 'broken', CANNOT_START);
    site.publishRelease('fixed');
    const fixed = storedKey(sha256(Buffer.from(`${distFile(V1)}\n// fixed\n`)));
    await context.clock.fastForward('15:00');
    await until(page, 'the corrected release is downloaded', async () => (await storedKeys(page)).includes(fixed));
    await until(page, 'only it waits', () =>
      page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration('/');
        return registration?.waiting?.state === 'installed' && !registration.installing;
      }),
    );
    const reload = page.locator('.update-toast').getByRole('button', { name: 'Reload' });
    await Promise.all([page.waitForEvent('load'), reload.click()]);
    await started(page);
    assert.equal(await versionOf(page), scriptOf('fixed'));
  },

  async 'withdrawing removes the worker and its files'(context, site) {
    const page = await openOffline(context, site);
    const directory = mkdtempSync(path.join(tmpdir(), 'scimgg-check-offline-'));
    try {
      withdrawOffline(directory);
      await assertWithdrawn(page, site, readFileSync(path.join(directory, 'sw.js')));
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
    await open(page, `${site.url}/`);
    assert.equal(await page.evaluate(() => navigator.serviceWorker.controller), null);
  },
};

/** Needs nothing but the directory's `sw.js`, so it can check one that is published by itself. */
const withdrawnScenarios: typeof scenarios = {
  async "the directory's sw.js removes an existing installation"(context, site) {
    site.publish(
      '/sw.js',
      `addEventListener('install', (event) => event.waitUntil(
        caches.open('${OFFLINE_CACHE}').then((cache) => cache.put('/__offline/page', new Response('stored')))));
      addEventListener('fetch', (event) => event.respondWith(
        caches.match('/__offline/page').then((stored) => stored || fetch(event.request))));`,
    );
    site.publish('/index.html', 'from the server');
    const page = await context.newPage();
    const text = async () => (await page.goto(`${site.url}/`))!.text();
    assert.equal(await text(), 'from the server');
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
      await navigator.serviceWorker.ready;
    });
    assert.equal(await text(), 'stored', 'the installation to remove does not work');
    await assertWithdrawn(page, site, distFile('sw.js'));
    assert.equal(await text(), 'from the server');
  },
};

let failures = 0;
const browser: Browser = await chromium.launch({
  chromiumSandbox: true,
  args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'],
});
try {
  for (const [name, run] of Object.entries(options.withdrawn ? withdrawnScenarios : scenarios)) {
    const site = await host();
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      await run(context, site);
      console.log(`ok    ${name}`);
    } catch (error) {
      failures++;
      console.log(`FAIL  ${name}\n      ${(error as Error).message.split('\n')[0]}`);
    } finally {
      await context.close();
      site.close();
    }
  }
} finally {
  await browser.close();
}
console.log(failures === 0 ? 'offline play: all passed' : `offline play: ${failures} failed`);
process.exitCode = failures === 0 ? 0 : 1;
