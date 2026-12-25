import initWasmDecoder, { decompress as decompressWithWasm } from 'brotli-dec-wasm/web';
import { fetchBody, networkStep, retryTransient, withContext } from '../../cache/networkRetry';
import { log } from '../../util/Logger';

/** Decompresses synchronously, which no browser API can do for Brotli. */
export interface BrotliDecoder {
  /** The decompressed bytes, in a buffer of their own. */
  decompress(compressed: Uint8Array, decompressedSize: number): Uint8Array;
  /** How many decompressed bytes are worth keeping in memory rather than decompressing again. */
  readonly keepBytes: number;
}

const WASM_IDLE_TIMEOUT_MS = 10_000;

let initialization: Promise<void> | null = null;
let decoder: BrotliDecoder | null = null;

export class Brotli {
  /**
   * Loads the decoder; must resolve before {@link decompress}. Every caller awaits the same load, and
   * a failed one rejects and is forgotten, so the next call tries again.
   */
  static init(): Promise<void> {
    const inBrowser = typeof document !== 'undefined' && typeof process === 'undefined';
    initialization ??= loadBrotliDecoder(inBrowser ? fetchWasm : readWasm)
      .then((loaded) => {
        decoder = loaded;
      })
      .catch((error: unknown) => {
        initialization = null;
        throw withContext(error, 'Failed to load the cache decoder');
      });
    return initialization;
  }

  static decompress(compressed: Uint8Array, decompressedSize: number): Uint8Array {
    if (!decoder) throw new Error('The Brotli decoder is not loaded. Await Brotli.init() first.');
    return decoder.decompress(compressed, decompressedSize);
  }

  static get keepBytes(): number {
    return decoder?.keepBytes ?? 0;
  }
}

/**
 * The WebAssembly decoder, or the several times slower JavaScript one where WebAssembly cannot run (a
 * hardened or JIT-less browser) or its file cannot be downloaded (a content filter that blocks
 * `.wasm`, a connection that keeps dropping).
 */
export async function loadBrotliDecoder(loadWasm: () => Promise<ArrayBuffer>): Promise<BrotliDecoder> {
  try {
    if (typeof WebAssembly === 'undefined') throw new Error('WebAssembly is unavailable');
    // Bytes rather than a Response: streaming compilation would need the host to send the right MIME type.
    await initWasmDecoder({ module_or_path: await loadWasm() });
  } catch (error) {
    return loadJavaScriptDecoder(error);
  }
  return {
    decompress: (compressed) => decompressWithWasm(compressed),
    // Loading an encounter reads many neighboring archives, so this holds the chunks it moves
    // between; everything decoded is about four times as much.
    keepBytes: 16 * 1024 * 1024,
  };
}

async function loadJavaScriptDecoder(wasmError: unknown): Promise<BrotliDecoder> {
  const reason = wasmError instanceof Error ? wasmError.message : String(wasmError);
  try {
    const { decompress } = await retryTransient(() => networkStep(import('brotli/decompress')));
    // An error, though the game plays on: it is slower, and a build whose wasm is missing or broken
    // shows no other sign. Only once this decoder is here, so that being offline does not log it.
    log.error('Compression', `Using the slower JavaScript Brotli decoder: ${reason}`);
    return {
      decompress,
      // Every chunk (about 64 MB): one takes tens of milliseconds here, or hundreds without a JIT, so
      // none is ever decoded twice.
      keepBytes: Number.POSITIVE_INFINITY,
    };
  } catch (error) {
    // Never a NetworkError, which is logged as no defect: the cache itself has arrived by the time this
    // surfaces (`CacheManager`), so the decoders are more likely missing or blocked than the connection down.
    throw new Error(
      `the WebAssembly decoder did not load (${reason}), and neither did its JavaScript replacement: ` +
        (error instanceof Error ? error.message : String(error)),
    );
  }
}

/**
 * Fetched here rather than by the package's loader, so it is retried like the cache itself. A stalled
 * download is given up on sooner than the cache's, because the JavaScript decoder can take over.
 */
export async function fetchWasm(): Promise<ArrayBuffer> {
  // A relative path, which Vite serves in dev and emits under a hashed name in a build. A `?url`
  // import would do the same, but Node, which also runs this module, cannot resolve one.
  const url = new URL('../../../node_modules/brotli-dec-wasm/pkg/brotli_dec_wasm_bg.wasm', import.meta.url).href;
  return (await retryTransient(() => fetchBody(url, { idleTimeoutMs: WASM_IDLE_TIMEOUT_MS }))).bytes;
}

async function readWasm(): Promise<ArrayBuffer> {
  const { readFileSync } = process.getBuiltinModule('node:fs');
  const { createRequire } = process.getBuiltinModule('node:module');
  return new Uint8Array(readFileSync(createRequire(import.meta.url).resolve('brotli-dec-wasm/web/bg.wasm'))).buffer;
}
