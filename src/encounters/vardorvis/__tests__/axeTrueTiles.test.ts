import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { SimulationEngine } from '../../../core/SimulationEngine';
import {
  AXE_DELAY_AFTER_TENDRIL_TICKS,
  AXE_TRAVEL_TICKS,
  type AxeRoute,
  axeHits,
  axeTileAt,
  axeTrueTileAt,
  inFootprint,
  tendrilHits,
} from '../../../npcs/vardorvis/axe';
import { getVardorvisState, VARDORVIS_ID } from '../../../npcs/vardorvis/vardorvis';
import { interpolateNpcPosition } from '../../../render/npc/npcRenderPosition';
import { npcTrueTileBounds, sceneNpcHighlights } from '../../../types/npcHighlight';
import { BOOLEAN_MECHANICS_KEY_SET, type Coordinate, type NpcSnapshot } from '../../../types/simulation';
import { VARDORVIS_AXE_TRUE_TILES_KEY } from '../../../types/vardorvis';
import { VARDORVIS_KIND } from '../../catalog';
import { encounterPresentationModuleForKind } from '../../presentationModules';
import { AXE_ROUTES, BESIDE_BOSS_TILE, isInnerFloorTile } from '../arena';
import { AXE_TRUE_TILE_COLOR, vardorvisNpcHighlights } from '../axeTrueTiles';
import { VARDORVIS_NPC_IDS } from '../constants';
import { VARDORVIS_CONTROLS } from '../controls';
import { VardorvisEncounter } from '../VardorvisEncounter';

let arena = getArenaConfig();
let allowUnbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  arena = getArenaConfig();
  allowUnbounded = getArenaAllowUnboundedFallback();
});
afterEach(() => {
  setArenaConfig(arena, allowUnbounded);
});

const AXE_TYPES: readonly number[] = [VARDORVIS_NPC_IDS.tendril, VARDORVIS_NPC_IDS.travellingAxe];
// The wave's NPCs, the static axe included: it is present for the throw tick but not outlined.
const WAVE_TYPES: readonly number[] = [...AXE_TYPES, VARDORVIS_NPC_IDS.staticAxe];

describe('Axe true tiles: the setup option', () => {
  const toggle = VARDORVIS_CONTROLS.mechanicsToggles.find((t) => t.key === VARDORVIS_AXE_TRUE_TILES_KEY);

  it('is a practice aid checkbox labelled "Axe true tiles", on by default', () => {
    expect(toggle).toBeDefined();
    expect(toggle?.label).toBe('Axe true tiles');
    expect(toggle?.group).toBe('aid');
    expect(toggle?.choices).toBeUndefined();
    expect(VARDORVIS_CONTROLS.defaultMechanicsConfig[VARDORVIS_AXE_TRUE_TILES_KEY]).toBe(true);
  });

  it('persists as a boolean setting', () => {
    expect(BOOLEAN_MECHANICS_KEY_SET.has(VARDORVIS_AXE_TRUE_TILES_KEY)).toBe(true);
  });

  it('stays out of the route query, which carries only the start', () => {
    const query = VARDORVIS_CONTROLS.routeQuery;
    expect(query?.write({ [VARDORVIS_AXE_TRUE_TILES_KEY]: false })).toBe('');
    expect(query?.read(new URLSearchParams('phase=enrage'))).not.toHaveProperty(VARDORVIS_AXE_TRUE_TILES_KEY);
  });
});

describe('Axe true tiles: the declared highlights', () => {
  it('outlines the tendril and the travelling axe, and not the static axe or the head, while on', () => {
    const entries = vardorvisNpcHighlights({ [VARDORVIS_AXE_TRUE_TILES_KEY]: true });
    expect(entries.map((entry) => entry.npcTypeId).sort()).toEqual([...AXE_TYPES].sort());
    expect(entries.every((entry) => entry.mode === 'trueTile' && entry.color === AXE_TRUE_TILE_COLOR)).toBe(true);
    expect(entries.some((entry) => entry.npcTypeId === VARDORVIS_NPC_IDS.head)).toBe(false);
    expect(entries.some((entry) => entry.npcTypeId === VARDORVIS_NPC_IDS.staticAxe)).toBe(false);
  });

  it('declares nothing while off', () => {
    expect(vardorvisNpcHighlights({ [VARDORVIS_AXE_TRUE_TILES_KEY]: false })).toEqual([]);
  });

  it('reads an unset option as on, its default', () => {
    expect(vardorvisNpcHighlights({})).toHaveLength(AXE_TYPES.length);
  });

  it('is the Vardorvis presentation module’s declaration', () => {
    expect(encounterPresentationModuleForKind(VARDORVIS_KIND)?.npcHighlights).toBe(vardorvisNpcHighlights);
  });

  it("leaves the player's own entries alone, on or off", () => {
    const user = [
      { npcName: 'Vardorvis', npcTypeId: 12223, mode: 'trueTile' as const, color: '#6fb0ae' },
      { npcName: 'Axe', npcTypeId: VARDORVIS_NPC_IDS.travellingAxe, mode: 'trueTile' as const, color: '#ff0000' },
    ];
    const on = sceneNpcHighlights(user, true, vardorvisNpcHighlights({ [VARDORVIS_AXE_TRUE_TILES_KEY]: true }));
    expect(on.slice(0, 2)).toEqual(user);
    expect(on.filter((entry) => entry.npcTypeId === VARDORVIS_NPC_IDS.travellingAxe)).toEqual([user[1]]);
    const off = sceneNpcHighlights(user, true, vardorvisNpcHighlights({ [VARDORVIS_AXE_TRUE_TILES_KEY]: false }));
    expect(off).toEqual(user);
  });

  it('is visibly distinct from the boss tag color', () => {
    expect(AXE_TRUE_TILE_COLOR.toLowerCase()).not.toBe('#6fb0ae');
  });
});

/** The tiles a true-tile outline covers for `npc`, as the renderer draws it. */
function outlineTiles(npc: NpcSnapshot): string[] {
  const { minX, minY, maxX, maxY } = npcTrueTileBounds(npc);
  const tiles: string[] = [];
  for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++) tiles.push(`${x},${y}`);
  return tiles.sort();
}

/** Every tile around `centre` that `test` holds for, scanning well past a 3×3. */
function tilesWhere(centre: Coordinate, test: (tile: Coordinate) => boolean): string[] {
  const tiles: string[] = [];
  for (let x = centre[0] - 4; x <= centre[0] + 4; x++) {
    for (let y = centre[1] - 4; y <= centre[1] + 4; y++) if (test([x, y])) tiles.push(`${x},${y}`);
  }
  return tiles.sort();
}

/** The route an axe NPC belongs to, read from the tendril tile its id carries, never from its position. */
function routeOf(npc: NpcSnapshot): AxeRoute {
  const match = /_(\d+)_(\d+)$/.exec(npc.id);
  const route = match && AXE_ROUTES.find(({ tendril }) => tendril[0] === +match[1] && tendril[1] === +match[2]);
  if (!route) throw new Error(`No route for ${npc.id}`);
  return route;
}

describe('Axe true tiles: the outline is the hit check footprint', () => {
  it('matches tendrilHits and the axe footprint on every tick of a full wave, and the axe is gone on its last contact tick', () => {
    const engine = new SimulationEngine({
      encounter: new VardorvisEncounter(71),
      mechanics: { infiniteHealth: true },
      combatSeed: 42,
      startPos: BESIDE_BOSS_TILE,
    });
    engine.setEquipment({ weapon: 22325 }); // Scythe of vitur
    engine.setAttackTarget(VARDORVIS_ID);
    let swing: number | null = null;
    for (let guard = 0; guard < 30 && swing === null; guard++) {
      engine.advanceTick(BESIDE_BOSS_TILE);
      const boss = engine['worldState'].getNpc(VARDORVIS_ID);
      swing = (boss && getVardorvisState(boss)?.firstActionTick) ?? null;
    }
    if (swing === null) throw new Error('Vardorvis never woke');
    engine.setAttackTarget(null);
    const waveTick = swing + 8;
    const axeTick = waveTick + AXE_DELAY_AFTER_TENDRIL_TICKS;
    const declared = vardorvisNpcHighlights({});
    const seen = { tendril: 0, travelling: 0, static: 0 };

    while (engine.currentTick < axeTick + AXE_TRAVEL_TICKS) {
      engine.advanceTick(BESIDE_BOSS_TILE);
      const tick = engine.currentTick;
      if (tick < waveTick) continue;
      // This wave's NPCs, by the spawn tick in their ids: the next wave's tendrils spawn on this wave's last contact tick.
      const axeNpcs = engine.getState().npcs.filter((npc) => {
        const spawn = Number(/_(\d+)_\d+_\d+$/.exec(npc.id)?.[1]);
        return WAVE_TYPES.includes(npc.npcTypeId) && (spawn === waveTick || spawn === axeTick);
      });
      for (const npc of axeNpcs) {
        const outlined = declared.some((entry) => entry.npcTypeId === npc.npcTypeId && entry.mode === 'trueTile');
        if (npc.npcTypeId === VARDORVIS_NPC_IDS.staticAxe) {
          // The throwing tendril's outline is gone from the tick the axe travels, so the two never show together.
          expect(outlined).toBe(false);
          seen.static++;
          continue;
        }
        // The tendril and the travelling axe are drawn as true tiles.
        expect(outlined).toBe(true);
        const route = routeOf(npc);
        if (npc.npcTypeId === VARDORVIS_NPC_IDS.travellingAxe) {
          const sinceAxe = tick - axeTick;
          // The outline drawn at the end of this tick, while the player picks their tile, is the footprint the next tick's check reads for that tile.
          const centre = axeTileAt(route, sinceAxe + 1) as Coordinate;
          expect(axeTrueTileAt(route, sinceAxe)).toEqual(centre);
          expect(outlineTiles(npc)).toEqual(tilesWhere(centre, (tile) => inFootprint(centre, tile)));
          // The live view slides the model from the tile checked this tick onto the outline, ending on it as the tick does.
          const from = axeTileAt(route, sinceAxe) as Coordinate;
          expect(interpolateNpcPosition(npc, 0)).toEqual([from[0] - 1, from[1] - 1]);
          expect(interpolateNpcPosition(npc, 1)).toEqual([...npc.position]);
          // Every tile the axe can hit next tick is inside the outline drawn for it now.
          const hit = tilesWhere(centre, (tile) => axeHits(route, sinceAxe + 1, tile));
          expect(hit.length).toBeGreaterThan(0);
          for (const tile of hit) expect(outlineTiles(npc)).toContain(tile);
          seen.travelling++;
        } else {
          // The outline is the tendril's own footprint, as in game. Its spawn hit reaches the 3×3 around path[0], which holds every floor tile of the outline plus the tiles inward of it that no outline draws (policy, Known limitations).
          const outline = outlineTiles(npc);
          expect(outline).toEqual(tilesWhere(route.tendril, (tile) => inFootprint(route.tendril, tile)));
          const spawnArea = tilesWhere(route.path[0], (tile) => tendrilHits(route, tile));
          expect(
            tilesWhere(route.tendril, (tile) => inFootprint(route.tendril, tile) && isInnerFloorTile(tile)),
          ).toEqual(outline.filter((tile) => spawnArea.includes(tile)));
          expect(spawnArea.filter((tile) => !outline.includes(tile))).toEqual(
            tilesWhere(route.path[0], (tile) => inFootprint(route.path[0], tile) && !inFootprint(route.tendril, tile)),
          );
          seen.tendril++;
        }
      }
    }
    // Two or more axes per wave, each seen on every tick it is drawn: the tendril from its spawn until the throw, the static axe present (not outlined) for one tick, the travelling axe for 5.
    expect(seen.tendril % AXE_DELAY_AFTER_TENDRIL_TICKS).toBe(0);
    const axes = seen.tendril / AXE_DELAY_AFTER_TENDRIL_TICKS;
    expect(axes).toBeGreaterThanOrEqual(2);
    expect(seen.static).toBe(axes);
    expect(seen.travelling).toBe(axes * AXE_TRAVEL_TICKS);

    // On its last contact tick (A2 275) the axe is removed, as recorded: the footprint that hits there was drawn on the tick before, the axe's last.
    expect(engine.currentTick).toBe(axeTick + AXE_TRAVEL_TICKS);
    expect(engine.getState().npcs.some((npc) => npc.npcTypeId === VARDORVIS_NPC_IDS.travellingAxe)).toBe(false);
  });
});
