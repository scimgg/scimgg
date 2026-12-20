import { Bzip2 } from '../compression/Bzip2';
import { Gzip } from '../compression/Gzip';
import { ByteBuffer } from '../io/ByteBuffer';
import { StringUtil } from '../util/StringUtil';
import { ArchiveFile } from './ArchiveFile';

type HashFunction = (str: string) => number;

export class Archive {
  static create(id: number, data: Int8Array): Archive {
    const fileCount = 1;
    const lastFileId = fileCount - 1;

    const fileIds = new Int32Array(fileCount);
    const fileNameHashes = new Int32Array(fileCount);

    const files = new Map<number, ArchiveFile>();
    files.set(lastFileId, new ArchiveFile(lastFileId, id, data));

    return new Archive(StringUtil.hashOld, id, lastFileId, fileCount, fileIds, fileNameHashes, files);
  }

  static decodeOld(id: number, data: Int8Array, multipleFiles: boolean) {
    const buffer = new ByteBuffer(data);
    const files = new Map<number, ArchiveFile>();

    let fileCount: number;
    let fileIds: Int32Array;
    let fileNameHashes: Int32Array;
    if (multipleFiles) {
      const actualSize = buffer.readMedium();
      const size = buffer.readMedium();

      const isCompressed = actualSize !== size;

      let dataBuffer: ByteBuffer;
      let metaBuffer: ByteBuffer;
      if (isCompressed) {
        const compressedData = buffer.readUnsignedBytes(size);
        const decompressed = Bzip2.decompress(compressedData, actualSize);
        dataBuffer = new ByteBuffer(decompressed);
        metaBuffer = new ByteBuffer(decompressed);
      } else {
        dataBuffer = new ByteBuffer(data);
        metaBuffer = buffer;
      }

      fileCount = metaBuffer.readUnsignedShort();
      dataBuffer.offset = metaBuffer.offset + fileCount * 10;

      fileIds = new Int32Array(fileCount);
      fileNameHashes = new Int32Array(fileCount);
      for (let i = 0; i < fileCount; i++) {
        const nameHash = metaBuffer.readInt();
        const fileActualSize = metaBuffer.readMedium();
        const fileSize = metaBuffer.readMedium();

        let decompressedFile: Int8Array;
        if (isCompressed) {
          decompressedFile = dataBuffer.readBytes(fileSize);
        } else {
          const fileData = dataBuffer.readUnsignedBytes(fileSize);
          decompressedFile = Bzip2.decompress(fileData, fileActualSize);
        }
        files.set(i, new ArchiveFile(i, id, decompressedFile));
        fileIds[i] = i;
        fileNameHashes[i] = nameHash;
      }
    } else {
      const decompressed = Gzip.decompress(buffer.readUnsignedBytes(buffer.remaining));

      fileCount = 1;
      fileIds = new Int32Array(fileCount);
      fileNameHashes = new Int32Array(fileCount);
      files.set(0, new ArchiveFile(0, id, decompressed));
    }

    const lastFileId = fileCount - 1;

    return new Archive(StringUtil.hashOld, id, lastFileId, fileCount, fileIds, fileNameHashes, files);
  }

  static decode(
    id: number,
    lastFileId: number,
    fileCount: number,
    fileIds: Int32Array,
    fileNameHashes: Int32Array,
    buffer: ByteBuffer,
  ): Archive {
    const files = new Map<number, ArchiveFile>();
    if (fileCount === 1) {
      files.set(lastFileId, new ArchiveFile(lastFileId, id, buffer.data));
    } else {
      buffer.offset = buffer.length - 1;
      const chunks = buffer.readUnsignedByte();

      if (chunks === 1 && fileIds.length === fileCount && isStrictlyIncreasing(fileIds)) {
        const offsets = readSingleChunkOffsets(id, fileCount, buffer);
        return new SingleChunkArchive(id, lastFileId, fileCount, fileIds, fileNameHashes, buffer.data, offsets);
      }

      buffer.offset = buffer.length - 1 - chunks * (fileCount * 4);

      const chunkSizes = new Int32Array(chunks * fileCount);
      const fileSizes = new Int32Array(fileCount);
      for (let chunk = 0; chunk < chunks; chunk++) {
        let lastFileSize = 0;
        for (let fileIdx = 0; fileIdx < fileCount; fileIdx++) {
          lastFileSize += buffer.readInt();
          chunkSizes[chunk * fileCount + fileIdx] = lastFileSize;
          fileSizes[fileIdx] += lastFileSize;
        }
      }

      const fileData = new Array<ByteBuffer>(fileCount);
      for (let fileIdx = 0; fileIdx < fileCount; fileIdx++) {
        fileData[fileIdx] = new ByteBuffer(fileSizes[fileIdx]);
      }

      buffer.offset = 0;

      for (let chunk = 0; chunk < chunks; chunk++) {
        for (let fileIdx = 0; fileIdx < fileCount; fileIdx++) {
          const chunkSize = chunkSizes[chunk * fileCount + fileIdx];
          const bytes = buffer.readBytes(chunkSize);
          fileData[fileIdx].writeBytes(bytes);
        }
      }

      for (let fileIdx = 0; fileIdx < fileCount; fileIdx++) {
        const fileId = fileIds[fileIdx];
        const data = fileData[fileIdx].data;
        files.set(fileId, new ArchiveFile(fileId, id, data));
      }
    }
    return new Archive(StringUtil.hashDjb2, id, lastFileId, fileCount, fileIds, fileNameHashes, files);
  }

  constructor(
    private readonly _hashFunction: HashFunction,
    readonly id: number,
    readonly lastFileId: number,
    readonly fileCount: number,
    readonly fileIds: Int32Array,
    readonly fileNameHashes: Int32Array,
    private readonly _files: Map<number, ArchiveFile>,
    private readonly _fileNameHashIdMap: Map<number, number> = new Map(),
  ) {
    if (fileNameHashes) {
      for (let i = 0; i < this.fileIds.length; i++) {
        this._fileNameHashIdMap.set(this.fileNameHashes[i], this.fileIds[i]);
      }
    }
  }

  getFile(id: number): ArchiveFile | undefined {
    return this._files.get(id);
  }

  getFileId(name: string): number {
    const hash = this._hashFunction(name);

    return this._fileNameHashIdMap.get(hash) ?? -1;
  }

  getFileNamed(name: string): ArchiveFile | undefined {
    const id = this.getFileId(name);
    if (id === -1) {
      return undefined;
    }
    return this.getFile(id);
  }

  get files(): ArchiveFile[] {
    return Array.from(this._files.values());
  }
}

/**
 * A dat2 archive whose files are stored in one chunk, so each file is one contiguous range of the
 * archive data. Config archives hold tens of thousands of small files and few are ever read, so a
 * file is copied out only when first requested; until then the archive keeps the data once plus an
 * offset table instead of an object and buffer per file. A file's bytes are still its own buffer.
 */
class SingleChunkArchive extends Archive {
  /**
   * The ids as decoded. `fileIds` is the caller's array and stays exposed and writable, so lookups
   * use this copy; like the eager archive's map, a later edit to `fileIds` changes no file.
   */
  private readonly _ids: Int32Array;

  constructor(
    id: number,
    lastFileId: number,
    fileCount: number,
    fileIds: Int32Array,
    fileNameHashes: Int32Array,
    private readonly _data: Int8Array,
    /** File `i` is `_data[_offsets[i], _offsets[i + 1])`. */
    private readonly _offsets: Int32Array,
    private readonly _decoded: Map<number, ArchiveFile> = new Map(),
  ) {
    super(StringUtil.hashDjb2, id, lastFileId, fileCount, fileIds, fileNameHashes, _decoded);
    this._ids = fileIds.slice();
  }

  override getFile(id: number): ArchiveFile | undefined {
    const index = this.indexOf(id);
    return index === -1 ? undefined : this.fileAt(index);
  }

  override get files(): ArchiveFile[] {
    const files = new Array<ArchiveFile>(this.fileCount);
    for (let i = 0; i < this.fileCount; i++) {
      files[i] = this.fileAt(i);
    }
    return files;
  }

  private fileAt(index: number): ArchiveFile {
    const id = this._ids[index];
    let file = this._decoded.get(id);
    if (!file) {
      file = new ArchiveFile(id, this.id, this._data.slice(this._offsets[index], this._offsets[index + 1]));
      this._decoded.set(id, file);
    }
    return file;
  }

  /** Binary search; `decode` only builds this archive when the ids are strictly increasing. */
  private indexOf(id: number): number {
    const ids = this._ids;
    let lo = 0;
    let hi = ids.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const value = ids[mid];
      if (value === id) {
        return mid;
      }
      if (value < id) {
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return -1;
  }
}

function isStrictlyIncreasing(ids: Int32Array): boolean {
  for (let i = 1; i < ids.length; i++) {
    if (ids[i] <= ids[i - 1]) {
      return false;
    }
  }
  return true;
}

/**
 * The start offsets of each file, plus the end of the last, from a one-chunk archive's size table.
 * The table stores each size as the difference from the previous file's size.
 */
function readSingleChunkOffsets(archiveId: number, fileCount: number, buffer: ByteBuffer): Int32Array {
  const tableStart = buffer.length - 1 - fileCount * 4;
  if (tableStart < 0) {
    throw new Error(`Archive ${archiveId}: size table for ${fileCount} files exceeds ${buffer.length} bytes`);
  }
  buffer.offset = tableStart;
  const offsets = new Int32Array(fileCount + 1);
  let size = 0;
  let end = 0;
  for (let i = 0; i < fileCount; i++) {
    size += buffer.readInt();
    if (size < 0 || end + size > tableStart) {
      throw new Error(`Archive ${archiveId}: file ${i} size ${size} at ${end} overruns ${tableStart} data bytes`);
    }
    end += size;
    offsets[i + 1] = end;
  }
  return offsets;
}
