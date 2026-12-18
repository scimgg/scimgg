import type { ByteBuffer } from '../../io/ByteBuffer';
import { StringUtil } from '../../util/StringUtil';
import { ArchiveReference } from './ArchiveReference';

export class ReferenceTable {
  static INVALID_TABLE = new ReferenceTable(
    -1,
    -1,
    false,
    false,
    0,
    -1,
    undefined,
    new Int32Array(),
    new Int32Array(),
    [],
    new DataView(new ArrayBuffer(0)),
    new DataView(new ArrayBuffer(0)),
    new Int32Array(),
    new Int32Array(),
    undefined,
    undefined,
    undefined,
  );

  static fromArchiveCount(archiveCount: number): ReferenceTable {
    const archiveIds = new Int32Array(archiveCount);
    for (let i = 0; i < archiveCount; i++) {
      archiveIds[i] = i;
    }
    const lastArchiveId = archiveCount - 1;

    const archiveNameHashes = new Int32Array(archiveCount);
    const archiveWhirlpools = new Array<Int8Array>(archiveCount);

    const archiveFileCounts = new Int32Array(archiveCount).fill(-1);

    const archiveLastFileIds = new Int32Array(archiveCount);

    return new ReferenceTable(
      -1,
      -1,
      false,
      false,
      archiveCount,
      lastArchiveId,
      undefined,
      archiveIds,
      archiveNameHashes,
      archiveWhirlpools,
      new DataView(new ArrayBuffer(archiveCount * 4)),
      new DataView(new ArrayBuffer(archiveCount * 4)),
      archiveFileCounts,
      archiveLastFileIds,
      undefined,
      undefined,
      undefined,
    );
  }

  static decode(buffer: ByteBuffer): ReferenceTable {
    const protocol = buffer.readUnsignedByte();
    if (protocol < 5 || protocol > 7) {
      throw new Error(`Invalid protocol: ${protocol}`);
    }
    const revision = protocol > 5 ? buffer.readInt() : 0;
    const flag = buffer.readUnsignedByte();
    const hasNames = (flag & 0x1) !== 0;
    const hasWhirlpool = (flag & 0x2) !== 0;
    const hasSizes = (flag & 0x4) !== 0;
    void (flag & 0x8);
    const archiveCount = protocol === 7 ? buffer.readBigSmart() : buffer.readUnsignedShort();

    let lastArchiveId = 0;
    const archiveIds = new Int32Array(archiveCount);
    // Built only once an archive's id differs from its position; keyed by the unwrapped id.
    let archiveIdIndexMap: Map<number, number> | undefined;
    for (let i = 0; i < archiveCount; i++) {
      lastArchiveId += protocol === 7 ? buffer.readBigSmart() : buffer.readUnsignedShort();
      archiveIds[i] = lastArchiveId;
      if (archiveIdIndexMap === undefined && lastArchiveId !== i) {
        archiveIdIndexMap = new Map();
        for (let j = 0; j < i; j++) {
          archiveIdIndexMap.set(j, j);
        }
      }
      archiveIdIndexMap?.set(lastArchiveId, i);
    }

    const archiveNameHashes = new Int32Array(archiveCount);
    if (hasNames) {
      for (let i = 0; i < archiveCount; i++) {
        archiveNameHashes[i] = buffer.readInt();
      }
    }

    const archiveWhirlpools = new Array<Int8Array>(archiveCount);
    if (hasWhirlpool) {
      for (let i = 0; i < archiveCount; i++) {
        archiveWhirlpools[i] = buffer.readBytes(64);
      }
    }

    const archiveCrcs = new DataView(buffer.data.buffer, buffer.data.byteOffset + buffer.offset, archiveCount * 4);
    buffer.offset += archiveCrcs.byteLength;

    if (hasSizes) {
      buffer.offset += archiveCount * 8;
    }

    const archiveRevisions = new DataView(buffer.data.buffer, buffer.data.byteOffset + buffer.offset, archiveCount * 4);
    buffer.offset += archiveRevisions.byteLength;

    const archiveFileCounts = new Int32Array(archiveCount);
    for (let i = 0; i < archiveCount; i++) {
      archiveFileCounts[i] = protocol === 7 ? buffer.readBigSmart() : buffer.readUnsignedShort();
    }

    // Every archive's file ids (and name hashes) share one flat array, sliced out per archive on
    // first request: a separate array per archive costs far more than its few ids. The flat size
    // is checked against the bytes left, since each id needs at least two of them (plus four for
    // its name hash), so a corrupt count fails before it can size an allocation.
    let fileTotal = 0;
    for (let i = 0; i < archiveCount; i++) {
      const fileCount = archiveFileCounts[i];
      if (fileCount < 0) {
        throw new Error(`Invalid file count: ${fileCount}`);
      }
      fileTotal += fileCount;
    }
    if (fileTotal > 0xffffffff) {
      throw new Error(`Invalid file total: ${fileTotal}`);
    }
    if (fileTotal * (hasNames ? 6 : 2) > buffer.remaining) {
      throw new Error('Buffer overflow');
    }

    const archiveFileStarts = new Uint32Array(archiveCount);
    const fileIds = new Int32Array(fileTotal);
    const archiveLastFileIds = new Int32Array(archiveCount);
    let fileIdx = 0;
    for (let archiveIdx = 0; archiveIdx < archiveCount; archiveIdx++) {
      archiveFileStarts[archiveIdx] = fileIdx;
      const fileEnd = fileIdx + archiveFileCounts[archiveIdx];
      let lastFileId = 0;
      for (; fileIdx < fileEnd; fileIdx++) {
        lastFileId += protocol === 7 ? buffer.readBigSmart() : buffer.readUnsignedShort();
        fileIds[fileIdx] = lastFileId;
      }
      archiveLastFileIds[archiveIdx] = lastFileId;
    }

    let fileNameHashes: Int32Array | undefined;
    if (hasNames) {
      fileNameHashes = new Int32Array(fileTotal);
      for (let i = 0; i < fileTotal; i++) {
        fileNameHashes[i] = buffer.readInt();
      }
    }

    return new ReferenceTable(
      protocol,
      revision,
      hasNames,
      hasWhirlpool,
      archiveCount,
      lastArchiveId,
      archiveIdIndexMap,
      archiveIds,
      archiveNameHashes,
      archiveWhirlpools,
      archiveCrcs,
      archiveRevisions,
      archiveFileCounts,
      archiveLastFileIds,
      archiveFileStarts,
      fileIds,
      fileNameHashes,
    );
  }

  /** Per-archive arrays sliced from the flat ones, cached so each archive keeps one instance. */
  private readonly _archiveFileIds = new Map<number, Int32Array>();
  private readonly _archiveFileNameHashes = new Map<number, Int32Array>();
  private _archiveNameHashIdMap: Map<number, number> | undefined;

  constructor(
    readonly protocol: number,
    readonly revision: number,
    readonly named: boolean,
    readonly usesWhirlpool: boolean,
    readonly archiveCount: number,
    readonly lastArchiveId: number,
    /** Absent when every archive's id is its position. */
    private readonly _archiveIdIndexMap: Map<number, number> | undefined,
    readonly archiveIds: Int32Array,
    private readonly _archiveNameHashes: Int32Array,
    private readonly _archiveWhirlpools: Int8Array[],
    private readonly _archiveCrcs: DataView,
    private readonly _archiveRevisions: DataView,
    private readonly _archiveFileCounts: Int32Array,
    private readonly _archiveLastFileIds: Int32Array,
    /** Each archive's first index into the flat file arrays; all three are absent for a table without file lists. */
    private readonly _archiveFileStarts: Uint32Array | undefined,
    private readonly _fileIds: Int32Array | undefined,
    private readonly _fileNameHashes: Int32Array | undefined,
  ) {}

  getArchiveId(name: string): number | undefined {
    let nameHashIdMap = this._archiveNameHashIdMap;
    if (nameHashIdMap === undefined) {
      nameHashIdMap = new Map();
      if (this.named) {
        for (let i = 0; i < this.archiveIds.length; i++) {
          nameHashIdMap.set(this._archiveNameHashes[i], this.archiveIds[i]);
        }
      }
      this._archiveNameHashIdMap = nameHashIdMap;
    }
    return nameHashIdMap.get(StringUtil.hashDjb2(name));
  }

  archiveExists(id: number): boolean {
    return this.archiveIndex(id) !== undefined;
  }

  private archiveIndex(id: number): number | undefined {
    if (this._archiveIdIndexMap !== undefined) {
      return this._archiveIdIndexMap.get(id);
    }
    return Number.isInteger(id) && id >= 0 && id < this.archiveCount ? id : undefined;
  }

  getArchiveReference(id: number): ArchiveReference | undefined {
    const i = this.archiveIndex(id);
    if (i === undefined) {
      return undefined;
    }

    const nameHash = this._archiveNameHashes[i];
    const whirlpool = this._archiveWhirlpools[i];
    const crc = this._archiveCrcs.getInt32(i * 4, false);
    const revision = this._archiveRevisions.getInt32(i * 4, false);
    const fileCount = this._archiveFileCounts[i];
    const lastFileId = this._archiveLastFileIds[i];
    // A table without file lists has always given undefined here, despite the declared types.
    const fileIds = this.archiveSlice(this._archiveFileIds, this._fileIds, i) as Int32Array;
    const fileNameHashes = this.archiveSlice(this._archiveFileNameHashes, this._fileNameHashes, i) as Int32Array;

    return new ArchiveReference(id, nameHash, whirlpool, crc, revision, fileCount, lastFileId, fileIds, fileNameHashes);
  }

  private archiveSlice(
    cache: Map<number, Int32Array>,
    flat: Int32Array | undefined,
    i: number,
  ): Int32Array | undefined {
    if (flat === undefined || this._archiveFileStarts === undefined) {
      return undefined;
    }
    let slice = cache.get(i);
    if (slice === undefined) {
      const start = this._archiveFileStarts[i];
      slice = flat.slice(start, start + this._archiveFileCounts[i]);
      cache.set(i, slice);
    }
    return slice;
  }

  get archiveReferences(): ArchiveReference[] {
    const refs = new Array<ArchiveReference>(this.archiveIds.length);
    for (let i = 0; i < this.archiveIds.length; i++) {
      const ref = this.getArchiveReference(this.archiveIds[i]);
      if (ref) {
        refs[i] = ref;
      }
    }
    return refs;
  }
}
