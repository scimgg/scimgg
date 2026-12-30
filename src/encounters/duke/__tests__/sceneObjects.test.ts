import { beforeAll, describe, expect, it } from 'vitest';
import { DUKE_ASLEEP_NPC_ID, DUKE_NPC_ID, WARDEN_ID } from '../../../npcs/duke/duke';
import { GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS } from '../../../render/effects/spotAnimRenderPolicy';
import type { SceneObjectLocData } from '../../../render/graphics/SceneObjectRenderer';
import type { SceneObjectSpec } from '../../../render/graphics/sceneObjectTypes';
import { LocModelLoader } from '../../../rs/config/loctype/LocModelLoader';
import { LocModelType } from '../../../rs/config/loctype/LocModelType';
import { MapLoader } from '../../../rs/map/MapLoader';
import { openRealCache, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../test/helpers/real-cache';
import type { SimulationState } from '../../../types/simulation';
import { DUKE_KIND } from '../../catalog';
import {
  DUKE_ASLEEP_EYE_LOC_IDS,
  DUKE_AWAKE_EYE_LOC_IDS,
  DUKE_BILE_POOL_LOC_ID,
  DUKE_DEAD_EYE_LOC_IDS,
  DUKE_DOOR_EYE_SEQS,
  DUKE_MAP_SQUARE,
} from '../constants';
import {
  DUKE_DOOR_EYE_LEVEL,
  DUKE_DOOR_EYE_RAISE,
  DUKE_DOOR_EYE_STATIC_LOCS,
  type DukeDoorEyeLoc,
  dukeDoorEyeLocs,
} from '../doorEyes';
import { DUKE_RENDER_CONFIG } from '../renderConfig';
import { bilePoolRotation, DukeSceneObjectController, dukeDoorEyeAssetSpecs } from '../sceneObjects';
import type { DukeDoorEyes, WardenHazard } from '../snapshot';

// duke-awakened-packet-data-2.txt:432–467: world (3049, 6441/6445/6449) rotation 1 and
// (3028, 6441/6445/6449) rotation 3, less the instance origin (3008, 6400).
const CAPTURED_EYES = [
  { localX: 41, localY: 41, rotation: 1, awake: 47547, dead: 47550 },
  { localX: 41, localY: 45, rotation: 1, awake: 47549, dead: 47552 },
  { localX: 41, localY: 49, rotation: 1, awake: 47548, dead: 47551 },
  { localX: 20, localY: 41, rotation: 3, awake: 47548, dead: 47551 },
  { localX: 20, localY: 45, rotation: 3, awake: 47547, dead: 47550 },
  { localX: 20, localY: 49, rotation: 3, awake: 47549, dead: 47552 },
];

function stateWith(
  npcTypeId: number,
  doorEyes?: DukeDoorEyes,
  hazards: WardenHazard[] = [],
  alive = true,
): SimulationState {
  return {
    npcs: [{ id: WARDEN_ID, npcTypeId, alive }],
    encounter: { kind: DUKE_KIND, visuals: { hazards, orbTile: null, ...(doorEyes ? { doorEyes } : {}) } },
  } as unknown as SimulationState;
}

function update(state: SimulationState, currentTick: number): readonly SceneObjectSpec<SceneObjectLocData>[] {
  return new DukeSceneObjectController().update({
    state,
    currentTick,
    interpolatedTick: currentTick,
    terrainHeights: null,
  });
}

const eyeState = (eyes: DukeDoorEyeLoc[]) =>
  eyes.map(({ localX, localY, rotation, locId, seqId, startTick }) => ({
    localX,
    localY,
    rotation,
    locId,
    seqId,
    startTick,
  }));
/** Each eye's LOC, its animation (-1: the LOC's own idle) and that animation's start tick. */
const eyeAnimations = (eyes: DukeDoorEyeLoc[]) => eyes.map(({ locId, seqId, startTick }) => [locId, seqId, startTick]);

describe('Duke door eyes', () => {
  it('sleeps on the cache LOCs the static scene leaves out', () => {
    const asleep = dukeDoorEyeLocs(false, {}, 40);
    expect(asleep.map(({ localX, localY, locId }) => ({ localX, localY, locId }))).toEqual(DUKE_DOOR_EYE_STATIC_LOCS);
    // The sleeping idle runs from the run's first tick, however the frame was reached.
    expect(asleep.every(({ seqId, startTick }) => seqId === -1 && startTick === 0)).toBe(true);
    expect(DUKE_RENDER_CONFIG.locRender?.excludedLocs).toBe(DUKE_DOOR_EYE_STATIC_LOCS);
    expect(new Set(asleep.map(({ locId }) => locId))).toEqual(new Set(DUKE_ASLEEP_EYE_LOC_IDS));
  });

  it('plays the wake animation on the wake tick and becomes the captured awake LOC a tick later', () => {
    const waking = dukeDoorEyeLocs(true, { wakeTick: 6 }, 6);
    expect(waking.map(({ locId }) => locId)).toEqual(DUKE_DOOR_EYE_STATIC_LOCS.map(({ locId }) => locId));
    expect(waking.every(({ seqId, startTick }) => seqId === DUKE_DOOR_EYE_SEQS.wake && startTick === 6)).toBe(true);
    // The awake idle runs from the tick the awake LOC replaced the waking one.
    for (const tick of [7, 40]) {
      expect(eyeState(dukeDoorEyeLocs(true, { wakeTick: 6 }, tick))).toEqual(
        CAPTURED_EYES.map(({ localX, localY, rotation, awake }) => ({
          localX,
          localY,
          rotation,
          locId: awake,
          seqId: -1,
          startTick: 7,
        })),
      );
    }
    // A seek back before the wake tick shows the sleeping eyes again: Duke is asleep in that frame.
    expect(eyeAnimations(dukeDoorEyeLocs(false, { wakeTick: 6 }, 5))).toEqual(
      DUKE_DOOR_EYE_STATIC_LOCS.map(({ locId }) => [locId, -1, 0]),
    );
  });

  it('opens a later phase with awake eyes and no wake animation', () => {
    for (const tick of [0, 25]) {
      expect(eyeAnimations(dukeDoorEyeLocs(true, {}, tick))).toEqual(CAPTURED_EYES.map(({ awake }) => [awake, -1, 0]));
    }
  });

  // duke-awakened-packet-data-2.txt:19329–19352: 10190 with Duke's death sequence, dead LOCs two ticks later.
  it('plays the death animation with Duke and becomes the captured dead LOC two ticks later', () => {
    for (const tick of [30, 31]) {
      expect(eyeState(dukeDoorEyeLocs(true, { wakeTick: 6, deathTick: 30 }, tick))).toEqual(
        CAPTURED_EYES.map(({ localX, localY, rotation, awake }) => ({
          localX,
          localY,
          rotation,
          locId: awake,
          seqId: DUKE_DOOR_EYE_SEQS.death,
          startTick: 30,
        })),
      );
    }
    for (const tick of [32, 50]) {
      expect(eyeAnimations(dukeDoorEyeLocs(true, { deathTick: 30 }, tick))).toEqual(
        CAPTURED_EYES.map(({ dead }) => [dead, -1, 32]),
      );
    }
    expect(new Set(CAPTURED_EYES.map(({ dead }) => dead))).toEqual(new Set(DUKE_DEAD_EYE_LOC_IDS));
    expect(new Set(CAPTURED_EYES.map(({ awake }) => awake))).toEqual(new Set(DUKE_AWAKE_EYE_LOC_IDS));
  });

  it('draws the eyes on their raised level-1 floor from the snapshot, with a stable id per eye and LOC', () => {
    const asleep = update(stateWith(DUKE_ASLEEP_NPC_ID), 3);
    expect(asleep).toHaveLength(6);
    for (const spec of asleep) {
      expect(spec).toMatchObject({
        classification: 'sceneMesh',
        lifecycle: { kind: 'sync' },
        style: { zOffset: DUKE_DOOR_EYE_RAISE / 128 },
        data: { level: DUKE_DOOR_EYE_LEVEL, seqId: -1, modelType: LocModelType.NORMAL },
      });
      expect(spec.meshId).toBe(spec.id);
      expect(spec.data?.animationStartTick).toBe(0);
    }
    const waking = update(stateWith(DUKE_NPC_ID, { wakeTick: 6 }), 6);
    expect(waking.map(({ id }) => id)).toEqual(asleep.map(({ id }) => id));
    expect(waking.map(({ data }) => [data?.seqId, data?.animationStartTick])).toEqual(
      asleep.map(() => [DUKE_DOOR_EYE_SEQS.wake, 6]),
    );
    const awake = update(stateWith(DUKE_NPC_ID, { wakeTick: 6 }), 7);
    expect(awake.map(({ id }) => id)).not.toContainEqual(asleep[0]!.id);
    const dead = update(stateWith(DUKE_NPC_ID, { wakeTick: 6, deathTick: 30 }, [], false), 32);
    expect(dead.map(({ data }) => data?.locId)).toEqual(CAPTURED_EYES.map(({ dead }) => dead));
  });

  it('lists every eye geometry a fight draws for the scene to bake while it loads', () => {
    // What a geometry is keyed by: the LOC, its turn and the sequence it runs.
    const geometry = ({ data }: SceneObjectSpec<SceneObjectLocData>) =>
      `${data?.locId}:${data?.rotation}:${data?.seqId}`;
    const drawn = new Set<string>();
    const fight = [
      ...[0, 5].map((tick) => update(stateWith(DUKE_ASLEEP_NPC_ID), tick)),
      ...[6, 7, 20].map((tick) => update(stateWith(DUKE_NPC_ID, { wakeTick: 6 }), tick)),
      ...[30, 31, 32, 40].map((tick) =>
        update(stateWith(DUKE_NPC_ID, { wakeTick: 6, deathTick: 30 }, [], false), tick),
      ),
      update(stateWith(DUKE_NPC_ID), 0),
    ];
    for (const specs of fight) for (const spec of specs) drawn.add(geometry(spec));
    const assets = dukeDoorEyeAssetSpecs();
    // Sleeping, waking, awake, dying and dead, for each of six eyes.
    expect(assets).toHaveLength(30);
    expect(new Set(assets.map(geometry))).toEqual(drawn);
  });
});

describe('Duke acid pools', () => {
  const pool = (tile: [number, number], placedTick: number): WardenHazard => ({
    kind: 'bile',
    tiles: [tile],
    impactTick: placedTick + 1,
    expiresTick: placedTick + 9,
  });

  it('turns each pool by its tile and placement tick, the same on every draw', () => {
    const hazards = [pool([31, 50], 63), pool([30, 49], 64)];
    const pools = update(stateWith(DUKE_NPC_ID, undefined, hazards), 66).filter(({ id }) =>
      id.startsWith('duke-bile-'),
    );
    expect(pools.map(({ id, classification, data }) => [id, classification, data?.locId, data?.rotation])).toEqual([
      ['duke-bile-pool-31-50', 'groundDecal', DUKE_BILE_POOL_LOC_ID, bilePoolRotation([31, 50], 63)],
      ['duke-bile-pool-30-49', 'groundDecal', DUKE_BILE_POOL_LOC_ID, bilePoolRotation([30, 49], 64)],
    ]);
    // The same tie-break as Olm's pools of this LOC (floorDepthBias.cache.test.ts).
    for (const { style } of pools) expect(style).toEqual({ depthBias: GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS });
    expect(
      update(stateWith(DUKE_NPC_ID, undefined, hazards), 70).filter(({ id }) => id.startsWith('duke-bile-')),
    ).toEqual(pools);
  });

  // The server dumps place 44, 44, 42 and 41 of 171 pools at rotations 0–3.
  it('spreads pools evenly over the four rotations', () => {
    const counts = [0, 0, 0, 0];
    for (let x = 26; x <= 36; x++)
      for (let y = 39; y <= 51; y++) for (let tick = 0; tick < 60; tick++) counts[bilePoolRotation([x, y], tick)]!++;
    const total = counts.reduce((sum, count) => sum + count, 0);
    for (const count of counts) expect(Math.abs(count / total - 0.25)).toBeLessThan(0.01);
    // Neighbouring tiles of one trail and one tile's successive pools both vary.
    expect(new Set([30, 31, 32, 33].map((x) => bilePoolRotation([x, 50], 63))).size).toBeGreaterThan(1);
    expect(new Set([63, 72, 81, 90].map((tick) => bilePoolRotation([31, 50], tick))).size).toBeGreaterThan(1);
  });
});

describe.skipIf(skipWithoutRealCache('pinned'))('Duke door eyes on the pinned cache', () => {
  let loader: LocModelLoader;
  let maps: MapLoader;
  beforeAll(async () => {
    const { cache, info } = await openRealCache([0, 1, 2, 5, 7], 'pinned');
    const config = cache.getIndex(2);
    loader = new LocModelLoader(
      info,
      config.getArchive(6),
      cache.getIndex(7),
      config.getArchive(12),
      cache.getIndex(0),
      cache.getIndex(1),
    );
    maps = new MapLoader(cache.getIndex(5));
  }, REAL_CACHE_TEST_TIMEOUT_MS);

  it('replaces exactly the map’s six level-1 eyes, raised to their floor', async () => {
    const placed = await maps.loadLocations(DUKE_MAP_SQUARE.x, DUKE_MAP_SQUARE.y);
    const square = await maps.loadMapSquare(DUKE_MAP_SQUARE.x, DUKE_MAP_SQUARE.y);
    if (!placed || !square) throw new Error('Expected Duke’s map square in the pinned cache');
    const cacheEyes = placed.locations
      .filter(({ id }) => (DUKE_ASLEEP_EYE_LOC_IDS as readonly number[]).includes(id))
      .map(({ id, localX, localY, level, type, rotation }) => ({ id, localX, localY, level, type, rotation }));
    const drawn = dukeDoorEyeLocs(false, {}, 0);
    expect(cacheEyes).toHaveLength(6);
    expect(cacheEyes).toEqual(
      expect.arrayContaining(
        drawn.map(({ locId, localX, localY, rotation }) => ({
          id: locId,
          localX,
          localY,
          level: DUKE_DOOR_EYE_LEVEL,
          type: LocModelType.NORMAL,
          rotation,
        })),
      ),
    );
    // Each eye's 2x3 footprint (3x2 turned a quarter) stands DUKE_DOOR_EYE_RAISE above level 0, on a
    // bridged level-1 tile that the client draws on the arena's plane.
    for (const { localX, localY } of drawn) {
      for (let x = localX; x <= localX + 2; x++)
        for (let y = localY; y <= localY + 3; y++)
          expect(square.tileHeights[0]![x]![y]! - square.tileHeights[1]![x]![y]!).toBe(DUKE_DOOR_EYE_RAISE);
      expect(square.tileRenderFlags[1]![localX]![localY]! & 0x2).toBe(0x2);
    }
  });

  it('bakes the wake and death animations on the LOCs that play them', () => {
    for (const [locId, seqId] of [
      [DUKE_ASLEEP_EYE_LOC_IDS[0], DUKE_DOOR_EYE_SEQS.wake],
      [DUKE_AWAKE_EYE_LOC_IDS[0], DUKE_DOOR_EYE_SEQS.death],
    ] as const) {
      const frames = loader.loadAnimatedLocMeshFrames(locId, LocModelType.NORMAL, 1, seqId);
      expect(frames?.frames.length).toBeGreaterThan(1);
      expect(loader.loadLocType(locId)?.contouredGround).toBe(-1);
    }
    for (const locId of DUKE_DEAD_EYE_LOC_IDS) expect(loader.loadLocType(locId)?.contouredGround).toBe(-1);
  });
});
