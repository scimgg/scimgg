// @vitest-environment happy-dom
import { brotliCompressSync, constants } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

declare const global: typeof globalThis;

const realFetch = global.fetch;

beforeEach(() => {
  // Each test starts with no decoder chosen. The wasm package itself stays loaded once it has been:
  // a test about its loading mocks it.
  vi.resetModules();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.doUnmock('brotli/decompress');
  vi.doUnmock('brotli-dec-wasm/web');
  global.fetch = realFetch;
});

const loadModule = () => import('../Brotli');

async function wasmFile(): Promise<ArrayBuffer> {
  const { readFileSync } = await import('node:fs');
  const { createRequire } = await import('node:module');
  return new Uint8Array(readFileSync(createRequire(import.meta.url).resolve('brotli-dec-wasm/web/bg.wasm'))).buffer;
}

/** Data like each kind of cache chunk, compressed as scripts/packCache.ts compresses one. */
const samples: Record<string, Uint8Array> = {
  'a small chunk': Uint8Array.from([1, 2, 3]),
  'model-like bytes': Uint8Array.from({ length: 300_000 }, (_, i) => (i * i) >> (i % 13)),
  // Words of Brotli's static dictionary, which each decoder carries its own copy of.
  'dictionary text': new TextEncoder().encode(
    'The government of the United States of America. Attack, Wield, Drop. '.repeat(500),
  ),
  // Incompressible, which Brotli stores in uncompressed blocks.
  'random bytes': Uint8Array.from({ length: 200_000 }, () => Math.floor(Math.random() * 256)),
  // Over one chunk size, so several meta-blocks.
  'a large archive': Uint8Array.from({ length: 3_500_000 }, (_, i) => (i % 251) ^ (i >> 12)),
};

function compress(data: Uint8Array): Uint8Array {
  return new Uint8Array(
    brotliCompressSync(data, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 5, [constants.BROTLI_PARAM_LGWIN]: 22 },
    }),
  );
}

describe('loadBrotliDecoder', () => {
  it('decodes the same bytes with WebAssembly and with JavaScript', async () => {
    const { loadBrotliDecoder } = await loadModule();
    const wasm = await loadBrotliDecoder(wasmFile);
    vi.stubGlobal('WebAssembly', undefined);
    const js = await loadBrotliDecoder(wasmFile);
    expect(wasm.keepBytes).toBe(16 * 1024 * 1024);
    expect(js.keepBytes).toBe(Number.POSITIVE_INFINITY);

    for (const [name, data] of Object.entries(samples)) {
      const compressed = compress(data);
      expect(Buffer.from(wasm.decompress(compressed, data.length)).equals(data), `wasm: ${name}`).toBe(true);
      expect(Buffer.from(js.decompress(compressed, data.length)).equals(data), `js: ${name}`).toBe(true);
    }
  }, 30_000);

  it('uses JavaScript, without fetching the wasm, where WebAssembly is unavailable', async () => {
    const { loadBrotliDecoder } = await loadModule();
    vi.stubGlobal('WebAssembly', undefined);
    const loadWasm = vi.fn();

    const decoder = await loadBrotliDecoder(loadWasm);

    expect(loadWasm).not.toHaveBeenCalled();
    expect(decoder.keepBytes).toBe(Number.POSITIVE_INFINITY);
    expect([...decoder.decompress(compress(samples['a small chunk']), 3)]).toEqual([1, 2, 3]);
  });

  it('uses JavaScript where the wasm does not compile', async () => {
    const unsupported = Uint8Array.from([0x00, 0x61, 0x73, 0x6d, 0x09, 0x00, 0x00, 0x00]);
    vi.doMock('brotli-dec-wasm/web', () => ({
      default: () => WebAssembly.instantiate(unsupported),
      decompress: () => {
        throw new Error('the wasm decoder is not loaded');
      },
    }));
    const { loadBrotliDecoder } = await loadModule();

    const decoder = await loadBrotliDecoder(wasmFile);

    expect(decoder.keepBytes).toBe(Number.POSITIVE_INFINITY);
    expect([...decoder.decompress(compress(samples['a small chunk']), 3)]).toEqual([1, 2, 3]);
  });

  it.each([
    ['is blocked with a 404', 1, async () => new Response('', { status: 404 })],
    ['is still dropped after its retries', 3, () => Promise.reject(new TypeError('Load failed'))],
  ])('uses JavaScript, and logs an error, where the wasm download %s', async (_name, requests, respond) => {
    const { fetchWasm, loadBrotliDecoder } = await loadModule();
    const logged = vi.spyOn((await import('../../../util/Logger')).log, 'error').mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    global.fetch = vi.fn(respond);

    const loading = loadBrotliDecoder(fetchWasm);
    await vi.runAllTimersAsync();
    const decoder = await loading;

    expect(fetch).toHaveBeenCalledTimes(requests);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      'Compression',
      expect.stringMatching(/^Using the slower JavaScript Brotli decoder: (404|Load failed)/),
    );
    expect(decoder.keepBytes).toBe(Number.POSITIVE_INFINITY);
    expect([...decoder.decompress(compress(samples['a small chunk']), 3)]).toEqual([1, 2, 3]);
  });

  // Offline, the cache fails to arrive as well, and that failure is the one shown and logged.
  it('fails as a defect, not a dropped connection, when JavaScript did not load either', async () => {
    const { loadBrotliDecoder } = await loadModule();
    // The class this copy of the module uses: `vi.resetModules` gives each test its own.
    const { logLoadFailure, NetworkError } = await import('../../../cache/networkRetry');
    const { log } = await import('../../../util/Logger');
    const logged = vi.spyOn(log, 'error').mockImplementation(() => {});
    vi.doMock('brotli/decompress', () => {
      throw new Error('blocked');
    });

    const error = await loadBrotliDecoder(() => Promise.reject(new NetworkError('Load failed'))).catch((e) => e);
    expect(logged).not.toHaveBeenCalled();

    logLoadFailure('Cache', 'Failed to load cache:', error);
    expect(logged).toHaveBeenCalledExactlyOnceWith('Cache', 'Failed to load cache:', error);
    expect(error.message).toMatch(
      /^the WebAssembly decoder did not load \(Load failed\), and neither did its JavaScript replacement: /,
    );
  });

  it('names both failures when the JavaScript decoder does not load either', async () => {
    const { Brotli } = await loadModule();
    vi.stubGlobal('WebAssembly', undefined);
    vi.doMock('brotli/decompress', () => {
      throw new Error('blocked');
    });

    const error = await Brotli.init().catch((e: unknown) => e);

    expect((error as Error).message).toMatch(
      /^Failed to load the cache decoder: the WebAssembly decoder did not load \(WebAssembly is unavailable\), and neither did its JavaScript replacement: /,
    );
  });
});

describe('Brotli.init', () => {
  it('shares one load between callers', async () => {
    const init = vi.fn(async () => {});
    vi.doMock('brotli-dec-wasm/web', () => ({ default: init, decompress: (bytes: Uint8Array) => bytes }));
    const { Brotli } = await loadModule();

    await Promise.all([Brotli.init(), Brotli.init()]);
    await Brotli.init();

    expect(init).toHaveBeenCalledTimes(1);
    expect(Brotli.decompress(Uint8Array.of(7), 1)).toEqual(Uint8Array.of(7));
  });

  it('starts over after both decoders failed to load', async () => {
    const { NetworkError } = await import('../../../cache/networkRetry');
    // The package's own loader stands in for the download, which Node reads from disk.
    const init = vi.fn().mockRejectedValueOnce(new NetworkError('Load failed')).mockResolvedValue(undefined);
    vi.doMock('brotli-dec-wasm/web', () => ({ default: init, decompress: () => Uint8Array.of(1, 2, 3) }));
    vi.doMock('brotli/decompress', () => {
      throw new Error('blocked');
    });
    const { Brotli } = await loadModule();

    const error = await Brotli.init().catch((e: unknown) => e);
    expect((error as Error).message).toMatch(/^Failed to load the cache decoder: the WebAssembly decoder did not load/);

    await Brotli.init();
    expect(init).toHaveBeenCalledTimes(2);

    expect([...Brotli.decompress(compress(samples['a small chunk']), 3)]).toEqual([1, 2, 3]);
  });

  it('refuses to decode before it has loaded', async () => {
    const { Brotli } = await loadModule();
    expect(() => Brotli.decompress(new Uint8Array(1), 1)).toThrow('Await Brotli.init() first');
  });
});
