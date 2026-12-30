/**
 * Rewrites the trim makes inside an archive it keeps. Each takes the archive's decoded data
 * (`Container.data`) and leaves every id and position in it unchanged, so the client's lookups,
 * counts and iteration order are the same as upstream.
 */
import { ByteBuffer } from '../src/rs/io/ByteBuffer';

const SIZE_BYTES = 4;

/**
 * Empties every file of a multi-file archive that `keep` does not hold. The files stay listed, so a
 * zero-length file means "dropped by the trim", as a zeroed idx entry does for an archive.
 *
 * `fileIds` are the archive's ids in reference-table order. Throws when a kept file is already empty
 * upstream, since nothing could tell it from a dropped one.
 */
export function blankArchiveFiles(
  data: Uint8Array,
  fileIds: ArrayLike<number>,
  keep: ReadonlySet<number>,
  key: string,
): Uint8Array {
  const fileCount = fileIds.length;
  if (fileCount < 2) throw new Error(`archive ${key} holds ${fileCount} file(s), so it has no size table to rewrite`);
  const chunks = data[data.length - 1];
  if (chunks !== 1) throw new Error(`archive ${key} is stored in ${chunks} chunks; only one is supported`);
  const tableStart = data.length - 1 - fileCount * SIZE_BYTES;
  if (tableStart < 0) throw new Error(`archive ${key} is too short for ${fileCount} files`);

  // The table stores each size as the difference from the previous file's size.
  const sizes = new DataView(data.buffer, data.byteOffset + tableStart, fileCount * SIZE_BYTES);
  const keptSizes = new DataView(new ArrayBuffer(fileCount * SIZE_BYTES));
  const kept: Uint8Array[] = [];
  let offset = 0;
  let size = 0;
  let previousKeptSize = 0;
  for (let i = 0; i < fileCount; i++) {
    size += sizes.getInt32(i * SIZE_BYTES);
    if (size < 0 || offset + size > tableStart) throw new Error(`archive ${key} file ${fileIds[i]} overruns its data`);
    const isKept = keep.has(fileIds[i]);
    if (isKept && size === 0) {
      throw new Error(`archive ${key} file ${fileIds[i]} is empty upstream and would read as dropped by the trim`);
    }
    if (isKept) kept.push(data.subarray(offset, offset + size));
    offset += size;
    const keptSize = isKept ? size : 0;
    keptSizes.setInt32(i * SIZE_BYTES, keptSize - previousKeptSize);
    previousKeptSize = keptSize;
  }
  if (offset !== tableStart) throw new Error(`archive ${key} holds ${tableStart - offset} byte(s) no file covers`);
  return Buffer.concat([...kept, new Uint8Array(keptSizes.buffer), Uint8Array.of(chunks)]);
}

/**
 * Zeroes the fields of a decoded reference table (255:x) that the client never reads - each archive's
 * whirlpool, CRC, sizes and revision - which are most of its compressed bytes. Every archive stays
 * listed with its name, file ids and file names: `check-trimmed-cache.ts` tells an archive the trim
 * lost from one upstream never had by that listing. The layout is `ReferenceTable.decode`'s.
 */
export function blankReferenceTable(data: Uint8Array): Uint8Array {
  const out = data.slice();
  const buffer = new ByteBuffer(new Int8Array(out.buffer, out.byteOffset, out.byteLength));
  const protocol = buffer.readUnsignedByte();
  if (protocol < 5 || protocol > 7) throw new Error(`Invalid reference table protocol: ${protocol}`);
  if (protocol > 5) buffer.readInt();
  const flags = buffer.readUnsignedByte();
  if ((flags & ~0x7) !== 0) throw new Error(`Unknown reference table flags: ${flags}`);
  const readCount = () => (protocol === 7 ? buffer.readBigSmart() : buffer.readUnsignedShort());
  const archiveCount = readCount();
  for (let i = 0; i < archiveCount; i++) readCount();
  if ((flags & 0x1) !== 0) buffer.offset += archiveCount * 4;

  const whirlpool = (flags & 0x2) !== 0 ? 64 : 0;
  const crc = 4;
  const sizes = (flags & 0x4) !== 0 ? 8 : 0;
  const revision = 4;
  const end = buffer.offset + archiveCount * (whirlpool + crc + sizes + revision);
  if (end > out.length) throw new Error('Reference table is truncated');
  return out.fill(0, buffer.offset, end);
}
