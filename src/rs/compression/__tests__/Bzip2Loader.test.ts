// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWasmBzip2Module } from '../Bzip2Loader';

declare const global: typeof globalThis;

const realFetch = global.fetch;

afterEach(() => {
  global.fetch = realFetch;
});

describe('createWasmBzip2Module under Node with a DOM', () => {
  // The glue sees `window` here and would fetch module.wasm from the page's origin, which can hang
  // until the suite times out; the loader reads the file and hands it over instead.
  it('loads the real module without fetching anything', async () => {
    global.fetch = vi.fn().mockRejectedValue(new TypeError('no network in tests'));

    const module = await createWasmBzip2Module();

    expect(typeof module.decompress).toBe('function');
    expect(fetch).not.toHaveBeenCalled();
  });
});
