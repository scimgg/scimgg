/**
 * Reads the app's own copy of the pinned OpenRS2 cache at /osrs-cache, which `npm run setup`
 * writes (scripts/fetch-cache.ts, then trim-cache.ts). Dev and production load the same files:
 * there is exactly one cache, so ids drop out of the URLs.
 */

import { log } from '../util/Logger';
import { fetchBody, fetchJson, retryTransient, withContext } from './networkRetry';

const MIRROR_BASE_URL = '/osrs-cache';

/**
 * Whether `data` hashes to `expectedHex`, or null when this page cannot hash at all: SubtleCrypto
 * is only exposed to secure contexts (HTTPS and loopback), so a LAN preview over plain http has
 * none. Rejects if hashing itself fails.
 */
export async function matchesSha256(data: ArrayBuffer, expectedHex: string): Promise<boolean | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    log.warn('Cache', 'SubtleCrypto unavailable (it needs HTTPS or localhost); the game cache cannot be verified');
    return null;
  }
  const digest = new Uint8Array(await subtle.digest('SHA-256', data));
  const actualHex = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return actualHex === expectedHex.toLowerCase();
}

export interface CacheInfo {
  id: number;
  scope: string;
  game: string;
  language: string;
  environment: string;
  timestamp: string;
  builds: Array<{
    major: number;
    minor: number;
  }>;
  size?: number;
  /**
   * SHA-256 of the served cache.pack (manifest.json, written by scripts/trim-cache.ts). Used to
   * cache-bust: the OpenRS2 `id` is unchanged when we re-trim the same upstream cache, but this hash
   * changes whenever the served content does. downloadCache() also checks the downloaded bytes
   * against it (see {@link DownloadedCache}).
   */
  packSha256: string;
}

export interface XteaEntry {
  mapsquare: number;
  key: number[];
}

export type KeysData = XteaEntry[];

export interface DownloadedCache {
  readonly data: ArrayBuffer;
  /**
   * False when the bytes are unverified: the manifest names a `packSha256` but this page could
   * not hash them (no SubtleCrypto outside a secure context, or hashing failed). Such a copy is
   * still usable if it parses, but is kept for the session only so the next visit downloads again.
   * Bytes that hash to anything else are never returned: downloadCache() rejects them.
   */
  readonly matchesManifest: boolean;
}

export interface DownloadCacheOptions {
  readonly estimatedTotalBytes?: number;
  readonly packSha256?: string;
}

function isValidManifest(value: unknown): value is CacheInfo {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const m = value as Record<string, unknown>;
  if (typeof m.id !== 'number') return false;
  if (typeof m.scope !== 'string') return false;
  if (typeof m.game !== 'string') return false;
  if (typeof m.language !== 'string') return false;
  if (typeof m.environment !== 'string') return false;
  if (typeof m.timestamp !== 'string') return false;
  if (!Array.isArray(m.builds) || m.builds.length === 0) return false;
  const firstBuild = m.builds[0] as Record<string, unknown> | undefined;
  if (!firstBuild || typeof firstBuild.major !== 'number') return false;
  // A manifest from before the cache was packed names only its zip's hash.
  return typeof m.packSha256 === 'string' && /^[0-9a-f]{64}$/i.test(m.packSha256);
}

export class OpenRS2Client {
  constructor(private readonly baseUrl: string = MIRROR_BASE_URL) {}

  getPackUrl(options: Pick<DownloadCacheOptions, 'packSha256'> = {}): string {
    const packVersion = options.packSha256 ? `?v=${encodeURIComponent(options.packSha256)}` : '';
    return `${this.baseUrl}/cache.pack${packVersion}`;
  }

  /**
   * The mirror's manifest.json. Same-origin, so HTTP caching is all the caching it needs; one that is
   * not valid may be an older deployment's cached copy, so it is fetched once more past that cache.
   * `cache: 'reload'` goes past it from the start.
   */
  async getManifest(cache?: RequestCache): Promise<CacheInfo> {
    const fetchManifest = (mode?: RequestCache) =>
      retryTransient(() => fetchJson(`${this.baseUrl}/manifest.json`, mode));
    try {
      let data = await fetchManifest(cache);
      if (!isValidManifest(data)) data = await fetchManifest('reload');
      if (!isValidManifest(data)) {
        throw new Error(
          'Invalid mirror manifest: missing id, builds, timestamp or the SHA-256 of cache.pack, even after a fresh ' +
            'download. Reload to try again; if it persists, the deployed manifest.json is out of date (re-run `npm run setup`).',
        );
      }
      return data;
    } catch (error) {
      throw withContext(error, 'Failed to fetch the cache manifest');
    }
  }

  /**
   * A copy that fails the checksum is downloaded once more from a URL nothing has cached; if that
   * fails too, the download rejects rather than parse bytes that are not the published cache. A copy
   * that cannot be hashed is reported as unverified and returned with `matchesManifest: false`.
   *
   * @param onProgress - Called with (percent, receivedBytes) where percent is 0-100.
   */
  async downloadCache(
    id: number,
    onProgress?: (percent: number, receivedBytes: number) => void,
    options: DownloadCacheOptions = {},
  ): Promise<DownloadedCache> {
    try {
      const url = this.getPackUrl(options);
      const download = (from: string) => retryTransient(() => this.fetchPack(from, onProgress, options));

      let data = await download(url);
      const expectedSha256 = options.packSha256;
      if (!expectedSha256) return { data, matchesManifest: true };
      const check = async (): Promise<boolean | null> => {
        try {
          return await matchesSha256(data, expectedSha256);
        } catch (error) {
          log.error('Cache', 'Could not check cache.pack against its published checksum:', error);
          return null;
        }
      };
      let matches = await check();
      if (matches === false) {
        // A bad copy can sit in the HTTP cache under the versioned URL, so the one
        // re-download uses a URL nothing has cached.
        log.warn('Cache', `cache.pack did not match manifest sha256 ${expectedSha256}; re-downloading once`);
        data = await download(`${url}${url.includes('?') ? '&' : '?'}retry=${Date.now()}`);
        matches = await check();
      }
      if (matches === false) {
        throw new Error(
          'cache.pack does not match its published checksum, even after a fresh download, so it was not loaded. ' +
            'Reload to try again; if it persists, the deployed cache.pack and manifest.json disagree (re-run `npm run setup`).',
        );
      }
      if (matches === null) {
        log.warn('Cache', 'cache.pack is unverified; using it for this session only, without saving it');
        return { data, matchesManifest: false };
      }
      return { data, matchesManifest: true };
    } catch (error) {
      throw withContext(error, `Failed to download cache ${id}`);
    }
  }

  private async fetchPack(
    url: string,
    onProgress: ((percent: number, receivedBytes: number) => void) | undefined,
    options: DownloadCacheOptions,
  ): Promise<ArrayBuffer> {
    const { bytes, contentType } = await fetchBody(url, {
      onProgress: (receivedBytes, totalBytes) => {
        const estimatedTotal = totalBytes ?? (options.estimatedTotalBytes || 160 * 1024 * 1024);
        const percent = Math.round((receivedBytes / estimatedTotal) * 100);
        onProgress?.(totalBytes ? percent : Math.min(99, percent), receivedBytes);
      },
    });
    // The label is not authoritative (some servers and proxies mislabel files); parsing
    // the pack decides. A real HTML page still fails there as a corrupt one.
    if (contentType?.includes('text/html')) {
      log.error('Cache', `cache.pack was served as ${contentType}; trying to read it anyway`);
    }
    return bytes;
  }

  async downloadKeys(id: number): Promise<KeysData> {
    try {
      const data = await retryTransient(() => fetchJson(`${this.baseUrl}/keys.json`));
      if (!Array.isArray(data)) {
        throw new Error('Invalid keys response: expected array');
      }
      return data as KeysData;
    } catch (error) {
      throw withContext(error, `Failed to download keys for cache ${id}`);
    }
  }
}
