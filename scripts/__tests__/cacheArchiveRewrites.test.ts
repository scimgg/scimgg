import { describe, expect, it } from 'vitest';
import { Archive } from '../../src/rs/cache/Archive';
import { ReferenceTable } from '../../src/rs/cache/ref/ReferenceTable';
import { ByteBuffer } from '../../src/rs/io/ByteBuffer';
import { blankArchiveFiles, blankReferenceTable } from '../cacheArchiveRewrites';

const IDS = [3, 7, 8, 20];
const FILES = [[1, 2, 3], [4], [5, 6], [7, 8, 9, 10]];

/** A one-chunk dat2 archive body: the files, each size as the difference from the last, the chunk count. */
function archiveData(files: readonly (readonly number[])[], chunks = 1): Uint8Array {
  const table = Buffer.alloc(files.length * 4);
  files.forEach((file, i) => {
    table.writeInt32BE(file.length - (i > 0 ? files[i - 1].length : 0), i * 4);
  });
  return new Uint8Array(Buffer.concat([Buffer.from(files.flat()), table, Buffer.from([chunks])]));
}

function decodeFiles(data: Uint8Array): [number, number[]][] {
  const ids = Int32Array.from(IDS);
  const buffer = new ByteBuffer(Int8Array.from(data));
  const archive = Archive.decode(6, 20, IDS.length, ids, new Int32Array(IDS.length), buffer);
  return archive.files.map((file) => [file.id, [...file.data]]);
}

describe('blankArchiveFiles', () => {
  it('empties the files that are not kept, leaving every id listed in order and the kept bytes unchanged', () => {
    const blanked = blankArchiveFiles(archiveData(FILES), IDS, new Set([7, 20, 999]), '2:6');

    expect(decodeFiles(blanked)).toEqual([
      [3, []],
      [7, [4]],
      [8, []],
      [20, [7, 8, 9, 10]],
    ]);
  });

  it('keeps the same bytes when every file is kept', () => {
    expect(blankArchiveFiles(archiveData(FILES), IDS, new Set(IDS), '2:6')).toEqual(Buffer.from(archiveData(FILES)));
  });

  it('refuses a kept file that is empty upstream, which would read as dropped', () => {
    const data = archiveData([[1], [], [2], [3]]);

    expect(() => blankArchiveFiles(data, IDS, new Set([7]), '2:6')).toThrow('2:6 file 7 is empty upstream');
    expect(() => blankArchiveFiles(data, IDS, new Set([3]), '2:6')).not.toThrow();
  });

  it('refuses a layout it does not rewrite', () => {
    expect(() => blankArchiveFiles(archiveData(FILES, 2), IDS, new Set(), '2:6')).toThrow('2 chunks');
    expect(() => blankArchiveFiles(archiveData([[1]]), [0], new Set(), '2:6')).toThrow('no size table');
  });
});

/** Archives 2 and 9 with files [0] and [1, 5]; every field the client ignores is 0xab. */
function referenceTable({ protocol, flags }: { protocol: number; flags: number }): Uint8Array {
  const named = (flags & 1) !== 0;
  const u16 = (...values: number[]) => values.flatMap((v) => [v >> 8, v & 0xff]);
  const ids = u16(2, 7);
  const ignored = 2 * (((flags & 2) !== 0 ? 64 : 0) + 4 + ((flags & 4) !== 0 ? 8 : 0) + 4);
  return Uint8Array.from([
    protocol,
    ...(protocol > 5 ? [0, 0, 1, 2] : []),
    flags,
    ...u16(2),
    ...ids,
    ...(named ? [1, 1, 1, 1, 2, 2, 2, 2] : []),
    ...new Array<number>(ignored).fill(0xab),
    ...u16(1, 2),
    ...u16(0, 1, 4),
    ...(named ? [3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5] : []),
  ]);
}

const decodeTable = (data: Uint8Array) => ReferenceTable.decode(new ByteBuffer(Int8Array.from(data)));

describe('blankReferenceTable', () => {
  it.each([
    { protocol: 5, flags: 0 },
    { protocol: 6, flags: 1 },
    { protocol: 7, flags: 0 },
    { protocol: 7, flags: 7 },
  ])('zeroes only the unread fields (protocol $protocol, flags $flags)', (layout) => {
    const data = referenceTable(layout);
    const before = decodeTable(data);

    const blanked = blankReferenceTable(data);

    const after = decodeTable(blanked);
    expect(blanked).toEqual(data.map((byte) => (byte === 0xab ? 0 : byte)));
    expect(after.revision).toBe(before.revision);
    expect([...after.archiveIds]).toEqual([2, 9]);
    for (const id of [2, 9]) {
      const { nameHash, fileCount, lastFileId, fileIds, fileNameHashes } = before.getArchiveReference(id)!;
      expect(after.getArchiveReference(id)).toMatchObject({
        nameHash,
        fileCount,
        lastFileId,
        fileIds,
        fileNameHashes,
        crc: 0,
        revision: 0,
      });
    }
    expect([...after.getArchiveReference(9)!.fileIds]).toEqual([1, 5]);
  });

  it('refuses a table whose layout it does not know, or that ends early', () => {
    expect(() => blankReferenceTable(referenceTable({ protocol: 6, flags: 8 }))).toThrow('flags');
    expect(() => blankReferenceTable(referenceTable({ protocol: 4, flags: 0 }))).toThrow('protocol');
    expect(() => blankReferenceTable(referenceTable({ protocol: 6, flags: 2 }).subarray(0, 40))).toThrow('truncated');
  });
});
