/** The service worker's work, apart from its events: downloading, serving and pruning the offline copy. */

import {
  contentTypeOf,
  GAME_CACHE_PATH,
  OFFLINE_CACHE,
  type OfflineFile,
  type OfflineIndex,
  openPack,
  packGroupOf,
  storedKey,
} from './offlineFiles';

function filesOf(index: OfflineIndex): OfflineFile[] {
  return [...Object.values(index.files), ...Object.values(index.packs)];
}

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function missingFiles(index: OfflineIndex): Promise<OfflineFile[]> {
  const cache = await caches.open(OFFLINE_CACHE);
  const stored = new Set((await cache.keys()).map((request) => new URL(request.url).pathname));
  return filesOf(index).filter((file) => !stored.has(storedKey(file.hash)));
}

/** A wrong copy can sit in the HTTP cache or at a server mid-deploy, so one that fails its hash is fetched once more. */
async function download(file: OfflineFile): Promise<ArrayBuffer> {
  for (const cache of ['default', 'reload'] as const) {
    const response = await fetch(file.url, { cache });
    if (!response.ok) throw new Error(`${file.url}: ${response.status}`);
    const bytes = await response.arrayBuffer();
    if ((await sha256(bytes)) === file.hash) return bytes;
  }
  throw new Error(`${file.url} does not match its published checksum`);
}

/**
 * Downloads the files of `index` that are not stored yet. Each is kept as soon as it arrives, so an
 * interrupted download carries on where it stopped. Rejects unless everything ends up stored.
 */
export async function downloadMissing(
  index: OfflineIndex,
  onProgress: (receivedBytes: number, totalBytes: number) => void,
): Promise<void> {
  const missing = await missingFiles(index);
  const total = missing.reduce((sum, file) => sum + file.size, 0);
  const cache = await caches.open(OFFLINE_CACHE);
  let received = 0;
  onProgress(received, total);
  for (const file of missing) {
    await cache.put(storedKey(file.hash), new Response(await download(file)));
    received += file.size;
    onProgress(received, total);
  }
  // Turning offline play off deletes the cache, and writes to a deleted one still succeed.
  if ((await missingFiles(index)).length > 0) throw new Error('the offline copy was removed while downloading');
}

/** The offline cache, or null once turning offline play off has deleted it: opening it would create it again. */
const openStored = async () => ((await caches.has(OFFLINE_CACHE)) ? caches.open(OFFLINE_CACHE) : null);

/** Stores bytes already checked against `file`'s hash, unless offline play is off. */
async function store(file: OfflineFile, bytes: ArrayBuffer): Promise<void> {
  await (await openStored())?.put(storedKey(file.hash), new Response(bytes));
}

/** Stores `response` in place of the copy of `file` held now, unless its bytes are wrong. */
export async function replaceStored(file: OfflineFile, response: Response): Promise<void> {
  const bytes = await response.arrayBuffer();
  if (response.ok && (await sha256(bytes)) === file.hash) await store(file, bytes);
}

/**
 * The bytes of `file`, checked: browsers can lose or damage what they store, and a blank script would leave
 * a blank page on every visit. A copy that is missing or wrong is downloaded again. Null once offline play is
 * off; rejects when no good copy could be had.
 */
async function readChecked(file: OfflineFile): Promise<ArrayBuffer | null> {
  let stored: ArrayBuffer | undefined;
  try {
    const cache = await openStored();
    if (!cache) return null;
    stored = await (await cache.match(storedKey(file.hash)))?.arrayBuffer();
  } catch {
    // What cannot be read is as good as missing.
  }
  if (stored && (await sha256(stored)) === file.hash) return stored;
  const bytes = await download(file);
  // Good bytes are worth serving even when there is no room to keep them.
  await store(file, bytes).catch(() => {});
  return bytes;
}

/** A host's own headers are not stored, so these are what a page or file from the offline copy has. */
function respond(body: BodyInit | null, path: string): Response {
  const headers = new Headers({
    'Content-Type': contentTypeOf(path),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  if (path.endsWith('.html')) headers.set('Content-Security-Policy', "frame-ancestors 'self'");
  return new Response(body, { headers });
}

/** Deletes every stored file that `index` does not name. */
export async function pruneStored(index: OfflineIndex): Promise<void> {
  const keep = new Set(filesOf(index).map((file) => storedKey(file.hash)));
  const cache = await caches.open(OFFLINE_CACHE);
  for (const request of await cache.keys()) {
    if (!keep.has(new URL(request.url).pathname)) await cache.delete(request);
  }
}

/** The path a request reads from the offline copy, or null when it is not part of it. */
export function offlinePathOf(index: OfflineIndex, url: URL, isNavigation: boolean): string | null {
  if (index.networkOnly.some((prefix) => url.pathname.startsWith(prefix))) return null;
  // A route asks for its own page, which the reader replaces with the game's when the build has none.
  // A real file opened in a tab (licenses.txt) is not a route.
  const isRoute = isNavigation && !/\.[^/]+$/.test(url.pathname);
  const path = isRoute ? `${url.pathname.replace(/\/$/, '')}/index.html` : url.pathname;
  if (path in index.files) {
    // The page names the game cache it needs by hash. Fonts have a `?v=` too, but not one of these hashes.
    const wanted = path === GAME_CACHE_PATH ? url.searchParams.get('v') : null;
    return wanted === null || wanted === index.files[path].hash ? path : null;
  }
  const group = packGroupOf(path);
  return group !== null && group in index.packs ? path : null;
}

/** Answers from the stored copy; null when the network has to answer instead. Rejects when no good copy could be had. */
export function createOfflineReader(index: OfflineIndex): (path: string) => Promise<Response | null> {
  /** Checked once, when opened, and then kept for as long as the browser keeps the worker running. */
  const packs = new Map<string, Promise<Awaited<ReturnType<typeof openPack>> | null>>();

  return async (path) => {
    if (path === GAME_CACHE_PATH) {
      // 10 MB, which the page checks itself; it asks again with `retry` when it is wrong.
      const stored = await (await openStored())?.match(storedKey(index.files[path].hash));
      return stored ? respond(stored.body, path) : null;
    }
    if (path in index.files) {
      const bytes = await readChecked(index.files[path]);
      return bytes && respond(bytes, path);
    }
    const group = packGroupOf(path);
    if (group === null || !(group in index.packs)) return null;
    let pack = packs.get(group);
    if (!pack) {
      pack = readChecked(index.packs[group]).then((bytes) => bytes && openPack(new Blob([bytes])));
      packs.set(group, pack);
      pack.catch(() => packs.delete(group));
    }
    const open = await pack;
    if (!open) {
      packs.delete(group);
      return null;
    }
    // The index does not list what a pack holds, so only here is it known whether a route has its own page.
    const file = open(path) ?? (path.endsWith('/index.html') ? open('/index.html') : null);
    return file && respond(file, path);
  };
}

/** The worker's answer to `request`, which reads `path` from the offline copy. */
export async function answerRequest(
  readOffline: ReturnType<typeof createOfflineReader>,
  path: string,
  request: Request,
  isNavigation: boolean,
): Promise<Response> {
  let stored: Response | null = null;
  try {
    stored = await readOffline(path);
  } catch {
    // The network has just given the wrong bytes for this file, and a blank script or image fails silently.
    // An error does not: the page says it could not start. A page can come whole from the network, since each
    // file it names is either checked here or not part of this copy; the game checks its own cache.
    if (!isNavigation && path !== GAME_CACHE_PATH) return Response.error();
  }
  return stored ?? fetch(request);
}
