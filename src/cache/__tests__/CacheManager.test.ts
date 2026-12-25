import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type PackIndex, packIndices } from '../../../scripts/packCache';
import { PackedCacheStore } from '../../rs/cache/store/PackedCacheStore';
import { Brotli } from '../../rs/compression/Brotli';
import { CacheManager, isStoredCacheStale } from '../CacheManager';
import { type CacheMeta, CacheStorage } from '../CacheStorage';
import type { CacheInfo, OpenRS2Client } from '../OpenRS2Client';

const LOADED_INDICES = [0, 1, 2, 4, 5, 7, 8, 9, 22];

/** A pack of every index CacheManager loads and their reference tables, without the omitted ones. */
async function cachePack(omit: { index?: number; table?: number } = {}): Promise<ArrayBuffer> {
  const pack = (id: number, archiveIds: number[]): PackIndex => ({
    id,
    archiveCount: 23,
    archives: new Map(archiveIds.map((archiveId) => [archiveId, Uint8Array.of(id, archiveId)])),
  });
  const tables = LOADED_INDICES.filter((id) => id !== omit.table);
  const packed = await packIndices(
    [pack(255, tables), ...LOADED_INDICES.map((id) => pack(id, [0]))].filter(({ id }) => id !== omit.index),
  );
  return packed.buffer as ArrayBuffer;
}

const sha256 = (data: ArrayBuffer) => createHash('sha256').update(new Uint8Array(data)).digest('hex');

const PACK = await cachePack();
const PACK_SHA256 = sha256(PACK);

vi.mock('../../rs/map/MapLoader', () => ({
  MapLoader: class MockMapLoader {},
}));

describe('CacheManager', () => {
  let mockStorage: CacheStorage;
  let mockClient: OpenRS2Client;
  let manager: CacheManager;

  beforeEach(() => {
    mockStorage = {
      getCacheMeta: vi.fn(),
      deleteCacheMeta: vi.fn(),
      storeCacheFile: vi.fn(),
      storeCacheMeta: vi.fn(),
      deleteOlderCaches: vi.fn(),
      getCacheFile: vi.fn(),
      deleteCacheFiles: vi.fn(),
      getParsed: vi.fn(),
      storeParsed: vi.fn(),
      deleteCache: vi.fn(),
    } as any;

    mockClient = {
      getManifest: vi.fn(),
      downloadCache: vi.fn(),
      downloadKeys: vi.fn().mockResolvedValue([]),
      getPackUrl: vi.fn().mockReturnValue('/osrs-cache/cache.pack'),
    } as any;

    manager = new CacheManager(mockStorage, mockClient);
    // Loader construction needs a real cache; these cases are about the states around it.
    (manager as unknown as { initializeCacheSystem: () => Promise<void> }).initializeCacheSystem = vi.fn(
      async () => {},
    );
  });

  describe('State Transitions', () => {
    it('should start in UNLOADED state', () => {
      const state = manager.getState();
      expect(state.state).toBe('UNLOADED');
    });

    it('should transition UNLOADED → DOWNLOADING → LOADED when cache not in IndexedDB', async () => {
      const states: string[] = [];

      manager.subscribe((state) => {
        states.push(state.state);
      });

      const mockCacheInfo: CacheInfo = {
        id: 123,
        scope: 'runescape',
        game: 'oldschool',
        language: 'en',
        environment: 'live',
        timestamp: '2024-01-01T00:00:00Z',
        builds: [{ major: 220, minor: 1 }],
        packSha256: PACK_SHA256,
      };

      vi.mocked(mockClient.getManifest).mockResolvedValue(mockCacheInfo);
      vi.mocked(mockStorage.getCacheMeta).mockResolvedValue(null);
      vi.mocked(mockClient.downloadCache).mockImplementation(async (_id, onProgress) => {
        if (onProgress) {
          onProgress(50, 512);
          onProgress(100, 1024);
        }
        return { data: PACK, matchesManifest: true };
      });
      vi.mocked(mockStorage.storeCacheFile).mockResolvedValue(undefined);
      vi.mocked(mockStorage.storeCacheMeta).mockResolvedValue(undefined);

      await manager.ensureCache();

      expect(states).toContain('UNLOADED');
      expect(states).toContain('DOWNLOADING');
      expect(states).toContain('LOADED');
      expect(manager.getState().state).toBe('LOADED');
    });

    it('should transition to ERROR state on download failure', async () => {
      const states: string[] = [];

      manager.subscribe((state) => {
        states.push(state.state);
      });

      const mockCacheInfo: CacheInfo = {
        id: 123,
        scope: 'runescape',
        game: 'oldschool',
        language: 'en',
        environment: 'live',
        timestamp: '2024-01-01T00:00:00Z',
        builds: [{ major: 220, minor: 1 }],
        packSha256: PACK_SHA256,
      };

      vi.mocked(mockClient.getManifest).mockResolvedValue(mockCacheInfo);
      vi.mocked(mockStorage.getCacheMeta).mockResolvedValue(null);
      vi.mocked(mockClient.downloadCache).mockRejectedValue(new Error('Network error'));

      await expect(manager.ensureCache()).rejects.toThrow('Network error');

      expect(states).toContain('UNLOADED');
      expect(states).toContain('DOWNLOADING');
      expect(states).toContain('ERROR');
      expect(manager.getState().state).toBe('ERROR');
      expect(manager.getState().error).toContain('Network error');
    });

    it('re-downloads (not load-from-storage) when the deployed content hash differs from the stored copy', async () => {
      const mockCacheInfo: CacheInfo = {
        id: 123,
        scope: 'runescape',
        game: 'oldschool',
        language: 'en',
        environment: 'live',
        timestamp: '2024-01-01T00:00:00Z',
        builds: [{ major: 220, minor: 1 }],
        packSha256: 'new-hash',
      };
      const staleMeta: CacheMeta = {
        cacheId: 123,
        buildMajor: 220,
        buildMinor: 1,
        fetchedAt: Date.now(),
        sourceUrl: '/osrs-cache/cache.pack',
        manifestHash: 'old-hash',
      };

      vi.mocked(mockClient.getManifest).mockResolvedValue(mockCacheInfo);
      vi.mocked(mockStorage.getCacheMeta).mockResolvedValue(staleMeta);
      // Reject the download so we stop before initialization — we only need to
      // prove it re-downloads instead of loading the stale copy.
      vi.mocked(mockClient.downloadCache).mockRejectedValue(new Error('Network error'));

      await expect(manager.ensureCache()).rejects.toThrow('Network error');

      expect(mockClient.downloadCache).toHaveBeenCalled();
      expect(mockStorage.getCacheFile).not.toHaveBeenCalled();
      // A failed re-download must leave the previous copy intact for a later retry.
      expect(mockStorage.deleteCache).not.toHaveBeenCalled();
    });

    it('should transition ERROR → UNLOADED → DOWNLOADING → LOADED on retry', async () => {
      const mockCacheInfo: CacheInfo = {
        id: 123,
        scope: 'runescape',
        game: 'oldschool',
        language: 'en',
        environment: 'live',
        timestamp: '2024-01-01T00:00:00Z',
        builds: [{ major: 220, minor: 1 }],
        packSha256: PACK_SHA256,
      };

      vi.mocked(mockClient.getManifest).mockResolvedValue(mockCacheInfo);
      vi.mocked(mockStorage.getCacheMeta).mockResolvedValue(null);
      vi.mocked(mockClient.downloadCache).mockRejectedValueOnce(new Error('Network error'));

      await expect(manager.ensureCache()).rejects.toThrow('Network error');
      expect(manager.getState().state).toBe('ERROR');

      vi.mocked(mockClient.downloadCache).mockResolvedValueOnce({ data: PACK, matchesManifest: true });
      vi.mocked(mockStorage.storeCacheFile).mockResolvedValue(undefined);
      vi.mocked(mockStorage.storeCacheMeta).mockResolvedValue(undefined);

      await manager.retry();

      expect(manager.getState().state).toBe('LOADED');
    });
  });

  describe('Download Progress', () => {
    it('should track download progress', async () => {
      const progressUpdates: number[] = [];

      manager.subscribe((state) => {
        if (state.downloadProgress) {
          progressUpdates.push(state.downloadProgress.percent);
        }
      });

      const mockCacheInfo: CacheInfo = {
        id: 123,
        scope: 'runescape',
        game: 'oldschool',
        language: 'en',
        environment: 'live',
        timestamp: '2024-01-01T00:00:00Z',
        builds: [{ major: 220, minor: 1 }],
        packSha256: PACK_SHA256,
      };

      vi.mocked(mockClient.getManifest).mockResolvedValue(mockCacheInfo);
      vi.mocked(mockStorage.getCacheMeta).mockResolvedValue(null);
      vi.mocked(mockClient.downloadCache).mockImplementation(async (_id, onProgress) => {
        if (onProgress) {
          onProgress(25, 256);
          onProgress(50, 512);
          onProgress(75, 768);
          onProgress(100, 1024);
        }
        return { data: PACK, matchesManifest: true };
      });
      vi.mocked(mockStorage.storeCacheFile).mockResolvedValue(undefined);
      vi.mocked(mockStorage.storeCacheMeta).mockResolvedValue(undefined);

      await manager.ensureCache();

      expect(progressUpdates).toContain(25);
      expect(progressUpdates).toContain(50);
      expect(progressUpdates).toContain(75);
      expect(progressUpdates).toContain(100);
    });

    it('should clear download progress when LOADED', async () => {
      const mockCacheInfo: CacheInfo = {
        id: 123,
        scope: 'runescape',
        game: 'oldschool',
        language: 'en',
        environment: 'live',
        timestamp: '2024-01-01T00:00:00Z',
        builds: [{ major: 220, minor: 1 }],
        packSha256: PACK_SHA256,
      };

      vi.mocked(mockClient.getManifest).mockResolvedValue(mockCacheInfo);
      vi.mocked(mockStorage.getCacheMeta).mockResolvedValue(null);
      vi.mocked(mockClient.downloadCache).mockImplementation(async (_id, onProgress) => {
        if (onProgress) {
          onProgress(100, 1024);
        }
        return { data: PACK, matchesManifest: true };
      });
      vi.mocked(mockStorage.storeCacheFile).mockResolvedValue(undefined);
      vi.mocked(mockStorage.storeCacheMeta).mockResolvedValue(undefined);

      await manager.ensureCache();

      const state = manager.getState();
      expect(state.state).toBe('LOADED');
      expect(state.downloadProgress).toBeUndefined();
    });
  });

  describe('Download state', () => {
    it('should return idle state when UNLOADED', () => {
      const downloadState = manager.getDownloadState();
      expect(downloadState.status).toBe('idle');
    });

    it('should return downloading state with progress', async () => {
      const mockCacheInfo: CacheInfo = {
        id: 123,
        scope: 'runescape',
        game: 'oldschool',
        language: 'en',
        environment: 'live',
        timestamp: '2024-01-01T00:00:00Z',
        builds: [{ major: 220, minor: 1 }],
        packSha256: PACK_SHA256,
      };

      vi.mocked(mockClient.getManifest).mockResolvedValue(mockCacheInfo);
      vi.mocked(mockStorage.getCacheMeta).mockResolvedValue(null);

      let capturedOnProgress: ((percent: number, receivedBytes: number) => void) | undefined;
      vi.mocked(mockClient.downloadCache).mockImplementation(async (_id, onProgress) => {
        capturedOnProgress = onProgress;
        return new Promise(() => {});
      });

      const ensurePromise = manager.ensureCache();

      await new Promise((resolve) => setTimeout(resolve, 10));

      if (capturedOnProgress) {
        capturedOnProgress(50, 512);
      }

      const downloadState = manager.getDownloadState();
      expect(downloadState.status).toBe('loading');
      if (downloadState.status === 'loading') {
        expect(downloadState.percent).toBe(50);
      }

      ensurePromise.catch(() => {});
    });

    it('should return success state when LOADED', async () => {
      const mockCacheInfo: CacheInfo = {
        id: 123,
        scope: 'runescape',
        game: 'oldschool',
        language: 'en',
        environment: 'live',
        timestamp: '2024-01-01T00:00:00Z',
        builds: [{ major: 220, minor: 1 }],
        packSha256: PACK_SHA256,
      };

      const mockMeta: CacheMeta = {
        cacheId: 123,
        buildMajor: 220,
        buildMinor: 1,
        fetchedAt: Date.now(),
        sourceUrl: `/osrs-cache/cache.pack?v=${PACK_SHA256}`,
        manifestHash: PACK_SHA256,
      };

      vi.mocked(mockClient.getManifest).mockResolvedValue(mockCacheInfo);
      vi.mocked(mockStorage.getCacheMeta).mockResolvedValue(mockMeta);
      vi.mocked(mockStorage.getCacheFile).mockImplementation(async (name: string) => {
        if (name === 'cache.pack') return PACK;
        return null;
      });

      await manager.ensureCache();

      const downloadState = manager.getDownloadState();
      expect(downloadState.status).toBe('success');
    });

    it('should return error state with message on failure', async () => {
      const mockCacheInfo: CacheInfo = {
        id: 123,
        scope: 'runescape',
        game: 'oldschool',
        language: 'en',
        environment: 'live',
        timestamp: '2024-01-01T00:00:00Z',
        builds: [{ major: 220, minor: 1 }],
        packSha256: PACK_SHA256,
      };

      vi.mocked(mockClient.getManifest).mockResolvedValue(mockCacheInfo);
      vi.mocked(mockStorage.getCacheMeta).mockResolvedValue(null);
      vi.mocked(mockClient.downloadCache).mockRejectedValue(new Error('Network timeout'));

      await expect(manager.ensureCache()).rejects.toThrow();

      const downloadState = manager.getDownloadState();
      expect(downloadState.status).toBe('error');
      if (downloadState.status === 'error') {
        expect(downloadState.message).toContain('Network timeout');
      }
    });
  });

  describe('API Methods', () => {
    it('should throw error when accessing cache before LOADED', async () => {
      await expect(manager.getBlob('test.dat')).rejects.toThrow('Cache not loaded');
      await expect(manager.getParsed('npctype', 1)).rejects.toThrow('Cache not loaded');
      await expect(manager.setParsed('npctype', 1, {})).rejects.toThrow('Cache not loaded');
    });

    it('should allow cache access when LOADED', async () => {
      const mockCacheInfo: CacheInfo = {
        id: 123,
        scope: 'runescape',
        game: 'oldschool',
        language: 'en',
        environment: 'live',
        timestamp: '2024-01-01T00:00:00Z',
        builds: [{ major: 220, minor: 1 }],
        packSha256: PACK_SHA256,
      };

      const mockMeta: CacheMeta = {
        cacheId: 123,
        buildMajor: 220,
        buildMinor: 1,
        fetchedAt: Date.now(),
        sourceUrl: `/osrs-cache/cache.pack?v=${PACK_SHA256}`,
        manifestHash: PACK_SHA256,
      };

      vi.mocked(mockClient.getManifest).mockResolvedValue(mockCacheInfo);
      vi.mocked(mockStorage.getCacheMeta).mockResolvedValue(mockMeta);
      vi.mocked(mockStorage.getCacheFile).mockImplementation(async (name: string) => {
        if (name === 'cache.pack') return PACK;
        if (name === 'test.dat') return new ArrayBuffer(1024);
        return null;
      });
      vi.mocked(mockStorage.getParsed).mockResolvedValue({ name: 'Test NPC' });

      await manager.ensureCache();

      const blob = await manager.getBlob('test.dat');
      expect(blob).toBeInstanceOf(ArrayBuffer);

      const parsed = await manager.getParsed('npctype', 1);
      expect(parsed).toEqual({ name: 'Test NPC' });
    });
  });
});

describe('CacheManager install integrity and storage failures', () => {
  const cacheInfo: CacheInfo = {
    id: 2740,
    scope: 'runescape',
    game: 'oldschool',
    language: 'en',
    environment: 'live',
    timestamp: '2026-10-14T10:45:06Z',
    builds: [{ major: 241, minor: 0 }],
    packSha256: PACK_SHA256,
  };
  const storedMeta: CacheMeta = {
    cacheId: 2740,
    buildMajor: 241,
    buildMinor: 0,
    fetchedAt: 0,
    sourceUrl: `/osrs-cache/cache.pack?v=${PACK_SHA256}`,
    manifestHash: PACK_SHA256,
  };

  let calls: string[];
  let storage: CacheStorage;
  let client: OpenRS2Client;
  let manager: CacheManager;
  let initialize: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    calls = [];
    storage = {
      getCacheMeta: vi.fn().mockResolvedValue(null),
      deleteCacheMeta: vi.fn(async () => {
        calls.push('deleteCacheMeta');
      }),
      deleteCache: vi.fn(),
      storeCacheFile: vi.fn(async (name: string) => {
        calls.push(`store:${name}`);
      }),
      storeCacheMeta: vi.fn(async () => {
        calls.push('storeMeta');
      }),
      deleteOlderCaches: vi.fn(async () => {
        calls.push('deleteOlderCaches');
      }),
      deleteCacheFiles: vi.fn(async (prefix: string) => {
        calls.push(`delete:${prefix}`);
      }),
      getCacheFile: vi.fn().mockResolvedValue(null),
    } as unknown as CacheStorage;
    client = {
      getManifest: vi.fn().mockResolvedValue(cacheInfo),
      downloadCache: vi.fn().mockResolvedValue({ data: PACK, matchesManifest: true }),
      getPackUrl: vi.fn().mockReturnValue(`/osrs-cache/cache.pack?v=${PACK_SHA256}`),
    } as unknown as OpenRS2Client;
    manager = new CacheManager(storage, client);
    // Loader construction needs a real cache; these cases are about what happens around it.
    initialize = vi.fn(async () => {
      calls.push('initialize');
    });
    (manager as unknown as { initializeCacheSystem: typeof initialize }).initializeCacheSystem = initialize;
  });

  it('writes the completion marker only after the pack is stored and initialization succeeds', async () => {
    await manager.ensureCache();

    expect(manager.getState().state).toBe('LOADED');
    expect(calls).toEqual([
      'deleteCacheMeta',
      'delete:main_file_cache.',
      'store:cache.pack',
      'initialize',
      'storeMeta',
      'deleteOlderCaches',
    ]);
    // Stored as downloaded, still packed.
    expect(storage.storeCacheFile).toHaveBeenCalledWith('cache.pack', PACK, 2740);
    expect(storage.deleteCacheFiles).toHaveBeenCalledWith('main_file_cache.', 2740);
    expect(storage.deleteOlderCaches).toHaveBeenCalledWith(2740);
    expect(storage.storeCacheMeta).toHaveBeenCalledWith(
      expect.objectContaining({ cacheId: 2740, manifestHash: PACK_SHA256 }),
    );
  });

  it('leaves no completion marker when initialization of the download fails', async () => {
    initialize.mockRejectedValueOnce(new Error('Failed to load CONFIG index: bad data'));

    await expect(manager.ensureCache()).rejects.toThrow('Failed to load CONFIG index');

    expect(storage.deleteCacheMeta).toHaveBeenCalledWith(2740);
    expect(storage.storeCacheMeta).not.toHaveBeenCalled();
    expect(storage.deleteOlderCaches).not.toHaveBeenCalled();
    expect(manager.getState()).toMatchObject({ state: 'ERROR', error: 'Failed to load CONFIG index: bad data' });
  });

  it('keeps older caches when the new install could not be marked complete', async () => {
    vi.mocked(storage.storeCacheMeta).mockRejectedValueOnce(new Error('Transaction aborted: QuotaExceededError'));

    await manager.ensureCache();

    expect(manager.getState().state).toBe('LOADED');
    expect(storage.deleteOlderCaches).not.toHaveBeenCalled();
  });

  it('still stores the pack when the unpacked files cannot be removed', async () => {
    vi.mocked(storage.deleteCacheFiles).mockRejectedValueOnce(
      new Error('Failed to delete cache files: Internal error.'),
    );

    await manager.ensureCache();

    expect(calls).toEqual(['deleteCacheMeta', 'store:cache.pack', 'initialize', 'storeMeta', 'deleteOlderCaches']);
    expect(manager.getState().state).toBe('LOADED');
  });

  it('still loads when pruning older caches fails', async () => {
    vi.mocked(storage.deleteOlderCaches).mockRejectedValueOnce(
      new Error('Failed to delete old caches: Internal error.'),
    );

    await manager.ensureCache();

    expect(manager.getState().state).toBe('LOADED');
  });

  it('downloads instead of failing when browser storage cannot be opened', async () => {
    const storageError = new Error('Failed to open database: Internal error.');
    vi.mocked(storage.getCacheMeta).mockRejectedValue(storageError);
    vi.mocked(storage.deleteCacheMeta).mockRejectedValue(storageError);

    await manager.ensureCache();

    expect(manager.getState().state).toBe('LOADED');
    expect(client.downloadCache).toHaveBeenCalledTimes(1);
    expect(initialize).toHaveBeenCalledTimes(1);
    expect(storage.storeCacheMeta).not.toHaveBeenCalled();
  });

  it('keeps the downloaded copy for the session when storing a file fails part-way', async () => {
    vi.mocked(storage.storeCacheFile).mockRejectedValueOnce(
      new Error('Failed to store cache file: Database deleted by request of the user'),
    );

    await manager.ensureCache();

    expect(manager.getState().state).toBe('LOADED');
    expect(initialize).toHaveBeenCalledTimes(1);
    expect(storage.storeCacheMeta).not.toHaveBeenCalled();
    expect(storage.deleteOlderCaches).not.toHaveBeenCalled();
  });

  it('re-downloads when a stored copy cannot be read back', async () => {
    vi.mocked(storage.getCacheMeta).mockResolvedValue(storedMeta);
    vi.mocked(storage.getCacheFile).mockRejectedValue(
      new Error('Failed to retrieve cache file: Database deleted by request of the user'),
    );

    await manager.ensureCache();

    expect(client.downloadCache).toHaveBeenCalledTimes(1);
    expect(manager.getState().state).toBe('LOADED');
  });

  // Initializing a copy without index 2 fails every time, so Retry must not keep rereading it.
  it.each([
    ['is not there', async () => null],
    ['lacks the reference tables', () => cachePack({ index: 255 })],
    ['lacks a loaded index', () => cachePack({ index: 2 })],
    ['lacks the reference table of a loaded index', () => cachePack({ table: 7 })],
    ['is not a pack', async () => new ArrayBuffer(64)],
    [
      'has another format version',
      async () => {
        const other = PACK.slice(0);
        new DataView(other).setUint16(4, 99);
        return other;
      },
    ],
  ])('re-downloads instead of initializing a stored pack that %s', async (_name, stored) => {
    // Its hash matches the manifest's, so only the pack itself can tell.
    const pack = await stored();
    const packSha256 = sha256(pack ?? PACK);
    vi.mocked(client.getManifest).mockResolvedValue({ ...cacheInfo, packSha256 });
    vi.mocked(storage.getCacheMeta).mockResolvedValue({
      ...storedMeta,
      sourceUrl: `/osrs-cache/cache.pack?v=${packSha256}`,
      manifestHash: packSha256,
    });
    vi.mocked(storage.getCacheFile).mockResolvedValue(pack);

    await manager.ensureCache();

    expect(client.downloadCache).toHaveBeenCalledTimes(1);
    expect(initialize).toHaveBeenCalledTimes(1);
    expect(manager.getState().state).toBe('LOADED');
  });

  // Brotli has no checksum of its own, so a flipped byte could decode to wrong data.
  it('re-downloads a stored pack whose bytes no longer match its checksum', async () => {
    const damaged = PACK.slice(0);
    new Uint8Array(damaged)[damaged.byteLength - 1] ^= 1;
    vi.mocked(storage.getCacheMeta).mockResolvedValue(storedMeta);
    vi.mocked(storage.getCacheFile).mockResolvedValue(damaged);

    await manager.ensureCache();

    expect(client.downloadCache).toHaveBeenCalledTimes(1);
  });

  it('reports a download that is not a readable pack, without storing it', async () => {
    vi.mocked(client.downloadCache).mockResolvedValue({
      data: new TextEncoder().encode('<!DOCTYPE html>').buffer as ArrayBuffer,
      matchesManifest: true,
    });

    await expect(manager.ensureCache()).rejects.toThrow('Cache archive is corrupt or incomplete: not a packed cache');

    expect(storage.storeCacheFile).not.toHaveBeenCalled();
    expect(initialize).not.toHaveBeenCalled();
    expect(manager.getState().state).toBe('ERROR');
  });

  it('reports a downloaded pack that lacks a reference table as corrupt', async () => {
    vi.mocked(client.downloadCache).mockResolvedValue({ data: await cachePack({ table: 7 }), matchesManifest: true });

    await expect(manager.ensureCache()).rejects.toThrow(
      'Cache archive is corrupt or incomplete: missing cache index 7',
    );

    expect(storage.storeCacheFile).not.toHaveBeenCalled();
    expect(initialize).not.toHaveBeenCalled();
  });

  it('loads a complete stored copy without downloading', async () => {
    vi.mocked(storage.getCacheMeta).mockResolvedValue(storedMeta);
    vi.mocked(storage.getCacheFile).mockResolvedValue(PACK);

    await manager.ensureCache();

    expect(client.downloadCache).not.toHaveBeenCalled();
    expect(storage.deleteOlderCaches).not.toHaveBeenCalled();
    expect(initialize).toHaveBeenCalledWith(expect.any(PackedCacheStore));
    expect(manager.getState().state).toBe('LOADED');
  });

  it('does not fall back to a download when initializing a complete stored copy fails', async () => {
    vi.mocked(storage.getCacheMeta).mockResolvedValue(storedMeta);
    vi.mocked(storage.getCacheFile).mockResolvedValue(PACK);
    initialize.mockRejectedValueOnce(new Error('Failed to load the cache decoder: Load failed'));

    await expect(manager.ensureCache()).rejects.toThrow('Failed to load the cache decoder');

    expect(client.downloadCache).not.toHaveBeenCalled();
    expect(manager.getState().state).toBe('ERROR');
  });

  // Chromium 98 and Firefox 94 never fetch a script again once an import() of it has failed.
  it('reloads the page to retry when neither Brotli decoder loaded, and only then', async () => {
    const reload = vi.fn();
    vi.stubGlobal('window', { location: { reload } });
    const init = vi.spyOn(Brotli, 'init').mockRejectedValue(new Error('Failed to load the cache decoder'));
    try {
      // The real method: it stops at the decoder, before anything that needs a real cache.
      Reflect.deleteProperty(manager, 'initializeCacheSystem');
      vi.mocked(client.getManifest).mockRejectedValueOnce(new Error('Failed to fetch the cache manifest: 404'));
      await expect(manager.ensureCache()).rejects.toThrow('manifest');

      await expect(manager.retry()).rejects.toThrow('Failed to load the cache decoder');
      expect(reload).not.toHaveBeenCalled();

      await manager.retry();
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      init.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('loads once for callers that overlap, from before the manifest arrives', async () => {
    await Promise.all([manager.ensureCache(), manager.ensureCache()]);

    expect(client.getManifest).toHaveBeenCalledTimes(1);
    expect(client.downloadCache).toHaveBeenCalledTimes(1);
    expect(initialize).toHaveBeenCalledTimes(1);
  });

  // A manifest left in the HTTP cache by an older deployment names a hash the served pack never matches.
  it('fetches the manifest past the HTTP cache on Retry', async () => {
    const stale = { ...cacheInfo, packSha256: 'a'.repeat(64) };
    vi.mocked(client.getManifest).mockImplementation(async (cache) => (cache === 'reload' ? cacheInfo : stale));
    vi.mocked(client.downloadCache).mockImplementation(async (_id, _onProgress, options) => {
      if (options?.packSha256 !== PACK_SHA256) throw new Error('cache.pack does not match its published checksum');
      return { data: PACK, matchesManifest: true };
    });
    await expect(manager.ensureCache()).rejects.toThrow('published checksum');

    await manager.retry();

    expect(manager.getState().state).toBe('LOADED');
    expect(storage.storeCacheMeta).toHaveBeenCalledWith(expect.objectContaining({ manifestHash: PACK_SHA256 }));
  });

  it('replaces a same-id copy in place, leaving its other stored data such as XTEA keys alone', async () => {
    vi.mocked(storage.getCacheMeta).mockResolvedValue({ ...storedMeta, manifestHash: 'previous-hash' });

    await manager.ensureCache();

    expect(storage.deleteCacheMeta).toHaveBeenCalledWith(2740);
    expect(storage.deleteCache).not.toHaveBeenCalled();
  });

  it('uses an unverified download for this session only, so the next visit downloads again', async () => {
    vi.mocked(client.downloadCache).mockResolvedValue({ data: PACK, matchesManifest: false });

    await manager.ensureCache();

    expect(manager.getState().state).toBe('LOADED');
    expect(initialize).toHaveBeenCalledTimes(1);
    expect(storage.deleteCacheMeta).not.toHaveBeenCalled();
    expect(storage.storeCacheFile).not.toHaveBeenCalled();
    expect(storage.storeCacheMeta).not.toHaveBeenCalled();
    expect(storage.deleteOlderCaches).not.toHaveBeenCalled();

    const nextVisit = new CacheManager(storage, client);
    (nextVisit as unknown as { initializeCacheSystem: typeof initialize }).initializeCacheSystem = initialize;
    await nextVisit.ensureCache();

    expect(client.downloadCache).toHaveBeenCalledTimes(2);
  });

  it('reports a download that fails its checksum as an error, without parsing or storing it', async () => {
    const message =
      'Failed to download cache 2740: cache.pack does not match its published checksum, even after a fresh download';
    vi.mocked(client.downloadCache).mockRejectedValue(new Error(message));

    await expect(manager.ensureCache()).rejects.toThrow(message);

    expect(manager.getState()).toMatchObject({ state: 'ERROR', error: message });
    expect(manager.getDownloadState()).toEqual({ status: 'error', message });
    expect(initialize).not.toHaveBeenCalled();
    expect(storage.storeCacheFile).not.toHaveBeenCalled();
    expect(storage.storeCacheMeta).not.toHaveBeenCalled();
  });
});

describe('isStoredCacheStale (cache-busting policy)', () => {
  const meta = (manifestHash: string): CacheMeta => ({
    cacheId: 2607,
    buildMajor: 238,
    buildMinor: 0,
    fetchedAt: 0,
    sourceUrl: '/osrs-cache/cache.pack',
    manifestHash,
  });

  const versionedMeta = (manifestHash: string): CacheMeta => ({
    cacheId: 2607,
    buildMajor: 238,
    buildMinor: 0,
    fetchedAt: 0,
    sourceUrl: `https://example.com/osrs-cache/cache.pack?v=${manifestHash}`,
    manifestHash,
  });

  it('is false when there is no stored copy (download happens anyway)', () => {
    expect(isStoredCacheStale(null, 'abc')).toBe(false);
  });

  it('is false without a deployed hash, when no manifest was read', () => {
    expect(isStoredCacheStale(meta('abc'), undefined)).toBe(false);
  });

  it('is false when the stored hash matches and the source URL was content-versioned', () => {
    expect(isStoredCacheStale(versionedMeta('abc'), 'abc')).toBe(false);
  });

  it('is true when the stored hash matches but the source URL was not content-versioned', () => {
    expect(isStoredCacheStale(meta('abc'), 'abc')).toBe(true);
  });

  it('is true when the deployed content hash differs (re-trim of the same OpenRS2 id)', () => {
    expect(isStoredCacheStale(meta('abc'), 'def')).toBe(true);
  });

  it('is true for copies stored before hash tracking (empty stored hash) so they re-download once', () => {
    expect(isStoredCacheStale(meta(''), 'def')).toBe(true);
  });
});

describe('CacheManager replacing a copy stored before the cache was packed', () => {
  const unpackedNames = ['main_file_cache.dat2', 'main_file_cache.idx255', 'main_file_cache.idx7'];
  let storage: CacheStorage;
  let manager: CacheManager;

  beforeEach(async () => {
    storage = new CacheStorage();
    const old = new ArrayBuffer(16);
    for (const name of [...unpackedNames, 'xtea_keys_2772.json']) await storage.storeCacheFile(name, old, 2772);
    await storage.storeCacheMeta({
      cacheId: 2772,
      buildMajor: 242,
      buildMinor: 0,
      fetchedAt: 0,
      sourceUrl: '/osrs-cache/disk.zip?v=unpacked',
      manifestHash: 'unpacked',
    });
    manager = new CacheManager(storage, {
      getManifest: async () => ({
        id: 2772,
        scope: 'runescape',
        game: 'oldschool',
        language: 'en',
        environment: 'live',
        timestamp: '2026-11-18T14:45:05Z',
        builds: [{ major: 242, minor: 0 }],
        packSha256: PACK_SHA256,
      }),
      downloadCache: async () => ({ data: PACK, matchesManifest: true }),
      getPackUrl: () => `/osrs-cache/cache.pack?v=${PACK_SHA256}`,
    } as unknown as OpenRS2Client);
    (manager as unknown as { initializeCacheSystem: () => Promise<void> }).initializeCacheSystem = async () => {};
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await storage.close();
    indexedDB.deleteDatabase('osrs-yama-cache');
  });

  it('leaves only the pack and the XTEA keys of that cache in browser storage', async () => {
    await manager.ensureCache();

    for (const name of unpackedNames) expect(await storage.getCacheFile(name, 2772), name).toBeNull();
    expect((await storage.getCacheFile('cache.pack', 2772))?.byteLength).toBe(PACK.byteLength);
    expect((await storage.getCacheFile('xtea_keys_2772.json', 2772))?.byteLength).toBe(16);
    expect((await storage.getCacheMeta(2772))?.manifestHash).toBe(PACK_SHA256);
  });

  // The unpacked files are three times the pack's size, so they must not take up the quota it needs.
  it('frees the unpacked files before writing the pack, and plays on unmarked if it still does not fit', async () => {
    let leftAtWrite: string[] | undefined;
    vi.spyOn(storage, 'storeCacheFile').mockImplementation(async () => {
      const files = await Promise.all(unpackedNames.map((name) => storage.getCacheFile(name, 2772)));
      leftAtWrite = unpackedNames.filter((_, i) => files[i] !== null);
      throw new Error('Storage quota exceeded while storing cache.pack');
    });

    await manager.ensureCache();

    expect(leftAtWrite).toEqual([]);
    expect(manager.getState().state).toBe('LOADED');
    expect(await storage.getCacheMeta(2772)).toBeNull();
    expect((await storage.getCacheFile('xtea_keys_2772.json', 2772))?.byteLength).toBe(16);
  });
});
