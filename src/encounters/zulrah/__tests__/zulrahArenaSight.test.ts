import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ArenaConfig } from '../../../core/arena/ArenaConfig';
import { isInAttackRange } from '../../../core/combat/distance';
import { hasNpcAttackReach } from '../../../core/combat/npcAttackRequest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { ZULRAH_SIZE } from '../../../npcs/zulrah/constants';
import { createZulrahActor } from '../../../npcs/zulrah/zulrah';
import { skipWithoutRealCache } from '../../../test/helpers/real-cache';
import { zulrahIslandTiles } from '../constants';
import { ZULRAH_ROTATION_NUMBERS, ZULRAH_SPOTS, type ZulrahSpot, zulrahFirstPhaseIn, zulrahPhaseAt } from '../rotation';
import { ZULRAH_PLAYER_START } from '../ZulrahEncounter';
import { bakeZulrahArena } from './fixtures/zulrahBake';
import { ZULRAH_CAPTURE_SIGHT } from './fixtures/zulrahCapture';

function zulrahAt(spot: ZulrahSpot) {
  return createZulrahActor({
    id: 'zulrah',
    form: 'serpentine',
    mode: 'ranged',
    actions: ['attack'],
    position: [...ZULRAH_SPOTS[spot]],
    hp: 500,
    maxHp: 500,
    spawnTick: 0,
    emergeTicks: 0,
  });
}

describe.skipIf(skipWithoutRealCache('pinned'))("Zulrah's island and line of sight on the pinned cache's arena", () => {
  const originalArena = getArenaConfig();
  const originalFallback = getArenaAllowUnboundedFallback();
  let arena: ArenaConfig | null = null;
  beforeAll(async () => {
    arena = await bakeZulrahArena();
  }, 120_000);
  afterEach(() => setArenaConfig(originalArena, originalFallback));

  it("matches the encounter's pre-cache island tile for tile", () => {
    expect(arena?.walkableTiles).toEqual(zulrahIslandTiles());
  });

  it("lets a halberd reach the middle form only from the arms' inner columns, none from the base", () => {
    if (!arena?.collisionMap || !arena.walkableTiles) throw new Error('The bake produced no collision map');
    setArenaConfig(arena, false);
    const walkable = arena.walkableTiles;
    const tiles = [...walkable].map((key): [number, number] => {
      const [x, y] = key.split(',').map(Number);
      return [x ?? 0, y ?? 0];
    });
    // The reach and line-of-sight check the player's attacks use, at a halberd's range of 2.
    const reaches = (range: number) =>
      tiles
        .filter((tile) => isInAttackRange(tile, ZULRAH_SPOTS.middle, ZULRAH_SIZE, range, true))
        .map(([x, y]) => `${x},${y}`)
        .sort();
    const armColumns = [63, 64, 65, 66, 67, 68, 69, 70].flatMap((y) => [`24,${y}`, `32,${y}`]).sort();
    expect(reaches(2)).toEqual(armColumns);
    expect(reaches(1)).toEqual([]);
    // Between the pillars the base ends at y 62, 3 tiles from the footprint's south edge.
    for (let x = 25; x <= 31; x++) expect(walkable.has(`${x},63`), `${x},63`).toBe(false);
  });

  it.each(
    ZULRAH_CAPTURE_SIGHT.map((c) => [c.spot, `${c.tile}`, c.visible ? 'visible' : 'hidden', c] as const),
  )('at the %s spot, (%s) is %s, as in the private gameplay captures', (_spot, _tile, _label, {
    spot,
    tile,
    visible,
  }) => {
    if (!arena?.collisionMap) throw new Error('The bake produced no collision map');
    setArenaConfig(arena, false);
    const zulrah = zulrahAt(spot);
    // The engine's NPC reach, as Zulrah's attack turn asks it (`canNpcAttack` in zulrah.ts).
    expect(hasNpcAttackReach(zulrah, { position: [...tile], size: 1 }, zulrah.combat.attackRange)).toBe(visible);
  });

  it.each(ZULRAH_ROTATION_NUMBERS)('sees the start tile from the Jad spot of rotation %i', (rotation) => {
    if (!arena?.collisionMap) throw new Error('The bake produced no collision map');
    setArenaConfig(arena, false);
    const { spot } = zulrahPhaseAt(zulrahFirstPhaseIn(rotation, 'jad'));
    expect(spot).toBe(rotation <= 2 ? 'west' : 'east');
    const zulrah = zulrahAt(spot);
    expect(hasNpcAttackReach(zulrah, { position: ZULRAH_PLAYER_START, size: 1 }, zulrah.combat.attackRange)).toBe(true);
  });
});
