import { ArchiveFileReference } from './ArchiveFileReference';

export class ArchiveReference {
  /** Built on the first file lookup: most references are read only for their counts and ids. */
  private _fileIdIndexMap: Map<number, number> | undefined;

  constructor(
    readonly id: number,
    readonly nameHash: number,
    readonly whirlpool: Int8Array,
    readonly crc: number,
    readonly revision: number,
    readonly fileCount: number,
    readonly lastFileId: number,
    readonly fileIds: Int32Array,
    readonly fileNameHashes: Int32Array,
  ) {}

  getFileReference(id: number): ArchiveFileReference | undefined {
    let fileIdIndexMap = this._fileIdIndexMap;
    if (fileIdIndexMap === undefined) {
      fileIdIndexMap = new Map();
      for (let fileIdx = 0; fileIdx < this.fileCount; fileIdx++) {
        fileIdIndexMap.set(this.fileIds[fileIdx], fileIdx);
      }
      this._fileIdIndexMap = fileIdIndexMap;
    }
    const i = fileIdIndexMap.get(id);
    if (i === undefined) {
      return undefined;
    }

    return new ArchiveFileReference(this.fileIds[i], id, this.fileNameHashes ? this.fileNameHashes[i] : 0);
  }

  get fileReferences(): ArchiveFileReference[] {
    const refs = new Array<ArchiveFileReference>(this.fileIds.length);
    for (let i = 0; i < this.fileIds.length; i++) {
      const ref = this.getFileReference(this.fileIds[i]);
      if (ref) {
        refs[i] = ref;
      }
    }
    return refs;
  }
}
