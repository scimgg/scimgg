import { describe, expect, it } from 'vitest';
import { Archive } from '../../cache/Archive';
import { ArchiveFile } from '../../cache/ArchiveFile';
import type { CacheIndex } from '../../cache/CacheIndex';
import { StringUtil } from '../../util/StringUtil';
import { SpriteTextureLoader } from '../SpriteTextureLoader';

/** Sprite id, average HSL, opaque, animation direction, animation speed. */
const definition = (spriteId: number, averageHsl: number) => [0, spriteId, 0, averageHsl, 1, 1, 2];

function textureIndex(files: Record<number, readonly number[]>): CacheIndex {
  const ids = Object.keys(files).map(Number);
  const archive = new Archive(
    StringUtil.hashDjb2,
    0,
    ids[ids.length - 1],
    ids.length,
    Int32Array.from(ids),
    new Int32Array(ids.length),
    new Map(ids.map((id) => [id, new ArchiveFile(id, 0, Int8Array.from(files[id]))])),
  );
  return { getArchive: () => archive } as unknown as CacheIndex;
}

describe('SpriteTextureLoader.load', () => {
  it('lists every defined texture in archive order', () => {
    const loader = SpriteTextureLoader.load(textureIndex({ 2: definition(20, 5), 4: definition(40, 6) }), {} as never);

    expect(loader.getTextureIds()).toEqual([2, 4]);
    expect(loader.getAverageHsl(4)).toBe(6);
  });

  it('leaves a texture the trim emptied out of the ids, the positions and the definitions', () => {
    const loader = SpriteTextureLoader.load(
      textureIndex({ 0: [], 2: definition(20, 5), 3: [], 4: definition(40, 6) }),
      {} as never,
    );

    // The renderer gives texture `getTextureIds()[i]` layer `i + 1`, so ids and positions must agree.
    expect(loader.getTextureIds()).toEqual([2, 4]);
    expect(loader.getTextureIds().map((id) => loader.getTextureIndex(id))).toEqual([0, 1]);
    expect(loader.getTextureIndex(3)).toBe(-1);
    expect([...loader.definitions.keys()]).toEqual([2, 4]);
    expect(loader.getAnimationUv(4)).toEqual([0, -2]);
  });
});
