import { describe, expect, it } from 'vitest';
import { ByteBuffer } from '../../io/ByteBuffer';
import { StringUtil } from '../../util/StringUtil';
import { Archive } from '../Archive';

/**
 * A dat2 multi-file archive body: the file bytes chunk by chunk, then per chunk each file's size as
 * the difference from the previous file's size in that chunk, then the chunk count.
 */
function encodeArchive(chunks: number[][][]): Int8Array {
  const bytes: number[] = [];
  for (const chunk of chunks) for (const file of chunk) bytes.push(...file);
  for (const chunk of chunks) {
    let previous = 0;
    for (const file of chunk) {
      const delta = file.length - previous;
      bytes.push(delta >>> 24, delta >>> 16, delta >>> 8, delta);
      previous = file.length;
    }
  }
  bytes.push(chunks.length);
  return Int8Array.from(bytes);
}

function decode(fileIds: number[], data: Int8Array, fileNameHashes?: Int32Array): Archive {
  return Archive.decode(
    6,
    fileIds[fileIds.length - 1],
    fileIds.length,
    Int32Array.from(fileIds),
    fileNameHashes as Int32Array,
    new ByteBuffer(data),
  );
}

function bytesOf(archive: Archive, id: number): number[] | undefined {
  const file = archive.getFile(id);
  return file && Array.from(file.data);
}

describe('Archive.decode', () => {
  describe('single-chunk archives', () => {
    const files = [[1, 2, 3], [], [4], [5, 6]];
    const ids = [3, 7, 8, 20];

    it('returns each file by sparse id and nothing for ids it does not hold', () => {
      const archive = decode(ids, encodeArchive([files]));

      ids.forEach((id, i) => {
        expect(bytesOf(archive, id)).toEqual(files[i]);
        expect(archive.getFile(id)).toMatchObject({ id, archiveId: 6 });
      });
      for (const missing of [-1, 0, 4, 19, 21, 1.5, Number.NaN]) {
        expect(archive.getFile(missing)).toBeUndefined();
      }
    });

    it('gives each file its own buffer, the same object on every request, and lists files in id order', () => {
      const archive = decode(ids, encodeArchive([files]));
      const first = archive.getFile(7);
      const listed = archive.files;

      expect(listed.map((file) => file.id)).toEqual(ids);
      expect(listed[1]).toBe(first);
      expect(archive.getFile(7)).toBe(first);
      for (const file of listed) {
        expect(file).toBe(archive.getFile(file.id));
        expect(file.data.byteOffset).toBe(0);
        expect(file.data.buffer.byteLength).toBe(file.data.length);
      }
    });

    it('keeps a file edited by its reader apart from its neighbors and from another decode of the same bytes', () => {
      const data = encodeArchive([files]);
      const archive = decode(ids, data);
      const edited = archive.getFile(3)!;
      edited.data[2] = 99;

      expect(bytesOf(archive, 3)).toEqual([1, 2, 99]);
      expect(bytesOf(archive, 8)).toEqual([4]);
      expect(bytesOf(decode(ids, data), 3)).toEqual([1, 2, 3]);
    });

    it('finds files by name', () => {
      const hashes = Int32Array.from(['a.dat', 'b.dat', 'c.idx', 'd.idx'].map(StringUtil.hashDjb2));
      const archive = decode(ids, encodeArchive([files]), hashes);

      expect(archive.getFileId('c.idx')).toBe(8);
      expect(archive.getFileNamed('d.idx')).toBe(archive.getFile(20));
      expect(archive.getFileNamed('missing.dat')).toBeUndefined();
    });

    it('rejects a size table that does not fit the archive', () => {
      // Three data bytes, then two size deltas and the chunk count.
      const withDeltas = (deltas: number[]) => {
        const data = new ByteBuffer(3 + deltas.length * 4 + 1);
        data.offset = 3;
        for (const delta of deltas) data.writeInt(delta);
        data.data[data.length - 1] = 1;
        return data.data;
      };

      expect(() => decode([0, 1], withDeltas([2, 2]))).toThrow('Archive 6: file 1 size 4 at 2 overruns 3 data bytes');
      expect(() => decode([0, 1], withDeltas([2, -3]))).toThrow('Archive 6: file 1 size -1 at 2 overruns');
      expect(() => decode([0, 1, 2], withDeltas([2, -1]))).toThrow(
        'Archive 6: size table for 3 files exceeds 12 bytes',
      );
      expect(bytesOf(decode([0, 1], withDeltas([2, -1])), 1)).toEqual([0]);
    });

    it('keeps the last file of a repeated id, as a map of every file does', () => {
      const archive = decode([1, 1], encodeArchive([[[1], [2]]]));

      expect(bytesOf(archive, 1)).toEqual([2]);
      expect(archive.files).toHaveLength(1);
    });
  });

  // The ids are the reference table's array, which callers can reach and write after the decode.
  it.each([
    { layout: 'one chunk', chunks: 1, edit: 'the array passed in' },
    { layout: 'one chunk', chunks: 1, edit: 'archive.fileIds' },
    { layout: 'two chunks', chunks: 2, edit: 'the array passed in' },
    { layout: 'two chunks', chunks: 2, edit: 'archive.fileIds' },
  ])('keeps the decoded ids when $edit is edited later ($layout)', ({ chunks, edit }) => {
    const files = [[1, 2, 3], [], [4]];
    const body = chunks === 1 ? [files] : [files, [[], [], []]];
    const ids = Int32Array.from([3, 7, 8]);
    const hashes = Int32Array.from(['a.dat', 'b.dat', 'c.dat'].map(StringUtil.hashDjb2));
    const archive = Archive.decode(6, 8, 3, ids, hashes, new ByteBuffer(encodeArchive(body)));
    const requested = archive.getFile(7);

    const target = edit === 'archive.fileIds' ? archive.fileIds : ids;
    target.set([8, 8, 2]);

    expect(archive.fileIds).toBe(ids);
    expect(Array.from(archive.fileIds)).toEqual([8, 8, 2]);
    expect(archive.getFile(7)).toBe(requested);
    expect(bytesOf(archive, 3)).toEqual([1, 2, 3]);
    expect(archive.getFile(3)).toMatchObject({ id: 3, archiveId: 6 });
    expect(bytesOf(archive, 8)).toEqual([4]);
    expect(archive.getFile(2)).toBeUndefined();
    expect(archive.getFileId('a.dat')).toBe(3);
    expect(archive.getFileNamed('c.dat')).toBe(archive.getFile(8));
    expect(archive.files.map((file) => file.id)).toEqual([3, 7, 8]);
    for (const file of archive.files) {
      expect(file).toBe(archive.getFile(file.id));
    }
  });

  it('joins each file across the chunks of a multi-chunk archive', () => {
    const archive = decode(
      [0, 5],
      encodeArchive([
        [[1], [2, 3]],
        [[4, 5], []],
      ]),
    );

    expect(bytesOf(archive, 0)).toEqual([1, 4, 5]);
    expect(bytesOf(archive, 5)).toEqual([2, 3]);
    expect(archive.files.map((file) => file.id)).toEqual([0, 5]);
  });

  it('holds a lone file as the whole archive data', () => {
    const data = Int8Array.from([7, 8, 9]);
    const archive = decode([4], data);

    expect(archive.getFile(4)?.data).toBe(data);
    expect(archive.files).toEqual([archive.getFile(4)]);
  });
});
