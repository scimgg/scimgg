/**
 * Which textures the app can ask for, shared by the trimmer and the artifact check. A texture
 * reaches the renderer from a model's faces, from a retexture of a model, or from a floor overlay.
 */
import type { Archive } from '../src/rs/cache/Archive';
import type { CacheInfo } from '../src/rs/cache/CacheInfo';
import { ArchiveOverlayTypeLoader } from '../src/rs/config/flotype/FloTypeLoader';
import { ArchiveIdentKitLoader } from '../src/rs/config/identkit/IdentKitLoader';
import { ArchiveNpcTypeLoader } from '../src/rs/config/npctype/NpcTypeLoader';
import { ArchiveObjTypeLoader } from '../src/rs/config/objtype/ObjTypeLoader';
import { ArchiveSpotAnimTypeLoader } from '../src/rs/config/spotanimtype/SpotAnimTypeLoader';
import type { TypeLoader } from '../src/rs/config/TypeLoader';

const RETEXTURING_LOADERS: readonly [
  archiveId: number,
  name: string,
  loader: new (info: CacheInfo, archive: Archive) => TypeLoader<{ readonly retextureTo?: readonly number[] }>,
][] = [
  [3, 'identkit', ArchiveIdentKitLoader],
  [9, 'npc', ArchiveNpcTypeLoader],
  [10, 'item', ArchiveObjTypeLoader],
  [13, 'spotanim', ArchiveSpotAnimTypeLoader],
];
const OVERLAY_ARCHIVE = 4;

/**
 * The distinct textures in a model's faces or a type's retexture targets. `ModelData` holds both as
 * Int16, and a negative one draws untextured.
 */
export function textureIdsOf(values: ArrayLike<number> | undefined): Set<number> {
  const ids = new Set<number>();
  for (const value of Array.from(values ?? [])) {
    const id = (value << 16) >> 16;
    if (id >= 0) ids.add(id);
  }
  return ids;
}

/**
 * Texture id -> the first entry naming it, over the config archives that ship whole. Every entry
 * counts, not only the rooted ones: an imported loadout can hold any item and the Cache Explorer
 * opens any NPC or spotanim, and any of them may retexture a model the trim keeps. Locs are left to
 * the caller, since only the rooted ones ship.
 */
export function collectConfigTextures(
  archive: (archiveId: number) => Archive | undefined,
  info: CacheInfo,
): Map<number, string> {
  const textures = new Map<number, string>();
  const add = (id: number, label: string): void => {
    if (!textures.has(id)) textures.set(id, label);
  };
  const overlays = archive(OVERLAY_ARCHIVE);
  if (overlays) {
    const loader = new ArchiveOverlayTypeLoader(info, overlays);
    for (const id of overlays.fileIds) {
      const { texture } = loader.load(id);
      if (texture >= 0) add(texture, `overlay ${id}`);
    }
  }
  for (const [archiveId, name, Loader] of RETEXTURING_LOADERS) {
    const types = archive(archiveId);
    if (!types) continue;
    const loader = new Loader(info, types);
    for (const id of types.fileIds) {
      for (const texture of textureIdsOf(loader.load(id).retextureTo)) add(texture, `${name} ${id} retexture`);
    }
  }
  return textures;
}
