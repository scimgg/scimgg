import { beforeAll, describe, expect, it } from 'vitest';
import type { LocType } from '../../../rs/config/loctype/LocType';
import { ArchiveLocTypeLoader } from '../../../rs/config/loctype/LocTypeLoader';
import { ArchiveSpotAnimTypeLoader } from '../../../rs/config/spotanimtype/SpotAnimTypeLoader';
import { MapLoader, type MapSquareLocations } from '../../../rs/map/MapLoader';
import { openRealCache, skipWithoutRealCache } from '../../../test/helpers/real-cache';
import { PROJECTILE_REPLACEMENT_SPOT_ANIM_IDS } from '../../../types/projectileStyles';
import { VARDORVIS_GROUND_CLUTTER_LOC_IDS, VARDORVIS_PILLAR_LOC_IDS } from '../../../types/vardorvisAdditions';
import { PILLARS } from '../arena';
import { VARDORVIS_MAP_SQUARE } from '../constants';
import { VARDORVIS_RENDER_CONFIG } from '../renderConfig';

const CONFIG_INDEX = 2;
const MAP_INDEX = 5;
const LOC_ARCHIVE = 6;
const SPOTANIM_ARCHIVE = 13;
const GROUND_DECORATION = 22;

describe.skipIf(skipWithoutRealCache('pinned'))("Vardorvis Additions on the pinned cache's arena", () => {
  let placed: MapSquareLocations;
  let locType: (id: number) => LocType;
  let spotAnimModel: (id: number) => number;
  beforeAll(async () => {
    const { cache, info } = await openRealCache([CONFIG_INDEX, MAP_INDEX], 'pinned');
    const locs = await new MapLoader(cache.getIndex(MAP_INDEX)).loadLocations(
      VARDORVIS_MAP_SQUARE.x,
      VARDORVIS_MAP_SQUARE.y,
    );
    if (!locs) throw new Error("No LOCs in Vardorvis' map square");
    placed = locs;
    const config = cache.getIndex(CONFIG_INDEX);
    const locTypes = new ArchiveLocTypeLoader(info, config.getArchive(LOC_ARCHIVE));
    locType = (id) => locTypes.load(id);
    const spotAnims = new ArchiveSpotAnimTypeLoader(info, config.getArchive(SPOTANIM_ARCHIVE));
    spotAnimModel = (id) => spotAnims.load(id).modelId;
  }, 120_000);

  it('hides exactly the pillar standing on each pillar tile', () => {
    const pillars = placed.locations.filter((loc) => loc.level === 0 && VARDORVIS_PILLAR_LOC_IDS.has(loc.id));
    expect(pillars.map((loc) => [loc.localX, loc.localY]).sort()).toEqual([...PILLARS].map((tile) => [...tile]).sort());
    expect(new Set(pillars.map((loc) => loc.id))).toEqual(VARDORVIS_PILLAR_LOC_IDS);
  });

  it('hides every unnamed, actionless ground decoration the arena draws, and nothing else there', () => {
    // The scenery drawn: level 0 of the arena bounds and their margin (`locRender`).
    const { locRender } = VARDORVIS_RENDER_CONFIG;
    if (!locRender || !('bounds' in locRender) || !locRender.bounds) throw new Error('No Vardorvis LOC bounds');
    const { bounds, marginTiles = 0 } = locRender;
    const drawn = placed.locations.filter(
      (loc) =>
        loc.level === 0 &&
        loc.localX >= bounds.minX - marginTiles &&
        loc.localX <= bounds.maxX + marginTiles &&
        loc.localY >= bounds.minY - marginTiles &&
        loc.localY <= bounds.maxY + marginTiles,
    );
    const placedAs = new Map<number, Set<number>>();
    for (const loc of drawn) {
      if (!placedAs.has(loc.id)) placedAs.set(loc.id, new Set());
      placedAs.get(loc.id)?.add(loc.type);
    }
    const decorative = [...placedAs]
      .filter(([id, types]) => {
        const type = locType(id);
        return types.has(GROUND_DECORATION) && type.name === 'null' && type.actions.every((action) => !action);
      })
      .map(([id]) => id);
    expect(new Set(decorative)).toEqual(VARDORVIS_GROUND_CLUTTER_LOC_IDS);
    // Placed only as ground decorations, so no wall or scenery shares an id with them.
    for (const id of VARDORVIS_GROUND_CLUTTER_LOC_IDS) expect(placedAs.get(id)).toEqual(new Set([GROUND_DECORATION]));
  });

  it('loads every replacement head projectile, each with a model', () => {
    for (const id of PROJECTILE_REPLACEMENT_SPOT_ANIM_IDS) {
      expect(VARDORVIS_RENDER_CONFIG.spotAnimIds).toContain(id);
      expect(spotAnimModel(id)).toBeGreaterThan(0);
    }
  });
});
