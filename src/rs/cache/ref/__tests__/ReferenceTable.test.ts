import { describe, expect, it } from 'vitest';
import { ByteBuffer } from '../../../io/ByteBuffer';
import { StringUtil } from '../../../util/StringUtil';
import { ReferenceTable } from '../ReferenceTable';

interface TableArchive {
  /** Delta from the previous archive id, as the table stores it. */
  readonly idDelta: number;
  readonly nameHash?: number;
  readonly crc?: number;
  readonly revision?: number;
  /** Deltas from the previous file id, as the table stores them. */
  readonly fileIdDeltas: readonly number[];
  readonly fileNameHashes?: readonly number[];
}

interface TableSpec {
  readonly protocol: number;
  readonly revision?: number;
  readonly named?: boolean;
  readonly whirlpool?: boolean;
  readonly sizes?: boolean;
  readonly archives: readonly TableArchive[];
  /** Overrides an archive's encoded file count; the table encodes `fileIdDeltas` regardless. */
  readonly fileCounts?: readonly number[];
}

class Writer {
  readonly bytes: number[] = [];
  byte(v: number): void {
    this.bytes.push(v & 0xff);
  }
  short(v: number): void {
    this.byte(v >>> 8);
    this.byte(v);
  }
  int(v: number): void {
    this.short(v >>> 16);
    this.short(v);
  }
  bigSmart(v: number): void {
    if (v >= 0 && v < 32767) {
      this.short(v);
    } else if (v === -1) {
      this.short(32767);
    } else {
      this.int(v | 0x80000000);
    }
  }
}

function encode(spec: TableSpec): ByteBuffer {
  const w = new Writer();
  const count = (v: number) => (spec.protocol === 7 ? w.bigSmart(v) : w.short(v));
  w.byte(spec.protocol);
  if (spec.protocol > 5) w.int(spec.revision ?? 0);
  w.byte((spec.named ? 0x1 : 0) | (spec.whirlpool ? 0x2 : 0) | (spec.sizes ? 0x4 : 0));
  count(spec.archives.length);
  for (const a of spec.archives) count(a.idDelta);
  if (spec.named) for (const a of spec.archives) w.int(a.nameHash ?? 0);
  if (spec.whirlpool) for (let i = 0; i < spec.archives.length; i++) for (let b = 0; b < 64; b++) w.byte(i + b);
  for (const a of spec.archives) w.int(a.crc ?? 0);
  if (spec.sizes) for (let i = 0; i < spec.archives.length * 2; i++) w.int(0);
  for (const a of spec.archives) w.int(a.revision ?? 0);
  spec.archives.forEach((a, i) => {
    count(spec.fileCounts?.[i] ?? a.fileIdDeltas.length);
  });
  for (const a of spec.archives) for (const d of a.fileIdDeltas) count(d);
  if (spec.named) for (const a of spec.archives) for (const h of a.fileNameHashes ?? []) w.int(h);
  return new ByteBuffer(Int8Array.from(w.bytes));
}

const named: TableSpec = {
  protocol: 7,
  revision: 1234,
  named: true,
  whirlpool: true,
  sizes: true,
  archives: [
    {
      idDelta: 0,
      nameHash: StringUtil.hashDjb2('alpha'),
      crc: -5,
      revision: 9,
      fileIdDeltas: [0],
      fileNameHashes: [11],
    },
    // Sparse file ids, including one needing a four-byte big smart.
    {
      idDelta: 3,
      nameHash: StringUtil.hashDjb2('beta'),
      crc: 0x7fffffff,
      revision: -1,
      fileIdDeltas: [2, 5, 40000],
      fileNameHashes: [-1, 0, 0x12345678],
    },
    { idDelta: 40000, nameHash: StringUtil.hashDjb2('gamma'), fileIdDeltas: [] },
  ],
};

describe('ReferenceTable.decode', () => {
  it('reads every per-archive field, with sparse archive and file ids', () => {
    const table = ReferenceTable.decode(encode(named));

    expect(table.protocol).toBe(7);
    expect(table.revision).toBe(1234);
    expect(table.named).toBe(true);
    expect(table.usesWhirlpool).toBe(true);
    expect(table.archiveCount).toBe(3);
    expect(table.lastArchiveId).toBe(40003);
    expect(Array.from(table.archiveIds)).toEqual([0, 3, 40003]);

    const first = table.getArchiveReference(0)!;
    expect([first.id, first.nameHash, first.crc, first.revision]).toEqual([0, StringUtil.hashDjb2('alpha'), -5, 9]);
    expect([first.fileCount, first.lastFileId]).toEqual([1, 0]);
    expect(Array.from(first.fileIds)).toEqual([0]);
    expect(Array.from(first.fileNameHashes)).toEqual([11]);
    expect(first.whirlpool[0]).toBe(0);

    const second = table.getArchiveReference(3)!;
    expect([second.crc, second.revision, second.fileCount, second.lastFileId]).toEqual([0x7fffffff, -1, 3, 40007]);
    expect(Array.from(second.fileIds)).toEqual([2, 7, 40007]);
    expect(Array.from(second.fileNameHashes)).toEqual([-1, 0, 0x12345678]);
    expect(second.whirlpool[0]).toBe(1);

    const empty = table.getArchiveReference(40003)!;
    expect([empty.fileCount, empty.lastFileId, empty.fileIds.length, empty.fileNameHashes.length]).toEqual([
      0, 0, 0, 0,
    ]);

    for (const missing of [-1, 1, 2, 40004, 0.5, Number.NaN]) {
      expect(table.archiveExists(missing)).toBe(false);
      expect(table.getArchiveReference(missing)).toBeUndefined();
    }
    expect(table.getArchiveId('beta')).toBe(3);
    expect(table.getArchiveId('delta')).toBeUndefined();
  });

  it.each([5, 6])('reads protocol %i with short counts and ids', (protocol) => {
    const table = ReferenceTable.decode(
      encode({
        protocol,
        revision: 77,
        archives: [
          { idDelta: 1, fileIdDeltas: [0, 65535] },
          { idDelta: 65535, fileIdDeltas: [4] },
        ],
      }),
    );

    expect(table.revision).toBe(protocol === 5 ? 0 : 77);
    expect(Array.from(table.archiveIds)).toEqual([1, 65536]);
    expect(Array.from(table.getArchiveReference(1)!.fileIds)).toEqual([0, 65535]);
    expect(table.getArchiveReference(65536)!.lastFileId).toBe(4);
    expect(table.getArchiveReference(65536)!.fileNameHashes).toBeUndefined();
    expect(table.getArchiveId('anything')).toBeUndefined();
  });

  it('looks up archives whose ids equal their positions', () => {
    const table = ReferenceTable.decode(
      encode({
        protocol: 7,
        archives: [
          { idDelta: 0, fileIdDeltas: [0] },
          { idDelta: 1, fileIdDeltas: [0] },
          { idDelta: 1, fileIdDeltas: [1, 1] },
        ],
      }),
    );

    expect([0, 1, 2, -0].map((id) => table.archiveExists(id))).toEqual([true, true, true, true]);
    expect([-1, 3, 1.5, Number.NaN].map((id) => table.archiveExists(id))).toEqual([false, false, false, false]);
    expect(Array.from(table.getArchiveReference(2)!.fileIds)).toEqual([1, 2]);
  });

  it('keeps the last position for a repeated archive id and the unwrapped id past int32', () => {
    const table = ReferenceTable.decode(
      encode({
        protocol: 7,
        archives: [
          { idDelta: 0, crc: 1, fileIdDeltas: [0] },
          { idDelta: 1, crc: 2, fileIdDeltas: [0] },
          { idDelta: 0, crc: 3, fileIdDeltas: [0] },
          { idDelta: 0x7fffffff, crc: 4, fileIdDeltas: [0] },
        ],
      }),
    );

    expect(table.getArchiveReference(1)!.crc).toBe(3);
    expect(table.lastArchiveId).toBe(0x80000000);
    expect(table.archiveIds[3]).toBe(-0x80000000);
    expect(table.getArchiveReference(0x80000000)!.crc).toBe(4);
    expect(table.archiveExists(-0x80000000)).toBe(false);
  });

  it('gives each archive one independent, mutable file id array', () => {
    const table = ReferenceTable.decode(encode(named));
    const a = table.getArchiveReference(3)!;
    const b = table.getArchiveReference(3)!;
    const other = table.getArchiveReference(0)!;

    expect(a).not.toBe(b);
    expect(a.fileIds).toBe(b.fileIds);
    expect(a.fileNameHashes).toBe(b.fileNameHashes);
    expect([a.fileIds.byteOffset, a.fileIds.buffer.byteLength]).toEqual([0, 12]);
    expect(a.fileIds.buffer).not.toBe(other.fileIds.buffer);

    a.fileIds[0] = 99;
    a.fileNameHashes[0] = 98;
    expect(table.getArchiveReference(3)!.fileIds[0]).toBe(99);
    expect(table.getArchiveReference(3)!.fileNameHashes[0]).toBe(98);
    expect(Array.from(table.getArchiveReference(0)!.fileIds)).toEqual([0]);
    expect(Array.from(ReferenceTable.decode(encode(named)).getArchiveReference(3)!.fileIds)).toEqual([2, 7, 40007]);
  });

  it('builds references for every archive in order', () => {
    const refs = ReferenceTable.decode(encode(named)).archiveReferences;
    expect(refs.map((ref) => [ref.id, ref.fileCount])).toEqual([
      [0, 1],
      [3, 3],
      [40003, 0],
    ]);
  });

  it.each([4, 8])('rejects protocol %i', (protocol) => {
    expect(() => ReferenceTable.decode(new ByteBuffer(Int8Array.from([protocol, 0, 0, 0, 0, 0, 0])))).toThrow(
      `Invalid protocol: ${protocol}`,
    );
  });

  it('rejects a table truncated inside its file ids or name hashes', () => {
    const bytes = encode(named).data;
    // The table ends with 10 bytes of file ids and 16 of file name hashes.
    for (const cut of [1, 8, 16, 17, 21, 26]) {
      expect(() => ReferenceTable.decode(new ByteBuffer(bytes.slice(0, bytes.length - cut)))).toThrow();
    }
  });

  it('rejects file counts the remaining bytes cannot hold', () => {
    const spec: TableSpec = { protocol: 7, archives: [{ idDelta: 0, fileIdDeltas: [0] }] };
    expect(() => ReferenceTable.decode(encode({ ...spec, fileCounts: [0x7fffffff] }))).toThrow();
    expect(() => ReferenceTable.decode(encode({ ...spec, fileCounts: [2] }))).toThrow();
    expect(() => ReferenceTable.decode(encode({ ...spec, fileCounts: [-1] }))).toThrow();
  });
});

describe('ArchiveReference.getFileReference', () => {
  it('finds files by id', () => {
    const ref = ReferenceTable.decode(encode(named)).getArchiveReference(3)!;

    const file = ref.getFileReference(7)!;
    expect([file.id, file.nameHash]).toEqual([7, 0]);
    expect(ref.getFileReference(40007)!.nameHash).toBe(0x12345678);
    expect(ref.getFileReference(3)).toBeUndefined();
    expect(ref.fileReferences.map((f) => [f.id, f.nameHash])).toEqual([
      [2, -1],
      [7, 0],
      [40007, 0x12345678],
    ]);
  });

  it('gives unnamed files a zero name hash', () => {
    const table = ReferenceTable.decode(encode({ protocol: 6, archives: [{ idDelta: 0, fileIdDeltas: [3] }] }));
    expect(table.getArchiveReference(0)!.getFileReference(3)!.nameHash).toBe(0);
  });
});

describe('ReferenceTable without file lists', () => {
  it('fromArchiveCount lists positional archives with unknown files', () => {
    const table = ReferenceTable.fromArchiveCount(3);

    expect(Array.from(table.archiveIds)).toEqual([0, 1, 2]);
    expect(table.lastArchiveId).toBe(2);
    expect([0, 2].map((id) => table.archiveExists(id))).toEqual([true, true]);
    expect([-1, 3].map((id) => table.archiveExists(id))).toEqual([false, false]);
    const ref = table.getArchiveReference(2)!;
    expect([ref.fileCount, ref.lastFileId, ref.crc, ref.revision]).toEqual([-1, 0, 0, 0]);
    expect(ref.fileIds).toBeUndefined();
    expect(ref.fileNameHashes).toBeUndefined();
    expect(ref.getFileReference(0)).toBeUndefined();
  });

  it('INVALID_TABLE lists nothing', () => {
    const table = ReferenceTable.INVALID_TABLE;
    expect(table.archiveCount).toBe(0);
    expect(table.archiveExists(0)).toBe(false);
    expect(table.getArchiveReference(0)).toBeUndefined();
    expect(table.getArchiveId('')).toBeUndefined();
    expect(table.archiveReferences).toEqual([]);
  });
});
