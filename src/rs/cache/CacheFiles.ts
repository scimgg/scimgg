import { SectorCluster } from './store/SectorCluster';

export const DAT_FILE_NAME = 'main_file_cache.dat';
export const DAT2_FILE_NAME = 'main_file_cache.dat2';
export const INDEX_FILE_PREFIX = 'main_file_cache.idx';
export const META_FILE_NAME = 'main_file_cache.idx255';

export class CacheFiles {
  static fromMap(files: Map<string, ArrayBuffer>): CacheFiles {
    return new CacheFiles(files);
  }

  constructor(readonly files: Map<string, ArrayBuffer>) {}

  getIndexCount(): number {
    const metaFile = this.files.get(META_FILE_NAME);
    if (metaFile) {
      return metaFile.byteLength / SectorCluster.SIZE;
    }

    let count = 0;
    for (const name of this.files.keys()) {
      if (name.startsWith(INDEX_FILE_PREFIX) && name !== META_FILE_NAME) {
        count++;
      }
    }
    return count;
  }

  hasDataFile(): boolean {
    return this.files.has(DAT2_FILE_NAME) || this.files.has(DAT_FILE_NAME);
  }

  isDat2(): boolean {
    return this.files.has(DAT2_FILE_NAME);
  }
}
