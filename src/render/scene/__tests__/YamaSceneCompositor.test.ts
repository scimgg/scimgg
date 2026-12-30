import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import type { ReplayDisplayFrame } from '../../../core/ReplayRecorder';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { YAMA_SPAWN_FIREBALL_COMMAND, YAMA_SPAWN_VOID_FLARE_COMMAND } from '../../../encounters/yamaP3/commands';
import {
  getExplosionTiles,
  getFireballImpactTiles,
  getFireballPerfectDodgeTiles,
} from '../../../encounters/yamaP3/fireball';
import { YAMA_ENCOUNTER_RENDER_CONFIG } from '../../../encounters/yamaP3/renderConfig';
import type { YamaCrashSet } from '../../../encounters/yamaP3/snapshot';
import { YAMA_ATTACK_PRELOAD_IDS } from '../../../encounters/yamaP3/spotAnims';
import { YamaEncounter } from '../../../encounters/yamaP3/YamaEncounter';
import { SpotAnimID } from '../../../rs/config/spotanimtype/SpotAnimID';
import { YAMA_NPC_ID } from '../../../rs/model/NpcModelLoader';
import { yamaSnapshot } from '../../../test/helpers/encounterSnapshot';
import { legacyYamaRecording } from '../../../test/helpers/legacyEncounterRecordings';
import {
  activeWindows,
  IDENTITY_PROJECTION,
  installSyntheticSpotAnims,
  observeScene,
  replayContextAt,
  SCENE_OPTIONS,
  type SceneObservation,
  syntheticNpcAssets,
  VIEWPORT,
} from '../../../test/helpers/sceneObservation';
import type { Coordinate, DamageHistoryEntry, SimulationState } from '../../../types/simulation';
import { log } from '../../../util/Logger';
import type { Projection2D } from '../../core/camera';
import type { RenderQueue } from '../../core/commands';
import type { FightStartCountdownPhase, SceneObjectFrameContext } from '../../graphics/sceneObjectTypes';
import { NpcInstanceManager, PRIMARY_NPC_ACTOR_ID } from '../../npc/NpcInstanceManager';
import { partnerState } from '../../partner/__tests__/partnerFixtures';
import { type SceneCompositor, Z_LAYERS } from '../SceneCompositor';
import type { SceneOptions } from '../types';
import { YamaSceneCompositor } from '../YamaSceneCompositor';

const projection: Projection2D = {
  tileToScreen: ({ x, y }) => ({ x: x * 10, y: y * 10 }),
  tileDeltaToScreen: (delta) => ({ x: delta.x * 10, y: delta.y * 10 }),
  screenToTile: () => null,
  tilePolygonScreen: ({ x, y }) => [
    { x: x * 10, y: y * 10 },
    { x: x * 10 + 10, y: y * 10 },
    { x: x * 10 + 10, y: y * 10 + 10 },
    { x: x * 10, y: y * 10 + 10 },
  ],
};

describe('YamaSceneCompositor practice spawns', () => {
  it('draws practice fireballs and void flares while both mechanic toggles are off', () => {
    const engine = new SimulationEngine({ encounter: new YamaEncounter(), startPos: [31, 37] });
    engine.setMechanicsConfig({
      yamaMageRange: false,
      yamaMelee: false,
      waves: false,
      fireballs: false,
      voidFlares: false,
      infiniteHealth: true,
    });
    engine.queueEncounterCommand(YAMA_SPAWN_FIREBALL_COMMAND);
    engine.queueEncounterCommand(YAMA_SPAWN_VOID_FLARE_COMMAND);
    // Commands land on tick 1: the flare activates on 4, the first fireball set falls from 3.
    for (let tick = 1; tick <= 4; tick++) engine.advanceTick([31, 37]);
    const state = engine.getState();
    const yama = new YamaSceneCompositor();
    yama['effectTick'] = state.currentTick;
    const queue: RenderQueue = { replayPresentationReady: true, commands: [] };

    yama['renderEncounterEffectsLate'](queue, projection, 4, 4, state, state.mechanicsConfig, true, {
      renderMode: '2d',
    } as SceneOptions);

    const fireballGlyphs = queue.commands.filter((command) => command.kind === 'circle2d');
    // Flare tiles and charge bar share the void flare's z layers (35/36).
    const flareCommands = queue.commands.filter(
      (command) => command.kind === 'poly2d' && (command.zIndex === 35 || command.zIndex === 36),
    );
    expect(fireballGlyphs.length).toBeGreaterThan(0);
    expect(flareCommands).toHaveLength(5);
    yama.dispose();
  });
});

describe("YamaSceneCompositor shows the user's own Shadow Crash alone", () => {
  const TICK = 20;
  /** The rocks as they fall, then the explosion. */
  const CRASH_GRAPHICS = [
    SpotAnimID.VFX_PLAYER_YAMA_FALLING_ROCK_IMPACT01,
    SpotAnimID.VFX_FLAMING_SKULL_SHADOW_IMPACT01,
  ];
  const userCenter: Coordinate = [31, 36];
  // The user's perfect-dodge tile is the middle of the partner's line.
  const [safeTile] = getFireballPerfectDodgeTiles(userCenter, 'vertical');

  type Phase = 'impact' | 'explosion';
  const crash = (
    centerPosition: Coordinate,
    angle: 'vertical' | 'horizontal',
    phaseIndex: number,
    phase: Phase,
    targetId?: string,
  ): YamaCrashSet => ({
    active: true,
    phaseIndex,
    centerPosition,
    angle,
    ticksIntoPhase: phase === 'impact' ? 3 : 4,
    ...(targetId ? { targetId } : {}),
  });
  const usersSet = (phase: Phase) => crash(userCenter, 'vertical', 0, phase);
  const partnersSet = (phase: Phase) => crash(safeTile, 'horizontal', 1000, phase, 'partner:1');
  const hit = (tick: number, targetId: string, playerPosition: Coordinate): DamageHistoryEntry => ({
    tick,
    source: 'Fireball',
    targetId,
    baseDamage: 30,
    attackType: 'typeless',
    activePrayer: null,
    prayedCorrectly: null,
    effectiveDamage: 30,
    hpBefore: 99,
    hpAfter: 69,
    playerPosition,
  });

  const scenes: SceneCompositor[] = [];
  let base: SimulationState;
  const arena = getArenaConfig();
  const unbounded = getArenaAllowUnboundedFallback();
  beforeEach(() => {
    base = new SimulationEngine({ encounter: new YamaEncounter(), startPos: [31, 37] }).getState();
  });
  afterEach(() => {
    for (const scene of scenes.splice(0)) scene.dispose();
    setArenaConfig(arena, unbounded);
  });

  function stateWith(
    fireballStates: readonly YamaCrashSet[],
    damageHistory: DamageHistoryEntry[],
    partner = true,
  ): SimulationState {
    return {
      ...base,
      currentTick: TICK,
      mechanicsConfig: { ...base.mechanicsConfig, waves: false },
      encounter: yamaSnapshot({ visuals: { fireballState: fireballStates[0], fireballStates } }),
      damageHistory,
      ...(partner ? { partners: [partnerState({ position: [20, 20] })] } : {}),
    };
  }

  /** What the scene draws of `state`: its danger and damage tiles (with their alpha), and its crash graphics. */
  function drawn(state: SimulationState, renderMode: '2d' | '3d', source: 'live' | 'replay') {
    const scene = new YamaSceneCompositor();
    scenes.push(scene);
    scene['terrainHeights'] = Array.from({ length: 65 }, () => new Int32Array(65));
    installSyntheticSpotAnims(scene, CRASH_GRAPHICS);
    const frames = Array.from({ length: TICK + 1 }, (_, tick) => ({
      state: tick === TICK ? state : { ...stateWith([], []), currentTick: tick, partners: state.partners },
      events: [],
    }));
    const queue = scene.build(
      {
        speedMultiplier: 1,
        interaction: { hoveredTile: null, targetTile: null },
        options: {
          ...SCENE_OPTIONS,
          renderMode,
          encounterDebugFlags: { fireballDangerTiles: true, damageTiles: true },
        },
        ...(source === 'replay'
          ? replayContextAt(frames, TICK * 30, true)
          : {
              simulationState: state,
              events: [],
              interpolatedTick: TICK,
              timeline: { timelineKey: 'live', paused: false },
            }),
      },
      projection,
      VIEWPORT,
    );
    const danger: string[] = [];
    const damage: [string, number][] = [];
    const crashTiles = new Set<string>();
    for (const command of queue.commands) {
      if (command.kind === 'poly2d' && command.fill && 'a' in command.fill) {
        const tile = `${command.points[0].x / 10},${command.points[0].y / 10}`;
        if (command.zIndex === Z_LAYERS.EXPLOSION && command.fill.g === 0.5) danger.push(tile);
        else if (command.zIndex === Z_LAYERS.EXPLOSION + 1) damage.push([tile, command.fill.a]);
        else if (command.zIndex === 30) crashTiles.add(tile);
      } else if (command.kind === 'mesh3d') {
        const [, kind, x, y] = /^(danger|damage)-tile-(\d+)-(\d+)/.exec(command.meshId) ?? [];
        if (kind === 'danger') danger.push(`${x},${y}`);
        else if (kind === 'damage' && 'perVertexAlphas' in command && command.perVertexAlphas instanceof Float32Array)
          damage.push([`${x},${y}`, command.perVertexAlphas[0]]);
        else if (CRASH_GRAPHICS.some((id) => command.meshId.startsWith(`effect-${id}-`)))
          crashTiles.add(`${command.modelMatrix[12] - 0.5},${command.modelMatrix[13] - 0.5}`);
      }
    }
    return { danger: danger.sort(), damage, crashTiles };
  }

  const keys = (tiles: readonly Coordinate[]) => [...new Set(tiles.map(String))].sort();
  const dangerOf = ({ centerPosition, angle }: YamaCrashSet, phase: Phase) => {
    if (!centerPosition || (angle !== 'vertical' && angle !== 'horizontal')) throw new Error('Expected a placed set');
    return keys((phase === 'impact' ? getFireballImpactTiles : getExplosionTiles)(centerPosition, angle));
  };

  const views = (['2d', '3d'] as const).flatMap((mode) =>
    (['live', 'replay'] as const).flatMap((source) =>
      (['impact', 'explosion'] as const).map((phase) => ({ mode, source, phase })),
    ),
  );

  it.each(views)("leaves the user's safe tile clear on the partner's line ($mode, $source, $phase)", ({
    mode,
    source,
    phase,
  }) => {
    const users = usersSet(phase);
    const partners = partnersSet(phase);
    const safe = String(safeTile);
    expect(dangerOf(users, phase)).not.toContain(safe);
    expect(dangerOf(partners, phase)).toContain(safe);

    const { danger, crashTiles } = drawn(stateWith([users, partners], []), mode, source);
    expect(danger).toEqual(dangerOf(users, phase));
    // The partner's would reach further east than the user's.
    expect(crashTiles).toContain(String(userCenter));
    expect(crashTiles).not.toContain(String([safeTile[0] + 3, safeTile[1]]));

    // With only the partner's in the air, there is nothing to see.
    const alone = drawn(stateWith([partners], []), mode, source);
    expect(alone.danger).toEqual([]);
    expect(alone.crashTiles.size).toBe(0);
  });

  describe.each(['2d', '3d'] as const)('from the first rock to the last explosion in %s', (renderMode) => {
    const START = 14;
    const TAKEN_OVER = START + 1;
    /** Both sets, the user's or the partner's falling from START, on the ticks before it, during it and after it. */
    const recording = (...sets: readonly YamaCrashSet[]) =>
      Array.from({ length: START + 8 }, (_, tick) => {
        const ticksIntoPhase = tick - START;
        const active = ticksIntoPhase >= 0 && ticksIntoPhase < 6;
        return {
          state: { ...stateWith(active ? sets.map((set) => ({ ...set, ticksIntoPhase })) : [], []), currentTick: tick },
          events: [],
        };
      });

    /** Everything drawn, and every graphic alive, on each half tick. */
    function watch(frames: ReturnType<typeof recording>, way: 'live' | 'played' | 'sought' | 'takeover'): string[] {
      const open = () => {
        const scene = new YamaSceneCompositor();
        scenes.push(scene);
        scene['terrainHeights'] = Array.from({ length: 65 }, () => new Int32Array(65));
        installSyntheticSpotAnims(scene, CRASH_GRAPHICS);
        // Four thousand tiles, the same on every frame: writing them out would be nearly all of the test's time.
        scene['buildGridLines'] = () => {};
        return scene;
      };
      let scene = open();
      const timeMs = (TAKEN_OVER + 1) * 600;
      const history = { frames: frames.slice(0, TAKEN_OVER + 1), throughFrameIndex: TAKEN_OVER };
      const restoredPresentation = { engine: {} as SimulationEngine, tick: TAKEN_OVER, timeMs, history };
      const seen: string[] = [];
      for (let half = (way === 'takeover' ? TAKEN_OVER : START - 1) * 2; half < frames.length * 2; half++) {
        const tick = Math.floor(half / 2);
        const live = { simulationState: frames[tick].state, events: [], interpolatedTick: half / 2 };
        const held = way === 'takeover' && tick === TAKEN_OVER;
        if (way === 'sought') scene = open();
        const queue = scene.build(
          {
            speedMultiplier: 1,
            interaction: { hoveredTile: null, targetTile: null },
            options: { ...SCENE_OPTIONS, renderMode, encounterDebugFlags: { fireballDangerTiles: true } },
            ...(way === 'played' || way === 'sought'
              ? replayContextAt(frames, half * 15, way === 'sought')
              : { ...live, timeline: { timelineKey: 'live', paused: held, ...(held ? { timeMs } : {}) } }),
            ...(way === 'takeover' ? { restoredPresentation, ...(held ? { interpolatedTick: tick + 1 } : {}) } : {}),
          },
          projection,
          VIEWPORT,
        );
        const drawing = queue.commands.map((command) =>
          command.kind === 'mesh3d'
            ? [command.meshId, [...command.modelMatrix]]
            : { ...command, contentsRevision: undefined },
        );
        seen.push(JSON.stringify([half / 2, drawing, [...scene['spotAnimRenderer']['activeInstances'].keys()]]));
      }
      return seen;
    }

    it.each([
      'live',
      'played',
      'sought',
      'takeover',
    ] as const)('shows the fight as if the partner had no set: %s', (way) => {
      const none = watch(recording(), way);
      const users = watch(recording(usersSet('impact')), way);
      expect(watch(recording(usersSet('impact'), partnersSet('impact')), way)).toEqual(users);
      expect(watch(recording(partnersSet('impact')), way)).toEqual(none);
      expect(users.filter((frame, index) => frame !== none[index]).length).toBeGreaterThan(5);
      if (way !== 'live') return;
      // A second set of the user's own (a practice one, in a solo fight) does show.
      const own = { ...partnersSet('impact'), targetId: undefined };
      expect(watch(recording(usersSet('impact'), own), way)).not.toEqual(users);
    });
  });

  it.each(views.filter(({ phase }) => phase === 'impact'))("marks only the user's own hits ($mode, $source)", ({
    mode,
    source,
  }) => {
    // The partner's newer hit on the user's tile must not brighten the user's older one.
    const history = [hit(TICK - 5, 'player', userCenter), hit(TICK, 'partner:1', safeTile)];
    history.push(hit(TICK, 'partner:1', userCenter));
    const { damage } = drawn(stateWith([], history), mode, source);
    expect(damage).toEqual([[String(userCenter), expect.closeTo(0.225)]]);
  });

  it.each(views)('draws a solo fight as before: every set and every hit ($mode, $source, $phase)', ({
    mode,
    source,
    phase,
  }) => {
    // A practice set can overlap a scheduled one.
    const sets = [usersSet(phase), crash(safeTile, 'horizontal', -1, phase)];
    const history = [hit(TICK - 5, 'player', userCenter), hit(TICK, 'player', safeTile)];
    const { danger, damage, crashTiles } = drawn(stateWith(sets, history, false), mode, source);
    expect(crashTiles).toContain(String([safeTile[0] + 3, safeTile[1]]));
    expect(danger).toEqual([...new Set(sets.flatMap((set) => dangerOf(set, phase)))].sort());
    expect(damage).toEqual([
      [String(userCenter), expect.closeTo(0.225)],
      [String(safeTile), expect.closeTo(0.45)],
    ]);
  });
});

describe("YamaSceneCompositor Yama's centre", () => {
  it('anchors effects, before his model exists, at the height his model will stand at: the ground under his centre', () => {
    // Ground that falls with the square of x, so his centre's height and his footprint's corner average differ.
    const heights = Array.from({ length: 16 }, (_, x) => new Int32Array(16).fill(64 * x * x));
    const yama = new YamaSceneCompositor();
    yama['terrainHeights'] = heights;
    const size = yama['getPrimaryNpcRenderConfig']().size;
    const manager = new NpcInstanceManager();
    manager.setTerrainHeights(heights);
    const matrix = new Float32Array(16);
    manager['computeModelMatrixInto'](matrix, [3, 4], size, 0);

    expect(yama['resolvePrimaryNpcCenter']([3, 4])).toEqual([matrix[12], matrix[13], matrix[14]]);
    yama.dispose();
  });
});

describe('SceneCompositor scene objects', () => {
  it("hands each frame's fight-start countdown to the scene-object controller", () => {
    const update = vi.fn((_context: SceneObjectFrameContext<SimulationState>) => []);
    const yama = new YamaSceneCompositor();
    yama.setEncounterRenderConfig({ createSceneObjectController: () => ({ consumeEvents: () => {}, update }) });
    yama['setSceneObjectLocModelLoader']({ loadAnimatedLocMeshFrames: () => undefined });
    const state = new SimulationEngine({ encounter: new YamaEncounter(), startPos: [31, 37] }).getState();
    const draw = (fightStartCountdown?: FightStartCountdownPhase) =>
      yama.build(
        {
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
          ...(fightStartCountdown ? { fightStartCountdown } : {}),
        },
        projection,
        { width: 800, height: 600, dpr: 1 },
      );

    draw('holding');
    draw('released');
    draw();

    expect(update.mock.calls.map(([context]) => context.fightStartCountdown)).toEqual([
      'holding',
      'released',
      undefined,
    ]);
    yama.dispose();
  });
});

describe('SceneCompositor terrain loading', () => {
  it('makes a repeated request during a load wait for that load instead of returning early', async () => {
    const yama = new YamaSceneCompositor();
    let finish: (meshes: never[]) => void = () => {};
    const build = vi
      .spyOn(yama, 'buildTerrainMeshes3D')
      .mockImplementation(() => new Promise((resolve) => (finish = resolve as (meshes: never[]) => void)));
    const mapLoader = {} as Parameters<YamaSceneCompositor['loadTerrain']>[0];
    let secondSettled = false;

    const first = yama.loadTerrain(mapLoader);
    const second = yama.loadTerrain(mapLoader).then(() => {
      secondSettled = true;
    });
    await Promise.resolve();
    expect(secondSettled).toBe(false);

    finish([{} as never]);
    await Promise.all([first, second]);
    expect(build).toHaveBeenCalledOnce();
    expect(yama.isTerrainLoaded()).toBe(true);
    yama.dispose();
  });

  it('fails every joined request when the load fails, and starts afresh on the next request', async () => {
    const yama = new YamaSceneCompositor();
    vi.spyOn(log, 'error').mockImplementation(() => {});
    const failure = new Error('map square unreadable');
    const build = vi
      .spyOn(yama, 'buildTerrainMeshes3D')
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce([{} as never]);
    const mapLoader = {} as Parameters<YamaSceneCompositor['loadTerrain']>[0];

    const results = await Promise.allSettled([yama.loadTerrain(mapLoader), yama.loadTerrain(mapLoader)]);
    expect(results).toEqual([
      { status: 'rejected', reason: failure },
      { status: 'rejected', reason: failure },
    ]);
    expect(yama.isTerrainLoaded()).toBe(false);

    await yama.loadTerrain(mapLoader);
    expect(build).toHaveBeenCalledTimes(2);
    expect(yama.isTerrainLoaded()).toBe(true);
    yama.dispose();
  });

  it('publishes no terrain from a load that finishes after dispose', async () => {
    const yama = new YamaSceneCompositor();
    let finish: (meshes: never[]) => void = () => {};
    vi.spyOn(yama, 'buildTerrainMeshes3D').mockImplementation(
      () => new Promise((resolve) => (finish = resolve as (meshes: never[]) => void)),
    );
    const load = yama.loadTerrain({} as Parameters<YamaSceneCompositor['loadTerrain']>[0]);

    yama.dispose();
    finish([{} as never]);
    await load;

    expect(yama.isTerrainLoaded()).toBe(false);
  });
});

/**
 * Characterization of a recording of Yama's semantic events and snapshot (`legacyYamaRecording`).
 * Observed only through the render queue and NPC poses, so it pins what a player sees, not how the
 * scene produces it.
 */
describe('legacy Yama recording: continuous playback versus direct seek', () => {
  let recorded: readonly ReplayDisplayFrame[] | undefined;
  // Built inside the tests: constructing the engine sets the global arena, which `afterEach` resets.
  const legacyFrames = () => {
    recorded ??= legacyYamaRecording().frames;
    return recorded;
  };
  const idleSeqIds = new Set(YAMA_ENCOUNTER_RENDER_CONFIG.preloadNpcTypes?.flatMap(({ idleSeqId }) => idleSeqId ?? []));
  const built: SceneCompositor[] = [];
  const arena = getArenaConfig();
  const unbounded = getArenaAllowUnboundedFallback();
  afterEach(() => {
    for (const scene of built.splice(0)) scene.dispose();
    vi.restoreAllMocks();
    setArenaConfig(arena, unbounded);
  });

  async function legacyScene(frames = legacyFrames(), live = false) {
    // The yama_p3 scene's compositor, with Yama's authored config: these frames load no terrain, so
    // the descriptor's map squares the resolved config adds would change nothing.
    const scene = new YamaSceneCompositor();
    scene.setEncounterRenderConfig(YAMA_ENCOUNTER_RENDER_CONFIG);
    built.push(scene);
    const { loader, animation } = syntheticNpcAssets((id) => (id === YAMA_NPC_ID ? 5 : 1));
    await scene.loadNpc(loader, animation);
    installSyntheticSpotAnims(scene, YAMA_ATTACK_PRELOAD_IDS);
    const context = {
      speedMultiplier: 1,
      interaction: { hoveredTile: null, targetTile: null },
      options: SCENE_OPTIONS,
    };
    return (cycle: number, paused = false) => {
      const at = replayContextAt(frames, cycle, paused);
      const shown = live ? { ...at, replayHistory: undefined, timeline: { timelineKey: 'live', paused } } : at;
      return observeScene(scene, scene.build({ ...context, ...shown }, IDENTITY_PROJECTION, VIEWPORT));
    };
  }

  const PARTNER_AT = [36.5, 32.5, 0];
  /** The recording with both of his attacks at `alsoTargetIds` too, and a partner in the fight from the start. */
  function duoFrames(alsoTargetIds: readonly string[], diedTick?: number): readonly ReplayDisplayFrame[] {
    return legacyFrames().map(({ state, events }) => {
      const dead = diedTick !== undefined && state.currentTick >= diedTick;
      const partner = partnerState({ position: [36, 32], ...(dead ? { alive: false, hp: 0, diedTick } : {}) });
      return {
        state: { ...state, partners: [partner] },
        events: events.map((event) => (event.type === 'attack_started' ? { ...event, alsoTargetIds } : event)),
      } as ReplayDisplayFrame;
    });
  }

  async function continuous(cycle: number, step = 5): Promise<SceneObservation> {
    const at = await legacyScene();
    for (let shown = 0; shown < cycle; shown += step) at(shown);
    return at(cycle);
  }

  const seek = async (cycle: number) => (await legacyScene())(cycle, true);
  const cued = ({ poses }: SceneObservation) =>
    Object.fromEntries(Object.entries(poses).filter(([, pose]) => !idleSeqIds.has(pose.seqId)));
  // The magic attack on tick 10: its impact on the player at once, its cast on Yama 30 cycles later.
  const impact = (frame: number) => ({ spotAnimId: 3247, frame, at: [33.5, 36.5, 0] });
  const cast = (frame: number) => ({ spotAnimId: 3246, frame, at: [31.5, 30.5, 0] });

  it.each([
    { cycle: 305, poses: {}, effects: [impact(0)] },
    { cycle: 335, poses: { [PRIMARY_NPC_ACTOR_ID]: { seqId: 12144, frame: 2 } }, effects: [cast(0), impact(1)] },
    { cycle: 345, poses: { [PRIMARY_NPC_ACTOR_ID]: { seqId: 12144, frame: 2 } }, effects: [cast(0), impact(2)] },
    // The melee attack on tick 13 plays the secondary clip at once.
    { cycle: 395, poses: { [PRIMARY_NPC_ACTOR_ID]: { seqId: 12146, frame: 2 } }, effects: [] },
  ])('shows the same attack at cycle $cycle whether played or sought', async ({ cycle, poses, effects }) => {
    for (const observation of [await continuous(cycle), await seek(cycle)]) {
      expect(cued(observation)).toEqual(poses);
      expect(observation.effects).toEqual(effects);
    }
  });

  it.each([
    { name: 'both living', alsoTargetIds: ['partner:1'], diedTick: undefined },
    { name: 'only the user attacked', alsoTargetIds: [], diedTick: undefined },
    { name: 'a partner killed a tick into the cast', alsoTargetIds: ['partner:1'], diedTick: 11 },
  ])('shows one cast and its impact on each player it is at, live, played and sought: $name', async ({
    alsoTargetIds,
    diedTick,
  }) => {
    const frames = duoFrames(alsoTargetIds, diedTick);
    const live = await legacyScene(frames, true);
    const played = await legacyScene(frames);
    const solo = await legacyScene();
    for (let cycle = 270; cycle <= 420; cycle += 5) {
      const alone = solo(cycle);
      const struck = alone.effects.flatMap((effect) =>
        effect.spotAnimId === 3247 && alsoTargetIds.length > 0 ? [effect, { ...effect, at: PARTNER_AT }] : [effect],
      );
      const expected = {
        poses: cued(alone),
        effects: struck.sort((left, right) => left.spotAnimId - right.spotAnimId || left.at[0] - right.at[0]),
      };
      for (const [way, shown] of [
        ['live', live(cycle)],
        ['played', played(cycle)],
        ['sought', (await legacyScene(frames))(cycle, true)],
      ] as const)
        expect({ poses: cued(shown), effects: shown.effects }, `${way} at ${cycle}`).toEqual(expected);
    }
  });

  it('starts and ends the attack effects and body clips on the same cycles whether played or sought', async () => {
    const at = await legacyScene();
    const played = activeWindows((cycle) => at(cycle), 0, 480, idleSeqIds);
    // A non-melee attack reserves the body now and plays it after its 30-cycle internal delay, for
    // three ticks; a melee attack plays its secondary clip at once.
    const clips = { [`${PRIMARY_NPC_ACTOR_ID}:12144`]: [330, 389], [`${PRIMARY_NPC_ACTOR_ID}:12146`]: [390, 399] };
    const effects = { 3247: [300, 359], 3246: [330, 389] };
    expect(played).toEqual({ effects, clips });
    const sought = async (cycle: number) => {
      const observation = await seek(cycle);
      return [
        ...observation.effects.map(({ spotAnimId }) => String(spotAnimId)),
        ...Object.entries(cued(observation)).map(([actorId, { seqId }]) => `${actorId}:${seqId}`),
      ];
    };
    for (const [key, [first, last]] of Object.entries({ ...effects, ...clips })) {
      expect(await sought(first - 1), `${key} before ${first}`).not.toContain(key);
      expect(await sought(first), `${key} at ${first}`).toContain(key);
      expect(await sought(last), `${key} at ${last}`).toContain(key);
      expect(await sought(last + 1), `${key} after ${last}`).not.toContain(key);
    }
  });
});

describe("Yama's body on the NPC clock", () => {
  const arena = getArenaConfig();
  const unbounded = getArenaAllowUnboundedFallback();
  const built: SceneCompositor[] = [];
  afterEach(() => {
    for (const scene of built.splice(0)) scene.dispose();
    vi.restoreAllMocks();
    setArenaConfig(arena, unbounded);
  });

  async function yamaScene() {
    const scene = new YamaSceneCompositor();
    scene.setEncounterRenderConfig(YAMA_ENCOUNTER_RENDER_CONFIG);
    built.push(scene);
    const { loader, animation } = syntheticNpcAssets((id) => (id === YAMA_NPC_ID ? 5 : 1));
    await scene.loadNpc(loader, animation);
    installSyntheticSpotAnims(scene, YAMA_ATTACK_PRELOAD_IDS);
    return scene;
  }

  // Live play takes each frame's snapshot as it arrives: the cast's reservation on tick 10 plays the
  // body 30 cycles later and the melee on tick 13 at once, on the displayed cycle whatever the wall
  // clock does between frames, exactly as the replay and its seeks show it.
  it('starts the live cast and melee bodies on the cycles replay shows them, whatever the frame time', async () => {
    const frames = legacyYamaRecording().frames;
    const scene = await yamaScene();
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const live = (cycle: number) => {
      const frame = frames[Math.min(frames.length - 1, Math.floor(cycle / 30))];
      if (!frame) throw new RangeError(`No frame for cycle ${cycle}`);
      // An uneven wall clock: long and short frames, none of them the displayed time.
      now.mockReturnValue(1000 + cycle * 37 + (cycle % 7) * 90);
      return observeScene(
        scene,
        scene.build(
          {
            speedMultiplier: 1,
            interaction: { hoveredTile: null, targetTile: null },
            options: SCENE_OPTIONS,
            simulationState: frame.state,
            events: frame.events,
            interpolatedTick: cycle / 30,
          },
          IDENTITY_PROJECTION,
          VIEWPORT,
        ),
      );
    };
    const idleSeqIds = new Set(
      YAMA_ENCOUNTER_RENDER_CONFIG.preloadNpcTypes?.flatMap(({ idleSeqId }) => idleSeqId ?? []),
    );

    expect(activeWindows(live, 0, 480, idleSeqIds).clips).toEqual({
      [`${PRIMARY_NPC_ACTOR_ID}:12144`]: [330, 389],
      [`${PRIMARY_NPC_ACTOR_ID}:12146`]: [390, 399],
    });
  });
});
