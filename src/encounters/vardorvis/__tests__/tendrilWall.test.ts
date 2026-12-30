import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { isArenaFootprintWalkable } from '../../../core/npcMovementCollision';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { getVardorvisState, VARDORVIS_ID } from '../../../npcs/vardorvis/vardorvis';
import type { SceneObjectFrameContext } from '../../../render/graphics/sceneObjectTypes';
import { LocModelType } from '../../../rs/config/loctype/LocModelType';
import type { Coordinate, SimulationState } from '../../../types/simulation';
import { BESIDE_BOSS_TILE, buildArena, TENDRIL_RING } from '../arena';
import { toLocal } from '../constants';
import { VARDORVIS_RENDER_CONFIG } from '../renderConfig';
import { VardorvisSceneObjectController } from '../sceneObjects';
import { EXIT_ROCK, TENDRIL_WALL, TENDRIL_WALL_FALL_AFTER_KILL_TICKS, TENDRIL_WALL_LOC_IDS } from '../tendrilWall';
import { VardorvisEncounter } from '../VardorvisEncounter';
import { VARDORVIS_TENDRIL_WALL } from './fixtures/vardorvisCapture';

let arena = getArenaConfig();
let allowUnbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  arena = getArenaConfig();
  allowUnbounded = getArenaAllowUnboundedFallback();
});
afterEach(() => {
  setArenaConfig(arena, allowUnbounded);
});

const key = ([x, y]: readonly number[]) => `${x},${y}`;
const RING = new Set(TENDRIL_WALL.map(({ tile }) => key(tile)));
// The floor the wall encloses, template x 1124-1134, y 3413-3423.
const [INNER_MIN_X, INNER_MIN_Y] = toLocal([1124, 3413]);
const [INNER_MAX_X, INNER_MAX_Y] = toLocal([1134, 3423]);
const inside = ([x, y]: Coordinate) => x >= INNER_MIN_X && x <= INNER_MAX_X && y >= INNER_MIN_Y && y <= INNER_MAX_Y;
// South of the start tile: a ring tile, and a floor tile two tiles beyond it.
const RING_TILE = toLocal([1130, 3412]);
const OUTSIDE_TILE = toLocal([1130, 3410]);

function createRun(seed = 71): SimulationEngine {
  const engine = new SimulationEngine({
    encounter: new VardorvisEncounter(seed),
    mechanics: { infiniteHealth: true },
    combatSeed: 42,
    startPos: BESIDE_BOSS_TILE,
  });
  engine.setEquipment({ weapon: 22325 }); // Scythe of vitur
  return engine;
}

function world(engine: SimulationEngine) {
  return engine['worldState'];
}

function snapshot(engine: SimulationEngine) {
  const encounter = engine.getEncounterSnapshot();
  if (encounter.kind !== 'vardorvis') throw new Error(`Unexpected snapshot ${encounter.kind}`);
  return encounter;
}

function standing(engine: SimulationEngine): string[] {
  return snapshot(engine)
    .visuals.tendrilWall.map(({ tile }) => key(tile))
    .sort();
}

function wallGraphics(engine: SimulationEngine) {
  return engine
    .getLastTickEvents()
    .filter(isEncounterVisualEvent)
    .flatMap((event) => event.graphics)
    .filter(({ target }) => target.kind === 'tile' && RING.has(key(target.position)));
}

/** Attacks until the first damage on him resolves, then stops. Returns that tick, which is the tick the run is on. */
function firstHit(engine: SimulationEngine): number {
  engine.setAttackTarget(VARDORVIS_ID);
  for (let guard = 0; guard < 30; guard++) {
    engine.advanceTick(BESIDE_BOSS_TILE);
    const boss = world(engine).getNpc(VARDORVIS_ID);
    if (boss && getVardorvisState(boss)?.firstActionTick != null) {
      engine.setAttackTarget(null);
      return engine.currentTick;
    }
  }
  throw new Error('Vardorvis was never hit');
}

/** Walks toward `target` for `ticks` ticks and returns every tile the player stood on or planned to cross. */
function walk(engine: SimulationEngine, target: Coordinate, ticks: number): Coordinate[] {
  const tiles: Coordinate[] = [];
  for (let tick = 0; tick < ticks; tick++) {
    engine.advanceTick(target);
    const player = world(engine).getPlayer();
    if (!player) throw new Error('No player');
    tiles.push([...player.position], ...(player.movementPath ?? []).map((tile): Coordinate => [tile[0], tile[1]]));
  }
  return tiles;
}

describe('Vardorvis tendril wall', () => {
  it('places the recorded Tendril on each of the 48 recorded tiles, with its recorded graphics and sweep', () => {
    const recorded = VARDORVIS_TENDRIL_WALL.tiles.map((tile) => ({ ...tile, tile: toLocal(tile.tile) }));
    const byTile = (a: { tile: Coordinate }, b: { tile: Coordinate }) => key(a.tile).localeCompare(key(b.tile));
    expect([...TENDRIL_WALL].sort(byTile)).toEqual([...recorded].sort(byTile));
    expect(TENDRIL_WALL).toHaveLength(48);
    expect(new Set(TENDRIL_WALL.map(({ locId }) => locId))).toEqual(new Set(TENDRIL_WALL_LOC_IDS));
    expect(TENDRIL_WALL_FALL_AFTER_KILL_TICKS).toBe(VARDORVIS_TENDRIL_WALL.fallAfterKillTicks);
    expect(EXIT_ROCK).toEqual({
      tile: toLocal(VARDORVIS_TENDRIL_WALL.exitRock.tile),
      idle: VARDORVIS_TENDRIL_WALL.exitRock.idle,
      fighting: VARDORVIS_TENDRIL_WALL.exitRock.fighting,
      restoredAfterKillTicks: VARDORVIS_TENDRIL_WALL.exitRock.restoredAfterKillTicks,
    });
  });

  it('rings the floor the Large Tendrils rise on, on tiles walkable before the fight', () => {
    const base = buildArena().walkableTiles ?? new Set<string>();
    for (const tile of RING) expect(base.has(tile), tile).toBe(true);
    for (const tile of TENDRIL_RING) expect(inside(tile)).toBe(true);
    expect(inside(BESIDE_BOSS_TILE)).toBe(true);
    // Every tile one step outside the enclosed floor, and no other.
    const perimeter: string[] = [];
    for (let x = INNER_MIN_X - 1; x <= INNER_MAX_X + 1; x++) {
      for (let y = INNER_MIN_Y - 1; y <= INNER_MAX_Y + 1; y++) if (!inside([x, y])) perimeter.push(key([x, y]));
    }
    expect([...RING].sort()).toEqual(perimeter.sort());
  });

  it('lets the player walk onto a ring tile before the first hit', () => {
    const engine = createRun();
    walk(engine, RING_TILE, 8);
    expect(engine.playerPosition).toEqual(RING_TILE);
    expect(standing(engine)).toEqual([]);
    expect(snapshot(engine).state.exitRockLocId).toBe(EXIT_ROCK.idle);
  });

  it('rises on the tick the first damage on him resolves, with the recorded graphics, and stands on the recorded ticks', () => {
    const engine = createRun();
    const hit = firstHit(engine);
    // The hitsplat tick: the invisible blockers are in place and the graphics start, but no Tendril stands yet.
    expect(engine.getLastTickEvents().some((e) => e.type === 'hitsplat_spawned' && e.targetId === VARDORVIS_ID)).toBe(
      true,
    );
    expect(standing(engine)).toEqual([]);
    expect(snapshot(engine).state.exitRockLocId).toBe(EXIT_ROCK.fighting);
    const rise = wallGraphics(engine)
      .map(({ spotAnimId, target, delayCycles, height }) => ({
        spotAnimId,
        tile: target.kind === 'tile' ? key(target.position) : '',
        delayCycles,
        height,
      }))
      .sort((a, b) => a.tile.localeCompare(b.tile));
    const recorded = VARDORVIS_TENDRIL_WALL.tiles
      .map(({ tile, riseSpotAnim, riseDelayCycles }) => ({
        spotAnimId: riseSpotAnim,
        tile: key(toLocal(tile)),
        delayCycles: riseDelayCycles,
        height: 0,
      }))
      .sort((a, b) => a.tile.localeCompare(b.tile));
    expect(rise).toEqual(recorded);

    const standingAfter = (ticks: number) =>
      VARDORVIS_TENDRIL_WALL.tiles
        .filter(({ afterHit }) => afterHit <= ticks)
        .map(({ tile }) => key(toLocal(tile)))
        .sort();
    engine.advanceTick(BESIDE_BOSS_TILE);
    expect(engine.currentTick).toBe(hit + 1);
    expect(standing(engine)).toEqual(standingAfter(1));
    expect(standingAfter(1)).toHaveLength(29);
    engine.advanceTick(BESIDE_BOSS_TILE);
    expect(standing(engine)).toEqual(standingAfter(2));
    expect(standing(engine)).toHaveLength(48);
    const locs = new Map(snapshot(engine).visuals.tendrilWall.map(({ tile, locId }) => [key(tile), locId]));
    for (const { tile, locId } of VARDORVIS_TENDRIL_WALL.tiles) expect(locs.get(key(toLocal(tile)))).toBe(locId);
  });

  it('keeps the player inside once he is hit: no step or route crosses the ring', () => {
    const engine = createRun();
    firstHit(engine);
    expect(isArenaFootprintWalkable(RING_TILE, 1)).toBe(false);
    const tiles = walk(engine, OUTSIDE_TILE, 15);
    for (const tile of tiles) {
      expect(RING.has(key(tile)), key(tile)).toBe(false);
      expect(inside(tile), key(tile)).toBe(true);
    }
    expect(engine.playerPosition).not.toEqual(OUTSIDE_TILE);
  });

  describe('his chase', () => {
    // He stands west of the ring, the player inside it on his row: the straight route east crosses the ring at x 1123.
    const BOSS_OUTSIDE = toLocal([1120, 3418]);
    const PLAYER_INSIDE = toLocal([1126, 3418]);

    function chase(liftWall: boolean): Coordinate[] {
      const engine = createRun();
      firstHit(engine);
      engine.advanceTick(BESIDE_BOSS_TILE);
      engine.advanceTick(BESIDE_BOSS_TILE);
      if (liftWall) setArenaConfig(buildArena(), false);
      const player = world(engine).getPlayer();
      const boss = world(engine).getNpc(VARDORVIS_ID);
      if (!player || !boss) throw new Error('Missing actors');
      player.position = [...PLAYER_INSIDE];
      player.previousPosition = [...PLAYER_INSIDE];
      player.movementPath = [];
      boss.position = [...BOSS_OUTSIDE];
      boss.previousPosition = [...BOSS_OUTSIDE];
      const footprints: Coordinate[] = [];
      for (let tick = 0; tick < 8; tick++) {
        engine.advanceTick(PLAYER_INSIDE);
        const [x, y] = world(engine).getNpc(VARDORVIS_ID)?.position ?? BOSS_OUTSIDE;
        footprints.push([x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]);
      }
      return footprints;
    }

    it('never routes him through the ring', () => {
      expect(chase(false).filter((tile) => RING.has(key(tile)))).toEqual([]);
    });

    it('crosses where the ring stood when it is gone (control)', () => {
      expect(chase(true).some((tile) => RING.has(key(tile)))).toBe(true);
    });
  });

  it('clears when he dies, as in the kill recording: the rock at kill + 4, the Tendrils at kill + 5', () => {
    const engine = createRun();
    firstHit(engine);
    const boss = world(engine).getNpc(VARDORVIS_ID);
    if (!boss?.formulaStats) throw new Error('Vardorvis is missing');
    // Low enough that the next hit that lands kills him, and every hit lands.
    boss.vitals.hp = 1;
    boss.formulaStats.defensive.slash = -1000;
    engine.setAttackTarget(VARDORVIS_ID);
    let kill: number | null = null;
    for (let guard = 0; guard < 30 && kill === null; guard++) {
      engine.advanceTick(BESIDE_BOSS_TILE);
      const npc = world(engine).getNpc(VARDORVIS_ID);
      if (!npc || npc.vitals.hp <= 0) kill = engine.currentTick;
    }
    if (kill === null) throw new Error('Vardorvis never died');
    engine.setAttackTarget(null);
    const at = (tick: number) => {
      while (engine.currentTick < tick) engine.advanceTick(engine.playerPosition);
    };
    at(kill + EXIT_ROCK.restoredAfterKillTicks - 1);
    expect(standing(engine)).toHaveLength(48);
    expect(snapshot(engine).state.exitRockLocId).toBe(EXIT_ROCK.fighting);
    at(kill + EXIT_ROCK.restoredAfterKillTicks);
    expect(standing(engine)).toHaveLength(48);
    expect(snapshot(engine).state.exitRockLocId).toBe(EXIT_ROCK.idle);
    expect(isArenaFootprintWalkable(RING_TILE, 1)).toBe(false);
    at(kill + TENDRIL_WALL_FALL_AFTER_KILL_TICKS);
    expect(standing(engine)).toEqual([]);
    const fall = wallGraphics(engine)
      .map(({ spotAnimId, target, delayCycles }) => ({
        spotAnimId,
        tile: target.kind === 'tile' ? key(target.position) : '',
        delayCycles,
      }))
      .sort((a, b) => a.tile.localeCompare(b.tile));
    expect(fall).toEqual(
      VARDORVIS_TENDRIL_WALL.tiles
        .map(({ tile, fallSpotAnim }) => ({ spotAnimId: fallSpotAnim, tile: key(toLocal(tile)), delayCycles: 0 }))
        .sort((a, b) => a.tile.localeCompare(b.tile)),
    );
    expect(isArenaFootprintWalkable(RING_TILE, 1)).toBe(true);
    // The fight completes as the wall falls: the victory screen ends the run there.
    expect(engine.getState().encounterOutcome.phase).toBe('victory');
  });

  it('is gone after a run restart, with the ring walkable again', () => {
    const engine = createRun();
    firstHit(engine);
    engine.advanceTick(BESIDE_BOSS_TILE);
    engine.advanceTick(BESIDE_BOSS_TILE);
    expect(standing(engine)).toHaveLength(48);
    engine.reset();
    expect(standing(engine)).toEqual([]);
    expect(snapshot(engine).state.exitRockLocId).toBe(EXIT_ROCK.idle);
    expect(isArenaFootprintWalkable(RING_TILE, 1)).toBe(true);
    walk(engine, RING_TILE, 8);
    expect(engine.playerPosition).toEqual(RING_TILE);
  });

  it('preloads the rise and fall graphics', () => {
    const ids = new Set(VARDORVIS_RENDER_CONFIG.spotAnimIds);
    for (const { riseSpotAnim, fallSpotAnim } of VARDORVIS_TENDRIL_WALL.tiles) {
      expect(ids.has(riseSpotAnim)).toBe(true);
      expect(ids.has(fallSpotAnim)).toBe(true);
    }
  });
});

describe('VardorvisSceneObjectController', () => {
  const context = (encounter: unknown) =>
    ({ state: { encounter } as unknown as SimulationState }) as SceneObjectFrameContext<SimulationState>;

  it('draws each standing Tendril as its loc, upright on its tile', () => {
    const controller = new VardorvisSceneObjectController();
    const [first, second] = TENDRIL_WALL;
    const specs = controller.update(
      context({
        kind: 'vardorvis',
        state: {},
        visuals: { tendrilWall: [first, second].map(({ tile, locId }) => ({ tile, locId })) },
      }),
    );
    expect(
      specs.map(({ id, meshId, classification, lifecycle }) => ({ id, meshId, classification, lifecycle })),
    ).toEqual(
      [first, second].map(({ tile: [x, y] }) => ({
        id: `vardorvis-tendril-${x}-${y}`,
        meshId: `vardorvis-tendril-${x}-${y}`,
        classification: 'sceneMesh',
        lifecycle: { kind: 'sync' },
      })),
    );
    expect(specs[0].data).toEqual({
      kind: 'loc',
      locId: first.locId,
      modelType: LocModelType.NORMAL,
      rotation: 0,
      seqId: -1,
      localX: first.tile[0],
      localY: first.tile[1],
    });
  });

  it('draws nothing for another encounter', () => {
    expect(new VardorvisSceneObjectController().update(context({ kind: 'duke', state: {}, visuals: {} }))).toEqual([]);
  });

  it('is the render config scene object controller', () => {
    expect(VARDORVIS_RENDER_CONFIG.createSceneObjectController?.()).toBeInstanceOf(VardorvisSceneObjectController);
  });
});
