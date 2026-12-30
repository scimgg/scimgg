/**
 * The cache the browser downloads and keeps: one file, `cache.pack`, of decompressed archives grouped
 * into Brotli chunks. `scripts/packCache.ts` writes it.
 *
 *   magic "SCPK" u32 | format version u16 | directory length u32 | directory | chunks, back to back
 *
 * Integers are big-endian; the directory is unsigned LEB128 varints:
 *
 *   index count, then per index:  id, archive count, stored count,
 *                                 then per stored archive: id minus (previous stored id + 1), byte length
 *   chunk count, then per chunk:  Brotli byte length, decompressed byte length
 *
 * The stored archives, in directory order, fill the chunks in order, and none spans two chunks. No
 * archive or chunk is empty, and no chunk decompresses to more than {@link PACK_MAX_CHUNK_LENGTH}. An
 * index's archive count is what its idx file had room for, so an id below it that is not stored is an
 * archive the trim dropped.
 */
import { Brotli } from '../../compression/Brotli';
import type { ApiType } from '../ApiType';
import type { CacheStore } from './CacheStore';
import { warnMissingArchive } from './MemoryStore';

export const PACK_MAGIC = 0x5343504b; // "SCPK"
export const PACK_FORMAT_VERSION = 1;
export const PACK_HEADER_SIZE = 10;
/** Every number in the directory fits in 32 bits. */
export const PACK_MAX_NUMBER = 0xffffffff;
/**
 * The most a chunk may decompress to: three times the largest archive's 2.7 MB, so only a damaged
 * directory asks for more. This bounds what the directory claims, not what a damaged chunk really
 * decompresses to, which is known (and refused) only once it is decompressed: the pack's SHA-256 is
 * what vouches for the chunks.
 */
export const PACK_MAX_CHUNK_LENGTH = 8 * 1024 * 1024;

/** A stored (uncompressed) container's header: compression byte 0, then the u32 data length. */
const STORED_CONTAINER_HEADER_SIZE = 5;

interface Chunk {
  /** Where the Brotli bytes are in the pack. */
  readonly start: number;
  readonly end: number;
  readonly decodedLength: number;
}

interface ArchiveLocation {
  readonly chunk: number;
  readonly offset: number;
  readonly length: number;
}

interface PackedIndex {
  readonly archiveCount: number;
  readonly archives: ReadonlyMap<number, ArchiveLocation>;
}

export class PackedCacheStore implements CacheStore<ApiType.SYNC> {
  private readonly bytes: Uint8Array;
  private readonly indices: ReadonlyMap<number, PackedIndex>;
  private readonly chunks: readonly Chunk[];
  /** Decompressed chunks, least recently used first; `Brotli.keepBytes` says how much of them to keep. */
  private readonly decoded = new Map<number, Uint8Array>();
  private decodedBytes = 0;

  /**
   * Keeps `pack` and reads only its directory; `Brotli.init()` must resolve before the first
   * {@link read}. Throws if this is not a pack of this format version or its directory is damaged.
   */
  constructor(pack: ArrayBuffer) {
    this.bytes = new Uint8Array(pack);
    const directory = readDirectory(this.bytes);
    this.indices = directory.indices;
    this.chunks = directory.chunks;
  }

  get chunkCount(): number {
    return this.chunks.length;
  }

  hasIndex(indexId: number): boolean {
    return this.indices.has(indexId);
  }

  /** Whether the pack holds the archive: false for one the trim dropped. */
  hasArchive(indexId: number, archiveId: number): boolean {
    return this.indices.get(indexId)?.archives.has(archiveId) ?? false;
  }

  /** One more than the highest archive id {@link read} accepts; 0 for an index the pack does not hold. */
  archiveCount(indexId: number): number {
    return this.indices.get(indexId)?.archiveCount ?? 0;
  }

  /**
   * The archive as a stored container without a revision, which nothing reads. Like `MemoryStore`, an
   * archive the trim dropped is empty, and an id past the end of its index throws. The bytes are the
   * caller's own copy.
   */
  read(indexId: number, archiveId: number): Int8Array {
    const index = this.indices.get(indexId);
    if (!index) throw new Error(`Index ${indexId} not found`);
    if (!Number.isInteger(archiveId) || archiveId < 0 || archiveId >= index.archiveCount) {
      throw new Error(`Invalid archive id: ${archiveId}, indexId: ${indexId}, archive count: ${index.archiveCount}`);
    }
    const location = index.archives.get(archiveId);
    if (!location) {
      warnMissingArchive(indexId, archiveId);
      return new Int8Array(0);
    }
    const { chunk, offset, length } = location;
    const container = new Uint8Array(STORED_CONTAINER_HEADER_SIZE + length);
    new DataView(container.buffer).setUint32(1, length);
    container.set(this.decodeChunk(chunk).subarray(offset, offset + length), STORED_CONTAINER_HEADER_SIZE);
    return new Int8Array(container.buffer);
  }

  private decodeChunk(id: number): Uint8Array {
    const cached = this.decoded.get(id);
    if (cached) {
      this.decoded.delete(id);
      this.decoded.set(id, cached);
      return cached;
    }
    const { start, end, decodedLength } = this.chunks[id];
    const data = Brotli.decompress(this.bytes.subarray(start, end), decodedLength);
    if (data.length !== decodedLength) {
      throw new Error(`Cache chunk ${id} decompressed to ${data.length} bytes, not ${decodedLength}`);
    }
    this.decoded.set(id, data);
    this.decodedBytes += data.length;
    for (const [oldest, { length }] of this.decoded) {
      // A chunk over the limit by itself is still kept until the next one is needed.
      if (this.decodedBytes <= Brotli.keepBytes || oldest === id) break;
      this.decoded.delete(oldest);
      this.decodedBytes -= length;
    }
    return data;
  }
}

function readDirectory(bytes: Uint8Array): { indices: Map<number, PackedIndex>; chunks: Chunk[] } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < PACK_HEADER_SIZE || view.getUint32(0) !== PACK_MAGIC) throw new Error('not a packed cache');
  const version = view.getUint16(4);
  if (version !== PACK_FORMAT_VERSION) {
    throw new Error(`packed cache format ${version} is not the supported ${PACK_FORMAT_VERSION}`);
  }
  const damaged = (what: string) => new Error(`the packed cache's directory is damaged: ${what}`);
  const directoryEnd = PACK_HEADER_SIZE + view.getUint32(6);
  if (directoryEnd > bytes.length) throw damaged('it is truncated');

  let position = PACK_HEADER_SIZE;
  const readVarint = (): number => {
    let value = 0;
    for (let shift = 0; position < directoryEnd; shift += 7) {
      const byte = bytes[position++];
      value += (byte & 0x7f) * 2 ** shift;
      if (value > PACK_MAX_NUMBER || shift > 28) throw damaged('a number is over 32 bits');
      if (byte < 0x80) return value;
    }
    throw damaged('a number does not end');
  };

  const stored: { archives: Map<number, ArchiveLocation>; id: number; length: number }[] = [];
  const indices = new Map<number, PackedIndex>();
  for (let remaining = readVarint(); remaining > 0; remaining--) {
    const indexId = readVarint();
    const archiveCount = readVarint();
    const archives = new Map<number, ArchiveLocation>();
    let id = -1;
    for (let left = readVarint(); left > 0; left--) {
      id += readVarint() + 1;
      if (id >= archiveCount) throw damaged(`archive ${indexId}:${id} is past the end of its index`);
      const length = readVarint();
      if (length === 0) throw damaged(`archive ${indexId}:${id} is empty`);
      stored.push({ archives, id, length });
    }
    if (indices.has(indexId)) throw damaged(`index ${indexId} is listed twice`);
    indices.set(indexId, { archiveCount, archives });
  }

  const chunks: Chunk[] = [];
  let start = directoryEnd;
  let next = 0;
  for (let remaining = readVarint(); remaining > 0; remaining--) {
    const end = start + readVarint();
    const decodedLength = readVarint();
    if (end === start || decodedLength === 0) throw damaged(`chunk ${chunks.length} is empty`);
    if (decodedLength > PACK_MAX_CHUNK_LENGTH) {
      throw damaged(`chunk ${chunks.length} decompresses to ${decodedLength} bytes, over ${PACK_MAX_CHUNK_LENGTH}`);
    }
    let offset = 0;
    while (offset < decodedLength) {
      const archive = stored[next++];
      if (!archive || offset + archive.length > decodedLength) {
        throw damaged(`chunk ${chunks.length} does not hold whole archives`);
      }
      archive.archives.set(archive.id, { chunk: chunks.length, offset, length: archive.length });
      offset += archive.length;
    }
    chunks.push({ start, end, decodedLength });
    start = end;
  }
  if (next !== stored.length) throw damaged(`${stored.length - next} archive(s) are in no chunk`);
  if (position !== directoryEnd) throw damaged('it has trailing bytes');
  if (start !== bytes.length) throw damaged(`its chunks end at byte ${start} of ${bytes.length}`);
  return { indices, chunks };
}
