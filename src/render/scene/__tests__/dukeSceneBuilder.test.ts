import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AudioEngine } from '../../../audio/AudioEngine';
import { osrsSoundVolume } from '../../../audio/attenuation';
import { FrameSoundTracker } from '../../../audio/FrameSoundTracker';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import type { ReplayDisplayFrame } from '../../../core/ReplayRecorder';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { ARDER_MUSCA_POISON_ITEM_ID } from '../../../data/itemIds';
import { DUKE_BILE_CAPTURE } from '../../../encounters/duke/__tests__/fixtures/dukeBileCapture';
import {
  DUKE_ENRAGED_MAGIC_CAPTURE,
  DUKE_MAGIC_AIM_CAPTURE,
  DUKE_SLAM_CAPTURE,
  REGULAR_DUKE_BOLT_DEFEAT_CAPTURE,
} from '../../../encounters/duke/__tests__/fixtures/dukeCombatCapture';
import { BOUNDS, ORB_LANE, SLAM_TILES, START_TILE, WARDEN_TILE } from '../../../encounters/duke/arena';
import { DUKE_ORB_NPC_ID, DUKE_SEQS, DUKE_SPOT_ANIMS } from '../../../encounters/duke/constants';
import { BILE_HP, ENRAGE_HP, VENTS_HP } from '../../../encounters/duke/controls';
import { DukeEncounter } from '../../../encounters/duke/DukeEncounter';
import { DUKE_RENDER_CONFIG } from '../../../encounters/duke/renderConfig';
import { dukeDoorEyeAssetSpecs } from '../../../encounters/duke/sceneObjects';
import type { DukePose } from '../../../encounters/duke/snapshot';
import { DUKE_ASLEEP_NPC_ID, DUKE_NPC_ID, WARDEN_ID, WARDEN_SIZE } from '../../../npcs/duke/duke';
import { LocModelLoader } from '../../../rs/config/loctype/LocModelLoader';
import { ArchiveNpcTypeLoader } from '../../../rs/config/npctype/NpcTypeLoader';
import { ArchiveSeqTypeLoader } from '../../../rs/config/seqtype/SeqTypeLoader';
import { ArchiveSpotAnimTypeLoader } from '../../../rs/config/spotanimtype/SpotAnimTypeLoader';
import { IndexModelLoader } from '../../../rs/model/ModelLoader';
import { NpcModelLoader } from '../../../rs/model/NpcModelLoader';
import { SpotAnimModelLoader } from '../../../rs/model/SpotAnimModelLoader';
import { startAwakeDukeOpening } from '../../../test/helpers/dukeOpening';
import { openRealCache, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../test/helpers/real-cache';
import { DUKE_ALWAYS_BILE_KEY, DUKE_START_PHASE_KEY } from '../../../types/duke';
import { DEFAULT_ENTITY_HIDER_OPTIONS } from '../../../types/entityHider';
import { createEmptyInventory } from '../../../types/inventory';
import type { Coordinate, SimulationState } from '../../../types/simulation';
import { DEFAULT_TILE_INDICATOR_CONFIG } from '../../../types/tileIndicators';
import { AnimationSystem } from '../../backends/picogl/AnimationSystem';
import type { NpcMesh3DCommand } from '../../core/commands';
import { typeEntry } from '../../npc/__tests__/npcFacingTestHarness';
import { PRIMARY_NPC_ACTOR_ID } from '../../npc/NpcInstanceManager';
import { Projection3D } from '../../projections/Projection3D';
import { DukeEffects, dukeBileEndCycle } from '../dukeEffects';
import { DukeSceneCompositor } from '../dukeSceneBuilder';
import type { RenderContext, SceneOptions } from '../types';

const options: SceneOptions = {
  showCoordinates: false,
  showNpcClickbox: false,
  showTileMarkers: false,
  showTileMarkerLabels: false,
  showLineMarkers: false,
  showLineMarkerLabels: false,
  smoothTerrain: false,
  brightness: 1,
  contrast: 1,
  saturation: 1,
  encounterDebugFlags: {},
};
// Off the melee lane Duke picks melee or magic from a seeded stream; this seed opens with two bolts.
const BOLT_SEED = 38;
const arena = getArenaConfig();
const unbounded = getArenaAllowUnboundedFallback();
afterEach(() => {
  setArenaConfig(arena, unbounded);
  vi.restoreAllMocks();
});

it.each<Coordinate>([
  [27, 51],
  [31, 51],
  [35, 51],
])('draws the captured frontal row through shared cues when the player is at (%i, %i)', (x, y) => {
  const engine = new SimulationEngine({ encounter: new DukeEncounter() });
  startAwakeDukeOpening(engine, [31, 51]);
  while (engine.currentTick < 6) engine.advanceTick([x, y]);
  const scene = new DukeSceneCompositor();
  try {
    const renderer = scene['spotAnimRenderer'];
    vi.spyOn(renderer, 'isLoaded').mockReturnValue(true);
    vi.spyOn(renderer, 'getFrameLengths').mockReturnValue([90]);
    const upsert = vi.spyOn(renderer, 'upsert');
    const viewport = { width: 800, height: 600, dpr: 1 };
    scene.build(
      {
        simulationState: engine.getState(),
        events: engine.getLastTickEvents(),
        options: { ...options, renderMode: '3d' },
        interaction: { hoveredTile: null, targetTile: null },
        interpolatedTick: 6,
        speedMultiplier: 1,
      },
      new Projection3D(viewport),
      viewport,
    );

    const [frontal, ...ground] = upsert.mock.calls.map(([request]) => request);
    expect(ground.map(({ spotAnimId }) => spotAnimId)).toEqual(DUKE_SLAM_CAPTURE.frontRowGraphics);
    for (const [index, { transform, lifecycle }] of ground.entries()) {
      if (transform.kind !== 'dynamic') throw new Error('Expected a tile transform for each ground graphic');
      expect(transform.resolve(6, 6, null)?.position.slice(0, 2)).toEqual(SLAM_TILES[index].map((axis) => axis + 0.5));
      expect(lifecycle).toMatchObject({ kind: 'oneShot', startTick: 6 });
    }
    const { spotAnimId, lifecycle, transform } = frontal;
    expect(spotAnimId).toBe(DUKE_SPOT_ANIMS.npcIcicles);
    expect(lifecycle).toMatchObject({ kind: 'oneShot', startTick: 6 });
    if (transform.kind !== 'dynamic') throw new Error('Expected a dynamic transform for the icicles');
    expect(transform.resolve(6, 6, null)?.position.slice(0, 2)).toEqual([
      WARDEN_TILE[0] + WARDEN_SIZE / 2,
      WARDEN_TILE[1] + WARDEN_SIZE / 2,
    ]);
  } finally {
    scene.dispose();
  }
});

it.each([true, false])('respects true-tile visibility %s while hiding melee tile fills', (enabled) => {
  const engine = new SimulationEngine({ encounter: new DukeEncounter() });
  const playerTile: Coordinate = [31, 51];
  startAwakeDukeOpening(engine, playerTile);
  while (engine.currentTick < 6) engine.advanceTick(playerTile);

  const state = engine.getState();
  expect(state.encounter).toMatchObject({
    visuals: {
      hazards: expect.arrayContaining([
        expect.objectContaining({ kind: 'spikes' }),
        expect.objectContaining({ kind: 'slam' }),
      ]),
    },
  });

  const scene = new DukeSceneCompositor();
  try {
    scene['terrainHeights'] = Array.from({ length: 65 }, () => new Int32Array(65));
    const viewport = { width: 800, height: 600, dpr: 1 };
    const projection = new Projection3D(viewport, {
      yaw: 0,
      pitch: -57,
      fovScale: 235,
      targetX: 31.5,
      targetY: 51.5,
    });
    const queue = scene.build(
      {
        simulationState: state,
        events: [],
        options: {
          ...options,
          renderMode: '3d',
          tileIndicatorConfig: {
            ...DEFAULT_TILE_INDICATOR_CONFIG,
            trueTile: { ...DEFAULT_TILE_INDICATOR_CONFIG.trueTile, enabled },
          },
        },
        interaction: { hoveredTile: [30, 50], targetTile: null },
        interpolatedTick: engine.currentTick,
        speedMultiplier: 1,
      },
      projection,
      viewport,
    );
    const meshIds = queue.commands.flatMap((command) => (command.kind === 'mesh3d' ? [command.meshId] : []));
    expect(meshIds).toContainEqual(expect.stringMatching(/^corner-outline-30-50-/));
    expect(meshIds.some((id) => id.startsWith('outline-31-51-31-51-'))).toBe(enabled);
    expect(meshIds).not.toContainEqual(expect.stringMatching(/^duke-(spikes|slam)-/));
  } finally {
    scene.dispose();
  }
});

it('restarts one cloud when a flare lands on the same grate and fades each grate separately', () => {
  const engine = new SimulationEngine({
    encounter: new DukeEncounter(),
    mechanics: { infiniteHealth: true },
  });
  engine.setBossHp(VENTS_HP);
  const playerTile: Coordinate = [31, 51];
  startAwakeDukeOpening(engine, playerTile);

  const scene = new DukeSceneCompositor();
  try {
    scene['terrainHeights'] = Array.from({ length: 65 }, () => new Int32Array(65));
    const renderer = scene['spotAnimRenderer'];
    vi.spyOn(renderer, 'isLoaded').mockReturnValue(true);
    vi.spyOn(renderer, 'getFrameLengths').mockImplementation((id) =>
      id === DUKE_SPOT_ANIMS.ventDespawn ? [30] : [60],
    );
    const upsert = vi.spyOn(renderer, 'upsert');
    const viewport = { width: 800, height: 600, dpr: 1 };
    const projection = new Projection3D(viewport);
    const firstFlareTick = 52;
    for (const [offset, graphic, grateX = 31] of [
      [0, null],
      [1, DUKE_SPOT_ANIMS.spitProjectile],
      [3, DUKE_SPOT_ANIMS.ventSpawn],
      [4, DUKE_SPOT_ANIMS.ventIdle],
      [6, DUKE_SPOT_ANIMS.ventSpawn, 28],
      [7, DUKE_SPOT_ANIMS.ventIdle, 28],
      [8, DUKE_SPOT_ANIMS.ventSpawn, 28],
      [9, DUKE_SPOT_ANIMS.ventIdle, 28],
      [17, DUKE_SPOT_ANIMS.ventIdle],
      [18, DUKE_SPOT_ANIMS.ventDespawn],
      [19, null],
      [22, DUKE_SPOT_ANIMS.ventIdle, 28],
      [23, DUKE_SPOT_ANIMS.ventDespawn, 28],
      [24, null, 28],
    ] as const) {
      const tick = firstFlareTick + offset;
      while (engine.currentTick < tick) engine.advanceTick(playerTile);
      upsert.mockClear();
      const queue = scene.build(
        {
          simulationState: engine.getState(),
          events: [],
          options: { ...options, renderMode: '3d' },
          interaction: { hoveredTile: null, targetTile: null },
          interpolatedTick: tick,
          speedMultiplier: 1,
        },
        projection,
        viewport,
      );
      const ventUpdates = upsert.mock.calls
        .map(([request]) => request)
        .filter(({ instanceId }) =>
          instanceId?.startsWith(offset <= 1 ? 'duke-vent-' : `duke-vent-cloud-${grateX}-50-`),
        );
      expect(ventUpdates.map(({ spotAnimId }) => spotAnimId)).toEqual(graphic === null ? [] : [graphic]);
      if (offset === 1) {
        const { transform } = ventUpdates[0];
        if (transform.kind !== 'dynamic') throw new Error('Expected a dynamic flare');
        const landingTick = firstFlareTick + 3;
        expect(transform.resolve(landingTick, landingTick, null)?.position).toEqual([31.5, 50.5, 0]);
        expect(upsert.mock.calls.some(([request]) => request.spotAnimId === DUKE_SPOT_ANIMS.magicProjectile)).toBe(
          false,
        );
      }
      if (offset === 22) {
        expect(ventUpdates[0]).toMatchObject({
          lifecycle: { kind: 'duration', endTick: firstFlareTick + 23 },
          frameProgress: 0.5,
        });
      }
      expect(
        queue.commands.some((command) => command.kind === 'mesh3d' && command.meshId.startsWith('duke-vent-')),
      ).toBe(false);
    }
  } finally {
    scene.dispose();
  }
});

it('aims the blue bolt and its impact at the rendered player during movement', () => {
  const { launch, impact } = DUKE_MAGIC_AIM_CAPTURE;
  const { launchCycle, arrivalCycle } = DUKE_ENRAGED_MAGIC_CAPTURE;
  const engine = new SimulationEngine({
    encounter: new DukeEncounter(BOLT_SEED),
    combatRandom: () => 0,
  });
  engine.setBossHp(ENRAGE_HP);
  startAwakeDukeOpening(engine, [31, 51]);
  while (engine.currentTick < 6) engine.advanceTick(launch.trueTile);

  const scene = new DukeSceneCompositor();
  try {
    const renderer = scene['spotAnimRenderer'];
    vi.spyOn(renderer, 'isLoaded').mockReturnValue(true);
    vi.spyOn(renderer, 'getFrameLengths').mockReturnValue([90]);
    const upsert = vi.spyOn(renderer, 'upsert');
    const viewport = { width: 800, height: 600, dpr: 1 };
    const projection = new Projection3D(viewport);
    const draw = (time: number, position: Coordinate) => {
      upsert.mockClear();
      scene.build(
        {
          simulationState: engine.getState(),
          events: engine.getLastTickEvents(),
          options: { ...options, renderMode: '3d' },
          interaction: { hoveredTile: null, targetTile: null },
          interpolatedTick: time,
          speedMultiplier: 1,
          playerVisual: {
            position,
            isVisuallyMoving: true,
            simIsMoving: true,
            isRunning: true,
            locomotionState: null,
            facingAngle: 512,
            targetAngle: 512,
            isTurning: false,
          },
        },
        projection,
        viewport,
      );
    };
    const effect = (spotAnimId: number) =>
      upsert.mock.calls.find(([request]) => request.spotAnimId === spotAnimId)?.[0];

    draw(6, launch.visibleTile);
    engine.advanceTick(launch.trueTile);
    draw(7.6, launch.visibleTile);
    expect(effect(DUKE_SPOT_ANIMS.magicProjectile)).toBeUndefined();
    engine.advanceTick(launch.trueTile);
    expect(engine.getState().playerPosition).toEqual(launch.trueTile);
    draw(8, launch.visibleTile);
    const projectile = effect(DUKE_SPOT_ANIMS.magicProjectile);
    expect(projectile?.lifecycle).toEqual({
      kind: 'duration',
      startTick: 6 + launchCycle / 30,
      endTick: 6 + arrivalCycle / 30,
    });
    if (projectile?.transform.kind !== 'static') throw new Error('Expected a sampled projectile');
    const movingPlayer: Coordinate = [29.75, 50.25];
    draw(8, movingPlayer);
    expect(effect(DUKE_SPOT_ANIMS.magicProjectile)?.transform).toEqual(projectile.transform);

    draw(9.999, movingPlayer);
    const movingProjectile = effect(DUKE_SPOT_ANIMS.magicProjectile);
    if (movingProjectile?.transform.kind !== 'static') throw new Error('Expected a sampled projectile');
    const [x, y, z] = movingProjectile.transform.value.position;
    expect(x).toBeCloseTo(30.25);
    expect(y).toBeCloseTo(50.75);
    expect(z).toBeCloseTo(100 / 128);

    while (engine.currentTick < 10) engine.advanceTick(impact.trueTile);
    const hitState = engine.getState();
    expect(hitState.playerPosition).toEqual(impact.trueTile);
    draw(10, impact.visibleTile);
    expect(effect(DUKE_SPOT_ANIMS.magicProjectile)).toBeUndefined();
    const graphic = effect(DUKE_SPOT_ANIMS.magicImpact);
    if (graphic?.transform.kind !== 'dynamic') throw new Error('Expected a dynamic impact graphic');
    expect(graphic.transform.resolve(10, 10, null)?.position.slice(0, 2)).toEqual([29.5, 51.5]);

    draw(10.25, [28.25, 51]);
    const movingGraphic = effect(DUKE_SPOT_ANIMS.magicImpact);
    if (movingGraphic?.transform.kind !== 'dynamic') throw new Error('Expected a dynamic impact graphic');
    expect(movingGraphic.transform.resolve(10, 10.25, null)?.position.slice(0, 2)).toEqual([28.75, 51.5]);
  } finally {
    scene.dispose();
  }
});

function startBolt() {
  const engine = new SimulationEngine({ encounter: new DukeEncounter(BOLT_SEED), combatRandom: () => 0 });
  startAwakeDukeOpening(engine, [31, 51]);
  while (engine.currentTick < 6) engine.advanceTick(START_TILE);
  return engine;
}

function drawBoltScene(scene: DukeSceneCompositor) {
  const renderer = scene['spotAnimRenderer'];
  vi.spyOn(renderer, 'isLoaded').mockReturnValue(true);
  vi.spyOn(renderer, 'getFrameLengths').mockReturnValue([90]);
  const upsert = vi.spyOn(renderer, 'upsert');
  const viewport = { width: 800, height: 600, dpr: 1 };
  const projection = new Projection3D(viewport);
  return (context: Pick<RenderContext, 'simulationState' | 'events' | 'interpolatedTick'> & Partial<RenderContext>) => {
    upsert.mockClear();
    scene.build(
      {
        options: { ...options, renderMode: '3d' },
        interaction: { hoveredTile: null, targetTile: null },
        speedMultiplier: 1,
        ...context,
      },
      projection,
      viewport,
    );
    return upsert.mock.calls.map(([request]) => request.spotAnimId);
  };
}

it('keeps the committed bolt flight after Duke dies before it releases', () => {
  const capture = REGULAR_DUKE_BOLT_DEFEAT_CAPTURE;
  const engine = startBolt();
  engine.setCompletionOwnership('external-owned');
  const windup = engine.currentTick;
  const defeatTick = windup + capture.defeatTick - capture.windupTick;
  const releaseTick = windup + capture.releaseTick - capture.windupTick;
  const scene = new DukeSceneCompositor();
  try {
    const draw = drawBoltScene(scene);
    const drawTick = () =>
      draw({
        simulationState: engine.getState(),
        events: engine.getLastTickEvents(),
        interpolatedTick: engine.currentTick,
      });
    expect(drawTick()).not.toContain(DUKE_SPOT_ANIMS.magicProjectile);
    engine.advanceTick(START_TILE);
    expect(engine.currentTick).toBe(defeatTick);
    engine.setBossHp(0);
    drawTick();
    engine.advanceTick(START_TILE);
    expect(engine.currentTick).toBe(releaseTick);
    expect(drawTick()).toContain(DUKE_SPOT_ANIMS.magicProjectile);
    engine.advanceTick(START_TILE);
    engine.advanceTick(START_TILE);
    expect(drawTick()).not.toContain(DUKE_SPOT_ANIMS.magicImpact);
    expect(engine.getDamageHistory()).not.toContainEqual(expect.objectContaining({ source: 'Magic bolt' }));
  } finally {
    scene.dispose();
  }
});

it.each([6, 8])('clears the old bolt in live play and replay when jumping phases at tick %i', (jumpTick) => {
  const engine = startBolt();
  const launch = { state: engine.getState(), events: engine.getLastTickEvents() };
  const scene = new DukeSceneCompositor();
  try {
    const draw = drawBoltScene(scene);
    draw({ simulationState: launch.state, events: launch.events, interpolatedTick: 6 });
    while (engine.currentTick < jumpTick) {
      engine.advanceTick(START_TILE);
      const effects = draw({
        simulationState: engine.getState(),
        events: engine.getLastTickEvents(),
        interpolatedTick: engine.currentTick,
      });
      if (engine.currentTick === 8) expect(effects).toContain(DUKE_SPOT_ANIMS.magicProjectile);
    }
    engine.applyAction({ type: 'applyBossHpPreset', hp: ENRAGE_HP });
    engine.advanceTick(START_TILE);
    const jumped = { state: engine.getState(), events: engine.getLastTickEvents() };
    const context = { simulationState: jumped.state, events: jumped.events, interpolatedTick: jumpTick + 1.75 };
    expect(draw(context)).not.toContain(DUKE_SPOT_ANIMS.magicProjectile);
    expect(
      draw({
        ...context,
        replayHistory: { frames: [launch, jumped], throughFrameIndex: 1 },
        timeline: { timelineKey: 'replay', paused: true, timeMs: context.interpolatedTick * 600 },
      }),
    ).not.toContain(DUKE_SPOT_ANIMS.magicProjectile);
    while (engine.currentTick < 10) engine.advanceTick([31, 51]);
    expect(engine.getState().damageHistory).not.toContainEqual(expect.objectContaining({ source: 'Magic bolt' }));
  } finally {
    scene.dispose();
  }
});

it('finishes an in-flight bolt with one impact after takeover', () => {
  const engine = startBolt();
  const frames: ReplayDisplayFrame[] = [];
  const recordFrame = () => frames.push({ state: engine.getState(), events: engine.getLastTickEvents() });
  recordFrame();
  while (engine.currentTick < 8) {
    engine.advanceTick(START_TILE);
    recordFrame();
  }
  const history = { frames, throughFrameIndex: frames.length - 1 };
  const restoredPresentation = { engine, tick: 8, timeMs: 5400, history };
  const scene = new DukeSceneCompositor();
  try {
    const draw = drawBoltScene(scene);
    expect(
      draw({
        simulationState: engine.getState(),
        events: [],
        interpolatedTick: 9,
        restoredPresentation,
        timeline: { timelineKey: 'takeover', paused: true, timeMs: 5400 },
      }),
    ).toContain(DUKE_SPOT_ANIMS.magicProjectile);
    engine.advanceTick(START_TILE);
    expect(
      draw({
        simulationState: engine.getState(),
        events: engine.getLastTickEvents(),
        interpolatedTick: 9.5,
        restoredPresentation,
        timeline: { timelineKey: 'takeover', paused: false },
      }),
    ).toContain(DUKE_SPOT_ANIMS.magicProjectile);
    engine.advanceTick(START_TILE);
    const effects = draw({
      simulationState: engine.getState(),
      events: engine.getLastTickEvents(),
      interpolatedTick: 10,
      restoredPresentation,
      timeline: { timelineKey: 'takeover', paused: false },
    });
    expect(effects.filter((id) => id === DUKE_SPOT_ANIMS.magicImpact)).toHaveLength(1);
    expect(effects).not.toContain(DUKE_SPOT_ANIMS.magicProjectile);
  } finally {
    scene.dispose();
  }
});

// The live viewport reads a tick's events from the engine as soon as it runs, but its snapshot from
// React state, which can commit a frame later. That snapshot predates the cues and must not drop them.
it.each([
  { attack: 'bolt', player: START_TILE, spotAnimId: DUKE_SPOT_ANIMS.magicProjectile, drawnAt: 8 },
  { attack: 'icicles', player: [31, 51] as Coordinate, spotAnimId: DUKE_SPOT_ANIMS.npcIcicles, drawnAt: 6 },
])('keeps the $attack when its events arrive with the previous tick’s snapshot', ({ player, spotAnimId, drawnAt }) => {
  const engine = new SimulationEngine({ encounter: new DukeEncounter(BOLT_SEED), combatRandom: () => 0 });
  startAwakeDukeOpening(engine, [31, 51]);
  while (engine.currentTick < 5) engine.advanceTick(player);
  const stale = engine.getState();
  engine.advanceTick(player);
  expect(engine.getLastTickEvents()).toContainEqual(expect.objectContaining({ type: 'encounter_visual', tick: 6 }));
  const scene = new DukeSceneCompositor();
  try {
    const draw = drawBoltScene(scene);
    draw({ simulationState: stale, events: engine.getLastTickEvents(), interpolatedTick: 5.9 });
    const drawTick = () =>
      draw({
        simulationState: engine.getState(),
        events: engine.getLastTickEvents(),
        interpolatedTick: engine.currentTick,
      });
    let effects = drawTick();
    while (engine.currentTick < drawnAt) {
      engine.advanceTick(player);
      effects = drawTick();
    }
    expect(effects).toContain(spotAnimId);
  } finally {
    scene.dispose();
  }
});

it.each<{ sentTo: string; target?: Coordinate; endCycle: number }>([
  // 20261126-232238-Duke.jsonl:6588 and :7577; the target tile is the player's when Duke spat.
  { sentTo: '(31, 51)', target: [31, 51], endCycle: DUKE_BILE_CAPTURE.projectile.endCycle },
  // duke-awakened-packet-data-2.txt:11805–11807: endtime 56 for a target two tiles from Duke.
  { sentTo: '(34, 50)', target: [34, 50], endCycle: 56 },
  // A Duke replay version 1 recording's saved pose carries no target; it keeps the old fixed flight.
  { sentTo: 'an unrecorded tile (version 1)', endCycle: 51 },
])('renders the bile projectile sent to $sentTo until cycle $endCycle and removes it at arrival', ({
  target,
  endCycle,
}) => {
  const scene = new DukeSceneCompositor();
  try {
    const renderer = scene['spotAnimRenderer'];
    vi.spyOn(renderer, 'getFrameLengths').mockReturnValue([40]);
    const upsert = vi.spyOn(renderer, 'upsert');
    const despawn = vi.spyOn(renderer, 'despawn');
    const effects = new DukeEffects();
    const pose: DukePose = target ? { clip: 'bile', startTick: 22, target } : { clip: 'bile', startTick: 22 };
    const visuals = { hazards: [], orbTile: null, pose };
    const playerTile: Coordinate = [31, 51];
    const projectile = DUKE_BILE_CAPTURE.projectile;
    const launch = 22 + projectile.startCycle / 30;
    const arrival = 22 + endCycle / 30;

    const duke = DUKE_RENDER_CONFIG.preloadNpcTypes?.find(({ npcTypeId }) => npcTypeId === DUKE_NPC_ID);
    expect(duke?.attackClips?.bile).toBe(DUKE_BILE_CAPTURE.sequenceId);
    effects.update(renderer, visuals, launch - 1 / 30, playerTile);
    expect(upsert).not.toHaveBeenCalled();
    effects.update(renderer, visuals, launch, playerTile);
    const [request] = upsert.mock.calls[0];
    expect(request).toMatchObject({
      spotAnimId: projectile.id,
      projectile: true,
      lifecycle: { kind: 'duration', startTick: launch, endTick: arrival },
      frameProgress: 0,
    });
    if (request.transform.kind !== 'dynamic') throw new Error('Expected a dynamic transform for the bile');
    expect(request.transform.resolve(23, launch, null)?.position).toEqual([
      31.5,
      53.5 - projectile.startOffset / 128,
      projectile.startHeight / 128,
    ]);
    expect(request.transform.resolve(23, arrival, null)?.position).toEqual([31.5, 51.5, projectile.endHeight / 128]);

    upsert.mockClear();
    effects.update(renderer, visuals, arrival, playerTile);
    expect(upsert).not.toHaveBeenCalled();
    expect(despawn).toHaveBeenCalledWith(request.instanceId);
  } finally {
    scene.dispose();
  }
});

// Every bile spit in the server dumps, by its target tile (instance origin (3008, 6400) removed):
// ten end on cycle 51 a tile from Duke's footprint, one on 56 two tiles away.
it('times the bile flight by its target tile’s distance from Duke', () => {
  const captured: [Coordinate, number][] = [
    [[35, 51], 51],
    [[27, 51], 51],
    [[33, 51], 51],
    [[34, 50], 56],
  ];
  expect(captured.map(([target]) => dukeBileEndCycle(target))).toEqual(captured.map(([, endCycle]) => endCycle));
});

it('swaps the sleeping and awake models when a seek crosses the wake tick', () => {
  const engine = new SimulationEngine({ encounter: new DukeEncounter() });
  const [snapshot] = engine.getState().npcs;
  const sleepingSnapshots = [{ ...snapshot, npcTypeId: DUKE_ASLEEP_NPC_ID }];
  const scene = new DukeSceneCompositor();
  try {
    scene.setEncounterRenderConfig(DUKE_RENDER_CONFIG);
    const manager = scene['npcInstanceManager'];
    const types = manager['typeRegistry'];
    for (const id of [DUKE_ASLEEP_NPC_ID, DUKE_NPC_ID]) types.set(id, typeEntry(id, WARDEN_SIZE, 32));
    const instances = manager['instanceRegistry'];

    scene['syncNpcInstances'](sleepingSnapshots, false);
    expect(instances.get(PRIMARY_NPC_ACTOR_ID)?.npcTypeId).toBe(DUKE_ASLEEP_NPC_ID);
    scene['syncNpcInstances']([{ ...sleepingSnapshots[0], npcTypeId: DUKE_NPC_ID }], false);
    expect(instances.get(PRIMARY_NPC_ACTOR_ID)?.npcTypeId).toBe(DUKE_NPC_ID);
    scene['syncNpcInstances'](sleepingSnapshots, false);
    expect(instances.get(PRIMARY_NPC_ACTOR_ID)?.npcTypeId).toBe(DUKE_ASLEEP_NPC_ID);
  } finally {
    scene.dispose();
  }
});

describe.skipIf(skipWithoutRealCache('pinned'))('pinned cache', () => {
  // The first open in a file reads and indexes the whole pinned cache zip, which takes seconds on a
  // busy CI runner. Open it once here, under the real-cache timeout, so that cost never lands inside
  // whichever test runs first and pushes it past the default test timeout.
  let pinned: Awaited<ReturnType<typeof openRealCache>>;
  beforeAll(async () => {
    pinned = await openRealCache([0, 1, 2, 7, 22], 'pinned');
  }, REAL_CACHE_TEST_TIMEOUT_MS);
  /** A LOC loader that also bakes LOC animations, as the door eyes need. */
  const animatedLocLoader = () => {
    const { cache, info } = pinned;
    const configs = cache.getIndex(2);
    return new LocModelLoader(
      info,
      configs.getArchive(6),
      cache.getIndex(7),
      configs.getArchive(12),
      cache.getIndex(0),
      cache.getIndex(1),
    );
  };

  it('draws cache acid pools on the bile trail until each tile expires', async () => {
    const { cache, info } = pinned;
    const engine = new SimulationEngine({
      encounter: new DukeEncounter(),
      mechanics: { [DUKE_ALWAYS_BILE_KEY]: true, infiniteHealth: true },
    });
    engine.setBossHp(BILE_HP);
    const scene = new DukeSceneCompositor();
    const viewport = { width: 800, height: 600, dpr: 1 };
    const projection = new Projection3D(viewport);
    const renderPools = () => {
      const queue = scene.build(
        {
          simulationState: engine.getState(),
          events: [],
          options: { ...options, renderMode: '3d' },
          interaction: { hoveredTile: null, targetTile: null },
          interpolatedTick: engine.currentTick,
          speedMultiplier: 1,
        },
        projection,
        viewport,
      );
      expect(
        queue.commands.some((command) => command.kind === 'mesh3d' && command.meshId.startsWith('duke-bile-')),
      ).toBe(false);
      return queue.commands.flatMap((command) =>
        command.kind === 'mesh3d' && /^scene-object-loc:30032:10:[0-3]:-1-frame-0-opaque$/.test(command.meshId)
          ? [Array.from(command.modelMatrix.slice(12, 14))]
          : [],
      );
    };

    try {
      scene.setEncounterRenderConfig(DUKE_RENDER_CONFIG);
      scene['terrainHeights'] = Array.from({ length: 65 }, () => new Int32Array(65));
      scene['setSceneObjectLocModelLoader'](
        new LocModelLoader(info, cache.getIndex(2).getArchive(6), cache.getIndex(7)),
      );

      const cover: Coordinate = [27, 51];
      const bileTick = 63;
      startAwakeDukeOpening(engine, [31, 51]);
      while (engine.currentTick < bileTick) engine.advanceTick(cover);

      const firstPool = cover.map((axis) => axis + 0.5);
      engine.applyAction({ type: 'runToggle' });
      expect(renderPools()).toEqual([]);
      engine.advanceTick([28, 50]);
      expect(renderPools()).toEqual([firstPool]);
      engine.advanceTick([29, 49]);
      expect(renderPools()).toEqual([firstPool, [28.5, 50.5]]);

      while (engine.currentTick < bileTick + 10) engine.advanceTick([29, 49]);
      expect(renderPools()).toEqual([
        [28.5, 50.5],
        [29.5, 49.5],
      ]);
      while (engine.currentTick < bileTick + 17) engine.advanceTick([29, 49]);
      expect(renderPools()).toEqual([[29.5, 49.5]]);
      while (engine.currentTick < bileTick + 21) engine.advanceTick([29, 49]);
      expect(renderPools()).toEqual([]);
    } finally {
      scene.dispose();
    }
  });

  it('plays Duke’s cache breathing while asleep and stops when he wakes', async () => {
    const { cache, info } = pinned;
    const configs = cache.getIndex(2);
    const models = new IndexModelLoader(cache.getIndex(7));
    const npcs = new NpcModelLoader(new ArchiveNpcTypeLoader(info, configs.getArchive(9)), models);
    const animation = new AnimationSystem();
    animation.initialize(info, cache.getIndex(0), cache.getIndex(1), configs.getArchive(12), cache.getIndex(22));
    const play = vi.fn();
    const scene = new DukeSceneCompositor(() => models, new FrameSoundTracker({ play } as unknown as AudioEngine));
    const engine = new SimulationEngine({
      encounter: new DukeEncounter(),
      mechanics: { infiniteHealth: true },
    });
    const viewport = { width: 800, height: 600, dpr: 1 };
    const projection = new Projection3D(viewport);
    const draw = () => {
      scene.build(
        {
          simulationState: engine.getState(),
          events: engine.getLastTickEvents(),
          options: { ...options, renderMode: '3d' },
          interaction: { hoveredTile: null, targetTile: null },
          interpolatedTick: engine.currentTick,
          speedMultiplier: 1,
        },
        projection,
        viewport,
      );
    };
    try {
      scene.setEncounterRenderConfig(DUKE_RENDER_CONFIG);
      await scene.loadNpc(npcs, animation);
      draw();
      for (let i = 0; i < 3; i++) {
        engine.advanceTick([31, 51]);
        draw();
      }
      // Pinned sequence 10174 frames 1, 56 and 57. See 20261126-235612-Duke-Sucellus.jsonl:6184–6218.
      expect(play.mock.calls.map(([id]) => id)).toEqual([7192, 7237, 7172]);
      expect(play.mock.calls.every(([, sound]) => sound.channel === 'area')).toBe(true);

      play.mockClear();
      startAwakeDukeOpening(engine, [31, 51]);
      draw();
      for (let i = 0; i < 6; i++) {
        engine.advanceTick([31, 51]);
        draw();
      }
      expect(engine.getState().npcs[0].npcTypeId).toBe(DUKE_NPC_ID);
      expect(play).not.toHaveBeenCalled();
    } finally {
      scene.dispose();
      animation.dispose();
    }
  });

  // Cache 2772: 10186 frame 1 sounds 7212 and 10190 frame 1 sounds 7185, each with a range of 4 tiles.
  it('wakes and kills the door eyes with Duke from geometry baked at load, sounding from each eye', async () => {
    const play = vi.fn();
    const scene = new DukeSceneCompositor(undefined, new FrameSoundTracker({ play } as unknown as AudioEngine));
    const engine = new SimulationEngine({ encounter: new DukeEncounter() });
    const viewport = { width: 800, height: 600, dpr: 1 };
    const projection = new Projection3D(viewport);
    const front: Coordinate = [28, 51];
    const loader = animatedLocLoader();
    const eyeLocs = () =>
      Array.from(scene['getSceneObjectRenderer']()?.['objects'].values() ?? []).flatMap(({ spec }) =>
        spec.id.startsWith('duke-door-eye-') ? [[spec.data?.locId, spec.data?.seqId]] : [],
      );
    const eyeSounds = () =>
      scene['frameAudioStates']().flatMap(({ actorId, seqId, position }) =>
        actorId.startsWith('scene-object:duke-door-eye-') ? [[seqId, position]] : [],
      );
    const draw = (interpolatedTick = engine.currentTick, simulationState = engine.getState()) =>
      scene.build(
        {
          simulationState,
          events: simulationState === engine.getState() ? engine.getLastTickEvents() : [],
          options: { ...options, renderMode: '3d' },
          interaction: { hoveredTile: null, targetTile: null },
          interpolatedTick,
          speedMultiplier: 1,
        },
        projection,
        viewport,
      );
    const step = (position: Coordinate) => {
      engine.advanceTick(position);
      for (const fraction of [0, 0.25, 0.5, 0.75]) draw(engine.currentTick + fraction);
    };
    // Each eye's turned 2x3 footprint center, where its model is placed, in world tile coordinates.
    const centers = [
      [42, 42.5],
      [42, 46.5],
      [42, 50.5],
      [21, 42.5],
      [21, 46.5],
      [21, 50.5],
    ];

    try {
      scene.setEncounterRenderConfig(DUKE_RENDER_CONFIG);
      scene['terrainHeights'] = Array.from({ length: 65 }, () => new Int32Array(65));
      await scene.loadLocs(loader, []);
      // Every eye state is baked now, so no wake, death or seek loads any eye geometry again.
      const loads = [vi.spyOn(loader, 'loadAnimatedLocMeshFrames'), vi.spyOn(loader, 'loadLocMesh')];

      const inventory = createEmptyInventory();
      inventory[0] = { id: ARDER_MUSCA_POISON_ITEM_ID };
      engine.setInventory(inventory);
      draw();
      const asleep = engine.getState();
      expect(eyeLocs()).toEqual([47544, 47546, 47545, 47545, 47544, 47546].map((locId) => [locId, -1]));
      expect(eyeSounds()).toEqual([]);
      step(front);
      step(front);
      for (let feed = 0; feed < 3; feed++) {
        engine.applyAction({ type: 'npcInteraction', targetId: WARDEN_ID });
        step(front);
      }
      step(front);
      expect(engine.getState().encounter).toMatchObject({ visuals: { doorEyes: { wakeTick: engine.currentTick } } });
      expect(eyeLocs()).toEqual([47544, 47546, 47545, 47545, 47544, 47546].map((locId) => [locId, 10186]));
      expect(eyeSounds()).toEqual(centers.map((center) => [10186, center]));
      step(front);
      expect(eyeLocs()).toEqual([47547, 47549, 47548, 47548, 47547, 47549].map((locId) => [locId, -1]));
      expect(eyeSounds()).toEqual([]);

      engine.setBossHp(1);
      engine.setAttackTarget(WARDEN_ID);
      const random = vi.spyOn(engine as unknown as { combatRandom: () => number }, 'combatRandom').mockReturnValue(0);
      try {
        while (engine.getState().npcs[0].alive) step(front);
      } finally {
        random.mockRestore();
      }
      // The lethal hit's tick (K) leaves the eyes open; they start dying with Duke on K+1.
      expect(eyeLocs()).toEqual([47547, 47549, 47548, 47548, 47547, 47549].map((locId) => [locId, -1]));
      step(front);
      expect(eyeLocs()).toEqual([47547, 47549, 47548, 47548, 47547, 47549].map((locId) => [locId, 10190]));
      expect(eyeSounds()).toEqual(centers.map((center) => [10190, center]));
      // The run ends on K+2, a tick before the dead LOCs; a K+3 frame, which no run reaches, still
      // draws them from the baked geometry.
      step(front);
      expect(engine.canAdvance()).toBe(false);
      const dead = engine.getState();
      draw(dead.currentTick + 1, { ...dead, currentTick: dead.currentTick + 1 });
      expect(eyeLocs()).toEqual([47550, 47552, 47551, 47551, 47550, 47552].map((locId) => [locId, -1]));

      // A seek back to the start shows the sleeping eyes again.
      draw(asleep.currentTick, asleep);
      expect(eyeLocs()).toEqual([47544, 47546, 47545, 47545, 47544, 47546].map((locId) => [locId, -1]));
      for (const load of loads) expect(load).not.toHaveBeenCalled();

      // Range 4 from each eye's center reaches no tile the player can stand on, so in play neither
      // sound is heard: here from the front of Duke, and from anywhere in the walk bounds.
      expect(play.mock.calls.filter(([id]) => id === 7212 || id === 7185)).toEqual([]);
      for (let x = BOUNDS.minX; x <= BOUNDS.maxX; x++)
        for (let y = BOUNDS.minY; y <= BOUNDS.maxY; y++)
          for (const [eyeX, eyeY] of centers) expect(osrsSoundVolume([eyeX, eyeY], [x + 0.5, y + 0.5], 4)).toBe(0);
    } finally {
      scene.dispose();
    }
  });

  it('reports its LOCs loaded only once the renderer it draws with has every door eye baked', async () => {
    const scene = new DukeSceneCompositor();
    // The static LOCs stand loaded throughout, so only the eyes decide.
    vi.spyOn(scene['locRenderer'], 'isLoaded').mockReturnValue(true);
    const renderer = () => scene['getSceneObjectRenderer']();
    /** Polls readiness at every macrotask, where the viewport's other loads may complete, until `bakes` eyes are kept. */
    const readyWhileBaking = async (bakes: () => number, count: number) => {
      const seen = new Set<boolean>();
      while (bakes() < count) {
        seen.add(scene.isLocsLoaded());
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      seen.add(scene.isLocsLoaded());
      return seen;
    };
    try {
      scene.setEncounterRenderConfig(DUKE_RENDER_CONFIG);
      const first = scene.loadLocs(animatedLocLoader(), []);
      const firstRenderer = renderer();
      const firstBakes = vi.spyOn(firstRenderer!, 'retainGeometry');
      expect(await readyWhileBaking(() => firstBakes.mock.calls.length, 10)).toEqual(new Set([false]));

      // A reload part way replaces the renderer: the first bake stops, and its end readies nothing.
      const second = scene.loadLocs(animatedLocLoader(), []);
      const secondRenderer = renderer();
      expect(secondRenderer).not.toBe(firstRenderer);
      const secondBakes = vi.spyOn(secondRenderer!, 'retainGeometry');
      await first;
      expect(firstBakes.mock.calls.length).toBeLessThan(dukeDoorEyeAssetSpecs().length);
      expect(scene.isLocsLoaded()).toBe(false);
      expect(await readyWhileBaking(() => secondBakes.mock.calls.length, dukeDoorEyeAssetSpecs().length)).toEqual(
        new Set([false]),
      );
      await second;
      expect(scene.isLocsLoaded()).toBe(true);
    } finally {
      scene.dispose();
    }
    expect(scene.isLocsLoaded()).toBe(false);
  });

  // The eyes' LOCs idle on cache sequences 10184 (asleep) and 10185 (awake), each a 120-cycle loop.
  it('draws the door eyes’ idle frames after a seek as continuous playback does', async () => {
    const loader = animatedLocLoader();
    const engine = new SimulationEngine({ encounter: new DukeEncounter() });
    const viewport = { width: 800, height: 600, dpr: 1 };
    const projection = new Projection3D(viewport);
    const front: Coordinate = [28, 51];
    const newScene = async () => {
      const scene = new DukeSceneCompositor();
      scene.setEncounterRenderConfig(DUKE_RENDER_CONFIG);
      scene['terrainHeights'] = Array.from({ length: 65 }, () => new Int32Array(65));
      await scene.loadLocs(loader, []);
      return scene;
    };
    /** The baked frame each eye draws, by its LOC: `<loc>:<shape>:<turn>:<seq>-frame-<n>`. */
    const eyeFrames = (scene: DukeSceneCompositor, simulationState: SimulationState, interpolatedTick: number) =>
      scene
        .build(
          {
            simulationState,
            events: [],
            options: { ...options, renderMode: '3d' },
            interaction: { hoveredTile: null, targetTile: null },
            interpolatedTick,
            speedMultiplier: 1,
          },
          projection,
          viewport,
        )
        .commands.flatMap((command) =>
          'meshId' in command && /^scene-object-loc:4754\d:/.test(command.meshId)
            ? [command.meshId.replace(/^scene-object-loc:|-(opaque|transparent)$/g, '')]
            : [],
        )
        .sort();
    const live = await newScene();
    const seeking = await newScene();
    try {
      const inventory = createEmptyInventory();
      inventory[0] = { id: ARDER_MUSCA_POISON_ITEM_ID };
      engine.setInventory(inventory);
      const snapshots: SimulationState[] = [engine.getState()];
      /** What continuous playback draws halfway through each tick. */
      const continuous: string[][] = [];
      eyeFrames(live, engine.getState(), 0);
      // Asleep until the wake on 6, awake from 7.
      while (engine.currentTick < 14) {
        if (engine.currentTick >= 2 && engine.currentTick < 5)
          engine.applyAction({ type: 'npcInteraction', targetId: WARDEN_ID });
        engine.advanceTick(front);
        const tick = engine.currentTick;
        snapshots[tick] = engine.getState();
        for (const fraction of [0, 0.25, 0.5, 0.75]) {
          const frames = eyeFrames(live, snapshots[tick], tick + fraction);
          if (fraction === 0.5) continuous[tick] = frames;
        }
      }
      expect(snapshots[6]?.encounter).toMatchObject({ visuals: { doorEyes: { wakeTick: 6 } } });
      // Neither 5 nor 14 is a whole number of loops after its idle started (0 asleep, 7 awake), so
      // an idle restarted at the seek would draw another frame.
      expect(continuous[5]?.[0]).toMatch(/^4754[456]:10:\d:10184-frame-/);
      expect(continuous[14]?.[0]).toMatch(/^4754[789]:10:\d:10185-frame-/);

      // A fresh view opened on one tick, then seeking back and forth between them.
      for (const tick of [14, 5, 14, 5]) {
        expect(eyeFrames(seeking, snapshots[tick]!, tick + 0.5)).toEqual(continuous[tick]);
      }
    } finally {
      live.dispose();
      seeking.dispose();
    }
  });

  // duke-awakened-packet-data-2.txt:19294 (the lethal splat on K), :19326–19327 (death sequence and
  // the dead form on K+1), and no removal through the end of the dump.
  it('falls the tick after the lethal hit and keeps Duke’s body after his death clip', async () => {
    const { cache, info } = pinned;
    const configs = cache.getIndex(2);
    const models = new IndexModelLoader(cache.getIndex(7));
    const npcs = new NpcModelLoader(new ArchiveNpcTypeLoader(info, configs.getArchive(9)), models);
    const animation = new AnimationSystem();
    animation.initialize(info, cache.getIndex(0), cache.getIndex(1), configs.getArchive(12), cache.getIndex(22));
    const scene = new DukeSceneCompositor(() => models);
    const engine = new SimulationEngine({
      encounter: new DukeEncounter(71),
      mechanics: { [DUKE_START_PHASE_KEY]: 'enrage', infiniteHealth: true },
      combatSeed: 42,
    });
    const viewport = { width: 800, height: 600, dpr: 1 };
    const projection = new Projection3D(viewport);
    const draw = (interpolatedTick: number, frameDeltaMs: number) =>
      scene.build(
        {
          simulationState: engine.getState(),
          events: engine.getLastTickEvents(),
          options: { ...options, renderMode: '3d' },
          interaction: { hoveredTile: null, targetTile: null },
          interpolatedTick,
          speedMultiplier: 1,
          frameDeltaMs,
        },
        projection,
        viewport,
      );
    // Each tick drawn as four frames of a quarter tick.
    const step = () => {
      engine.advanceTick([31, 51]);
      for (const fraction of [0, 0.25, 0.5, 0.75]) draw(engine.currentTick + fraction, 150);
    };
    const manager = scene['npcInstanceManager'];
    const dukeId = () => scene['actorRenderIdOf'](WARDEN_ID);
    try {
      scene.setEncounterRenderConfig(DUKE_RENDER_CONFIG);
      scene['terrainHeights'] = Array.from({ length: 65 }, () => new Int32Array(65));
      await scene.loadNpc(npcs, animation);
      draw(0, 0);
      engine.setBossHp(1);
      engine.setAttackTarget(WARDEN_ID);
      const random = vi.spyOn(engine as unknown as { combatRandom: () => number }, 'combatRandom').mockReturnValue(0);
      try {
        while (engine.getState().npcs[0].alive) step();
      } finally {
        random.mockRestore();
      }
      const kill = engine.currentTick;
      // Still standing on K: the death sequence starts on K+1.
      expect(engine.getState().npcs[0].deathAnimationTick).toBe(kill + 1);
      expect(manager.getDyingActorIds().has(dukeId())).toBe(false);
      step();
      expect(manager.getDyingActorIds().has(dukeId())).toBe(true);
      step();
      expect(engine.getState().encounterOutcome.phase).toBe('victory');
      // The run has ended, and a replay's presentation time runs on over its last snapshot. Seq 10181
      // runs four ticks from K+1, so without the hold the body would be gone by K+6.
      for (let frame = 1; frame <= 16; frame++) draw(engine.currentTick + frame / 4, 150);
      expect(kill + 6).toBeLessThanOrEqual(engine.currentTick + 4);
      expect(manager.getDyingActorIds().has(dukeId())).toBe(true);
    } finally {
      scene.dispose();
      animation.dispose();
    }
  });

  it('keeps Duke’s health bar steady above his body, below the alcove top of his model', async () => {
    const { cache, info } = pinned;
    const configs = cache.getIndex(2);
    const models = new IndexModelLoader(cache.getIndex(7));
    const npcs = new NpcModelLoader(new ArchiveNpcTypeLoader(info, configs.getArchive(9)), models);
    const animation = new AnimationSystem();
    animation.initialize(info, cache.getIndex(0), cache.getIndex(1), configs.getArchive(12), cache.getIndex(22));
    const scene = new DukeSceneCompositor(() => models);
    const engine = new SimulationEngine({ encounter: new DukeEncounter(), mechanics: { infiniteHealth: true } });
    const viewport = { width: 800, height: 600, dpr: 1 };
    const projection = new Projection3D(viewport);
    const sample = () => {
      scene.build(
        {
          simulationState: engine.getState(),
          events: engine.getLastTickEvents(),
          options: { ...options, renderMode: '3d' },
          interaction: { hoveredTile: null, targetTile: null },
          interpolatedTick: engine.currentTick,
          speedMultiplier: 1,
        },
        projection,
        viewport,
      );
      const heights = scene['npcInstanceManager'].getNpcOverlayHeights(scene['actorRenderIdOf'](WARDEN_ID));
      if (!heights) throw new Error('Expected Duke overlay heights');
      return { bar: heights.healthBarHeight * 128, posedTop: heights.hitsplatHeight * 256 };
    };
    try {
      scene.setEncounterRenderConfig(DUKE_RENDER_CONFIG);
      scene['terrainHeights'] = Array.from({ length: 65 }, () => new Int32Array(65));
      await scene.loadNpc(npcs, animation);
      const samples = [sample()];
      startAwakeDukeOpening(engine, [31, 51]);
      for (let i = 0; i < 8; i++) {
        engine.advanceTick([31, 51]);
        samples.push(sample());
      }
      expect(engine.getState().npcs[0].npcTypeId).toBe(DUKE_NPC_ID);
      // Model 49194's posed top is its static alcove (927); the bar is 15 over his idle body (488).
      for (const { bar, posedTop } of samples) {
        expect(bar).toBeCloseTo(503);
        expect(posedTop).toBeGreaterThan(900);
      }
    } finally {
      scene.dispose();
      animation.dispose();
    }
  });

  it('animates the cache eye and screen overlay on an unmarked 3D floor during Freezing Gaze', async () => {
    const { cache, info } = pinned;
    const configs = cache.getIndex(2);
    const models = new IndexModelLoader(cache.getIndex(7));
    const npcs = new NpcModelLoader(new ArchiveNpcTypeLoader(info, configs.getArchive(9)), models);
    const animation = new AnimationSystem();
    animation.initialize(info, cache.getIndex(0), cache.getIndex(1), configs.getArchive(12), cache.getIndex(22));
    const scene = new DukeSceneCompositor(() => models);
    try {
      scene.setEncounterRenderConfig(DUKE_RENDER_CONFIG);
      scene['terrainHeights'] = Array.from({ length: 65 }, () => new Int32Array(65));
      await scene.loadNpc(npcs, animation);
      const engine = new SimulationEngine({
        encounter: new DukeEncounter(),
        mechanics: { infiniteHealth: true },
      });
      const tile: Coordinate = [27, 51];
      startAwakeDukeOpening(engine, [31, 51]);

      const viewport = { width: 800, height: 600, dpr: 1 };
      const projection = new Projection3D(viewport);
      const sampleOverlay = (tick: number) => {
        while (engine.currentTick < tick) engine.advanceTick(tile);
        const queue = scene.build(
          {
            simulationState: engine.getState(),
            events: engine.getLastTickEvents(),
            options: { ...options, renderMode: '3d' },
            interaction: { hoveredTile: null, targetTile: null },
            interpolatedTick: tick,
            speedMultiplier: 1,
          },
          projection,
          viewport,
        );
        expect(queue.commands).not.toContainEqual(
          expect.objectContaining({ kind: 'mesh3d', meshId: expect.stringMatching(/^duke-gaze-[01]-/) }),
        );
        return queue.commands.find((command) => command.kind === 'mesh3d' && command.clipSpace) as
          | NpcMesh3DCommand
          | undefined;
      };

      expect(sampleOverlay(30)).toBeUndefined();
      const start = sampleOverlay(31);
      expect(scene['collectActorFrameStates']()).toContainEqual(expect.objectContaining({ seqId: DUKE_SEQS.gaze }));
      const brighter = sampleOverlay(34);
      const fading = sampleOverlay(36);
      expect(start?.meshId).toMatch(/^duke-gaze-overlay-/);
      expect(brighter?.perVertexAlphas).toBeDefined();
      const peakAlpha = (mesh?: NpcMesh3DCommand) => Math.max(...(mesh?.perVertexAlphas ?? []));
      expect(peakAlpha(brighter)).toBeGreaterThan(peakAlpha(start));
      expect(peakAlpha(fading)).toBeLessThan(peakAlpha(brighter));
      expect(sampleOverlay(37)).toBeUndefined();
    } finally {
      scene.dispose();
      animation.dispose();
    }
  });

  it('plays the unscaled cache slam in live and replay views through a safe re-entry', async () => {
    const { cache, info } = pinned;
    const configs = cache.getIndex(2);
    const models = new IndexModelLoader(cache.getIndex(7));
    const npcs = new NpcModelLoader(new ArchiveNpcTypeLoader(info, configs.getArchive(9)), models);
    const animation = new AnimationSystem();
    animation.initialize(info, cache.getIndex(0), cache.getIndex(1), configs.getArchive(12), cache.getIndex(22));
    const scene = new DukeSceneCompositor(() => models);
    try {
      scene.setEncounterRenderConfig(DUKE_RENDER_CONFIG);
      await scene.loadNpc(npcs, animation);
      const frameLoader = animation.getSeqFrameLoader();
      if (!frameLoader) throw new Error('Expected the cache sequence frame loader');
      await scene.loadSpotAnims(
        new SpotAnimModelLoader(
          new ArchiveSpotAnimTypeLoader(info, configs.getArchive(13)),
          models,
          new ArchiveSeqTypeLoader(info, configs.getArchive(12)),
          frameLoader,
        ),
      );
      const engine = new SimulationEngine({ encounter: new DukeEncounter() });
      const bait: Coordinate = [31, 51];
      startAwakeDukeOpening(engine, bait);
      while (engine.currentTick < 6) engine.advanceTick(bait);

      const viewport = { width: 800, height: 600, dpr: 1 };
      const projection = new Projection3D(viewport);
      const frames: {
        state: ReturnType<typeof engine.getState>;
        events: ReturnType<typeof engine.getLastTickEvents>;
      }[] = [];
      const draw = (time: number, replay: 'shared' | false = false) => {
        const state = engine.getState();
        const events = engine.getLastTickEvents();
        if (frames.at(-1)?.state.currentTick !== state.currentTick) frames.push({ state, events });
        const history = frames.slice();
        scene.build(
          {
            simulationState: state,
            events,
            options: { ...options, renderMode: '3d' },
            interaction: { hoveredTile: null, targetTile: null },
            interpolatedTick: time,
            speedMultiplier: 1,
            ...(replay
              ? {
                  replayHistory: { frames: history, throughFrameIndex: history.length - 1 },
                  timeline: { timelineKey: replay, paused: true, timeMs: time * 600 },
                }
              : {}),
          },
          projection,
          viewport,
        );
        return scene['collectActorFrameStates']().find(({ actorId }) => actorId === PRIMARY_NPC_ACTOR_ID);
      };

      expect(draw(6)).toMatchObject({ seqId: DUKE_SEQS.slam, currentFrame: 0 });
      engine.advanceTick(START_TILE);
      expect(engine.getState().playerPosition).toEqual(START_TILE);
      expect(draw(7)).toMatchObject({ seqId: DUKE_SEQS.slam, currentFrame: 30 });
      // Cache 2772, seq 10176. Frame 41 carries the hand-impact cue (7224).
      expect(draw(7.35)).toMatchObject({ seqId: DUKE_SEQS.slam, currentFrame: 40 });
      expect(draw(7.38)).toMatchObject({ seqId: DUKE_SEQS.slam, currentFrame: 41 });
      expect(draw(7.38, 'shared')).toMatchObject({ seqId: DUKE_SEQS.slam, currentFrame: 41 });

      engine.applyAction({ type: 'attackTarget', targetId: WARDEN_ID });
      engine.advanceTick(START_TILE);
      expect(engine.getState().playerPosition).toEqual(bait);
      expect(draw(8, 'shared')).toMatchObject({ seqId: DUKE_SEQS.slam, currentFrame: 60 });
      expect(engine.getState().damageHistory).not.toContainEqual(expect.objectContaining({ source: 'Slam' }));
    } finally {
      scene.dispose();
      animation.dispose();
    }
  });
});

// duke-awakened-packet-data-2.txt:19294 and :19326: Duke takes the lethal hit on K and falls on K+1,
// as his 3D model does.
it('keeps the 2D Duke standing on the lethal hit’s tick and drops him on the next', () => {
  const engine = new SimulationEngine({
    encounter: new DukeEncounter(71),
    mechanics: { [DUKE_START_PHASE_KEY]: 'enrage', infiniteHealth: true },
    combatSeed: 42,
  });
  const scene = new DukeSceneCompositor();
  try {
    const viewport = { width: 800, height: 600, dpr: 1 };
    const projection = new Projection3D(viewport);
    const center = Math.floor(WARDEN_SIZE / 2);
    const centerTile = JSON.stringify(
      projection.tilePolygonScreen({ x: WARDEN_TILE[0] + center, y: WARDEN_TILE[1] + center }),
    );
    /** The 2D fills of Duke's footprint center, which only his body paints. */
    const bodyPaints = (interpolatedTick: number, entityHider?: SceneOptions['entityHider']) =>
      scene
        .build(
          {
            simulationState: engine.getState(),
            events: [],
            options: { ...options, renderMode: '2d', ...(entityHider ? { entityHider } : {}) },
            interaction: { hoveredTile: null, targetTile: null },
            interpolatedTick,
            speedMultiplier: 1,
          },
          projection,
          viewport,
        )
        .commands.filter(
          (command) => command.kind === 'poly2d' && command.fill && JSON.stringify(command.points) === centerTile,
        ).length;
    engine.setBossHp(1);
    engine.setAttackTarget(WARDEN_ID);
    const random = vi.spyOn(engine as unknown as { combatRandom: () => number }, 'combatRandom').mockReturnValue(0);
    try {
      do {
        expect(bodyPaints(engine.currentTick + 0.5)).toBe(1);
        engine.advanceTick([31, 51]);
      } while (engine.getState().npcs[0]?.alive);
    } finally {
      random.mockRestore();
    }
    const kill = engine.currentTick;
    expect(engine.getState().npcs[0]?.deathAnimationTick).toBe(kill + 1);
    for (const tick of [kill, kill + 0.5, kill + 0.99]) expect(bodyPaints(tick)).toBe(1);
    // The entity hider's dead-NPC option still hides him from the lethal hit on.
    expect(bodyPaints(kill + 0.5, { ...DEFAULT_ENTITY_HIDER_OPTIONS, hideDeadNpcs: true })).toBe(0);
    engine.advanceTick([31, 51]);
    for (const tick of [kill + 1, kill + 1.5]) expect(bodyPaints(tick)).toBe(0);
  } finally {
    scene.dispose();
  }
});

it('glides the cache orb in both directions and plays the burst at both ends of the sweep', () => {
  const engine = new SimulationEngine({
    encounter: new DukeEncounter(57),
    mechanics: { infiniteHealth: true, [DUKE_START_PHASE_KEY]: 'orbs' },
  });
  const scene = new DukeSceneCompositor();
  const mesh: NpcMesh3DCommand = {
    kind: 'mesh3d',
    meshId: 'orb-fixture',
    materialId: 'orb-fixture',
    modelMatrix: new Float32Array(16),
    positions: new Float32Array(),
    normals: new Float32Array(),
  };
  try {
    scene.setEncounterRenderConfig(DUKE_RENDER_CONFIG);
    const renderer = scene['spotAnimRenderer'];
    vi.spyOn(renderer, 'isLoaded').mockReturnValue(true);
    vi.spyOn(renderer, 'getFrameLengths').mockReturnValue([48]);
    const upsert = vi.spyOn(renderer, 'upsert');
    const types = scene['npcInstanceManager']['typeRegistry'];
    for (const id of [DUKE_ASLEEP_NPC_ID, DUKE_NPC_ID]) types.set(id, typeEntry(id, WARDEN_SIZE, 32));
    types.set(DUKE_ORB_NPC_ID, {
      ...typeEntry(DUKE_ORB_NPC_ID, 1, 0),
      baseMeshCommands: [mesh],
    });
    const viewport = { width: 800, height: 600, dpr: 1 };
    const projection = new Projection3D(viewport);
    const tilePolygonScreen = vi.spyOn(projection, 'tilePolygonScreen');
    const draw = (interpolatedTick: number, renderMode: '2d' | '3d') =>
      scene.build(
        {
          simulationState: engine.getState(),
          events: [],
          options: { ...options, renderMode },
          interaction: { hoveredTile: null, targetTile: null },
          interpolatedTick,
          speedMultiplier: 1,
        },
        projection,
        viewport,
      );
    const firstOrb = 3;
    for (const [offset, fraction, x, burstTicks] of [
      [-1, 0.5, null, []],
      [0, 0.5, ORB_LANE.east, [0]],
      [1, 0.5, ORB_LANE.east - 0.5, [0]],
      [10, 1, ORB_LANE.west, []],
      [11, 0, null, [11]],
      [12, 0.5, ORB_LANE.west, [11, 12]],
      [13, 0.5, ORB_LANE.west + 0.5, [12]],
    ] as const) {
      const tick = firstOrb + offset;
      for (let next = engine.currentTick; next < tick; next++) engine.advanceTick(START_TILE);
      expect(engine.currentTick).toBe(tick);
      upsert.mockClear();
      const queue = draw(tick + fraction, '3d');
      const centers = queue.commands.flatMap((command) =>
        command.kind === 'mesh3d' && command.meshId.startsWith(mesh.meshId)
          ? [[command.modelMatrix[12], command.modelMatrix[13]]]
          : [],
      );
      expect(centers).toEqual(x === null ? [] : [[x + 0.5, ORB_LANE.y + 0.5]]);

      const bursts = upsert.mock.calls.flatMap(([request]) => {
        if (
          request.spotAnimId !== DUKE_SPOT_ANIMS.orbBurst ||
          request.transform.kind !== 'dynamic' ||
          request.lifecycle.kind !== 'oneShot'
        )
          return [];
        return [[request.lifecycle.startTick, request.transform.resolve(tick, tick, null)?.position.slice(0, 2)]];
      });
      expect(bursts).toEqual(
        burstTicks.map((burstOffset) => [
          firstOrb + burstOffset,
          [(burstOffset === 0 ? ORB_LANE.east : ORB_LANE.west) + 0.5, ORB_LANE.y + 0.5],
        ]),
      );
      if (x !== null && !Number.isInteger(x)) {
        tilePolygonScreen.mockClear();
        draw(tick + fraction, '2d');
        expect(tilePolygonScreen).toHaveBeenCalledWith({ x, y: ORB_LANE.y });
      }
    }
  } finally {
    scene.dispose();
  }
});

// Map_anim 382 on the spawn tile three ticks before each orb (duke-awakened-packet-data-2.txt:10576).
it('plays the orb warning on each spawn tile for its cache sequence', () => {
  const engine = new SimulationEngine({
    encounter: new DukeEncounter(57),
    mechanics: { infiniteHealth: true, [DUKE_START_PHASE_KEY]: 'orbs' },
  });
  const scene = new DukeSceneCompositor();
  try {
    const renderer = scene['spotAnimRenderer'];
    vi.spyOn(renderer, 'isLoaded').mockReturnValue(true);
    // Cache 2772: graphic 382 runs sequence 1976 for 193 client cycles.
    vi.spyOn(renderer, 'getFrameLengths').mockImplementation((id) =>
      id === DUKE_SPOT_ANIMS.orbWarning ? [193] : [48],
    );
    const upsert = vi.spyOn(renderer, 'upsert');
    const viewport = { width: 800, height: 600, dpr: 1 };
    const projection = new Projection3D(viewport);
    const draw = (tick: number, renderMode: '2d' | '3d') => {
      while (engine.currentTick < tick) engine.advanceTick(START_TILE);
      return scene.build(
        {
          simulationState: engine.getState(),
          events: [],
          options: { ...options, renderMode },
          interaction: { hoveredTile: null, targetTile: null },
          interpolatedTick: tick,
          speedMultiplier: 1,
        },
        projection,
        viewport,
      );
    };
    // 2D paints a tile as one polygon; count those on the east spawn tile.
    const eastTile = JSON.stringify(projection.tilePolygonScreen({ x: ORB_LANE.east, y: ORB_LANE.y }));
    const eastPaints = (tick: number) =>
      draw(tick, '2d').commands.filter(
        (command) => command.kind === 'poly2d' && JSON.stringify(command.points) === eastTile,
      ).length;
    const warningsAt = (tick: number) => {
      upsert.mockClear();
      draw(tick, '3d');
      return upsert.mock.calls.flatMap(([request]) =>
        request.spotAnimId === DUKE_SPOT_ANIMS.orbWarning &&
        request.transform.kind === 'dynamic' &&
        request.lifecycle.kind === 'oneShot'
          ? [[request.lifecycle.startTick, request.transform.resolve(tick, tick, null)?.position.slice(0, 2)]]
          : [],
      );
    };
    const east = [ORB_LANE.east + 0.5, ORB_LANE.y + 0.5];
    const west = [ORB_LANE.west + 0.5, ORB_LANE.y + 0.5];
    // The phase start's warning plays from tick 0, in the opening snapshot itself; seed 57 sends the
    // first orb from the east at tick 3.
    expect(engine.getState().encounter).toMatchObject({
      visuals: { orbTile: null, orbWarnings: [{ tick: 0, tile: [ORB_LANE.east, ORB_LANE.y] }] },
    });
    expect(warningsAt(0)).toEqual([[0, east]]);
    // 2D paints the warned tile before the orb exists, and stops once the warning has played.
    const paintedWhileWarned = eastPaints(0);
    expect(warningsAt(1)).toEqual([[0, east]]);
    expect(warningsAt(6)).toEqual([[0, east]]);
    expect(warningsAt(7)).toEqual([]);
    expect(engine.getState().encounter).toMatchObject({ visuals: { orbTile: [ORB_LANE.east - 4, ORB_LANE.y] } });
    expect(paintedWhileWarned - eastPaints(7)).toBe(1);
    expect(warningsAt(11)).toEqual([]);
    expect(warningsAt(12)).toEqual([[12, west]]);
    warningsAt(15);
    expect(engine.getState().encounter).toMatchObject({ visuals: { orbTile: [ORB_LANE.west, ORB_LANE.y] } });
  } finally {
    scene.dispose();
  }
});
