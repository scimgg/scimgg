import { beforeAll, describe, expect, it } from 'vitest';
import {
  AMASCUT_PHANTOM_ENRAGED_NPC_ID,
  AMASCUT_PHANTOM_NPC_ID,
  AMASCUT_PHANTOM_SIZE,
  BABA_PHANTOM_NPC_ID,
  PHANTOM_SIZE,
  TUMEKENS_WARDEN_NPC_ID,
  WARDEN_REMAINS_NPC_ID,
  WARDEN_SIZE,
  ZEBAK_PHANTOM_NPC_ID,
} from '../../../npcs/wardens/constants';
import { CollisionFlag } from '../../../rs/collision/CollisionFlag';
import { analyzeWalkability, findContiguousRegion } from '../../../rs/collision/WalkabilityAnalyzer';
import type { LocType } from '../../../rs/config/loctype/LocType';
import { ArchiveLocTypeLoader } from '../../../rs/config/loctype/LocTypeLoader';
import { ArchiveNpcTypeLoader } from '../../../rs/config/npctype/NpcTypeLoader';
import { type LocationData, MapLoader, type MapSquareData } from '../../../rs/map/MapLoader';
import { openRealCache, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../test/helpers/real-cache';
import { WARDENS_MAP_LEVEL, WARDENS_MAP_SQUARE, WARDENS_PLAYER_START } from '../constants';
import {
  type FallenTiles,
  floorTileLocs,
  INTACT_FLOOR,
  WARDENS_FLOOR_ROWS,
  WARDENS_FLOOR_TILES,
  WARDENS_VOID_LOC_IDS,
} from '../floor';

const CONFIG_INDEX = 2;
const MAP_INDEX = 5;
const LOC_ARCHIVE = 6;
const NPC_ARCHIVE = 9;
const TEMPLATE_LEVEL = 2;
/** The template row of each stage's rock face, by the row it stands on; the row above it is the void behind. */
const TEMPLATE_Y: Readonly<Record<number, number>> = { 38: 42, 39: 45, 40: 48, 41: 51, 42: 54, 43: 57, 44: 60, 45: 63 };

describe.skipIf(skipWithoutRealCache('pinned'))("the Wardens' room on the pinned cache", () => {
  let terrain: MapSquareData;
  let locs: LocationData[];
  let locType: (id: number) => LocType;
  let npcSize: (id: number) => number;

  beforeAll(async () => {
    const { cache, info } = await openRealCache([CONFIG_INDEX, MAP_INDEX], 'pinned');
    const maps = new MapLoader(cache.getIndex(MAP_INDEX));
    const square = await maps.loadMapSquare(WARDENS_MAP_SQUARE.x, WARDENS_MAP_SQUARE.y);
    const placed = await maps.loadLocations(WARDENS_MAP_SQUARE.x, WARDENS_MAP_SQUARE.y);
    if (!square || !placed) throw new Error("No map data for the Wardens' map square");
    terrain = square;
    locs = placed.locations;
    const config = cache.getIndex(CONFIG_INDEX);
    const locTypes = new ArchiveLocTypeLoader(info, config.getArchive(LOC_ARCHIVE));
    locType = (id) => locTypes.load(id);
    const npcTypes = new ArchiveNpcTypeLoader(info, config.getArchive(NPC_ARCHIVE));
    npcSize = (id) => npcTypes.load(id).size;
  }, REAL_CACHE_TEST_TIMEOUT_MS);

  const placedAt = (level: number, x: number, y: number) =>
    locs.find((loc) => loc.level === level && loc.type === 22 && loc.localX === x && loc.localY === y);
  /** The floor with every row from `firstFallen` back gone. */
  const collapsedFrom = (firstFallen: number): FallenTiles =>
    WARDENS_FLOOR_ROWS.map(({ y, minX, maxX }) => (y >= firstFallen ? 2 ** (maxX - minX + 1) - 1 : 0));

  it('leaves exactly the nine rows open around the start', () => {
    const { collisionMap } = analyzeWalkability(
      terrain,
      { mapX: WARDENS_MAP_SQUARE.x, mapY: WARDENS_MAP_SQUARE.y, locations: locs },
      (id) => locType(id),
      WARDENS_MAP_LEVEL,
    );
    const open = new Set<string>();
    for (let x = 0; x < 64; x++) {
      for (let y = 0; y < 64; y++) {
        const blocked = collisionMap.hasFlag(x, y, CollisionFlag.FLOOR_BLOCKED | CollisionFlag.OBJECT);
        if (!blocked) open.add(`${x},${y}`);
      }
    }
    const floor = findContiguousRegion(open, ...WARDENS_PLAYER_START, collisionMap);
    expect([...floor].sort()).toEqual(WARDENS_FLOOR_TILES.map(String).sort());
  });

  it("draws the intact floor as the map's own tiles", () => {
    for (const { x, y, locId, rotation } of floorTileLocs(INTACT_FLOOR)) {
      expect(placedAt(WARDENS_MAP_LEVEL, x, y), `${x},${y}`).toMatchObject({ id: locId, rotation });
    }
  });

  it('draws each stage of the collapse as the template the map keeps of it', () => {
    for (const [row, templateY] of Object.entries(TEMPLATE_Y)) {
      const y = Number(row);
      const drawn = floorTileLocs(collapsedFrom(y));
      for (const loc of drawn.filter((candidate) => candidate.y === y || candidate.y === y + 1)) {
        const template = placedAt(TEMPLATE_LEVEL, loc.x, templateY + loc.y - y);
        expect(template, `row ${y}, tile ${loc.x},${loc.y}`).toMatchObject({ id: loc.locId, rotation: loc.rotation });
      }
    }
  });

  it('blocks a tile with every void object', () => {
    for (const id of WARDENS_VOID_LOC_IDS) expect(locType(id), String(id)).toMatchObject({ name: 'Void', clipType: 1 });
  });

  it('has the footprints the actors are placed by', () => {
    expect([TUMEKENS_WARDEN_NPC_ID, WARDEN_REMAINS_NPC_ID].map(npcSize)).toEqual([WARDEN_SIZE, WARDEN_SIZE]);
    expect([ZEBAK_PHANTOM_NPC_ID, BABA_PHANTOM_NPC_ID].map(npcSize)).toEqual([PHANTOM_SIZE, PHANTOM_SIZE]);
    expect([AMASCUT_PHANTOM_NPC_ID, AMASCUT_PHANTOM_ENRAGED_NPC_ID].map(npcSize)).toEqual([
      AMASCUT_PHANTOM_SIZE,
      AMASCUT_PHANTOM_SIZE,
    ]);
  });
});
