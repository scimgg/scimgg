import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import { CollisionFlag } from '../../rs/collision/CollisionFlag';
import { findContiguousRegion, getBoundsFromRegion } from '../../rs/collision/WalkabilityAnalyzer';
import { VERZIK_PLAYER_START } from './constants';

/** The room's fight floor, x18–46 and y15–34 (facts spec, Cache assets). */
export const VERZIK_ROOM = { minX: 18, maxX: 46, minY: 15, maxY: 34 } as const;

export function refineVerzikArena(base: ArenaConfig): ArenaConfig {
  const { collisionMap } = base;
  if (!collisionMap) return base;

  // The arena floor has overlay-only tiles at x31 and x33. The generic bake starts
  // from underlays and isolates the centre column. The captures cross both strips.
  // Keep the template's actual floor and object flags within the room's interior.
  const floor = new Set<string>();
  for (let x = VERZIK_ROOM.minX; x <= VERZIK_ROOM.maxX; x++) {
    for (let y = VERZIK_ROOM.minY; y <= VERZIK_ROOM.maxY; y++) {
      const flag = collisionMap.getFlag(x, y);
      if (flag !== -1 && !(flag & (CollisionFlag.FLOOR_BLOCKED | CollisionFlag.OBJECT))) floor.add(`${x},${y}`);
    }
  }
  const walkableTiles = findContiguousRegion(floor, ...VERZIK_PLAYER_START, collisionMap);
  if (walkableTiles.size === 0) return base;
  return { collisionMap, walkableTiles, bounds: getBoundsFromRegion(walkableTiles) };
}
