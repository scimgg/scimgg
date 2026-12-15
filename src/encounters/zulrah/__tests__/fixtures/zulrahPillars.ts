import type { ArenaConfig } from '../../../../core/arena/ArenaConfig';
import { CollisionFlag } from '../../../../rs/collision/CollisionFlag';
import { createCollisionMap, getBoundsFromRegion } from '../../../../rs/collision/WalkabilityAnalyzer';
import type { Coordinate } from '../../../../types/simulation';
import { zulrahIslandTiles } from '../../constants';

/**
 * A cache-free stand-in for Zulrah's island: its tiles and the two projectile blockers that hide the
 * player from Zulrah, so line-of-sight behavior runs without the pinned cache (`zulrahBake.ts` has the
 * real geometry).
 */

/** The island's projectile blockers in the pinned cache: one pillar tile each side of the base. */
export const ZULRAH_PILLARS: readonly Coordinate[] = [
  [25, 63],
  [31, 63],
];

/** The island's tiles with `ZULRAH_PILLARS` blocking projectiles and movement, and no other collision. */
export function zulrahPillarArena(): ArenaConfig {
  const collisionMap = createCollisionMap(64, 128);
  const walkableTiles = zulrahIslandTiles();
  for (const [x, y] of ZULRAH_PILLARS) {
    collisionMap.flag(x, y, CollisionFlag.OBJECT | CollisionFlag.OBJECT_PROJECTILE_BLOCKER);
    walkableTiles.delete(`${x},${y}`);
  }
  return { bounds: getBoundsFromRegion(walkableTiles), walkableTiles, collisionMap };
}
