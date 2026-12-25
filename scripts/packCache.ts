/**
 * Writes `cache.pack`, the one file the browser downloads: every archive decompressed, grouped into
 * Brotli chunks. The format is documented with its reader, src/rs/cache/store/PackedCacheStore.ts.
 */
import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';
import { Container } from '../src/rs/cache/Container';
import { META_INDEX_ID, type MemoryStore } from '../src/rs/cache/store/MemoryStore';
import {
  PACK_FORMAT_VERSION,
  PACK_HEADER_SIZE,
  PACK_MAGIC,
  PACK_MAX_CHUNK_LENGTH,
  PACK_MAX_NUMBER,
  PackedCacheStore,
} from '../src/rs/cache/store/PackedCacheStore';
import { ByteBuffer } from '../src/rs/io/ByteBuffer';

const compress = promisify(brotliCompress);

/**
 * Decompressed bytes per chunk. The browser decodes a whole chunk, synchronously, to read one archive
 * of it, so a larger chunk compresses better but stalls longer: 2 MB chunks save 5% of the download.
 */
export const PACK_CHUNK_SIZE = 1024 * 1024;

/** An index's archives: how many its idx file has room for, and the decompressed data of each it holds. */
export interface PackIndex {
  readonly id: number;
  readonly archiveCount: number;
  readonly archives: ReadonlyMap<number, Uint8Array>;
}

/** Deterministic: the same archives, in any order, give the same bytes. */
export async function packIndices(indices: readonly PackIndex[], chunkSize = PACK_CHUNK_SIZE): Promise<Uint8Array> {
  const directory: number[] = [];
  const writeVarint = (value: number): void => {
    if (value > PACK_MAX_NUMBER) throw new Error(`[pack-cache] ${value} is over 32 bits`);
    let rest = value;
    for (; rest >= 0x80; rest = Math.floor(rest / 0x80)) directory.push((rest & 0x7f) | 0x80);
    directory.push(rest);
  };

  const chunks: Uint8Array[][] = [];
  writeVarint(indices.length);
  for (const { id: indexId, archiveCount, archives } of indices) {
    writeVarint(indexId);
    writeVarint(archiveCount);
    writeVarint(archives.size);
    // Each index starts a chunk, so one kind of data compresses together. An archive over the chunk
    // size gets a chunk to itself.
    let room = 0;
    let nextId = 0;
    for (const [archiveId, data] of [...archives].sort(([a], [b]) => a - b)) {
      if (data.length === 0) throw new Error(`[pack-cache] archive ${indexId}:${archiveId} holds no data`);
      if (archiveId >= archiveCount) {
        throw new Error(`[pack-cache] archive ${indexId}:${archiveId} is past the index's ${archiveCount} archives`);
      }
      writeVarint(archiveId - nextId);
      writeVarint(data.length);
      nextId = archiveId + 1;
      if (data.length > room) {
        chunks.push([]);
        room = chunkSize;
      }
      chunks[chunks.length - 1].push(data);
      room -= data.length;
    }
  }

  const lengths = chunks.map((archives) => archives.reduce((total, { length }) => total + length, 0));
  const longest = Math.max(0, ...lengths);
  if (longest > PACK_MAX_CHUNK_LENGTH) {
    throw new Error(`[pack-cache] a chunk of ${longest} bytes is over the reader's limit of ${PACK_MAX_CHUNK_LENGTH}`);
  }
  const packed = await Promise.all(chunks.map((archives) => compressChunk(Buffer.concat(archives))));
  writeVarint(packed.length);
  packed.forEach((bytes, i) => {
    writeVarint(bytes.length);
    writeVarint(lengths[i]);
  });

  const header = Buffer.alloc(PACK_HEADER_SIZE);
  header.writeUInt32BE(PACK_MAGIC, 0);
  header.writeUInt16BE(PACK_FORMAT_VERSION, 4);
  header.writeUInt32BE(directory.length, 6);
  // Copied out of Node's shared buffer pool, so `.buffer` is exactly the pack.
  return new Uint8Array(Buffer.concat([header, Buffer.from(directory), ...packed]));
}

function compressChunk(data: Buffer): Promise<Buffer> {
  // The smallest window that covers the chunk: the decoder allocates one as large as it is told.
  const window = Math.ceil(Math.log2(data.length + 16));
  return compress(data, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
      [constants.BROTLI_PARAM_LGWIN]: Math.min(
        Math.max(window, constants.BROTLI_MIN_WINDOW_BITS),
        constants.BROTLI_MAX_WINDOW_BITS,
      ),
      [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
    },
  });
}

/** Packs the given indices of `store` and their reference tables. */
export function packStore(store: MemoryStore, indexIds: readonly number[]): Promise<Uint8Array> {
  return packIndices(
    [META_INDEX_ID, ...[...indexIds].sort((a, b) => a - b)].map((id) => {
      const archiveCount = storeArchiveCount(store, id);
      const archives = new Map<number, Uint8Array>();
      for (let archiveId = 0; archiveId < archiveCount; archiveId++) {
        const container = store.read(id, archiveId);
        if (container.length > 0) archives.set(archiveId, archiveData(container, `${id}:${archiveId}`));
      }
      return { id, archiveCount, archives };
    }),
  );
}

function storeArchiveCount(store: MemoryStore, indexId: number): number {
  const indexFile = store.getIndexFile(indexId);
  if (!indexFile) throw new Error(`[pack-cache] the cache has no index file for index ${indexId}`);
  return Math.floor(indexFile.byteLength / 6);
}

function archiveData(container: Int8Array, key: string): Uint8Array {
  try {
    const { data } = Container.decode(new ByteBuffer(container));
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  } catch (error) {
    // An XTEA-encrypted archive lands here too: the pack has no place for one.
    throw new Error(`[pack-cache] cannot decompress archive ${key}: ${error instanceof Error ? error.message : error}`);
  }
}

/**
 * Throws unless the pack answers every read of `store` alike: the same data byte for byte, the same
 * dropped archives, and the same ids refused. Decodes with the browser's decoder, so
 * `Brotli.init()` must have resolved. Returns how many archives it compared.
 */
export function assertPackMatchesStore(pack: Uint8Array, store: MemoryStore, indexIds: readonly number[]): number {
  const packed = new PackedCacheStore(pack.buffer as ArrayBuffer);
  let compared = 0;
  const outcome = (read: () => Int8Array, key: string): Uint8Array | 'dropped' | 'refused' => {
    let container: Int8Array;
    try {
      container = read();
    } catch (error) {
      // An id no index has room for. Anything else the pack throws is a damaged chunk.
      if (/^(Invalid|Index)/.test((error as Error).message)) return 'refused';
      throw error;
    }
    return container.length === 0 ? 'dropped' : archiveData(container, key);
  };
  for (const indexId of [META_INDEX_ID, ...indexIds]) {
    // One past the end as well, which both must refuse.
    for (let archiveId = 0; archiveId <= storeArchiveCount(store, indexId); archiveId++) {
      const key = `${indexId}:${archiveId}`;
      const expected = outcome(() => store.read(indexId, archiveId), key);
      const actual = outcome(() => packed.read(indexId, archiveId), key);
      const same =
        typeof expected === 'string' || typeof actual === 'string'
          ? expected === actual
          : Buffer.from(expected.buffer, expected.byteOffset, expected.byteLength).equals(actual);
      if (!same) throw new Error(`[pack-cache] archive ${key} reads differently from the pack`);
      if (typeof expected !== 'string') compared++;
    }
  }
  return compared;
}
