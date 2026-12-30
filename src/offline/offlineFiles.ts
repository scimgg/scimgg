/**
 * What an offline copy of the game holds, shared by the build step that lists it
 * (scripts/build-offline.ts), the service worker that stores it and the page that seeds it.
 *
 * Everything is stored by content hash, so a release downloads only what it changed: usually the
 * script and stylesheet, and the game cache only when the cache itself changed.
 */

export interface OfflineFile {
  /** Where it is downloaded from. A URL whose bytes can change under the same path carries a `?v=`. */
  readonly url: string;
  /** SHA-256 of its bytes, hex. */
  readonly hash: string;
  readonly size: number;
}

export interface OfflineIndex {
  /** Files served as they are, by path. */
  readonly files: Readonly<Record<string, OfflineFile>>;
  /** Many small files downloaded as one, by the group {@link packGroupOf} names. */
  readonly packs: Readonly<Record<string, OfflineFile>>;
  /** Paths starting with one of these are the server's alone: never stored, and never answered by the worker. */
  readonly networkOnly: readonly string[];
}

/** The index as `sw.js` carries it, which browsers download again to look for updates: only what cannot be worked out. */
export interface CompactIndex {
  readonly files: Readonly<Record<string, readonly [hash: string, size: number]>>;
  readonly packs: Readonly<Record<string, readonly [hash: string, size: number]>>;
  readonly networkOnly: readonly string[];
}

export const PACK_DIR = '/assets/offline';
export const GAME_CACHE_PATH = '/osrs-cache/cache.pack';
/** The page that turns offline play off when the game does not open. Hosts may drop its `.html`. */
export const RECOVERY_PAGE = '/offline-reset.html';
export const RECOVERY_PREFIX = '/offline-reset';

/** Built files have their hash in their name. The others take it as `?v=`, as the game itself requests its cache. */
const fileUrl = (path: string, hash: string) =>
  /^\/(?:osrs-cache\/|licenses\.txt$)/.test(path) ? `${path}?v=${hash}` : path;
const packUrl = (group: string, hash: string) => `${PACK_DIR}/${group}-${hash.slice(0, 10)}.bin`;

export function expandIndex({ files, packs, networkOnly }: CompactIndex): OfflineIndex {
  const expand = (entries: CompactIndex['files'], urlOf: (name: string, hash: string) => string) =>
    Object.fromEntries(
      Object.entries(entries).map(([name, [hash, size]]) => [name, { url: urlOf(name, hash), hash, size }]),
    );
  return { files: expand(files, fileUrl), packs: expand(packs, packUrl), networkOnly };
}

/** The one cache every version shares, which is what lets a new version reuse an old one's files. */
export const OFFLINE_CACHE = 'scimgg-offline';

/** The key a file is stored under in {@link OFFLINE_CACHE}. Never requested from the server. */
export function storedKey(hash: string): string {
  return `/__offline/${hash}`;
}

/** Item icons per pack are split by id, so a new item re-downloads one pack rather than all of them. */
const ITEM_IDS_PER_PACK = 4000;

/**
 * The pack holding `path`, or null for a file stored on its own. The small files that name a version
 * (the pages and the manifests) are packed too: a host that rewrites HTML cannot then change their bytes.
 */
export function packGroupOf(path: string): string | null {
  const item = /^\/assets\/items\/(\d+)\.png$/.exec(path);
  if (item) return `items-${Math.floor(Number(item[1]) / ITEM_IDS_PER_PACK)}`;
  if (/^\/assets\/(?:ui|encounters)\//.test(path) || /^\/[^/]+\.webp$/.test(path)) return 'interface';
  if (path.startsWith('/fonts/')) return 'fonts';
  if (path.startsWith('/icons/')) return 'icons';
  if (/\.html$|^\/(?:manifest|osrs-cache\/[^/]+)\.json$/.test(path)) return 'shell';
  return null;
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json',
  txt: 'text/plain; charset=utf-8',
  png: 'image/png',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  ttf: 'font/ttf',
  wasm: 'application/wasm',
};

export function contentTypeOf(path: string): string {
  return CONTENT_TYPES[path.slice(path.lastIndexOf('.') + 1)] ?? 'application/octet-stream';
}

/** A pack's table of contents: each path's start and end in the bytes after the header. */
type PackEntries = Readonly<Record<string, readonly [start: number, end: number]>>;

/** A pack is a 4-byte big-endian header length, the {@link PackEntries} as JSON, then the files. */
export function encodePack(files: ReadonlyArray<readonly [path: string, bytes: Uint8Array]>): Uint8Array {
  const entries: Record<string, [number, number]> = {};
  let end = 0;
  for (const [path, bytes] of files) {
    entries[path] = [end, end + bytes.length];
    end += bytes.length;
  }
  const header = new TextEncoder().encode(JSON.stringify(entries));
  const pack = new Uint8Array(4 + header.length + end);
  new DataView(pack.buffer).setUint32(0, header.length);
  pack.set(header, 4);
  let position = 4 + header.length;
  for (const [, bytes] of files) {
    pack.set(bytes, position);
    position += bytes.length;
  }
  return pack;
}

/** Reads files out of a pack without copying the rest of it into memory. */
export async function openPack(pack: Blob): Promise<(path: string) => Blob | null> {
  const headerLength = new DataView(await pack.slice(0, 4).arrayBuffer()).getUint32(0);
  const start = 4 + headerLength;
  const entries = JSON.parse(await pack.slice(4, start).text()) as PackEntries;
  return (path) => {
    if (!(path in entries)) return null;
    const [from, to] = entries[path];
    return pack.slice(start + from, start + to, contentTypeOf(path));
  };
}
