import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Container } from '../../src/rs/cache/Container';
import { MemoryStore } from '../../src/rs/cache/store/MemoryStore';
import {
  PACK_FORMAT_VERSION,
  PACK_HEADER_SIZE,
  PACK_MAGIC,
  PACK_MAX_CHUNK_LENGTH,
  PackedCacheStore,
} from '../../src/rs/cache/store/PackedCacheStore';
import { Brotli } from '../../src/rs/compression/Brotli';
import { ByteBuffer } from '../../src/rs/io/ByteBuffer';
import { assertPackMatchesStore, type PackIndex, packIndices, packStore } from '../packCache';

const data = (length: number, seed: number) => Uint8Array.from({ length }, (_, i) => (i * seed + (i >> 5)) & 0xff);

const index = (id: number, archiveCount: number, archives: Record<number, Uint8Array>): PackIndex => ({
  id,
  archiveCount,
  archives: new Map(Object.entries(archives).map(([key, value]) => [Number(key), value])),
});

const open = (pack: Uint8Array) => new PackedCacheStore(pack.buffer as ArrayBuffer);
const read = (store: PackedCacheStore, indexId: number, archiveId: number) => [
  ...new Uint8Array(Container.decode(new ByteBuffer(store.read(indexId, archiveId))).data),
];

/** Chunks of 1000 bytes: index 7 is [1+3], [200], [70000]; index 2 its own. */
const INDICES = [
  index(7, 70_010, { 1: data(300, 3), 3: data(600, 5), 200: data(400, 7), 70000: data(5000, 11) }),
  index(2, 12, { 10: data(50, 13) }),
];

beforeAll(() => Brotli.init());

describe('the packed cache', () => {
  it('reads back every archive as a stored container', async () => {
    const store = open(await packIndices(INDICES, 1000));

    expect(store.chunkCount).toBe(4);
    for (const { id, archives } of INDICES) {
      for (const [archiveId, expected] of archives) expect(read(store, id, archiveId)).toEqual([...expected]);
    }
  });

  it('tells a dropped archive (empty) from an id past the index and a missing index (throw)', async () => {
    const store = open(await packIndices(INDICES, 1000));

    expect(store.read(7, 2)).toHaveLength(0);
    expect(store.read(7, 70_009)).toHaveLength(0);
    for (const bad of [70_010, -1, 1.5, Number.NaN]) expect(() => store.read(7, bad)).toThrow('Invalid archive id');
    expect(() => store.read(3, 0)).toThrow('Index 3 not found');
    expect([store.hasIndex(7), store.hasIndex(3), store.archiveCount(2)]).toEqual([true, false, 12]);
    expect([store.hasArchive(7, 1), store.hasArchive(7, 2), store.hasArchive(3, 0)]).toEqual([true, false, false]);
  });

  it('gives the same bytes however its archives were ordered', async () => {
    const reversed = INDICES.map((entry) => ({ ...entry, archives: new Map([...entry.archives].reverse()) }));
    expect(await packIndices(reversed, 1000)).toEqual(await packIndices(INDICES, 1000));
  });

  it('hands out copies, so a caller cannot change a later read', async () => {
    const store = open(await packIndices(INDICES, 1000));
    store.read(7, 1).fill(0);
    expect(read(store, 7, 1)).toEqual([...data(300, 3)]);
  });

  it('decodes a chunk once while it is kept, and drops the least recently used over the limit', async () => {
    const store = open(await packIndices(INDICES, 1000));
    const decompress = vi.spyOn(Brotli, 'decompress');
    // Room for the 900 and 400 byte chunks of index 7, or for one of them and index 2's.
    const keepBytes = vi.spyOn(Brotli, 'keepBytes', 'get').mockReturnValue(1300);
    try {
      store.read(7, 1);
      store.read(7, 3);
      store.read(7, 200);
      expect(decompress).toHaveBeenCalledTimes(2);

      store.read(7, 1);
      store.read(2, 10); // Drops 200's chunk, the least recently used.
      store.read(7, 1);
      expect(decompress).toHaveBeenCalledTimes(3);
      store.read(7, 200);
      expect(decompress).toHaveBeenCalledTimes(4);

      // Larger than the limit by itself: kept until another chunk is needed.
      store.read(7, 70_000);
      store.read(7, 70_000);
      expect(decompress).toHaveBeenCalledTimes(5);
    } finally {
      decompress.mockRestore();
      keepBytes.mockRestore();
    }
  });

  it('refuses another file, another format version and a damaged directory when opened', async () => {
    const pack = await packIndices(INDICES, 1000);
    const changed = (at: number, value: number) => {
      const copy = pack.slice();
      copy[at] = value;
      return copy;
    };
    expect(() => open(new TextEncoder().encode('<!doctype html>'))).toThrow('not a packed cache');
    expect(() => open(new Uint8Array(0))).toThrow('not a packed cache');
    expect(() => open(changed(5, 9))).toThrow('packed cache format 9 is not the supported 1');
    expect(() => open(changed(7, 0xff))).toThrow('directory is damaged: it is truncated');
    expect(() => open(changed(10, 3))).toThrow('directory is damaged');
    expect(() => open(pack.slice(0, -1))).toThrow('directory is damaged: its chunks end at');
    expect(() => open(new Uint8Array([...pack, 0]))).toThrow('directory is damaged: its chunks end at');
  });

  /** A pack with this directory, and `chunkBytes` bytes of chunks after it. */
  const withDirectory = (directory: number[], chunkBytes: number): Uint8Array => {
    const pack = new Uint8Array(PACK_HEADER_SIZE + directory.length + chunkBytes);
    const view = new DataView(pack.buffer);
    view.setUint32(0, PACK_MAGIC);
    view.setUint16(4, PACK_FORMAT_VERSION);
    view.setUint32(6, directory.length);
    pack.set(directory, PACK_HEADER_SIZE);
    return pack;
  };
  const varint = (value: number): number[] =>
    value < 0x80 ? [value] : [(value & 0x7f) | 0x80, ...varint(Math.floor(value / 0x80))];
  /** One index (7) of one archive in one chunk. */
  const oneArchive = (archiveLength: number, chunkBytes: number, decodedLength: number) =>
    withDirectory([1, 7, 1, 1, 0, ...varint(archiveLength), 1, chunkBytes, ...varint(decodedLength)], chunkBytes);

  it.each([
    ['a number over 32 bits', withDirectory([0xff, 0xff, 0xff, 0xff, 0x10], 0), 'a number is over 32 bits'],
    ['a number of six bytes', withDirectory([0x80, 0x80, 0x80, 0x80, 0x80, 0], 0), 'a number is over 32 bits'],
    ['a number that does not end', withDirectory([0x80], 0), 'a number does not end'],
    ['an empty archive', oneArchive(0, 1, 1), 'archive 7:0 is empty'],
    ['a chunk of no bytes', oneArchive(5, 0, 5), 'chunk 0 is empty'],
    ['a chunk that decompresses to nothing', oneArchive(5, 1, 0), 'chunk 0 is empty'],
    [
      'a chunk over the size limit',
      oneArchive(PACK_MAX_CHUNK_LENGTH + 1, 1, PACK_MAX_CHUNK_LENGTH + 1),
      `chunk 0 decompresses to ${PACK_MAX_CHUNK_LENGTH + 1} bytes`,
    ],
  ])('refuses a directory with %s', (_name, pack, message) => {
    expect(() => open(pack)).toThrow(`directory is damaged: ${message}`);
  });

  it('accepts the largest number and chunk the format allows', () => {
    expect(open(withDirectory([1, 7, ...varint(0xffffffff), 0, 0], 0)).archiveCount(7)).toBe(0xffffffff);
    expect(open(oneArchive(PACK_MAX_CHUNK_LENGTH, 1, PACK_MAX_CHUNK_LENGTH)).hasArchive(7, 0)).toBe(true);
  });

  it('throws on a damaged chunk instead of returning wrong data', async () => {
    const pack = await packIndices([index(7, 1, { 0: data(500, 3) })]);
    pack.fill(0xff, pack.length - 20);
    expect(() => open(pack).read(7, 0)).toThrow();
  });

  it('refuses to write an archive with no data or past its index', async () => {
    await expect(packIndices([index(7, 1, { 0: new Uint8Array(0) })])).rejects.toThrow('7:0 holds no data');
    await expect(packIndices([index(7, 1, { 1: data(5, 1) })])).rejects.toThrow("past the index's 1 archives");
  });

  it('refuses to write a chunk or a number the reader would refuse', async () => {
    const tooLong = new Uint8Array(PACK_MAX_CHUNK_LENGTH + 1);
    await expect(packIndices([index(7, 1, { 0: tooLong })])).rejects.toThrow("over the reader's limit");
    await expect(packIndices([index(7, 2 ** 32, {})])).rejects.toThrow('is over 32 bits');
  });
});

describe('packing a dat2 cache', () => {
  /** One-sector stored containers, `{ archiveId: data }` per index, 255 included. */
  function memoryStore(indices: Record<number, { count: number; archives: Record<number, number[]> }>): MemoryStore {
    const sectors: Uint8Array[] = [new Uint8Array(520)];
    const files = new Map<string, ArrayBuffer>();
    for (const [indexId, { count, archives }] of Object.entries(indices)) {
      const idx = new Uint8Array(count * 6);
      for (const [archiveId, bytes] of Object.entries(archives)) {
        const container = [0, 0, 0, 0, bytes.length, ...bytes];
        idx.set([0, 0, container.length, 0, 0, sectors.length], Number(archiveId) * 6);
        const sector = new Uint8Array(520);
        sector[1] = Number(archiveId);
        sector[7] = Number(indexId);
        sector.set(container, 8);
        sectors.push(sector);
      }
      files.set(`main_file_cache.idx${indexId}`, idx.buffer);
    }
    files.set('main_file_cache.dat2', new Uint8Array(sectors.flatMap((sector) => [...sector])).buffer);
    return MemoryStore.fromFiles(files);
  }

  const upstream = (three: number[] = [4, 5]) =>
    memoryStore({ 255: { count: 9, archives: { 8: [1] } }, 8: { count: 5, archives: { 0: [2, 3], 3: three } } });

  it('packs the reference tables with the given indices, and matches its source', async () => {
    const pack = await packStore(upstream(), [8]);

    expect(read(open(pack), 255, 8)).toEqual([1]);
    expect(assertPackMatchesStore(pack, upstream(), [8])).toBe(3);
  });

  it.each([
    ['holds other data', upstream([4, 6]), '8:3'],
    [
      'dropped an archive',
      memoryStore({ 255: { count: 9, archives: { 8: [1] } }, 8: { count: 5, archives: { 0: [2, 3] } } }),
      '8:3',
    ],
    [
      'is longer',
      memoryStore({ 255: { count: 9, archives: { 8: [1] } }, 8: { count: 6, archives: { 0: [2, 3], 3: [4, 5] } } }),
      '8:5',
    ],
  ])('fails against a cache that %s', async (_name, other, key) => {
    const pack = await packStore(upstream(), [8]);
    expect(() => assertPackMatchesStore(pack, other, [8])).toThrow(`archive ${key} reads differently from the pack`);
  });
});
