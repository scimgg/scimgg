import { CacheManager } from '../../../../cache/CacheManager';
import { OpenRS2Client } from '../../../../cache/OpenRS2Client';
import type { ArenaConfig } from '../../../../core/arena/ArenaConfig';
import { ArchiveLocTypeLoader } from '../../../../rs/config/loctype/LocTypeLoader';
import { MapLoader } from '../../../../rs/map/MapLoader';
import { openRealCache } from '../../../../test/helpers/real-cache';
import { ZULRAH_MAP_SQUARE, ZULRAH_MAP_SQUARE_OFFSETS } from '../../constants';
import { ZULRAH_PLAYER_START } from '../../ZulrahEncounter';

const CONFIG_INDEX = 2;
const LOC_ARCHIVE = 6;
const MAP_INDEX = 5;

/** The production bake (`useEncounterManager` -> `CacheManager.buildArenaConfig`), from the pinned cache. */
export async function bakeZulrahArena(): Promise<ArenaConfig> {
  const { cache, info } = await openRealCache([CONFIG_INDEX, MAP_INDEX], 'pinned');
  const manager = new CacheManager(undefined, new OpenRS2Client());
  Reflect.set(manager, 'mapLoader', new MapLoader(cache.getIndex(MAP_INDEX)));
  Reflect.set(
    manager,
    'locTypeLoader',
    new ArchiveLocTypeLoader(info, cache.getIndex(CONFIG_INDEX).getArchive(LOC_ARCHIVE)),
  );
  return manager.buildArenaConfig({
    mapX: ZULRAH_MAP_SQUARE.x,
    mapY: ZULRAH_MAP_SQUARE.y,
    seedX: ZULRAH_PLAYER_START[0],
    seedY: ZULRAH_PLAYER_START[1],
    mapSquareOffsets: ZULRAH_MAP_SQUARE_OFFSETS,
  });
}
