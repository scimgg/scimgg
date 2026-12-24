import { beforeAll, describe, expect, it } from 'vitest';
import { CacheManager } from '../../../cache/CacheManager';
import {
  DOOM_BURROWED_NPC_ID,
  DOOM_EARTHEN_SHIELD_NPC_ID,
  DOOM_GIANT_MAGIC_LARVA_NPC_ID,
  DOOM_GIANT_RANGE_LARVA_NPC_ID,
  DOOM_MAGIC_LARVA_NPC_ID,
  DOOM_MELEE_LARVA_NPC_ID,
  DOOM_NPC_ID,
  DOOM_RANGE_LARVA_NPC_ID,
  DOOM_SHIELDED_NPC_ID,
  DOOM_VOLATILE_EARTH_NPC_ID,
} from '../../../npcs/doom/actors';
import { analyzeWalkability, findContiguousRegion } from '../../../rs/collision/WalkabilityAnalyzer';
import type { LocType } from '../../../rs/config/loctype/LocType';
import { ArchiveLocTypeLoader } from '../../../rs/config/loctype/LocTypeLoader';
import type { NpcType } from '../../../rs/config/npctype/NpcType';
import { ArchiveNpcTypeLoader } from '../../../rs/config/npctype/NpcTypeLoader';
import { MapLoader } from '../../../rs/map/MapLoader';
import { openRealCache, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../test/helpers/real-cache';
import { encounterRegistry } from '../../registry';
import { DOOM_FLOOR_TILES, doomArrivalTile, doomSpawnTile, tileKey } from '../arena';
import { DOOM_LOCS, DOOM_MAP_SQUARE, DOOM_SEQS, DOOM_SIZE } from '../constants';
import { DoomEncounter } from '../DoomEncounter';

const CONFIG_INDEX = 2;
const MAP_INDEX = 5;
const LOC_ARCHIVE = 6;
const NPC_ARCHIVE = 9;

/**
 * Delve 8's arena facts, read from the pinned cache (`npm run setup`). Skipped without it, so the
 * cache-free suites rest on the placeholder floor this file checks.
 */
describe.skipIf(skipWithoutRealCache('pinned'))('the delve 8 arena (pinned cache)', () => {
  let floor: Set<string>;
  let placedIds: Set<number>;
  let npcType: (id: number) => NpcType;
  let locType: (id: number) => LocType;
  let realMaps: MapLoader;
  let realLocTypes: ArchiveLocTypeLoader;

  beforeAll(async () => {
    const { cache, info } = await openRealCache([CONFIG_INDEX, MAP_INDEX], 'pinned');
    realMaps = new MapLoader(cache.getIndex(MAP_INDEX));
    const config = cache.getIndex(CONFIG_INDEX);
    realLocTypes = new ArchiveLocTypeLoader(info, config.getArchive(LOC_ARCHIVE));
    locType = (id) => realLocTypes.load(id);
    const npcTypes = new ArchiveNpcTypeLoader(info, config.getArchive(NPC_ARCHIVE));
    npcType = (id) => npcTypes.load(id);
    const collisionInfo = (id: number) => {
      const type = realLocTypes.load(id);
      return { clipType: type.clipType, sizeX: type.sizeX, sizeY: type.sizeY, blocksProjectile: type.blocksProjectile };
    };
    const mapData = await realMaps.loadMapSquare(DOOM_MAP_SQUARE.x, DOOM_MAP_SQUARE.y);
    const locs = await realMaps.loadLocations(DOOM_MAP_SQUARE.x, DOOM_MAP_SQUARE.y);
    if (!mapData || !locs) throw new Error('No map data for 55_100');
    const baked = analyzeWalkability(mapData, locs, collisionInfo, 0);
    const [x, y] = doomArrivalTile();
    floor = findContiguousRegion(baked.walkableTiles, x, y, baked.collisionMap);
    placedIds = new Set(locs.locations.map((loc) => loc.id));
  }, REAL_CACHE_TEST_TIMEOUT_MS);

  it('bakes 55_100 to exactly the floor the encounter plays on', () => {
    expect([...floor].sort()).toEqual(DOOM_FLOOR_TILES.map(([x, y]) => tileKey(x, y)).sort());
    expect(floor.size).toBe(623);
  });

  it(
    "gives the app's own bake the same floor, walkable from the arrival tile, and the encounter keeps it",
    async () => {
      // The production bake, as `useEncounterManager` runs it for the registered descriptor.
      const descriptor = encounterRegistry.getDescriptorForKind('doom')!;
      const manager = new CacheManager();
      Reflect.set(manager, 'mapLoader', realMaps);
      Reflect.set(manager, 'locTypeLoader', realLocTypes);
      const seed = descriptor.collision?.seed ?? descriptor.playerStart;
      const base = await manager.buildArenaConfig({
        mapX: descriptor.mapSquare.x,
        mapY: descriptor.mapSquare.y,
        seedX: seed[0],
        seedY: seed[1],
        mapSquareOffsets: descriptor.mapSquareOffsets,
        level: descriptor.mapLevel,
      });
      expect([...(base.walkableTiles ?? [])].sort()).toEqual(DOOM_FLOOR_TILES.map(([x, y]) => tileKey(x, y)).sort());
      const arena = new DoomEncounter(1).refineArenaConfig(base);
      expect(arena.walkableTiles).toBe(base.walkableTiles);
      expect(arena.collisionMap).toBe(base.collisionMap);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  it('keeps his five-by-five spawn and the arrival tile on the floor', () => {
    const tiles = new Set(DOOM_FLOOR_TILES.map(([x, y]) => tileKey(x, y)));
    const [sx, sy] = doomSpawnTile();
    for (let dx = 0; dx < DOOM_SIZE; dx++) {
      for (let dy = 0; dy < DOOM_SIZE; dy++) expect(tiles.has(`${sx + dx},${sy + dy}`)).toBe(true);
    }
    const [ax, ay] = doomArrivalTile();
    expect(tiles.has(`${ax},${ay}`)).toBe(true);
  });

  it('defines the Doom, the larvae, the volatile earth and the earthen shield at the sizes and clips the encounter uses', () => {
    for (const id of [DOOM_NPC_ID, DOOM_SHIELDED_NPC_ID, DOOM_BURROWED_NPC_ID]) {
      expect(npcType(id).size, `npc ${id}`).toBe(DOOM_SIZE);
    }
    expect(npcType(DOOM_NPC_ID).name).toBe('Doom of Mokhaiotl');
    expect(npcType(DOOM_NPC_ID).idleSeqId).toBe(DOOM_SEQS.idle);
    expect(npcType(DOOM_BURROWED_NPC_ID).idleSeqId).toBe(12421);
    for (const id of [DOOM_RANGE_LARVA_NPC_ID, DOOM_MAGIC_LARVA_NPC_ID, DOOM_MELEE_LARVA_NPC_ID]) {
      expect(npcType(id).size, `npc ${id}`).toBe(1);
    }
    for (const id of [DOOM_GIANT_RANGE_LARVA_NPC_ID, DOOM_GIANT_MAGIC_LARVA_NPC_ID]) {
      expect(npcType(id).size, `npc ${id}`).toBe(2);
    }
    expect(npcType(DOOM_VOLATILE_EARTH_NPC_ID).size).toBe(1);
    expect(npcType(DOOM_EARTHEN_SHIELD_NPC_ID).size).toBe(3);
  });

  it('defines the acid, the rock and the burrow hole the scene draws, none of them placed by the map', () => {
    expect(locType(DOOM_LOCS.acid).name).toBe('Acid blood');
    // The rock blocks walking but not projectiles: a slam's cover is the encounter's own line rule.
    expect(locType(DOOM_LOCS.rock)).toMatchObject({ clipType: 1, blocksProjectile: false });
    expect(locType(DOOM_LOCS.hole)).toMatchObject({ name: 'Burrow hole', sizeX: 5, sizeY: 5 });
    expect(locType(DOOM_LOCS.hole).actions).toEqual(expect.arrayContaining(['Investigate', 'Descend']));
    for (const id of Object.values(DOOM_LOCS)) expect(placedIds.has(id), `loc ${id}`).toBe(false);
  });
});
