import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine, FrameSoundTracker } from '../../../audio';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { isSolHereditSnapshot } from '../../../core/encounters/snapshot';
import { type EncounterVisualEvent, isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import type { GameEvent } from '../../../core/events/types';
import { type ReplayDisplayFrame, ReplayRecorder, type ReplayRecorderData } from '../../../core/ReplayRecorder';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { startRun } from '../../../encounters/colosseum/waves/__tests__/waveRunHarness';
import { SOL_ARRIVAL_ORBIT_ANGLE, solArrivalFrame } from '../../../encounters/solHeredit/arrivalCutscene';
import { SOL_THRONE_RAISE } from '../../../encounters/solHeredit/constants';
import { SOL_HEREDIT_RENDER_CONFIG } from '../../../encounters/solHeredit/renderConfig';
import { SolHereditEncounter } from '../../../encounters/solHeredit/SolHereditEncounter';
import {
  BEES_NPC_ID,
  COLOSSEUM_SEQS,
  COLOSSEUM_SPOTANIMS,
  HEALING_TOTEM_NPC_ID,
  HEALING_TOTEM_PROJECTILE,
  SOL_ACTOR_ID,
  SOL_NPC_ID,
  SOL_SEATED_NPC_ID,
  SOL_SEATED_SIZE,
  SOLARFLARE_NPC_ID,
  WARBAND_BERSERKER_NPC_ID,
} from '../../../npcs/colosseum/constants';
import {
  COLOSSEUM_SPOT_ANIM_IDS,
  type ColosseumHeldOrb,
  colosseumBeamGraphics,
} from '../../../npcs/colosseum/visualEvents';
import { ReplayPresentationStateSchema } from '../../../replay/format/presentationFormat';
import { clipReplayData } from '../../../replay/replayClip';
import { SeqType } from '../../../rs/config/seqtype/SeqType';
import { encounterScene } from '../../../test/helpers/encounterScene';
import { LEGACY_SOL, legacySolRecording } from '../../../test/helpers/legacyEncounterRecordings';
import { validPresentationSample } from '../../../test/helpers/replayFixtures';
import {
  activeWindows,
  installSyntheticSpotAnims,
  observeScene,
  replayContextAt,
  SCENE_OPTIONS,
  type SceneObservation,
  syntheticNpcAssets,
  VIEWPORT,
} from '../../../test/helpers/sceneObservation';
import type { RestoredPresentation } from '../../../types/restoredPresentation';
import type { Coordinate, NpcState, SimulationState } from '../../../types/simulation';
import { perfFlags } from '../../../util/PerfFlags';
import type { Projection2D } from '../../core/camera';
import type { NpcMesh3DCommand } from '../../core/commands';
import { createSpotAnimMeshParts } from '../../effects/spotAnimMeshParts';
import { FLOOR_EFFECT_DEPTH_BIAS } from '../../effects/spotAnimRenderPolicy';
import { registerType, seed, typeEntry } from '../../npc/__tests__/npcFacingTestHarness';
import type { FrameClipRef, NpcAnimationSet } from '../../npc/animationTypes';
import { NpcAnimationController } from '../../npc/NpcAnimationController';
import { PRIMARY_NPC_ACTOR_ID } from '../../npc/NpcInstanceManager';
import {
  ColosseumSceneCompositor,
  type ColosseumSceneOptions,
  SEATED_SOL_RENDER_ACTOR_ID,
} from '../ColosseumSceneCompositor';
import type { SceneCompositor } from '../SceneCompositor';
import type { RenderContext } from '../types';

const projection: Projection2D = {
  tileToScreen: (tile) => tile,
  tileDeltaToScreen: (delta) => delta,
  screenToTile: () => null,
  tilePolygonScreen: () => [],
};
const scenes: ColosseumSceneCompositor[] = [];
const arena = getArenaConfig();
const unbounded = getArenaAllowUnboundedFallback();
const initialSkipTransparentSort = perfFlags.skipTransparentSort;
afterEach(() => {
  for (const scene of scenes) scene.dispose();
  scenes.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setArenaConfig(arena, unbounded);
  perfFlags.skipTransparentSort = initialSkipTransparentSort;
});

function clip(id: string, frameId: number): FrameClipRef {
  return {
    kind: 'frame',
    id,
    seqId: frameId,
    seqType: new SeqType(frameId, {
      name: 'test',
      game: 'oldschool',
      environment: 'test',
      revision: 0,
      timestamp: '',
      size: 0,
    }),
    frameIds: [frameId],
    frameLengths: [120],
  };
}

/**
 * Sol's scene with Sol seeded. `settled` (the default) settles every other declared asset as one the
 * cache could not supply, as a replay needs before it reconstructs; `pending` leaves the other NPC
 * types loading.
 */
function fixture(options?: ColosseumSceneOptions, assets: 'settled' | 'pending' = 'settled') {
  const scene = new ColosseumSceneCompositor(options);
  scenes.push(scene);
  scene.setEncounterRenderConfig(SOL_HEREDIT_RENDER_CONFIG);
  const manager = scene['npcInstanceManager'];
  seed(manager, {
    actorId: PRIMARY_NPC_ACTOR_ID,
    npcTypeId: SOL_NPC_ID,
    position: [30, 30],
    size: 5,
    facing: 0,
    rotationSpeed: 32,
  });
  const animationSet: NpcAnimationSet = {
    idle: clip('idle', 1),
    attackClips: { spear: clip('spear', 2), shield: clip('shield', 3), grapple: clip('grapple', 5) },
  };
  const controller = new NpcAnimationController({
    animationSet,
    modelAdapter: {
      resetPose() {},
      applyFrame() {},
      applySkeletal() {},
      applyFrameInterleaved() {},
      resize() {},
      commitPose() {},
    },
  });
  const instance = manager['instanceRegistry'].get(PRIMARY_NPC_ACTOR_ID);
  const type = manager['typeRegistry'].get(SOL_NPC_ID);
  if (!instance || !type) throw new Error('missing seeded actor');
  instance.animController = controller;
  type.animationSet = animationSet;
  if (assets === 'settled') {
    settleNpcTypes(scene);
    const effects = scene['spotAnimRenderer']['meshCache'];
    for (const spotAnimId of SOL_HEREDIT_RENDER_CONFIG.spotAnimIds ?? [])
      if (!effects.has(spotAnimId))
        effects.set(spotAnimId, { static: [], frames: [], frameLengths: [], frameStep: -1, heightOffset: 0 });
  }
  const engine = new SimulationEngine({ encounter: new SolHereditEncounter(7), combatSeed: 1 });
  const state = engine.getState();
  const context: RenderContext = {
    simulationState: state,
    events: [],
    interpolatedTick: 0,
    speedMultiplier: 1,
    options: {
      renderMode: '3d',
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
    },
    interaction: { hoveredTile: null, targetTile: null },
  };
  const draw = (tick: number, overrides: Partial<RenderContext> = {}) =>
    scene.build(
      {
        ...context,
        simulationState: { ...state, currentTick: Math.floor(tick) },
        interpolatedTick: tick,
        ...overrides,
      },
      projection,
      { width: 800, height: 600, dpr: 1 },
    );
  return { scene, manager, controller, draw, state, context, engine };
}

/** The fixture seeds only Sol; settle the other preloaded NPC types as failed loads so restorations can complete. */
function settleNpcTypes(scene: ColosseumSceneCompositor): void {
  for (const { npcTypeId } of SOL_HEREDIT_RENDER_CONFIG.preloadNpcTypes ?? []) {
    if (!scene.isNpcTypeLoaded(npcTypeId)) scene['failedNpcTypeLoadAttempts'].add(npcTypeId);
  }
}

function visual(overrides: Partial<EncounterVisualEvent> = {}): EncounterVisualEvent {
  return { type: 'encounter_visual', eventId: 1, tick: 0, animations: [], projectiles: [], graphics: [], ...overrides };
}

/** A recording installed in a recorder and exported again, as playback holds it. */
function reloaded(data: ReplayRecorderData): ReplayRecorderData {
  const recorder = new ReplayRecorder();
  recorder.load(data);
  return recorder.exportData();
}

function latestFrameAtTick(frames: readonly ReplayDisplayFrame[], tick: number): number {
  for (let index = frames.length - 1; index >= 0; index--) {
    if (frames[index].state.currentTick <= tick) return index;
  }
  return -1;
}

function recordSol(): ReplayRecorderData {
  const engine = new SimulationEngine({ encounter: new SolHereditEncounter(7), combatSeed: 1 });
  engine.setMechanicsConfig({ infiniteHealth: true });
  const recorder = new ReplayRecorder();
  recorder.startRun(engine.getRunConfig());
  recorder.recordPresentationState(1, 0, ReplayPresentationStateSchema.parse(validPresentationSample().state));
  for (let tick = 0; tick <= 16; tick++) {
    if (tick > 0) engine.advanceTick(engine.getState().playerPosition);
    const state = engine.getState();
    recorder.recordFrame(tick, state.playerPosition, state, engine.getLastTickEvents(), { recordedAtMs: tick * 600 });
  }
  return recorder.exportData();
}

describe('Colosseum presentation lifecycle', () => {
  it('keeps the real tick-8 spear pose and animation index through clipping, reloading and reclipping', () => {
    const source = recordSol();
    const before = structuredClone(source);
    const cue = source.frames[8]!.events.find(isEncounterVisualEvent);
    expect(cue).toMatchObject({
      tick: 8,
      animations: [{ actorId: SOL_ACTOR_ID, clipId: 'spear', delayCycles: 0 }],
    });
    const clip = clipReplayData(source, { startFrame: 9, endFrame: 13 });
    const loaded = reloaded(clip);
    const reclip = reloaded(clipReplayData(loaded, { startFrame: 1, endFrame: 4 }));
    const reference = fixture();
    const opening = fixture();
    const imported = fixture();
    const recut = fixture();
    const pose = (setup: ReturnType<typeof fixture>, data: ReplayRecorderData, tick: number) => {
      const throughFrameIndex = latestFrameAtTick(data.frames, tick);
      setup.draw(tick, {
        simulationState: data.frames[throughFrameIndex]!.state,
        replayHistory: { frames: data.frames, throughFrameIndex },
        timeline: { timelineKey: 'replay', paused: true },
      });
      expect(setup.scene['replayEffectIndex']?.cues.primaryTimeline(SOL_ACTOR_ID)).toBeDefined();
      return {
        clip: setup.controller['primaryTrack']?.clip.id,
        elapsed: setup.controller['primaryTrack']?.elapsedTicks,
        remainder: setup.controller['tickRemainderMs'],
      };
    };
    for (const tick of [9, 9.25, 10.5, 9.5]) {
      const expected = pose(reference, source, tick);
      expect(expected.clip).toBe('spear');
      expect(expected.elapsed).toBe(Math.floor((tick - 8) * 30));
      expect(pose(opening, clip, tick)).toEqual(expected);
      expect(pose(imported, loaded, tick)).toEqual(expected);
    }
    expect(pose(recut, reclip, 10.5)).toEqual(pose(reference, source, 10.5));
    for (const data of [clip, loaded, reclip]) {
      expect(
        data.frames[0]!.effectContext?.flatMap((frame) => frame.events).filter(
          (event) => event.eventId === cue?.eventId,
        ),
      ).toEqual([cue]);
    }
    expect(source).toEqual(before);
  });

  it('ignores malformed historical cues and deduplicates a cue repeated in the visible opening', () => {
    const source = recordSol();
    const cue = source.frames[8]!.events.find(isEncounterVisualEvent)!;
    const clip = clipReplayData(source, { startFrame: 9, endFrame: 13 });
    const frames: ReplayDisplayFrame[] = clip.frames.map((frame, index) =>
      index === 0
        ? {
            ...frame,
            events: [...frame.events, cue],
            effectContext: frame.effectContext!.map((context) => ({
              ...context,
              events: context.events.flatMap((event) =>
                isEncounterVisualEvent(event) ? [{ ...event, animations: null }, event] : [event],
              ),
            })),
          }
        : frame,
    );
    const { scene, controller, draw } = fixture();
    const history = { frames, throughFrameIndex: 0 };
    draw(9.5, { simulationState: frames[0]!.state, replayHistory: history });
    expect(controller['primaryTrack']?.clip.id).toBe('spear');
    expect(controller['primaryTrack']?.elapsedTicks).toBe(45);
    const sources = scene['replayEffectIndex']!.cues.primaryTimeline(SOL_ACTOR_ID)!['sources'];
    expect(sources).toHaveLength(1);
    expect(sources[0]?.frameIndex).toBeLessThan(0);
    expect(sources[0]?.tick).toBe(8);
  });

  it('retains real pre-cut spear ripples with their original identities and phases', () => {
    const source = recordSol();
    const cue = source.frames[11]!.events.find(isEncounterVisualEvent)!;
    expect(cue.graphics.length).toBeGreaterThan(0);
    const clip = reloaded(clipReplayData(source, { startFrame: 12, endFrame: 16 }));
    const reclip = reloaded(clipReplayData(clip, { startFrame: 1, endFrame: 4 }));
    const graphicsAt = (data: ReplayRecorderData, tick: number) => {
      const { scene, draw } = fixture();
      vi.spyOn(scene['spotAnimRenderer'], 'isLoaded').mockReturnValue(true);
      vi.spyOn(scene['spotAnimRenderer'], 'getFrameLengths').mockReturnValue([120]);
      const upsert = vi.spyOn(scene['spotAnimRenderer'], 'upsert');
      const throughFrameIndex = latestFrameAtTick(data.frames, tick);
      draw(tick, {
        simulationState: data.frames[throughFrameIndex]!.state,
        replayHistory: { frames: data.frames, throughFrameIndex },
        timeline: { timelineKey: 'replay', paused: true },
      });
      return upsert.mock.calls.map(([request]) => ({
        id: request.instanceId,
        spotAnimId: request.spotAnimId,
        lifecycle: request.lifecycle,
        position: request.transform.kind === 'dynamic' ? request.transform.resolve(0, 0, null)?.position : undefined,
      }));
    };
    for (const tick of [12, 12.25, 13.5]) {
      const expected = graphicsAt(source, tick);
      expect(expected).toHaveLength(cue.graphics.length);
      expect(new Set(expected.map(({ id }) => id)).size).toBe(cue.graphics.length);
      expect(expected.find(({ id }) => id === `cue-${cue.eventId}-graphic-0`)?.lifecycle).toMatchObject({
        startTick: 11 + cue.graphics[0]!.delayCycles / 30,
      });
      expect(graphicsAt(clip, tick)).toEqual(expected);
      if (tick >= 13) expect(graphicsAt(reclip, tick)).toEqual(expected);
    }
  });

  it('does not leak already-indexed visible cues across a rewind or held-frame cutoff', () => {
    const source = recordSol();
    const { scene, controller, draw } = fixture();
    vi.spyOn(scene['spotAnimRenderer'], 'isLoaded').mockReturnValue(true);
    vi.spyOn(scene['spotAnimRenderer'], 'getFrameLengths').mockReturnValue([120]);
    const upsert = vi.spyOn(scene['spotAnimRenderer'], 'upsert');
    const seek = (tick: number, throughFrameIndex: number) =>
      draw(tick, {
        simulationState: source.frames[throughFrameIndex]!.state,
        replayHistory: { frames: source.frames, throughFrameIndex },
        timeline: { timelineKey: 'replay', paused: true },
      });
    seek(15.5, 15);
    expect(controller['primaryTrack']?.clip.id).toBe('shield');
    seek(9.5, 9);
    expect(controller['primaryTrack']?.clip.id).toBe('spear');
    expect(controller['primaryTrack']?.elapsedTicks).toBe(45);
    upsert.mockClear();
    seek(12.5, 9);
    expect(upsert).not.toHaveBeenCalled();
    seek(15.5, 9);
    expect(controller['primaryTrack']).toBeNull();
  });

  it('does not leak already-indexed cues across a rewind or held-frame cutoff in a clip', () => {
    const source = recordSol();
    const clip = reloaded(clipReplayData(source, { startFrame: 9, endFrame: 16 }));
    const { scene, controller, draw } = fixture();
    vi.spyOn(scene['spotAnimRenderer'], 'isLoaded').mockReturnValue(true);
    vi.spyOn(scene['spotAnimRenderer'], 'getFrameLengths').mockReturnValue([120]);
    const upsert = vi.spyOn(scene['spotAnimRenderer'], 'upsert');
    const seek = (tick: number, throughFrameIndex: number) =>
      draw(tick, {
        simulationState: clip.frames[throughFrameIndex]!.state,
        replayHistory: { frames: clip.frames, throughFrameIndex },
        timeline: { timelineKey: 'replay', paused: true },
      });
    seek(15.5, 6);
    expect(controller['primaryTrack']?.clip.id).toBe('shield');
    seek(9.5, 0);
    expect(controller['primaryTrack']?.clip.id).toBe('spear');
    expect(controller['primaryTrack']?.elapsedTicks).toBe(45);
    upsert.mockClear();
    seek(12.5, 0);
    expect(upsert).not.toHaveBeenCalled();
    seek(15.5, 0);
    expect(controller['primaryTrack']).toBeNull();
  });

  it('passes the snapshot tick separately from the replay presentation cycle to the NPC sampler', () => {
    const { scene, manager, state } = fixture();
    const sync = vi.spyOn(manager, 'syncInstances');
    scene['npcInterpFraction'] = 0.5;
    scene['primaryCycle'] = 3000;
    scene['syncNpcInstances'](state.npcs, false, { ...state, currentTick: 11 });
    expect(sync).toHaveBeenCalledWith(expect.any(Array), 0.5, 3000, 11);
  });

  it.each(['live', 'replay'])('follows the rendered Sol center, terrain and facing in %s', (mode) => {
    const { scene, manager, draw, state } = fixture();
    const terrain = Array.from({ length: 65 }, () => new Int32Array(65).fill(-256));
    scene['terrainHeights'] = terrain;
    manager.setTerrainHeights(terrain);
    vi.spyOn(scene['spotAnimRenderer'], 'isLoaded').mockReturnValue(true);
    vi.spyOn(scene['spotAnimRenderer'], 'getFrameLengths').mockReturnValue([120]);
    const upsert = vi.spyOn(scene['spotAnimRenderer'], 'upsert');
    const event: GameEvent = {
      type: 'encounter_visual',
      eventId: 1,
      tick: 0,
      animations: [],
      projectiles: [],
      graphics: [{ spotAnimId: 2668, target: { kind: 'attached', actorId: SOL_ACTOR_ID }, delayCycles: 0, height: 0 }],
    };
    const moving = {
      ...state,
      npcs: state.npcs.map((npc) => ({
        ...npc,
        previousPosition: [30, 30] satisfies [number, number],
        position: [32, 32] satisfies [number, number],
      })),
    };
    const frames = [{ state: moving, events: [event] }];

    draw(0.5, {
      simulationState: moving,
      events: [event],
      ...(mode === 'replay' ? { replayHistory: { frames, throughFrameIndex: 0 } } : {}),
    });

    const source = upsert.mock.lastCall?.[0].transform;
    const resolved = source?.kind === 'dynamic' ? source.resolve(0, 0.5, terrain) : null;
    const matrix = manager.getModelMatrix(PRIMARY_NPC_ACTOR_ID);
    expect(resolved?.position).toEqual([33.5, 33.5, 2]);
    expect(matrix).not.toBeNull();
    expect(resolved?.position).toEqual(matrix && [matrix[12], matrix[13], matrix[14]]);
    expect(resolved?.yaw2048).toBeCloseTo(matrix ? (Math.atan2(matrix[8], matrix[0]) * 2048) / (2 * Math.PI) : 0);
  });

  it('draws floor tile effects as ground graphics, raised ones with the floor bias, and effects riding Sol unbiased', () => {
    const { scene, draw } = fixture();
    vi.spyOn(scene['spotAnimRenderer'], 'isLoaded').mockReturnValue(true);
    vi.spyOn(scene['spotAnimRenderer'], 'getFrameLengths').mockReturnValue([120]);
    const upsert = vi.spyOn(scene['spotAnimRenderer'], 'upsert');
    const tile: { kind: 'tile'; position: [number, number] } = { kind: 'tile', position: [30, 30] };
    const event: GameEvent = {
      type: 'encounter_visual',
      eventId: 1,
      tick: 0,
      animations: [],
      projectiles: [],
      graphics: [
        { spotAnimId: 2668, target: { kind: 'attached', actorId: SOL_ACTOR_ID }, delayCycles: 0, height: 0 },
        { spotAnimId: COLOSSEUM_SPOTANIMS.solMelee[0], target: tile, delayCycles: 0, height: 0 },
        { spotAnimId: COLOSSEUM_SPOTANIMS.beeJarImpact, target: tile, delayCycles: 0, height: 1 },
        { spotAnimId: COLOSSEUM_SPOTANIMS.solMelee[1], target: tile, delayCycles: 0, height: 1 },
      ],
    };
    draw(0, { events: [event] });
    const requests = new Map(upsert.mock.calls.map(([request]) => [request.instanceId, request]));
    expect(requests.get('cue-1-graphic-0')).toMatchObject({ style: undefined, heightOffsetMode: 'actor' });
    // Sol's melee puffs may also be left out of views that cannot see them (an iOS-only view).
    expect(requests.get('cue-1-graphic-1')).toMatchObject({
      style: { cullOutsideView: true, ground: true },
      heightOffsetMode: 'sequence',
    });
    // The bee jar's impact is sent a unit up, its disc a unit under the floor.
    expect(requests.get('cue-1-graphic-2')).toMatchObject({
      style: { depthBias: FLOOR_EFFECT_DEPTH_BIAS },
      heightOffsetMode: 'actor',
    });
    expect(requests.get('cue-1-graphic-3')?.style).toEqual({
      depthBias: FLOOR_EFFECT_DEPTH_BIAS,
      cullOutsideView: true,
    });
  });

  it('opts Sol into the floor depth bias his shield slam needs', () => {
    const sol = SOL_HEREDIT_RENDER_CONFIG.preloadNpcTypes?.find((type) => type.npcTypeId === SOL_NPC_ID);
    expect(sol?.depthBias).toBe(FLOOR_EFFECT_DEPTH_BIAS);
  });

  it.each(['live', 'replay'] as const)('inherits shared model culling for tile and actor graphics in %s', (mode) => {
    const { scene, draw, state } = fixture();
    const renderer = scene['spotAnimRenderer'];
    const terrain = Array.from({ length: 65 }, () => new Int32Array(65).fill(-256));
    scene['terrainHeights'] = terrain;
    perfFlags.skipTransparentSort = true;
    const graphics = [
      COLOSSEUM_SPOTANIMS.crystalCharge[0],
      COLOSSEUM_SPOTANIMS.crystalFire[0],
      COLOSSEUM_SPOTANIMS.solMelee[0],
    ].map((spotAnimId) => ({
      spotAnimId,
      target: { kind: 'tile' as const, position: [30, 30] as [number, number] },
      delayCycles: 3,
      height: 128,
    }));
    const parts = new Map<number, ReturnType<typeof createSpotAnimMeshParts>>(
      graphics.map(({ spotAnimId }) => {
        const meshParts = createSpotAnimMeshParts(`graphic-style-${spotAnimId}`, {
          positions: new Float32Array([-32, 0, 0, 32, 0, 0, 0, 0, 32, -32, 0, 32, 32, 0, 32, 0, 0, 64]),
          hslColors: new Float32Array([9176, 9176, 9176, 8150, 8150, 8150]),
          alphas: new Float32Array([1, 1, 1, 0.5, 0.5, 0.5]),
          faceBias: new Float32Array(6),
          modelFaceIndices: new Uint32Array([0, 1]),
        });
        renderer['meshCache'].set(spotAnimId, {
          static: [],
          frames: [meshParts],
          frameLengths: [120],
          frameStep: -1,
          heightOffset: 99,
        });
        return [spotAnimId, meshParts] as const;
      }),
    );
    const attachedId = COLOSSEUM_SPOTANIMS.crystalCharge[0];
    const event = visual({
      graphics: [
        ...graphics,
        { spotAnimId: attachedId, target: { kind: 'attached', actorId: SOL_ACTOR_ID }, delayCycles: 3, height: 0 },
      ],
    });
    const upsert = vi.spyOn(renderer, 'upsert');
    const replay =
      mode === 'replay' ? { replayHistory: { frames: [{ state, events: [event] }], throughFrameIndex: 0 } } : {};

    draw(0, { events: [event], ...replay });
    expect(upsert).not.toHaveBeenCalled();
    const queue = draw(0.5, replay);

    const meshes = queue.commands.filter(
      (command): command is NpcMesh3DCommand =>
        command.kind === 'mesh3d' && command.meshId.startsWith('graphic-style-'),
    );
    expect(meshes).toHaveLength(event.graphics.length * 2);
    for (const [index, cue] of event.graphics.entries()) {
      const request = upsert.mock.calls.find(([value]) => value.instanceId === `cue-1-graphic-${index}`)?.[0];
      expect(request?.style).toEqual(
        cue.target.kind === 'attached'
          ? undefined
          : {
              depthBias: FLOOR_EFFECT_DEPTH_BIAS,
              ...((COLOSSEUM_SPOTANIMS.solMelee as readonly number[]).includes(cue.spotAnimId)
                ? { cullOutsideView: true }
                : {}),
            },
      );
      expect(request).toMatchObject({
        lifecycle: { kind: 'oneShot', startTick: 3 / 30, durationTicks: 120 / 30 },
        heightOffsetMode: 'actor',
      });
      if (cue.target.kind === 'tile') {
        expect(request?.transform.kind === 'dynamic' ? request.transform.resolve(0, 0.5, terrain) : null).toEqual({
          position: [30.5, 30.5, 3],
        });
      }
      const [opaque, alpha] = meshes.slice(index * 2, index * 2 + 2);
      expect([opaque.cullFace, alpha.cullFace]).toEqual(['back', 'back']);
      expect([opaque.depth, alpha.depth]).toEqual(['readwrite', 'read']);
      expect([opaque.blend, alpha.blend]).toEqual([undefined, 'normal']);
      expect([opaque.animated, alpha.animated]).toEqual([false, false]);
      for (const [partIndex, command] of [opaque, alpha].entries()) {
        const source = parts.get(cue.spotAnimId)?.[partIndex];
        expect(command.positions).toBe(source?.positions);
        expect(command.perVertexAlphas).toBe(source?.perVertexAlphas);
        expect(command.perVertexHslColors).toBe(source?.perVertexHslColors);
        expect(command.depthBias).toBe(cue.target.kind === 'attached' ? undefined : FLOOR_EFFECT_DEPTH_BIAS);
      }
    }
    expect(perfFlags.skipTransparentSort).toBe(true);
  });

  it('removes attached effects on despawn and accepts their IDs after reset', () => {
    const { scene, draw, state } = fixture();
    vi.spyOn(scene['spotAnimRenderer'], 'isLoaded').mockReturnValue(true);
    vi.spyOn(scene['spotAnimRenderer'], 'getFrameLengths').mockReturnValue([120]);
    const upsert = vi.spyOn(scene['spotAnimRenderer'], 'upsert');
    const despawn = vi.spyOn(scene['spotAnimRenderer'], 'despawn');
    const event: GameEvent = {
      type: 'encounter_visual',
      eventId: 1,
      tick: 0,
      animations: [],
      projectiles: [],
      graphics: [{ spotAnimId: 2668, target: { kind: 'attached', actorId: SOL_ACTOR_ID }, delayCycles: 0, height: 0 }],
    };
    draw(0, { events: [event] });
    expect(upsert).toHaveBeenCalled();
    upsert.mockClear();

    draw(0.5, {
      simulationState: { ...state, npcs: [] },
      events: [{ type: 'actor_despawned', eventId: 2, tick: 0, actorId: SOL_ACTOR_ID }],
    });

    expect(despawn).toHaveBeenCalledWith('cue-1-graphic-0');
    expect(upsert).not.toHaveBeenCalled();
    scene.resetIntroState();
    draw(0, { events: [event] });
    expect(upsert).toHaveBeenCalled();
  });

  it('hides attached replay effects for absent actors and restores them on rewind', () => {
    const { scene, draw, state } = fixture();
    vi.spyOn(scene['spotAnimRenderer'], 'isLoaded').mockReturnValue(true);
    vi.spyOn(scene['spotAnimRenderer'], 'getFrameLengths').mockReturnValue([120]);
    const upsert = vi.spyOn(scene['spotAnimRenderer'], 'upsert');
    const event = visual({
      graphics: [{ spotAnimId: 2668, target: { kind: 'attached', actorId: SOL_ACTOR_ID }, delayCycles: 0, height: 0 }],
    });
    const absent = { ...state, currentTick: 1, npcs: [] };
    const frames = [
      { state, events: [event] },
      { state: absent, events: [] },
    ];

    draw(1, { simulationState: absent, replayHistory: { frames, throughFrameIndex: 1 } });

    expect(upsert).not.toHaveBeenCalled();
    draw(0.5, { replayHistory: { frames, throughFrameIndex: 0 } });
    expect(upsert.mock.lastCall?.[0].spotAnimId).toBe(2668);
  });

  // A queued death reports alive: false from its killing tick but keeps that tick's swing (B:3356), and
  // stands until its death animation; an NPC already past it (or with no delay) plays nothing.
  it.each([
    { deathAnimationTick: 1, swings: true },
    { deathAnimationTick: undefined, swings: false },
  ])('plays a swing cued on the killing tick when the death animation is at $deathAnimationTick', ({
    deathAnimationTick,
    swings,
  }) => {
    const { controller, draw, state } = fixture();
    const killed = {
      ...state,
      npcs: state.npcs.map((npc) => ({
        ...npc,
        alive: false,
        hp: 0,
        despawnTick: 0,
        ...(deathAnimationTick === undefined ? {} : { deathAnimationTick }),
      })),
    };
    const swing = visual({ animations: [{ actorId: SOL_ACTOR_ID, clipId: 'spear', delayCycles: 0 }] });

    draw(0, { simulationState: killed, events: [swing] });
    draw(0.5, { simulationState: killed });

    expect(controller['primaryTrack']?.clip.id === 'spear').toBe(swings);
  });

  it('applies multiple due cues chronologically with fractional phase', () => {
    const { controller, draw } = fixture();
    draw(0, {
      events: [
        visual({
          animations: [
            { actorId: SOL_ACTOR_ID, clipId: 'spear', delayCycles: 2 },
            { actorId: SOL_ACTOR_ID, clipId: 'shield', delayCycles: 8 },
          ],
        }),
      ],
    });
    draw(10.5 / 30);
    expect(controller['primaryTrack']?.clip.id).toBe('shield');
    expect(controller['primaryTrack']?.elapsedTicks).toBe(2);
    expect(controller['tickRemainderMs']).toBeCloseTo(10);
  });

  it('uses only displayed elapsed time regardless of rate or held frame', () => {
    const { controller, draw } = fixture();
    draw(0, { events: [visual({ animations: [{ actorId: SOL_ACTOR_ID, clipId: 'spear', delayCycles: 0 }] })] });
    draw(0.5, { speedMultiplier: 3 });
    draw(0.5, { timeline: { timelineKey: 'live', paused: true } });
    expect(controller['primaryTrack']?.elapsedTicks).toBe(15);
  });

  it('advances Sol exactly once when restored history hands off 150 ms after GO', () => {
    const { scene, engine, manager, controller, draw, state } = fixture();
    settleNpcTypes(scene);
    vi.spyOn(scene['spotAnimRenderer'], 'isLoaded').mockReturnValue(true);
    const event = visual({ animations: [{ actorId: SOL_ACTOR_ID, clipId: 'spear', delayCycles: 0 }] });
    const restoration: RestoredPresentation = {
      engine,
      tick: 0,
      timeMs: 600,
      history: { frames: [{ state, events: [event] }], throughFrameIndex: 0 },
    };
    for (let frame = 0; frame < 3; frame++)
      draw(1, {
        simulationState: state,
        events: [event],
        restoredPresentation: restoration,
        frameDeltaMs: 0,
        timeline: { timelineKey: 'restored-sol', paused: true, timeMs: 600 },
      });
    expect(controller['primaryTrack']?.elapsedTicks).toBe(30);
    const advance = vi.spyOn(manager, 'updateAnimations');
    draw(1.25, {
      events: [],
      restoredPresentation: restoration,
      frameDeltaMs: 150,
      timeline: { timelineKey: 'restored-sol', paused: false, timeMs: 750 },
    });
    expect(scene['replayEffectIndex']).toBeUndefined();
    expect(advance.mock.calls.reduce((total, [delta, speed]) => total + delta * speed, 0)).toBeCloseTo(150);
    expect(controller['primaryTrack']?.elapsedTicks).toBe(37);
    expect(controller['tickRemainderMs']).toBeCloseTo(10);
    expect(controller['primaryTrack']?.clip.id).toBe('spear');
  });

  it('starts a delayed grapple after restored history first initializes partway through a newer live tick', () => {
    const tick = 1;
    const live = fixture();
    const restored = fixture();
    settleNpcTypes(restored.scene);
    vi.spyOn(restored.scene['spotAnimRenderer'], 'isLoaded').mockReturnValue(true);
    // Sol's production grapple cue: emitted on tick T+1, its telegraph starts one tick later.
    const grapple = visual({
      eventId: 5,
      tick: tick + 1,
      animations: [{ actorId: SOL_ACTOR_ID, clipId: 'grapple', delayCycles: 30 }],
    });
    const frames: ReplayDisplayFrame[] = [0, 1, 2].map((currentTick) => ({
      state: { ...live.state, currentTick },
      events: currentTick === tick + 1 ? [grapple] : [],
    }));
    // Completed tick T is restored, but the first render (or asset settle) lands during T+1.
    const restoration: RestoredPresentation = {
      engine: restored.engine,
      tick,
      timeMs: (tick + 1) * 600,
      history: { frames, throughFrameIndex: tick },
    };
    const restoredDraw = (at: number, events: GameEvent[]) =>
      restored.draw(at, {
        events,
        restoredPresentation: restoration,
        frameDeltaMs: 150,
        timeline: { timelineKey: 'restored-sol', paused: false, timeMs: at * 600 },
      });
    restoredDraw(tick + 1.25, [grapple]);
    expect(restored.scene['replayEffectIndex']).toBeDefined();
    restoredDraw(tick + 1.5, [grapple]);
    expect(restored.scene['replayEffectIndex']).toBeUndefined();
    live.draw(tick + 1, { events: [grapple] });
    live.draw(tick + 1.25, { events: [grapple] });
    live.draw(tick + 1.5, { events: [grapple] });
    for (const at of [tick + 2, tick + 2.25, tick + 2.5]) {
      live.draw(at);
      restoredDraw(at, []);
      expect(live.controller['primaryTrack']?.clip.id).toBe('grapple');
      expect(restored.controller['primaryTrack']?.clip.id).toBe('grapple');
      expect(restored.controller['primaryTrack']?.elapsedTicks).toBe(live.controller['primaryTrack']?.elapsedTicks);
      expect(restored.controller['tickRemainderMs']).toBeCloseTo(live.controller['tickRemainderMs']);
    }
  });

  it.each([
    'live',
    'replay',
  ])('bounds catch-up work when %s presentation time runs far past a held snapshot', (mode) => {
    const { scene, manager, controller, draw, state } = fixture();
    const event = visual({ animations: [{ actorId: SOL_ACTOR_ID, clipId: 'spear', delayCycles: 0 }] });
    const replay =
      mode === 'replay'
        ? {
            replayHistory: { frames: [{ state, events: [event] }], throughFrameIndex: 0 },
            timeline: { timelineKey: 'replay', paused: false },
          }
        : {};
    draw(0.5, { events: [event], ...replay });
    expect(controller['primaryTrack']?.clip.id).toBe('spear');
    const update = vi.spyOn(manager, 'updateAnimations');

    // A one-frame recording whose cursor sits ~1e12 ms out holds tick 0 the whole way.
    const timeMs = 6e11;
    draw(timeMs / 600, {
      simulationState: state,
      ...replay,
      ...(mode === 'replay' ? { timeline: { timelineKey: 'replay', paused: false, timeMs } } : {}),
    });

    expect(scene['lastDiscontinuityReason']).toBeNull();
    expect(update.mock.calls.length).toBeLessThanOrEqual(100);
    expect(scene['npcAnimationCycle']).toBe(timeMs / 20);
    expect(controller['primaryTrack']).toBeNull();
    expect(controller['tickRemainderMs']).toBeLessThan(20);
    expect(Number.isFinite(controller['baseTrack']?.elapsedTicks)).toBe(true);
  });

  // Facing and clips share one NPC clock: the displayed cycle. A held snapshot's tick plus its clamped
  // interpolation would stop turning one tick past the snapshot while the clips run on.
  it.each([
    'live',
    'replay',
  ])('turns Sol by exactly the cycles the NPC clock advances in %s, past a held snapshot too', (mode) => {
    const { scene, manager, draw, state } = fixture();
    const frames = [{ state, events: [] }];
    const replay = (timeMs: number) =>
      mode === 'replay'
        ? {
            replayHistory: { frames, throughFrameIndex: 0 },
            timeline: { timelineKey: 'replay', paused: false, timeMs },
          }
        : {};
    draw(0.5, { simulationState: state, ...replay(300) });
    const start = scene['npcAnimationCycle'];
    expect(start).toBe(15);
    const facing = vi.spyOn(manager, 'updateNpcVisualFacing');
    for (const timeMs of [600, 900, 1200, 1500]) draw(timeMs / 600, { simulationState: state, ...replay(timeMs) });

    expect(scene['npcAnimationCycle']).toBe(75);
    const turnedMs = facing.mock.calls.reduce((total, [, deltaMs]) => total + deltaMs, 0);
    expect(turnedMs).toBe((75 - 15) * 20);
  });

  it('accepts reused event IDs after reset instead of retaining the old cue', () => {
    const { scene, controller, draw } = fixture();
    draw(0, { events: [visual({ animations: [{ actorId: SOL_ACTOR_ID, clipId: 'spear', delayCycles: 20 }] })] });
    scene.resetIntroState();
    draw(0, { events: [visual({ animations: [{ actorId: SOL_ACTOR_ID, clipId: 'shield', delayCycles: 0 }] })] });
    draw(0.8);
    expect(controller['primaryTrack']?.clip.id).toBe('shield');
  });

  it.each([0, 128])('places graphics at world height with height offset %s and removes expired instances', (height) => {
    const { scene, draw } = fixture();
    scene['terrainHeights'] = Array.from({ length: 65 }, () => new Int32Array(65).fill(-256));
    vi.spyOn(scene['spotAnimRenderer'], 'isLoaded').mockReturnValue(true);
    vi.spyOn(scene['spotAnimRenderer'], 'getFrameLengths').mockReturnValue([30]);
    const upsert = vi.spyOn(scene['spotAnimRenderer'], 'upsert');
    const despawn = vi.spyOn(scene['spotAnimRenderer'], 'despawn');
    draw(0, {
      events: [
        visual({ graphics: [{ spotAnimId: 1, target: { kind: 'tile', position: [30, 30] }, delayCycles: 0, height }] }),
      ],
    });
    const transform = upsert.mock.calls[0]?.[0].transform;
    expect(transform?.kind === 'dynamic' ? transform.resolve(0, 0, null)?.position : undefined).toEqual([
      30.5,
      30.5,
      2 + height / 128,
    ]);
    draw(1);
    expect(despawn).toHaveBeenCalledWith('cue-1-graphic-0');
  });

  it.each([0.5, 2, 0.25])('restores a mid-telegraph pose at replay tick %s', (tick) => {
    const { scene, controller, draw, state } = fixture();
    const event = visual({ animations: [{ actorId: SOL_ACTOR_ID, clipId: 'shield', delayCycles: 3 }] });
    const frames: ReplayDisplayFrame[] = [0, 1, 2].map((currentTick) => ({
      state: { ...state, currentTick },
      events: currentTick === 0 ? [event] : [],
    }));
    vi.spyOn(scene['spotAnimRenderer'], 'isLoaded').mockReturnValue(true);
    draw(tick, {
      replayHistory: { frames, throughFrameIndex: Math.floor(tick) },
      timeline: { timelineKey: 'replay', paused: true },
    });
    expect(controller['primaryTrack']?.clip.id).toBe('shield');
    expect(controller['primaryTrack']?.elapsedTicks).toBe(Math.floor(tick * 30 - 3));
  });

  it('removes actor presentation when the actor despawns', () => {
    const { manager, draw } = fixture();
    const remove = vi.spyOn(manager, 'removePresentation');
    const events: GameEvent[] = [{ type: 'actor_despawned', eventId: 2, tick: 0, actorId: 'crystal' }];
    draw(0, { events });
    expect(remove).toHaveBeenCalledWith('crystal');
  });

  it.each([
    false,
    true,
  ])('reconstructs graphics across rewind, forward seek, and same-tick history replacement (attached=%s)', (attached) => {
    const { scene, draw, state } = fixture();
    vi.spyOn(scene['spotAnimRenderer'], 'isLoaded').mockReturnValue(true);
    vi.spyOn(scene['spotAnimRenderer'], 'getFrameLengths').mockReturnValue([60]);
    const upsert = vi.spyOn(scene['spotAnimRenderer'], 'upsert');
    const despawn = vi.spyOn(scene['spotAnimRenderer'], 'despawn');
    const event = visual({
      graphics: [
        attached
          ? { spotAnimId: 2668, target: { kind: 'attached', actorId: SOL_ACTOR_ID }, delayCycles: 6, height: 0 }
          : { spotAnimId: 1, target: { kind: 'tile', position: [30, 30] }, delayCycles: 6, height: 0 },
      ],
    });
    const frames: ReplayDisplayFrame[] = [0, 1, 2, 3].map((currentTick) => ({
      state: { ...state, currentTick },
      events: currentTick === 0 ? [event] : [],
    }));
    const seek = (tick: number) =>
      draw(tick, {
        replayHistory: { frames, throughFrameIndex: Math.floor(tick) },
        timeline: { timelineKey: 'replay', paused: true },
      });
    seek(1);
    expect(upsert.mock.lastCall?.[0].lifecycle).toEqual({ kind: 'oneShot', startTick: 0.2, durationTicks: 2 });
    seek(3);
    expect(despawn).toHaveBeenCalledWith('cue-1-graphic-0');
    upsert.mockClear();
    seek(0.5);
    expect(upsert).toHaveBeenCalled();
    upsert.mockClear();
    draw(0.5, {
      replayHistory: { frames: [{ state, events: [] }], throughFrameIndex: 0 },
      timeline: { timelineKey: 'replay', paused: true },
    });
    expect(upsert).not.toHaveBeenCalled();
  });

  it.each(['live', 'takeover'])('clears replay cues on %s entry and accepts reused IDs', (timelineKey) => {
    const { controller, draw, state } = fixture();
    const frames = [
      { state, events: [visual({ animations: [{ actorId: SOL_ACTOR_ID, clipId: 'spear', delayCycles: 0 }] })] },
    ];
    draw(0.5, { replayHistory: { frames, throughFrameIndex: 0 }, timeline: { timelineKey: 'replay', paused: true } });
    draw(0.5, {
      timeline: { timelineKey, paused: false },
      events: [visual({ animations: [{ actorId: SOL_ACTOR_ID, clipId: 'shield', delayCycles: 0 }] })],
    });
    expect(controller['primaryTrack']?.clip.id).toBe('shield');
  });

  it('retries unavailable graphic metadata on a held replay frame without changing its origin', () => {
    const { scene, draw, state } = fixture();
    const loaded = vi.spyOn(scene['spotAnimRenderer'], 'isLoaded').mockReturnValue(false);
    const lengths = vi.spyOn(scene['spotAnimRenderer'], 'getFrameLengths').mockReturnValue(undefined);
    const upsert = vi.spyOn(scene['spotAnimRenderer'], 'upsert');
    const replayHistory = {
      frames: [
        {
          state,
          events: [
            visual({
              graphics: [{ spotAnimId: 1, target: { kind: 'tile', position: [30, 30] }, delayCycles: 3, height: 0 }],
            }),
          ],
        },
      ],
      throughFrameIndex: 0,
    };
    draw(0.5, { replayHistory });
    expect(upsert).not.toHaveBeenCalled();
    loaded.mockReturnValue(true);
    lengths.mockReturnValue([60]);
    draw(0.5, { replayHistory });
    expect(upsert.mock.lastCall?.[0].lifecycle).toEqual({ kind: 'oneShot', startTick: 0.1, durationTicks: 2 });
  });

  it('wires frame sounds and silently synchronizes them during seeks and pauses', () => {
    const engine = new AudioEngine();
    const tracker = new FrameSoundTracker(engine);
    const scene = encounterScene('sol_heredit', ColosseumSceneCompositor, { frameSoundTracker: tracker });
    scenes.push(scene);
    const update = vi.spyOn(tracker, 'update');
    const silent = vi.spyOn(tracker, 'silentSync');
    const reset = vi.spyOn(tracker, 'reset');
    const { context: input } = fixture();
    scene.build(input, projection, { width: 800, height: 600, dpr: 1 });
    expect(update).toHaveBeenCalledOnce();
    scene.build({ ...input, timeline: { timelineKey: 'replay', paused: true } }, projection, {
      width: 800,
      height: 600,
      dpr: 1,
    });
    expect(silent).toHaveBeenCalledOnce();
    scene.resetIntroState();
    expect(reset).toHaveBeenCalled();
    engine.dispose();
  });

  it('restores the same pose through continuous replay, forward seeks, and fractional rewinds', () => {
    const { controller, draw, state } = fixture();
    const frames: ReplayDisplayFrame[] = Array.from({ length: 7 }, (_, currentTick) => ({
      state: { ...state, currentTick },
      events:
        currentTick === 0
          ? [
              visual({
                animations: [
                  { actorId: SOL_ACTOR_ID, clipId: 'spear', delayCycles: 2 },
                  { actorId: SOL_ACTOR_ID, clipId: 'shield', delayCycles: 8 },
                ],
              }),
            ]
          : [],
    }));
    const seek = (tick: number) =>
      draw(tick, {
        replayHistory: { frames, throughFrameIndex: Math.floor(tick) },
        timeline: { timelineKey: 'replay', paused: true },
      });
    seek(0);
    seek(0.5);
    expect(controller['primaryTrack']?.elapsedTicks).toBe(7);
    seek(3);
    expect(controller['primaryTrack']?.elapsedTicks).toBe(82);
    seek(3.5);
    seek(3.25);
    expect(controller['primaryTrack']?.elapsedTicks).toBe(89);
    seek(6);
    expect(controller['primaryTrack']).toBeNull();
    seek(0.5);
    expect(controller['primaryTrack']?.clip.id).toBe('shield');
    expect(controller['primaryTrack']?.elapsedTicks).toBe(7);
  });

  it.each([
    'continuous',
    'seek',
  ] as const)('restores a warbander’s kill-tick swing and delayed death across %s replay and rewind', (mode) => {
    const { manager, controller, draw, state } = fixture();
    const actorId = 'warbander';
    seed(manager, {
      actorId,
      npcTypeId: WARBAND_BERSERKER_NPC_ID,
      position: [30, 30],
      size: 1,
      facing: 0,
      rotationSpeed: 32,
    });
    const animationSet: NpcAnimationSet = {
      idle: clip('idle', 1),
      attackClips: { attack: clip('attack', 2) },
      death: clip('death', 4),
    };
    const makeController = () => new NpcAnimationController({ animationSet, modelAdapter: controller['modelAdapter'] });
    const instance = manager['instanceRegistry'].get(actorId);
    const type = manager['typeRegistry'].get(WARBAND_BERSERKER_NPC_ID);
    if (!instance || !type) throw new Error('missing seeded warbander');
    instance.animController = makeController();
    type.animationSet = animationSet;
    // The fixture has no cache models. Keep recreated instances animation-ready on a rewind,
    // without replacing the manager’s actual standing/death or timeline-restoration behavior.
    const createInstance = manager['createInstance'].bind(manager);
    manager['createInstance'] = (...args) => {
      const restored = createInstance(...args);
      if (restored.actorId === actorId) restored.animController = makeController();
      return restored;
    };
    const template = state.npcs[0];
    if (!template) throw new Error('missing snapshot template');
    const swing = visual({
      tick: 1,
      animations: [{ actorId, clipId: 'attack', delayCycles: 0 }],
    });
    const frames: ReplayDisplayFrame[] = Array.from({ length: 6 }, (_, currentTick) => ({
      state: {
        ...state,
        currentTick,
        npcs: [
          {
            ...template,
            id: actorId,
            npcTypeId: WARBAND_BERSERKER_NPC_ID,
            role: 'minion',
            size: 1,
            spawnTick: 0,
            alive: currentTick === 0,
            hp: currentTick === 0 ? 48 : 0,
            maxHp: 48,
            previousPosition: currentTick <= 1 ? [30, 30] : [31, 30],
            position: currentTick === 0 ? [30, 30] : [31, 30],
            ...(currentTick === 0 ? {} : { despawnTick: 1, deathAnimationTick: 4 }),
          },
        ],
      },
      events: currentTick === 1 ? [swing] : [],
    }));
    const display = (tick: number) => {
      draw(tick, {
        simulationState: frames[Math.floor(tick)]!.state,
        replayHistory: { frames, throughFrameIndex: Math.floor(tick) },
        timeline: { timelineKey: 'replay', paused: mode === 'seek' },
      });
    };
    const expectStanding = (tick: number) => {
      expect(manager.getDyingActorIds()).toEqual(new Set());
      const active = manager['instanceRegistry'].get(actorId)?.animController;
      expect(active?.getActiveState()).toBe('attack');
      expect(active?.getFrameState()?.seqId).toBe(2);
      expect(active?.['primaryTrack']?.elapsedTicks).toBe((tick - 1) * 30);
      expect(manager.getVisualPosition(actorId)).toEqual(tick === 1.5 ? [30.5, 30] : [31, 30]);
    };
    const expectDeath = (tick: number) => {
      expect(manager.getDyingActorIds()).toEqual(new Set([actorId]));
      const dying = manager['dyingInstances'].get(actorId);
      expect(dying?.deathTimerMs).toBe((tick - 4) * 600);
      expect(dying?.instance.animController?.getActiveState()).toBe('death');
      expect(dying?.instance.animController?.getFrameState()?.seqId).toBe(4);
      expect(dying?.instance.animController?.['primaryTrack']?.elapsedTicks).toBe((tick - 4) * 30);
    };

    if (mode === 'continuous') {
      for (let tick = 0; tick <= 4.5; tick += 0.5) {
        display(tick);
        if (tick === 1.5 || tick === 3.5) expectStanding(tick);
        if (tick === 4 || tick === 4.5) expectDeath(tick);
      }
    } else {
      display(1.5);
      expectStanding(1.5);
      display(4.5);
      expectDeath(4.5);
    }
    display(1.5);
    expectStanding(1.5);
    display(4);
    expectDeath(4);
    display(3.5);
    expectStanding(3.5);
  });

  it('reconstructs a dead actor at fractional death age rather than restarting it', () => {
    const { scene, manager, draw, state } = fixture();
    const type = manager['typeRegistry'].get(SOL_NPC_ID);
    if (!type?.animationSet) throw new Error('missing animation set');
    type.animationSet.death = clip('death', 4);
    type.bossDeathAnimationEnabled = true;
    const dead = {
      ...state,
      currentTick: 2,
      npcs: state.npcs.map((npc) => ({ ...npc, alive: false, hp: 0, despawnTick: 1 })),
    };
    const restore = vi.spyOn(manager, 'reconstructDyingInstance');
    draw(2.5, {
      simulationState: dead,
      replayHistory: { frames: [{ state: dead, events: [] }], throughFrameIndex: 0 },
    });
    expect(restore).toHaveBeenCalledWith(expect.objectContaining({ id: PRIMARY_NPC_ACTOR_ID }), 900);
    expect(scene['npcInstanceManager']['dyingInstances'].size).toBe(1);
  });
});

describe('Colosseum projectiles', () => {
  // The seer's captured cast: WARBAND_PROJECTILES.seer and its impact on the player.
  const cast = visual({
    projectiles: [
      {
        spotAnimId: COLOSSEUM_SPOTANIMS.warbandFireblast,
        sourcePosition: [20.5, 21.5],
        target: { kind: 'actor', actorId: 'player', size: 1, position: [20, 20] },
        startDelayCycles: 10,
        endDelayCycles: 30,
        slope: 16,
        startOffset: 64,
        startHeight: 172,
        endHeight: 124,
      },
    ],
    graphics: [
      {
        spotAnimId: COLOSSEUM_SPOTANIMS.fireblastImpact,
        target: { kind: 'attached', actorId: 'player' },
        delayCycles: 30,
        height: 124,
      },
    ],
  });
  const PROJECTILE = 'cue-1-projectile-0';

  function scene(assets: 'settled' | 'pending' = 'settled') {
    const setup = fixture(undefined, assets);
    const terrain = Array.from({ length: 65 }, () => new Int32Array(65).fill(-256));
    setup.scene['terrainHeights'] = terrain;
    vi.spyOn(setup.scene['spotAnimRenderer'], 'isLoaded').mockReturnValue(true);
    vi.spyOn(setup.scene['spotAnimRenderer'], 'getFrameLengths').mockReturnValue([30]);
    vi.spyOn(setup.scene['spotAnimRenderer'], 'getFrameStep').mockReturnValue(-1);
    const upsert = vi.spyOn(setup.scene['spotAnimRenderer'], 'upsert');
    const despawn = vi.spyOn(setup.scene['spotAnimRenderer'], 'despawn');
    const still = {
      ...setup.state,
      playerPosition: [20, 20] satisfies [number, number],
      playerPreviousPosition: [20, 20] satisfies [number, number],
      playerMovementPath: [],
    };
    const position = (instanceId: string) => {
      const transform = upsert.mock.calls
        .filter(([request]) => request.instanceId === instanceId)
        .at(-1)?.[0].transform;
      if (transform?.kind === 'static') return transform.value.position;
      return transform?.resolve(0, 0, terrain)?.position;
    };
    return { ...setup, upsert, despawn, still, position };
  }

  it('retains a pre-cut healing-totem flight through reloading and reclipping without duplicate cues', () => {
    const recorded = recordSol();
    const sol = recorded.frames[0]!.state.npcs.find((npc) => npc.id === SOL_ACTOR_ID)!;
    // Sol launches nothing himself; Totemic uses this production six-tick projectile cue.
    const heal = visual({
      eventId: 10000,
      projectiles: [
        {
          ...HEALING_TOTEM_PROJECTILE,
          sourcePosition: [sol.position[0] - 0.5, sol.position[1] - 0.5],
          target: { kind: 'actor', actorId: SOL_ACTOR_ID, position: sol.position, size: sol.size },
        },
      ],
    });
    const source = {
      ...recorded,
      frames: recorded.frames.map((frame, index) =>
        index === 0 ? { ...frame, events: [...frame.events, heal] } : frame,
      ),
    };
    const before = structuredClone(source);
    const clip = reloaded(clipReplayData(source, { startFrame: 3, endFrame: 7 }));
    const reclip = reloaded(clipReplayData(clip, { startFrame: 1, endFrame: 4 }));
    const id = 'cue-10000-projectile-0';
    const sample = (data: ReplayRecorderData, tick: number) => {
      const setup = scene();
      const throughFrameIndex = latestFrameAtTick(data.frames, tick);
      setup.draw(tick, {
        simulationState: data.frames[throughFrameIndex]!.state,
        replayHistory: { frames: data.frames, throughFrameIndex },
        timeline: { timelineKey: 'replay', paused: true },
      });
      const requests = setup.upsert.mock.calls.filter(([request]) => request.instanceId === id);
      expect(requests).toHaveLength(1);
      return { position: setup.position(id), lifecycle: requests[0]![0].lifecycle };
    };
    for (const tick of [3, 3.5, 4.25, 5.5]) {
      const expected = sample(source, tick);
      expect(expected.position).toHaveLength(3);
      expect(sample(clip, tick)).toEqual(expected);
      if (tick >= 4) expect(sample(reclip, tick)).toEqual(expected);
    }
    expect(
      reclip.frames[0]!.effectContext?.flatMap((frame) => frame.events).filter(
        (event) => event.eventId === heal.eventId,
      ),
    ).toEqual([heal]);
    expect(source).toEqual(before);
  });

  it('flies the cast from the seer to the player, then plays the impact on arrival', () => {
    const { draw, upsert, despawn, still, position } = scene();

    draw(0, { simulationState: still, events: [cast] });
    expect(upsert.mock.calls.some(([request]) => request.instanceId === PROJECTILE)).toBe(false);
    draw(0.5, { simulationState: still });
    const [x, y, z] = position(PROJECTILE) ?? [];
    expect(x).toBeCloseTo(20.5);
    expect(y).toBeGreaterThan(20.5);
    expect(y).toBeLessThan(21.5);
    expect(z).toBeGreaterThan(2 + 124 / 128);
    upsert.mockClear();

    draw(1, { simulationState: { ...still, currentTick: 1 } });

    expect(despawn).toHaveBeenCalledWith(PROJECTILE);
    expect(upsert.mock.calls.some(([request]) => request.instanceId === PROJECTILE)).toBe(false);
    expect(upsert.mock.lastCall?.[0].spotAnimId).toBe(COLOSSEUM_SPOTANIMS.fireblastImpact);
    expect(position('cue-1-graphic-0')).toEqual([20.5, 20.5, 2 + 124 / 128]);
  });

  it('reconstructs the same flight on replay seeks and drops it once landed', () => {
    const live = scene();
    live.draw(0, { simulationState: live.still, events: [cast] });
    live.draw(0.5, { simulationState: live.still });
    const { draw, upsert, despawn, still, position } = scene();
    const frames: ReplayDisplayFrame[] = [0, 1, 2].map((currentTick) => ({
      state: { ...still, currentTick },
      events: currentTick === 0 ? [cast] : [],
    }));
    const seek = (tick: number) =>
      draw(tick, {
        simulationState: frames[Math.floor(tick)]!.state,
        replayHistory: { frames, throughFrameIndex: Math.floor(tick) },
        timeline: { timelineKey: 'replay', paused: true },
      });
    const expectLivePosition = () => {
      const expected = live.position(PROJECTILE) ?? [];
      const actual = position(PROJECTILE) ?? [];
      expect(actual).toHaveLength(3);
      for (const [axis, value] of expected.entries()) expect(actual[axis]).toBeCloseTo(value, 9);
    };

    seek(0.5);
    expectLivePosition();
    seek(1.5);
    expect(despawn).toHaveBeenCalledWith(PROJECTILE);
    upsert.mockClear();
    seek(1.5);
    expect(upsert.mock.calls.some(([request]) => request.instanceId === PROJECTILE)).toBe(false);
    seek(0.5);
    expectLivePosition();
  });

  it('re-flies a restored totem flight toward a moving target from history, matching replay', () => {
    const heal = visual({
      eventId: 10,
      projectiles: [
        {
          ...HEALING_TOTEM_PROJECTILE,
          sourcePosition: [20.5, 30.5],
          target: { kind: 'actor', actorId: 'player', size: 1, position: [20, 20] },
        },
      ],
    });
    const id = 'cue-10-projectile-0';
    const replay = scene();
    const restored = scene();
    // The player runs east two tiles a tick from tick 3, while the six-tick flight is airborne.
    const frames: ReplayDisplayFrame[] = [0, 1, 2, 3, 4].map((currentTick) => {
      const from = currentTick < 3 ? 20 : 20 + (currentTick - 3) * 2;
      const to = currentTick < 3 ? 20 : from + 2;
      return {
        state: {
          ...replay.still,
          currentTick,
          playerPreviousPosition: [from, 20],
          playerMovementPath:
            currentTick < 3
              ? []
              : [
                  [from + 1, 20],
                  [to, 20],
                ],
          playerPosition: [to, 20],
        },
        events: currentTick === 0 ? [heal] : [],
      };
    });
    const timeMs = 5 * 600;
    replay.draw(5, {
      simulationState: frames[4]!.state,
      replayHistory: { frames, throughFrameIndex: 4 },
      timeline: { timelineKey: 'replay', paused: true, timeMs },
    });
    const restoration: RestoredPresentation = {
      engine: restored.engine,
      tick: 4,
      timeMs,
      history: { frames, throughFrameIndex: 4 },
    };
    restored.draw(5, {
      simulationState: frames[4]!.state,
      events: [],
      restoredPresentation: restoration,
      frameDeltaMs: 0,
      timeline: { timelineKey: 'restored-sol', paused: true, timeMs },
    });
    const expected = replay.position(id) ?? [];
    const actual = restored.position(id) ?? [];
    expect(expected).toHaveLength(3);
    expect(actual).toHaveLength(3);
    for (const [axis, value] of expected.entries()) expect(actual[axis]).toBeCloseTo(value, 9);
  });

  it('keeps a restored beam’s future segments and impact through the restored-to-live handoff', () => {
    const tick = 2;
    const base = tick * 30;
    const tiles: Coordinate[] = Array.from({ length: 13 }, (_, index) => [30, 20 + index]);
    const beam = visual({ eventId: 7, tick, graphics: colosseumBeamGraphics('north', tiles, 'fire') });
    const impact = `cue-7-graphic-${tiles.length}`;
    const live = scene();
    const restored = scene();
    settleNpcTypes(restored.scene);
    const drawn = (setup: ReturnType<typeof scene>, draw: () => void) => {
      setup.upsert.mockClear();
      draw();
      return setup.upsert.mock.calls.map(([request]) => request.instanceId).sort();
    };
    const frames: ReplayDisplayFrame[] = [0, 1, 2].map((currentTick) => ({
      state: { ...live.state, currentTick },
      events: currentTick === tick ? [beam] : [],
    }));
    const restoration: RestoredPresentation = {
      engine: restored.engine,
      tick,
      timeMs: (base + 30) * 20,
      history: { frames, throughFrameIndex: tick },
    };
    live.draw(tick, { events: [beam] });
    const liveAtBoundary = drawn(live, () => live.draw(tick + 1, { simulationState: frames[tick]!.state }));
    for (let frame = 0; frame < 3; frame++) {
      const held = drawn(restored, () =>
        restored.draw(tick + 1, {
          simulationState: frames[tick]!.state,
          events: [beam],
          restoredPresentation: restoration,
          frameDeltaMs: 0,
          timeline: { timelineKey: 'restored-sol', paused: true, timeMs: restoration.timeMs },
        }),
      );
      expect(held).toEqual(liveAtBoundary);
    }
    frames.push({ state: { ...live.state, currentTick: tick + 1 }, events: [] });
    let sawImpact = false;
    for (let cycle = base + 31; cycle <= base + 75; cycle++) {
      const expected = drawn(live, () => live.draw(cycle / 30));
      const actual = drawn(restored, () =>
        restored.draw(cycle / 30, {
          events: [],
          restoredPresentation: restoration,
          frameDeltaMs: 20,
          timeline: { timelineKey: 'restored-sol', paused: false, timeMs: cycle * 20 },
        }),
      );
      // Live play owns the cues from the first frame after GO; no replay targeting is retained.
      expect(restored.scene['replayEffectIndex']).toBeUndefined();
      expect(actual, `cycle ${cycle}`).toEqual(expected);
      sawImpact ||= actual.includes(impact);
    }
    expect(sawImpact).toBe(true);
  });

  it('keeps restored history past GO until Colosseum NPC types settle, then hands off', () => {
    const { scene: compositor, draw, state, engine } = scene('pending');
    const restoration: RestoredPresentation = {
      engine,
      tick: 0,
      timeMs: 600,
      history: { frames: [{ state, events: [cast] }], throughFrameIndex: 0 },
    };
    const restoredDraw = (tick: number, paused: boolean) =>
      draw(tick, {
        events: [],
        restoredPresentation: restoration,
        frameDeltaMs: paused ? 0 : 20,
        timeline: { timelineKey: 'restored-sol', paused, timeMs: tick * 600 },
      });
    restoredDraw(1, true);
    restoredDraw(31 / 30, false);
    expect(compositor['replayEffectIndex']).toBeDefined();
    settleNpcTypes(compositor);
    restoredDraw(32 / 30, false);
    expect(compositor['replayEffectIndex']).toBeDefined();
    restoredDraw(33 / 30, false);
    expect(compositor['replayEffectIndex']).toBeUndefined();
  });
});

describe('Sol beam damage debug overlay', () => {
  function overlay(debugFlags: Record<string, boolean>, is2D: boolean) {
    const { scene, state } = fixture();
    if (state.encounter.kind !== 'sol_heredit') throw new Error('wrong snapshot');
    const fired: [number, number][] = [
      [30, 41],
      [31, 41],
    ];
    const simulationState = {
      ...state,
      mechanicsConfig: { ...state.mechanicsConfig, solHereditTelegraph: false },
      encounter: { ...state.encounter, state: { ...state.encounter.state, beamFiredTiles: fired } },
    };
    scene['terrainHeights'] = scene['terrainHeights'] ?? ({} as never);
    const meshes = vi
      .spyOn(scene as never as { pushTileMesh3D: () => void }, 'pushTileMesh3D')
      .mockImplementation(() => {});
    const queue = { replayPresentationReady: true, commands: [] };
    scene['renderEncounterDebugOverlays'](queue, projection, simulationState, 0, is2D, debugFlags);
    return { commands: queue.commands, meshes: meshes.mock.calls.map((call: unknown[]) => call.slice(1, 3)) };
  }

  it('paints the fired tiles in 2D only with the flag on, regardless of the telegraph aid', () => {
    expect(overlay({}, true).commands).toEqual([]);
    expect(overlay({ beamDamageTiles: true }, true).commands).toEqual([
      expect.objectContaining({
        kind: 'poly2d',
        points: [
          [30, 41],
          [31, 41],
          [31, 42],
          [30, 42],
        ].map(([x, y]) => ({ x, y, level: 0 })),
      }),
      expect.objectContaining({ kind: 'poly2d' }),
    ]);
  });

  it('paints the fired tiles as 3D tile meshes only with the flag on', () => {
    expect(overlay({}, false).meshes).toEqual([]);
    expect(overlay({ beamDamageTiles: true }, false).meshes).toEqual([
      [30, 41],
      [31, 41],
    ]);
  });
});

describe('Sol melee view rejection', () => {
  const identity = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const camera = { ...projection, viewMatrix: identity, projectionMatrix: identity };

  /** Every `setViewRejection` argument, and whether a view was set while the spot-animation renderer drew. */
  function observe(scene: ColosseumSceneCompositor) {
    const renderer = scene['spotAnimRenderer'];
    const set = vi.spyOn(renderer, 'setViewRejection');
    const render = renderer.render.bind(renderer);
    const viewWhileDrawing: boolean[] = [];
    vi.spyOn(renderer, 'render').mockImplementation((queue) => {
      viewWhileDrawing.push(renderer['hasViewRejection']);
      render(queue);
    });
    return { set, viewWhileDrawing, hasView: () => renderer['hasViewRejection'] };
  }

  it('hands the renderer this frame’s camera for the build only, when enabled in 3D', () => {
    const { scene, context } = fixture({ cullSolMeleeOutsideView: true });
    const { set, viewWhileDrawing, hasView } = observe(scene);
    scene.build(context, camera, { width: 800, height: 600, dpr: 1 });
    expect(set.mock.calls).toEqual([[camera], [null]]);
    expect(viewWhileDrawing).toEqual([true]);
    expect(hasView()).toBe(false);
  });

  it.each([
    ['disabled', false, '3d', true],
    ['2D', true, '2d', true],
    ['not given a camera', true, '3d', false],
  ] as const)('sets no view when %s', (_, enabled, renderMode, withCamera) => {
    const { scene, context } = fixture({ cullSolMeleeOutsideView: enabled });
    const { set, viewWhileDrawing } = observe(scene);
    scene.build({ ...context, options: { ...context.options, renderMode } }, withCamera ? camera : projection, {
      width: 800,
      height: 600,
      dpr: 1,
    });
    expect(set.mock.calls).toEqual([[null], [null]]);
    expect(viewWhileDrawing.every((view) => !view)).toBe(true);
  });

  it('drops the view even when the build throws', () => {
    const { scene, context } = fixture({ cullSolMeleeOutsideView: true });
    const { hasView } = observe(scene);
    vi.spyOn(scene['spotAnimRenderer'], 'tick').mockImplementation(() => {
      throw new Error('boom');
    });
    expect(() => scene.build(context, camera, { width: 800, height: 600, dpr: 1 })).toThrow('boom');
    expect(hasView()).toBe(false);
  });

  const MAC_SAFARI =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
  it.each([
    [
      'iPhone Safari',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      5,
      true,
    ],
    ['iPad on its desktop user agent', MAC_SAFARI, 5, true],
    ['Mac Safari', MAC_SAFARI, 0, false],
    [
      'Windows Chrome',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
      0,
      false,
    ],
  ] as const)('is set by the Sol scene builder only on Apple touch devices: %s', (_, userAgent, maxTouchPoints, enabled) => {
    vi.stubGlobal('navigator', { userAgent, maxTouchPoints });
    const scene = encounterScene('sol_heredit', ColosseumSceneCompositor);
    scenes.push(scene);
    expect(scene['cullSolMeleeOutsideView']).toBe(enabled);
    // Batching Sol's effects and skipping the beams' zero-area parts go with it: the same policy,
    // the same devices. Melee is the first family, admitted first; the beams are the second.
    const beams = [
      ...COLOSSEUM_SPOTANIMS.crystalCharge,
      ...COLOSSEUM_SPOTANIMS.crystalFire,
      COLOSSEUM_SPOTANIMS.crystalImpact,
    ];
    const renderer = scene['spotAnimRenderer'];
    expect(renderer['batchFamilies'].map(({ ids }) => ids)).toEqual(
      enabled ? [[...COLOSSEUM_SPOTANIMS.solMelee], beams] : [],
    );
    expect([...renderer['zeroAreaSkipIds']]).toEqual(enabled ? beams : []);
  });
});

/**
 * Characterization of a recording in the old `colosseum_visual` wire shape (`legacySolRecording`),
 * drawn by the Sol scene builder. Observed only through the render queue and NPC poses, so it pins
 * what a player sees, not how the scene produces it.
 */
describe('legacy colosseum_visual recording: continuous playback versus direct seek', () => {
  let recorded: readonly ReplayDisplayFrame[] | undefined;
  // Built inside the tests: constructing the engine sets the global arena, which `afterEach` resets.
  const legacyFrames = () => {
    recorded ??= legacySolRecording().frames;
    return recorded;
  };
  const idleSeqIds = new Set(SOL_HEREDIT_RENDER_CONFIG.preloadNpcTypes?.flatMap(({ idleSeqId }) => idleSeqId ?? []));
  const built: SceneCompositor[] = [];
  afterEach(() => {
    for (const scene of built.splice(0)) scene.dispose();
  });

  async function legacyScene() {
    const scene = encounterScene('sol_heredit', ColosseumSceneCompositor);
    built.push(scene);
    const { loader, animation } = syntheticNpcAssets((id) => (id === SOL_NPC_ID ? 5 : 1));
    await scene.loadNpc(loader, animation);
    installSyntheticSpotAnims(scene, COLOSSEUM_SPOT_ANIM_IDS);
    const context = {
      speedMultiplier: 1,
      interaction: { hoveredTile: null, targetTile: null },
      options: SCENE_OPTIONS,
    };
    return (cycle: number, paused = false) =>
      observeScene(
        scene,
        scene.build({ ...context, ...replayContextAt(legacyFrames(), cycle, paused) }, projection, VIEWPORT),
      );
  }

  async function continuous(cycle: number, step = 5): Promise<SceneObservation> {
    const at = await legacyScene();
    for (let shown = 0; shown < cycle; shown += step) at(shown);
    return at(cycle);
  }

  const seek = async (cycle: number) => (await legacyScene())(cycle, true);
  const cued = ({ poses }: SceneObservation) =>
    Object.fromEntries(Object.entries(poses).filter(([, pose]) => !idleSeqIds.has(pose.seqId)));
  const effect = (spotAnimId: number, frame: number, at: [number, number, number]) => ({ spotAnimId, frame, at });
  const sand = (frames: readonly [number, number, number]) =>
    frames.map((frame, index) => effect(2698, frame, [28.5 + index, 30.5, 0]));

  it.each([
    // The shield telegraph, delayed 12 cycles to 42; the sand burst lit at once.
    { cycle: 45, poses: { [PRIMARY_NPC_ACTOR_ID]: { seqId: 10885, frame: 1 } }, effects: sand([0, 0, 0]) },
    // Each tile keeps its own ripple delay (0, 2 and 4 cycles).
    { cycle: 50, poses: { [PRIMARY_NPC_ACTOR_ID]: { seqId: 10885, frame: 2 } }, effects: sand([1, 0, 0]) },
    {
      // The graphic attached to Sol rides his rendered center at its own height; the one attached
      // to an actor that never renders is not drawn at all.
      cycle: 69,
      poses: {},
      effects: [effect(2668, 0, [33.5, 38.5, 0.5]), ...sand([1, 1, 1])],
    },
    {
      cycle: 80,
      poses: {},
      effects: [effect(130, 0, [20.5, 20.75, 1.3018]), effect(2668, 0, [33.5, 38.5, 0.5]), ...sand([2, 2, 2])],
    },
    {
      // Each beam's segments and its terminal impact, each on its own delay.
      cycle: 155,
      poses: {},
      effects: [
        effect(2695, 2, [24.5, 21.5, 1]),
        effect(2695, 2, [24.5, 22.5, 1]),
        effect(2696, 2, [23.5, 23.5, 1]),
        effect(2696, 2, [24.5, 23.5, 1]),
        effect(2697, 2, [24.5, 23.5, 1]),
        effect(2697, 2, [25.5, 23.5, 1]),
      ],
    },
  ])('shows the same cues at cycle $cycle whether played or sought', async ({ cycle, poses, effects }) => {
    for (const observation of [await continuous(cycle), await seek(cycle)]) {
      expect(cued(observation)).toEqual(poses);
      expect(observation.effects).toEqual(effects);
      expect(observation.drawnNpcs).toEqual([PRIMARY_NPC_ACTOR_ID]);
    }
  });

  it('starts and ends every flight, graphic and cued clip on the same cycles whether played or sought', async () => {
    const at = await legacyScene();
    const played = activeWindows((cycle) => at(cycle), 0, 200, idleSeqIds);
    // 2667 is attached to an actor that never renders, so it never draws.
    const effects = {
      2698: [30, 93],
      2668: [66, 125],
      130: [70, 89],
      131: [90, 149],
      2695: [93, 158],
      2696: [93, 158],
      2697: [99, 158],
    };
    const clips = { [`${PRIMARY_NPC_ACTOR_ID}:10885`]: [42, 51] };
    expect(played).toEqual({ effects, clips });
    const sought = async (cycle: number) => {
      const observation = await seek(cycle);
      return [
        ...observation.effects.map(({ spotAnimId }) => String(spotAnimId)),
        ...Object.entries(cued(observation)).map(([actorId, { seqId }]) => `${actorId}:${seqId}`),
      ];
    };
    // 131, on the player, is sought by the first-frame tests below.
    const { 131: _player, ...seekable } = effects;
    for (const [key, [first, last]] of Object.entries({ ...seekable, ...clips })) {
      expect(await sought(first - 1), `${key} before ${first}`).not.toContain(key);
      expect(await sought(first), `${key} at ${first}`).toContain(key);
      expect(await sought(last), `${key} at ${last}`).toContain(key);
      expect(await sought(last + 1), `${key} after ${last}`).not.toContain(key);
    }
  });

  // Graphics attached to the player are placed after the player's rendered tile is resolved, so
  // the first frame of a seek shows the impact on the player (131, cycles 90-149).
  it('draws a graphic attached to the player on the first frame of a direct seek', async () => {
    expect((await seek(95)).effects.map(({ spotAnimId }) => spotAnimId)).toContain(131);
  });

  it('starts and ends the graphic on the player on its played cycles when sought, on its tile', async () => {
    const onPlayer = async (cycle: number) =>
      (await seek(cycle)).effects.filter(({ spotAnimId }) => spotAnimId === 131).map(({ at }) => at);
    const tile: [number, number, number] = [LEGACY_SOL.playerTile[0] + 0.5, LEGACY_SOL.playerTile[1] + 0.5, 0.9688];
    expect([await onPlayer(89), await onPlayer(90), await onPlayer(149), await onPlayer(150)]).toEqual([
      [],
      [tile],
      [tile],
      [],
    ]);
  });
});

describe('Colosseum waves 1-11 presentation', () => {
  /** A frame of a run started on wave 5: no Sol, plus the wave's modifier actors as `ColosseumWaveModifiers` names them. */
  function waveFrame(state: SimulationState): SimulationState {
    const run = startRun(5).engine.getState();
    const template = state.npcs.find((npc) => npc.id === SOL_ACTOR_ID);
    if (!template) throw new Error('Sol did not spawn');
    const actor = (id: string, npcTypeId: number, position: Coordinate): NpcState => ({
      ...template,
      id,
      npcTypeId,
      role: 'npc',
      size: 1,
      position,
      previousPosition: position,
    });
    return {
      ...run,
      npcs: [
        ...run.npcs,
        actor('colosseum_w5_solarflare_0', SOLARFLARE_NPC_ID, [38, 40]),
        actor('colosseum_w5_bees_0', BEES_NPC_ID, [30, 30]),
        actor('colosseum_w5_totem_0', HEALING_TOTEM_NPC_ID, [33, 36]),
      ],
    };
  }

  it("draws no Sol before he is added, draws the wave modifiers' actors, and rebuilds Sol at C", () => {
    const { scene, manager, draw, state } = fixture();
    for (const npcTypeId of [SOLARFLARE_NPC_ID, BEES_NPC_ID, HEALING_TOTEM_NPC_ID])
      registerType(manager, npcTypeId, 1, 32);
    const instances = () => [...manager['instanceRegistry'].keys()].sort();
    expect(instances()).toContain(PRIMARY_NPC_ACTOR_ID);

    const wave = waveFrame(state);
    expect(wave.npcs.some((npc) => npc.id === SOL_ACTOR_ID)).toBe(false);
    draw(3, { simulationState: { ...wave, currentTick: 3 } });
    expect(instances()).toEqual(['colosseum_w5_bees_0', 'colosseum_w5_solarflare_0', 'colosseum_w5_totem_0']);
    expect(manager.getAllHitTestData().map(({ actorId }) => actorId)).not.toContain(PRIMARY_NPC_ACTOR_ID);

    draw(4, { simulationState: { ...state, currentTick: 4 } });
    expect(instances()).toContain(PRIMARY_NPC_ACTOR_ID);
    expect(scene['npcInstanceManager'].getModelMatrix(PRIMARY_NPC_ACTOR_ID)).not.toBeNull();
  });

  describe('the seated Sol', () => {
    const C = 100;
    /** A wave-run frame on `tick`, with wave 12's C fixed (or not yet, null). */
    function runFrame(state: SimulationState, tick: number, solControlTick: number | null): SimulationState {
      const frame = waveFrame(state);
      const { encounter } = frame;
      if (!isSolHereditSnapshot(encounter) || !encounter.state.run) throw new Error('not a wave run');
      return {
        ...frame,
        currentTick: tick,
        encounter: { ...encounter, state: { ...encounter.state, run: { ...encounter.state.run, solControlTick } } },
      };
    }
    function seatedFixture() {
      const scenario = fixture();
      // As the render config loads it: raised onto his throne's bridged floor.
      scenario.manager['typeRegistry'].set(SOL_SEATED_NPC_ID, {
        ...typeEntry(SOL_SEATED_NPC_ID, SOL_SEATED_SIZE, 32),
        heightOffset: SOL_THRONE_RAISE,
      });
      const seated = () => scenario.manager['instanceRegistry'].get(SEATED_SOL_RENDER_ACTOR_ID);
      return { ...scenario, seated };
    }

    it('loads as 12827 sitting (10875), jumping down (10876) as its spawn clip, raised onto the throne', () => {
      expect(SOL_HEREDIT_RENDER_CONFIG.preloadNpcTypes?.find((type) => type.npcTypeId === SOL_SEATED_NPC_ID)).toEqual({
        npcTypeId: SOL_SEATED_NPC_ID,
        idleSeqId: COLOSSEUM_SEQS.sol.sittingIdle,
        walkSeqId: -1,
        spawnSeqId: COLOSSEUM_SEQS.sol.arenaJump,
        heightOffset: SOL_THRONE_RAISE,
      });
    });

    it('sits on his throne through the waves, render-only: untargetable, never hit-tested', () => {
      const { scene, manager, draw, state, seated } = seatedFixture();
      draw(3, { simulationState: runFrame(state, 3, null) });
      const instance = seated();
      expect(instance?.npcTypeId).toBe(SOL_SEATED_NPC_ID);
      expect(instance?.spawnTick).toBeUndefined();
      const matrix = manager.getModelMatrix(SEATED_SOL_RENDER_ACTOR_ID);
      // SW tile (31, 51), size 4, unturned; 384 height units (3 tiles) up from the level-0 grid.
      expect([matrix?.[12], matrix?.[13], matrix?.[14]]).toEqual([33, 53, 3]);
      const hitTestData = manager.getAllHitTestData();
      const hit = (actorId: string) => ({ actorId, hitTestData: {} as (typeof hitTestData)[number]['hitTestData'] });
      vi.spyOn(manager, 'getAllHitTestData').mockReturnValue([
        hit(SEATED_SOL_RENDER_ACTOR_ID),
        hit(PRIMARY_NPC_ACTOR_ID),
      ]);
      expect(scene.getAllNpcHitTestData().map(({ actorId }) => actorId)).toEqual([PRIMARY_NPC_ACTOR_ID]);
    });

    it('jumps from C-6, rebuilt for that tick so a seek lands on the same frame, and is gone from C-2', () => {
      const { manager, draw, state, seated } = seatedFixture();
      const remove = vi.spyOn(manager, 'removePresentation');
      draw(C - 7, { simulationState: runFrame(state, C - 7, null) });
      expect(seated()?.spawnTick).toBeUndefined();
      draw(C - 6, { simulationState: runFrame(state, C - 6, C) });
      expect(remove).toHaveBeenCalledWith(SEATED_SOL_RENDER_ACTOR_ID);
      expect(seated()?.spawnTick).toBe(C - 6);
      remove.mockClear();
      draw(C - 3, { simulationState: runFrame(state, C - 3, C) });
      expect(remove).not.toHaveBeenCalledWith(SEATED_SOL_RENDER_ACTOR_ID);
      expect(seated()?.spawnTick).toBe(C - 6);
      draw(C - 2, { simulationState: runFrame(state, C - 2, C) });
      expect(seated()).toBeUndefined();
      // A Retry back to wave 12's choice (C not fixed again yet) seats him once more.
      draw(C + 40, { simulationState: runFrame(state, C + 40, null) });
      expect(seated()?.spawnTick).toBeUndefined();
    });

    it('never sits on a direct start', () => {
      const { draw, seated } = seatedFixture();
      draw(0);
      draw(3);
      expect(seated()).toBeUndefined();
    });
  });

  describe('the arrival after wave 11', () => {
    it('fades, turns the camera north at C-1 and shakes it C+1..C+3, in world units', () => {
      const { scene, state } = fixture();
      const frame = (tick: number, solControlTick: number | null) => {
        const wave = startRun(11).engine.getState();
        const { encounter } = wave;
        if (!isSolHereditSnapshot(encounter) || !encounter.state.run) throw new Error('not a wave run');
        const run = { ...encounter.state.run, solControlTick };
        return scene.getCutsceneFrame(
          { ...wave, encounter: { ...encounter, state: { ...encounter.state, run } } },
          tick,
        );
      };
      const C = 200;
      expect(frame(C - 6, C)).toBeNull();
      expect(frame(C - 3, C)).toEqual({ fadeOpacity: 1, camera: null });
      expect(frame(C - 0.5, C)).toEqual({ fadeOpacity: 1, camera: null, orbitAngle: SOL_ARRIVAL_ORBIT_ANGLE });
      const shaking = frame(C + 2, C);
      expect(shaking).toMatchObject({ fadeOpacity: 0, camera: null });
      expect(shaking?.orbitAngle).toBeUndefined();
      const shake = solArrivalFrame(C, C + 2)?.shake;
      expect(shaking?.orbitShake).toEqual({ x: shake![0] / 128, y: shake![2] / 128, z: -shake![1] / 128 });
      expect(frame(C + 4, C)).toBeNull();
      expect(frame(C - 3, null)).toBeNull();
      // A direct start (C = 0) has none of it.
      for (const tick of [0, 1, 2, 3, 4]) expect(scene.getCutsceneFrame(state, tick)).toBeNull();
    });
  });

  describe('held Manticore orbs', () => {
    const MAGIC: ColosseumHeldOrb = {
      actorId: SOL_ACTOR_ID,
      spotAnimId: COLOSSEUM_SPOTANIMS.manticoreMagicOrb,
      height: 300,
    };
    const RANGED: ColosseumHeldOrb = {
      actorId: SOL_ACTOR_ID,
      spotAnimId: COLOSSEUM_SPOTANIMS.manticoreRangedOrb,
      height: 400,
    };

    function holding(state: SimulationState, tick: number, heldOrbs: readonly ColosseumHeldOrb[] | undefined) {
      const snapshot = state.encounter;
      if (!isSolHereditSnapshot(snapshot)) throw new Error('not a Sol snapshot');
      const visuals = { ...snapshot.visuals, ...(heldOrbs ? { heldOrbs } : {}) };
      if (!heldOrbs) delete (visuals as { heldOrbs?: unknown }).heldOrbs;
      return { ...state, currentTick: tick, encounter: { ...snapshot, visuals } };
    }

    function mocked(scene: ColosseumSceneCompositor) {
      const renderer = scene['spotAnimRenderer'];
      vi.spyOn(renderer, 'isLoaded').mockReturnValue(true);
      // Cache 2772: each orb's sequence (10327-10329) is 20 frames over 60 cycles.
      vi.spyOn(renderer, 'getFrameLengths').mockReturnValue(Array(20).fill(3));
      return { upsert: vi.spyOn(renderer, 'upsert'), despawn: vi.spyOn(renderer, 'despawn') };
    }

    const startOf = (upsert: ReturnType<typeof mocked>['upsert'], id: string) =>
      upsert.mock.calls.filter(([request]) => request.instanceId === id).at(-1)?.[0].lifecycle;

    it('redraws each listed orb from the start of every tick it is held, above its actor', () => {
      const { scene, manager, draw, state } = fixture();
      const { upsert, despawn } = mocked(scene);
      const id = (orb: ColosseumHeldOrb) => `colosseum-held-${orb.actorId}-${orb.height}`;

      draw(10.5, { simulationState: holding(state, 10, [MAGIC]) });
      expect(startOf(upsert, id(MAGIC))).toMatchObject({ kind: 'oneShot', startTick: 10 });
      const source = upsert.mock.lastCall?.[0].transform;
      const matrix = manager.getModelMatrix(PRIMARY_NPC_ACTOR_ID);
      expect(source?.kind === 'dynamic' ? source.resolve(10, 10.5, null)?.position : null).toEqual(
        matrix && [matrix[12], matrix[13], matrix[14] + 300 / 128],
      );

      // The 60-cycle orb is re-sent before it ends, so it restarts rather than running on (A:2662).
      draw(11.75, { simulationState: holding(state, 11, [MAGIC, RANGED]) });
      expect(startOf(upsert, id(MAGIC))).toMatchObject({ startTick: 11 });
      expect(startOf(upsert, id(RANGED))).toMatchObject({ startTick: 11 });

      // Launched, or the snapshot omits the list: nothing held is left over.
      despawn.mockClear();
      draw(12.25, { simulationState: holding(state, 12, [RANGED]) });
      expect(despawn).toHaveBeenCalledWith(id(MAGIC));
      draw(13.25, { simulationState: holding(state, 13, undefined) });
      expect(despawn).toHaveBeenCalledWith(id(RANGED));
      expect(scene['heldOrbRequests'].size).toBe(0);
    });

    it('shows a replay seek the frame play shows', () => {
      const frames = [10, 11, 12].map((tick) => ({
        state: holding(fixture().state, tick, [MAGIC, RANGED]),
        events: [],
      }));
      const played = fixture();
      const playedUpsert = mocked(played.scene).upsert;
      for (const [index, frame] of frames.entries()) {
        played.draw(frame.state.currentTick + 0.5, {
          simulationState: frame.state,
          replayHistory: { frames, throughFrameIndex: index },
        });
      }
      const sought = fixture();
      const soughtUpsert = mocked(sought.scene).upsert;
      sought.draw(12.5, {
        simulationState: frames[2]!.state,
        replayHistory: { frames, throughFrameIndex: 2 },
        timeline: { timelineKey: 'replay', paused: true },
      });
      for (const orb of [MAGIC, RANGED]) {
        const id = `colosseum-held-${orb.actorId}-${orb.height}`;
        expect(startOf(soughtUpsert, id)).toEqual(startOf(playedUpsert, id));
        expect(startOf(soughtUpsert, id)).toMatchObject({ startTick: 12 });
      }
    });
  });
});
