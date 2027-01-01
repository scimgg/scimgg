import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  isInArena,
  isWalkableTile,
  setArenaConfig,
} from '../../core/constants';
import { zukWaveState } from '../../core/encounters/snapshot';
import {
  ENGINE_RUN_BOOTSTRAP_VERSION,
  type EngineRunBootstrap,
  type EngineRunConfig,
} from '../../core/engineRunConfig';
import { ReplayRecorder } from '../../core/ReplayRecorder';
import { ReplaySafetyError } from '../../core/replaySafety';
import { ReplayTakeoverWork } from '../../core/replayTakeover';
import type { EngineAction } from '../../core/SimulationEngine';
import { diffResumableState } from '../../replay/resumableState';
import { CollisionFlag } from '../../rs/collision/CollisionFlag';
import { analyzeWalkability } from '../../rs/collision/WalkabilityAnalyzer';
import { zukWaveView } from '../../test/helpers/zukWave';
import { createEmptyCombatSupplies } from '../../types/encounterLoadout';
import { createEmptyInventory } from '../../types/inventory';
import { createDefaultStats } from '../../types/playerState';
import { type MechanicsConfig, PrayerType } from '../../types/simulation';
import { readActualZukSetCountdown } from '../../types/zukSetTimer';
import { encounterReplayVersion } from '../catalog';
import { encounterControlsForKind } from '../modules';
import { encounterReplayChapters } from '../practiceChrome';
import { encounterRegistry } from '../registry';
import {
  createSimulationEngineForNewRun,
  createSimulationEngineFromRunConfig,
  reconstructReplayPrefix,
  type SimulationEngineBuildInput,
} from '../simulationEngineFactory';
import type { WhispererEncounterCommand } from '../whisperer/commands';

let arenaConfig = getArenaConfig();
let allowUnboundedFallback = false;
beforeEach(() => {
  arenaConfig = getArenaConfig();
  allowUnboundedFallback = getArenaAllowUnboundedFallback();
});
afterEach(() => {
  setArenaConfig(arenaConfig, allowUnboundedFallback);
  vi.restoreAllMocks();
});

/**
 * `runConfig` re-labelled as a recording of `kind`, stamped with that kind's own epoch so the
 * rebuild reaches the check under test rather than stopping at an epoch mismatch.
 */
function recordedAs(runConfig: EngineRunConfig, kind: string, seeds: Record<string, unknown>): EngineRunConfig {
  const encounterVersion = encounterReplayVersion(kind);
  if (!runConfig.bootstrap || encounterVersion === null) throw new TypeError(`Cannot record as ${kind}`);
  return { ...runConfig, encounter: { kind, seeds }, bootstrap: { ...runConfig.bootstrap, encounterVersion } };
}

/** TzKal-Zuk is the Inferno's wave 69: a run practicing him starts there. */
const ZUK_START = { infernoStartWave: '69' } as const;

function newRun(overrides: Partial<SimulationEngineBuildInput> = {}) {
  return createSimulationEngineForNewRun({
    encounterConfig: { kind: 'yama_p3', mechanics: { infiniteHealth: true } },
    enableIntro: false,
    stats: createDefaultStats(),
    inventory: createEmptyInventory(),
    equipment: {},
    combatSupplies: createEmptyCombatSupplies(),
    attackStylePerCategory: {},
    combatSeed: 0x1234abcd,
    ...overrides,
  });
}

describe('unified encounter setup', () => {
  it.each(
    [0, 1].flatMap((seed) =>
      [undefined, 'random', 'unknown', true, 'left', 'right'].flatMap((choice) =>
        [0, 1].map((tick) => ({ seed, choice, tick })),
      ),
    ),
  )('starts Zuk seed $seed with choice $choice at tick $tick', ({ seed, choice, tick }) => {
    vi.spyOn(Math, 'random').mockReturnValue(seed / 0x100000000);
    const movingEast = choice === 'right' || (choice !== 'left' && seed === 1);

    const engine = newRun({
      encounterConfig: {
        kind: 'inferno',
        mechanics: choice === undefined ? ZUK_START : { ...ZUK_START, zukShieldStart: choice },
      },
    });
    if (tick === 1) engine.advanceTick(engine.playerPosition);

    expect(zukWaveView(engine)).toMatchObject({
      state: { shieldX: 30 + tick * (movingEast ? 1 : -1), shieldMovingEast: movingEast },
    });
    expect(engine.getState().npcs.find((npc) => npc.id === 'zuk_shield')?.position).toEqual([
      30 + tick * (movingEast ? 1 : -1),
      48,
    ]);
    expect(engine.getRunConfig().encounter.seeds).toEqual({ runSeed: seed });
  });

  it.each(
    [0, 1].flatMap((seed) => ['random', 'left', 'right'].map((choice) => ({ seed, choice }))),
  )('reconstructs Zuk seed $seed choice $choice from tick zero through a mid-fight choice change', ({
    seed,
    choice,
  }) => {
    vi.spyOn(Math, 'random').mockReturnValue(seed / 0x100000000);
    const original = newRun({
      encounterConfig: {
        kind: 'inferno',
        mechanics: { ...ZUK_START, zukShieldStart: choice, infiniteHealth: true, zukAttacks: false, zukSets: false },
      },
    });
    const config = original.getRunConfig();
    const initial = original.getState();
    const recorder = new ReplayRecorder();
    recorder.startRun(config);
    recorder.recordFrame(0, initial.playerPosition, initial, []);
    for (let tick = 1; tick <= 20; tick++) {
      if (tick === 5) original.setMechanicsConfig({ ...original.getMechanicsConfig(), zukShieldStart: 'right' });
      original.advanceTick(initial.playerPosition);
      recorder.recordFrame(tick, initial.playerPosition, original.getState(), original.getLastTickEvents());
    }
    const expected = original.getState();
    const frames = recorder.exportData().frames;

    const opening = reconstructReplayPrefix(config, frames, 0, null);
    const replayed = reconstructReplayPrefix(config, frames, 20, null);
    original.reset(undefined, config);

    if (!opening || !replayed) throw new TypeError('Missing Zuk direction reconstruction');
    expect(diffResumableState(initial, opening.getState())).toEqual([]);
    expect(diffResumableState(initial, original.getState())).toEqual([]);
    expect(diffResumableState(expected, replayed.getState())).toEqual([]);
    for (const frame of frames.slice(1)) {
      if (frame.state.mechanicsConfig) original.setMechanicsConfig(frame.state.mechanicsConfig);
      original.advanceTick(frame.input);
      const hydrated = recorder.getFrame(frame.tick);
      if (!hydrated) throw new TypeError('Missing direction replay frame');
      expect(diffResumableState(hydrated.state, original.getState())).toEqual([]);
    }
  });

  // A frame keeps its final settings and its picks, not which of the two came first.
  it.each(
    [[1350], [540], [1350, 540]].flatMap((chips) =>
      [
        { before: false, after: true },
        { before: true, after: false },
      ].map((tornado) => ({ chips, ...tornado })),
    ),
  )('rebuilds the Leviathan with chips $chips picked before the first tick, its tornado switched $before then $after', ({
    chips,
    before,
    after,
  }) => {
    const mechanics = { infiniteHealth: true, leviathanTornado: before };
    const original = newRun({ encounterConfig: { kind: 'leviathan', mechanics } });
    const config = original.getRunConfig();
    const start = original.playerPosition;
    const recorder = new ReplayRecorder();
    recorder.startRun(config);
    recorder.recordFrame(0, start, original.getState(), []);
    for (const hp of chips) {
      const action = { type: 'applyBossHpPreset', hp } as const;
      original.applyAction(action);
      recorder.recordAction(action);
    }
    original.setMechanicsConfig({ ...original.getMechanicsConfig(), leviathanTornado: after });
    for (let tick = 1; tick <= 5; tick++) {
      original.advanceTick(start);
      recorder.recordFrame(tick, start, original.getState(), original.getLastTickEvents());
      const rebuilt = reconstructReplayPrefix(config, recorder.exportData().frames, tick, null);
      if (!rebuilt) throw new TypeError('Missing Leviathan reconstruction');
      expect(diffResumableState(original.getState(), rebuilt.getState()), `tick ${tick}`).toEqual([]);
    }
    expect(original.getState().npcs.some(({ id }) => id === 'leviathan-tornado')).toBe(after);
  });

  it('rebuilds and continues a run whose Infinite Boss Health was switched in the middle of it', () => {
    setArenaConfig({ bounds: null, collisionMap: null, walkableTiles: null }, true);
    const original = newRun({
      encounterConfig: { kind: 'yama_p3', mechanics: { infiniteHealth: true, voidFlares: false } },
      // A godsword, which walks up to him.
      equipment: { weapon: 11806 },
      startPosition: [31, 37],
    });
    const config = original.getRunConfig();
    expect(config.bootstrap?.mechanicsConfig).not.toHaveProperty('infiniteBossHealth');
    const recorder = new ReplayRecorder();
    recorder.startRun(config);
    recorder.recordFrame(0, original.playerPosition, original.getState(), []);
    const hpOf = () => original.getState().npcs.find(({ id }) => id === 'yama')?.hp ?? 0;
    const act = (action: EngineAction) => {
      original.applyAction(action);
      recorder.recordAction(action);
    };
    const trace: number[] = [];
    act({ type: 'attackTarget', targetId: 'yama' });
    for (let tick = 1; tick <= 60; tick++) {
      if (tick === 20 || tick === 40)
        original.setMechanicsConfig({ ...original.getMechanicsConfig(), infiniteBossHealth: tick === 20 });
      if (tick === 30) act({ type: 'setBossHp', hp: 300 });
      const input = original.playerPosition;
      original.advanceTick(input);
      recorder.recordFrame(tick, input, original.getState(), original.getLastTickEvents());
      trace[tick] = hpOf();
    }
    expect(trace[19]).toBeLessThan(trace[1]);
    expect(new Set(trace.slice(20, 30))).toEqual(new Set([trace[19]]));
    expect(new Set(trace.slice(30, 40))).toEqual(new Set([300]));
    expect(trace[60]).toBeLessThan(300);

    for (const through of [15, 25, 35, 60]) {
      const rebuilt = reconstructReplayPrefix(config, recorder.exportData().frames, through, null);
      const recorded = recorder.getFrame(through);
      if (!rebuilt || !recorded) throw new TypeError('Missing reconstruction');
      expect(diffResumableState(recorded.state, rebuilt.getState()), `through ${through}`).toEqual([]);
    }
  });

  it('rebuilds and continues a Whisperer run through its practice switches and actions', () => {
    setArenaConfig({ bounds: null, collisionMap: null, walkableTiles: null }, true);
    const act = (attack: WhispererEncounterCommand['attack']): EngineAction => ({
      type: 'encounterCommand',
      command: { encounter: 'whisperer', type: 'trigger', attack },
    });
    const switches: Readonly<Record<number, Partial<MechanicsConfig>>> = {
      // Off within the triggered volley, and on within the silent one after it.
      12: { whispererVolleys: false },
      22: { whispererVolleys: true, whispererTentacles: false },
      50: { whispererBind: false },
      110: { whispererTentacles: true },
      // The enrage's shots.
      150: { whispererVolleys: false },
      155: { whispererVolleys: true },
    };
    const actions: Readonly<Record<number, readonly EngineAction[]>> = {
      10: [act('volley')],
      24: [act('tentacles')],
      40: [act('screech')],
      120: [act('bind')],
      140: [act('enrage')],
    };
    const TICKS = 165;
    const original = newRun({ encounterConfig: { kind: 'whisperer', mechanics: { infiniteHealth: true } } });
    const config = original.getRunConfig();
    const start = original.playerPosition;
    const recorder = new ReplayRecorder();
    recorder.startRun(config);
    recorder.recordFrame(0, start, original.getState(), []);
    const play = (engine: typeof original, tick: number, record?: ReplayRecorder) => {
      if (switches[tick]) engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), ...switches[tick] });
      for (const action of actions[tick] ?? []) {
        engine.applyAction(action);
        record?.recordAction(action);
      }
      engine.advanceTick(start);
      record?.recordFrame(tick, start, engine.getState(), engine.getLastTickEvents());
    };
    // Copies: a run's state shares the history it goes on adding to.
    const states = [structuredClone(original.getState())];
    for (let tick = 1; tick <= TICKS; tick++) {
      play(original, tick, recorder);
      states.push(structuredClone(original.getState()));
    }
    const { frames } = recorder.exportData();
    // Within each volley, the special, the time the bind would take, the triggered bind and the enrage; played on past
    // the switches and actions that come next. The whole state is compared each tick, so a divergence shows at once.
    for (const handoff of [13, 23, 48, 90, 123, 145, 152]) {
      const rebuilt = reconstructReplayPrefix(config, frames, handoff, null);
      if (!rebuilt) throw new TypeError('Missing Whisperer reconstruction');
      expect(diffResumableState(states[handoff], rebuilt.getState()), `handoff ${handoff}`).toEqual([]);
      for (let tick = handoff + 1; tick <= Math.min(handoff + 10, TICKS); tick++) {
        play(rebuilt, tick);
        expect(diffResumableState(states[tick], rebuilt.getState()), `handoff ${handoff}, tick ${tick}`).toEqual([]);
      }
    }
    // Not a run of nothing: the forced wave rose with its switch off, and the special and the enrage came.
    expect(states[24].npcs.length).toBeGreaterThan(1);
    const fight = (tick: number) => {
      const { encounter } = states[tick];
      return encounter.kind === 'whisperer' ? encounter.state : null;
    };
    expect(fight(40)?.special).toBe('screech');
    expect(fight(TICKS)?.enraged).toBe(true);
  });

  it('continues event IDs past the recorded prefix so a taken-over branch never repeats one', () => {
    const original = newRun();
    // The recorded engine can be far ahead of a rebuild, e.g. after earlier attempts on the same engine.
    original.continueEventIdsAfter(1000);
    const config = original.getRunConfig();
    const recorder = new ReplayRecorder();
    recorder.startRun(config);
    const initial = original.getState();
    recorder.recordFrame(0, initial.playerPosition, initial, []);
    for (let tick = 1; tick <= 20; tick++) {
      original.advanceTick(initial.playerPosition);
      recorder.recordFrame(tick, initial.playerPosition, original.getState(), original.getLastTickEvents());
    }
    const frames = recorder.exportData().frames;
    const recordedIds = frames.slice(0, 11).flatMap((frame) => frame.events.map((event) => event.eventId));
    expect(recordedIds.length).toBeGreaterThan(0);

    const resumed = reconstructReplayPrefix(config, frames, 10, null);
    if (!resumed) throw new TypeError('Missing reconstruction');
    resumed.advanceTick(initial.playerPosition);

    const resumedIds = resumed.getLastTickEvents().map((event) => event.eventId);
    expect(resumedIds.length).toBeGreaterThan(0);
    expect(Math.min(...resumedIds)).toBe(Math.max(...recordedIds) + 1);
  });

  it.each(
    encounterRegistry.getRegisteredKinds(),
  )('starts %s with its own defaults when mechanics are empty', (kind) => {
    const engine = newRun({ encounterConfig: { kind, mechanics: {} } });

    expect(engine.getMechanicsConfig()).toMatchObject(encounterControlsForKind(kind)?.defaultMechanicsConfig ?? {});
    expect(engine.getRunConfig().encounter.kind).toBe(kind);
  });

  it.each(encounterRegistry.getRegisteredKinds())('preserves %s defaults and recorded runs', (kind) => {
    const original = newRun({ encounterConfig: { kind, mechanics: { infiniteHealth: true } } });
    const recorded = structuredClone(original.getRunConfig());
    expect(recorded.encounter.kind).toBe(kind);
    expect(original.getMechanicsConfig()).toMatchObject({
      ...encounterControlsForKind(kind)?.defaultMechanicsConfig,
      infiniteHealth: true,
    });
    expect(recorded.bootstrap?.encounterConfig).toBeUndefined();

    const rebuilt = createSimulationEngineFromRunConfig(recorded, null);

    if (!rebuilt) throw new TypeError('Expected a rebuilt engine');
    expect(rebuilt.getRunConfig()).toEqual(recorded);
    expect(diffResumableState(original.getState(), rebuilt.getState())).toEqual([]);
    for (let tick = 0; tick < 100; tick++) {
      original.advanceTick(original.playerPosition);
      rebuilt.advanceTick(rebuilt.playerPosition);
      expect(diffResumableState(original.getState(), rebuilt.getState())).toEqual([]);
    }
  });

  it.each([
    'east',
    'west',
    'random',
  ] as const)('refuses new Zuk runs carrying the unsupported %s option', (shieldDirection) => {
    const encounterConfig = { kind: 'inferno', options: { shieldDirection }, mechanics: ZUK_START };

    // By name: the kind is registered, so this must not read as an unknown encounter.
    expect(() => newRun({ encounterConfig })).toThrow(/accepts no constructor options; got: shieldDirection/);
  });

  it('records only the Zuk encounter seed for reconstruction', () => {
    expect(encounterRegistry.getRegisteredKinds()).toContain('inferno');
    const recorded = newRun({ encounterConfig: { kind: 'inferno', mechanics: ZUK_START } }).getRunConfig();
    expect(recorded.encounter.seeds).toEqual({ runSeed: expect.any(Number) });
    expect(recorded.bootstrap?.encounterConfig).toBeUndefined();
  });

  it.each([
    {},
    { runSeed: null },
    { runSeed: '7' },
    { runSeed: -1 },
    { runSeed: 0x100000000 },
    { runSeed: 1.5 },
    { runSeed: Number.NaN },
    { runSeed: Number.POSITIVE_INFINITY },
    { runSeed: 7, shieldDirection: 'west' },
  ])('preserves the active arena and engine when rejecting invalid Zuk seeds %j', (seeds) => {
    const original = newRun({ startPosition: [29, 35] });
    original.advanceTick(original.playerPosition);
    const originalState = structuredClone(original.getState());
    const originalRunConfig = structuredClone(original.getRunConfig());
    const { collisionMap } = analyzeWalkability({
      mapX: 0,
      mapY: 0,
      tileHeights: [],
      tileUnderlays: [],
      tileOverlays: [],
      tileShapes: [],
      tileRotations: [],
      tileRenderFlags: [],
      tileLightOcclusions: [],
    });
    collisionMap.flag(29, 36, CollisionFlag.OBJECT);
    const activeArena = {
      bounds: { minX: 28, maxX: 34, minY: 34, maxY: 40, width: 7, height: 7 },
      walkableTiles: new Set(['29,35']),
      collisionMap,
    };
    setArenaConfig(activeArena);
    const recorded = recordedAs(originalRunConfig, 'inferno', seeds);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const rebuilt = createSimulationEngineFromRunConfig(recorded, null);

    expect(rebuilt).toBeNull();
    expect(original.getState()).toEqual(originalState);
    expect(original.getRunConfig()).toEqual(originalRunConfig);
    expect(getArenaConfig()).toEqual(activeArena);
    expect(getArenaConfig().bounds).toBe(activeArena.bounds);
    expect(getArenaConfig().walkableTiles).toBe(activeArena.walkableTiles);
    expect(getArenaConfig().collisionMap).toBe(collisionMap);
    expect(collisionMap.hasFlag(29, 36, CollisionFlag.OBJECT)).toBe(true);
    expect(isInArena(28, 34)).toBe(true);
    expect(isInArena(35, 34)).toBe(false);
    expect(isWalkableTile(29, 35)).toBe(true);
    expect(isWalkableTile(29, 36)).toBe(false);
  });

  it.each([
    {},
    { encounterSeed: 'x' },
    { encounterSeed: -1 },
    { encounterSeed: 7, extra: 1 },
  ])('cannot rebuild a recorded Zulrah run whose seed record is malformed %j', (seeds) => {
    const recorded = newRun({
      encounterConfig: { kind: 'zulrah', mechanics: { infiniteHealth: true } },
    }).getRunConfig();
    expect(recorded.encounter.seeds).toEqual({ encounterSeed: expect.any(Number) });
    expect(createSimulationEngineFromRunConfig(recorded, null)?.getRunConfig().encounter.seeds).toEqual(
      recorded.encounter.seeds,
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(createSimulationEngineFromRunConfig({ ...recorded, encounter: { kind: 'zulrah', seeds } }, null)).toBeNull();
  });

  it('refuses a recorded Zuk run whose bootstrap carries unsupported constructor options', () => {
    const source = newRun().getRunConfig();
    if (!source.bootstrap) throw new TypeError('Expected a recorded bootstrap');
    const withOptions = { ...source, bootstrap: { ...source.bootstrap, encounterConfig: { shieldDirection: 'west' } } };
    const recorded = recordedAs(withOptions, 'inferno', { runSeed: 7 });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(createSimulationEngineFromRunConfig(recorded, null)).toBeNull();
  });

  it('preserves opaque constructor options through supported encounter reconstruction', () => {
    const options = { fixtureOption: 'recorded' };
    const original = newRun({ encounterConfig: { kind: 'yama_p3', options, mechanics: { infiniteHealth: true } } });
    const recorded = original.getRunConfig();

    const rebuilt = createSimulationEngineFromRunConfig(recorded, null);

    expect(rebuilt?.getRunConfig().bootstrap?.encounterConfig).toEqual(options);
    expect(rebuilt?.getRunConfig().encounter.seeds).toEqual(recorded.encounter.seeds);
  });

  it('updates live mechanics without resetting ticks, actors or constructor options', () => {
    const engine = newRun({
      encounterConfig: { kind: 'yama_p3', options: { fixtureOption: 'recorded' }, mechanics: { infiniteHealth: true } },
    });
    for (let tick = 0; tick < 10; tick++) engine.advanceTick(engine.playerPosition);
    const before = structuredClone(engine.getState());
    const recorded = engine.getRunConfig();

    engine.setMechanicsConfig({ infiniteHealth: true, fireballs: false });

    expect(engine.getState()).toMatchObject({
      currentTick: before.currentTick,
      npcs: before.npcs,
      playerPosition: before.playerPosition,
      encounter: { kind: before.encounter.kind, state: before.encounter.state },
    });
    expect(engine.getMechanicsConfig().fireballs).toBe(false);
    expect(engine.getRunConfig().encounter.seeds).toEqual(recorded.encounter.seeds);
    expect(engine.getRunConfig().bootstrap?.encounterConfig).toEqual({ fixtureOption: 'recorded' });
    engine.advanceTick(engine.playerPosition);
    expect(engine.currentTick).toBe(11);
  });
});

describe('createSimulationEngineFromRunConfig', () => {
  it.each([
    { fallback: true, fails: false },
    { fallback: true, fails: true },
    { fallback: false, fails: false },
    { fallback: false, fails: true },
  ])('restores the exact viewer fallback $fallback after reconstruction (fails: $fails)', ({ fallback, fails }) => {
    const original = newRun({
      encounterConfig: {
        kind: 'inferno',
        mechanics: { ...ZUK_START, infiniteHealth: true, zukAttacks: false, zukSets: false },
      },
    });
    const recorder = new ReplayRecorder();
    const state = original.getState();
    const config = original.getRunConfig();
    recorder.startRun(config);
    recorder.recordFrame(0, state.playerPosition, state, []);
    const baseline = recorder.exportData().frames[0];
    const frames = [
      baseline,
      {
        ...baseline,
        actions: [{ type: 'encounterCommand', command: { encounter: 'zuk', type: 'spawn-healers' } } as const],
      },
    ];
    const viewerArena = { bounds: null, walkableTiles: new Set(['0,0']), collisionMap: null };
    if (fallback) setArenaConfig(viewerArena, true);
    else setArenaConfig(viewerArena);

    const reconstruct = () =>
      reconstructReplayPrefix(config, frames, 1, null, new ReplayTakeoverWork({ maxNpcs: fails ? 3 : 10 }));
    if (fails) expect(reconstruct).toThrow(ReplaySafetyError);
    else expect(reconstruct()?.currentTick).toBe(1);

    expect(getArenaConfig()).toEqual(viewerArena);
    expect(getArenaConfig().walkableTiles).toBe(viewerArena.walkableTiles);
    expect(isWalkableTile(0, 0)).toBe(true);
    expect(isWalkableTile(999, 999)).toBe(false);
    expect(isInArena(999, 999)).toBe(fallback);
  });

  it('keeps policy exceptions typed through the factory catch', () => {
    const original = newRun({ encounterConfig: { kind: 'inferno', mechanics: ZUK_START } });
    expect(() =>
      createSimulationEngineFromRunConfig(original.getRunConfig(), null, new ReplayTakeoverWork({ maxNpcs: 1 })),
    ).toThrow(ReplaySafetyError);
  });

  it.each(['inventory', 'attackStylePerCategory'])('bounds bootstrap %s before creating an encounter', (field) => {
    const config = newRun().getRunConfig();
    if (!config.bootstrap) throw new Error('Missing bootstrap');
    const hostile = {
      ...config,
      bootstrap: {
        ...config.bootstrap,
        [field]:
          field === 'inventory'
            ? Array.from({ length: 29 }, () => null)
            : Object.fromEntries(Array.from({ length: 257 }, (_, index) => [String(index), 0])),
      },
    };
    const create = vi.spyOn(encounterRegistry, 'create');
    expect(() => createSimulationEngineFromRunConfig(hostile, null)).toThrow(ReplaySafetyError);
    expect(create).not.toHaveBeenCalled();
  });

  it('restores the viewer arena after a bounded mid-prefix failure', () => {
    const original = newRun({
      encounterConfig: {
        kind: 'inferno',
        mechanics: { ...ZUK_START, infiniteHealth: true, zukAttacks: false, zukSets: false },
      },
    });
    const recorder = new ReplayRecorder();
    const state = original.getState();
    const config = original.getRunConfig();
    recorder.startRun(config);
    recorder.recordFrame(0, state.playerPosition, state, []);
    const baseline = recorder.exportData().frames[0];
    const frames = [
      baseline,
      {
        ...baseline,
        actions: [{ type: 'encounterCommand', command: { encounter: 'zuk', type: 'spawn-healers' } } as const],
      },
    ];
    const viewerArena = { bounds: null, walkableTiles: new Set(['1,1']), collisionMap: null };
    setArenaConfig(viewerArena);

    expect(() => reconstructReplayPrefix(config, frames, 1, null, new ReplayTakeoverWork({ maxNpcs: 3 }))).toThrow(
      ReplaySafetyError,
    );
    expect(getArenaConfig()).toEqual(viewerArena);
    expect(original.getState()).toEqual(state);
  });

  it('validates a real prefix and permits unrestricted live continuation after releasing limits', () => {
    const original = newRun({
      encounterConfig: {
        kind: 'inferno',
        mechanics: { ...ZUK_START, infiniteHealth: true, zukAttacks: false, zukSets: false },
      },
    });
    const config = original.getRunConfig();
    const recorder = new ReplayRecorder();
    const position = original.playerPosition;
    recorder.startRun(config);
    recorder.recordFrame(0, position, original.getState(), []);
    const action = { type: 'runToggle' } as const;
    recorder.recordAction(action);
    original.applyAction(action);
    original.advanceTick(position);
    recorder.recordFrame(1, position, original.getState(), original.getLastTickEvents());
    const work = new ReplayTakeoverWork({ maxActions: 1, maxTicks: 1, maxNpcs: 2, maxSpawns: 2, maxNpcTicks: 2 });

    const rebuilt = reconstructReplayPrefix(config, recorder.exportData().frames, 1, null, work);

    if (!rebuilt) throw new Error('Expected reconstructed prefix');
    expect(diffResumableState(original.getState(), rebuilt.getState())).toEqual([]);
    expect(work.getStats()).toEqual({ actions: 1, ticks: 1, npcTicks: 2, partnerTicks: 0, spawns: 2 });
    rebuilt.releaseReplayTakeoverLimits();
    for (const engine of [original, rebuilt]) {
      engine.applyAction({ type: 'encounterCommand', command: { encounter: 'zuk', type: 'spawn-healers' } });
      engine.advanceTick(position);
    }
    expect(diffResumableState(original.getState(), rebuilt.getState())).toEqual([]);
    expect(work.getStats()).toEqual({ actions: 1, ticks: 1, npcTicks: 2, partnerTicks: 0, spawns: 2 });
  });

  it('keeps a version-15 recording (before the one poison counter) playable but refuses its takeover', () => {
    const original = newRun();
    const config = original.getRunConfig();
    expect(config.bootstrap?.version).toBe(ENGINE_RUN_BOOTSTRAP_VERSION);
    const recorder = new ReplayRecorder();
    const position = original.playerPosition;
    recorder.startRun(config);
    recorder.recordFrame(0, position, original.getState(), []);
    for (let tick = 1; tick <= 6; tick++) {
      original.advanceTick(position);
      recorder.recordFrame(tick, position, original.getState(), original.getLastTickEvents());
    }
    const { frames } = recorder.exportData();
    expect(reconstructReplayPrefix(config, frames, 6, null)).not.toBeNull();
    if (!config.bootstrap) throw new Error('Missing bootstrap');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { encounterVersion: _encounterVersion, ...opening } = config.bootstrap;
    const recorded15: EngineRunConfig = { ...config, bootstrap: { ...opening, version: 15 } };

    // Playback needs only the frames, which are untouched; takeover is refused.
    expect(frames).toHaveLength(7);
    expect(createSimulationEngineFromRunConfig(recorded15, null)).toBeNull();
    expect(reconstructReplayPrefix(recorded15, frames, 6, null)).toBeNull();
  });

  describe('replay epochs', () => {
    /** Records `ticks` idle ticks of `original` under `runConfig`, then exports and reloads them. */
    function reloadedRecording(original: ReturnType<typeof newRun>, runConfig: EngineRunConfig, ticks: number) {
      const recorder = new ReplayRecorder();
      const position = original.playerPosition;
      recorder.startRun(runConfig);
      recorder.recordFrame(0, position, original.getState(), []);
      for (let tick = 1; tick <= ticks; tick++) {
        original.advanceTick(position);
        recorder.recordFrame(tick, position, original.getState(), original.getLastTickEvents());
      }
      const reloaded = new ReplayRecorder();
      reloaded.load(structuredClone(recorder.exportData()));
      const reloadedConfig = reloaded.getRunConfig();
      if (!reloadedConfig) throw new Error('Expected a reloaded run config');
      return { reloaded, runConfig: reloadedConfig };
    }

    function version16(runConfig: EngineRunConfig): EngineRunConfig {
      if (!runConfig.bootstrap) throw new Error('Missing bootstrap');
      // Literally what a version-16 engine wrote: the shared version and no encounter epoch.
      const { encounterVersion: _encounterVersion, ...opening } = runConfig.bootstrap;
      return { ...runConfig, bootstrap: { ...opening, version: 16 } };
    }

    it.each([
      'yama_p3',
      'yama_p3_divine',
    ])('plays a version-16 %s recording back without takeover and exports it unchanged', (kind) => {
      // Version 16 spans the recoil ring change (#9), which shipped without a bump, so the same
      // number covers recordings from before and after it: none can be taken over.
      const original = newRun({ encounterConfig: { kind, mechanics: { infiniteHealth: true } } });
      const recorded16 = version16(original.getRunConfig());

      const { reloaded, runConfig } = reloadedRecording(original, recorded16, 6);

      expect(reloaded.getReconstructionFrames()).toHaveLength(7);
      expect(createSimulationEngineFromRunConfig(runConfig, null)).toBeNull();
      expect(reconstructReplayPrefix(runConfig, reloaded.getReconstructionFrames(), 6, null)).toBeNull();
      // Loading never restamps a recording as current: it is exported with the pair it was made under.
      expect(reloaded.exportData().runConfig?.bootstrap).toEqual(recorded16.bootstrap);
      expect(reloaded.exportData().runConfig?.bootstrap).not.toHaveProperty('encounterVersion');
    });

    it("keeps a current recording's engine and encounter epochs through export and reload", () => {
      const original = newRun();
      const recorded = original.getRunConfig();

      const { reloaded, runConfig } = reloadedRecording(original, recorded, 3);

      expect(runConfig.bootstrap?.version).toBe(ENGINE_RUN_BOOTSTRAP_VERSION);
      expect(runConfig.bootstrap?.encounterVersion).toBe(recorded.bootstrap?.encounterVersion);
      expect(reconstructReplayPrefix(runConfig, reloaded.getReconstructionFrames(), 3, null)).not.toBeNull();
    });

    it.each<[string, (bootstrap: EngineRunBootstrap) => EngineRunBootstrap]>([
      [
        'another encounter epoch',
        (bootstrap) => {
          if (bootstrap.encounterVersion === undefined) throw new Error('Missing encounter epoch');
          return { ...bootstrap, encounterVersion: bootstrap.encounterVersion + 1 };
        },
      ],
      ['another engine epoch', (bootstrap) => ({ ...bootstrap, version: ENGINE_RUN_BOOTSTRAP_VERSION + 1 })],
      [
        'no encounter epoch on the current engine epoch',
        ({ encounterVersion: _encounterVersion, ...bootstrap }) => bootstrap,
      ],
    ])('keeps a recording under %s playable but refuses its takeover', (_label, change) => {
      const original = newRun();
      const config = original.getRunConfig();
      if (!config.bootstrap) throw new Error('Missing bootstrap');
      const recorded: EngineRunConfig = { ...config, bootstrap: change(config.bootstrap) };

      const { reloaded, runConfig } = reloadedRecording(original, recorded, 3);

      // Playback needs only the frames; the epochs gate takeover alone.
      expect(reloaded.getReconstructionFrames()).toHaveLength(4);
      expect(createSimulationEngineFromRunConfig(runConfig, null)).toBeNull();
      expect(reconstructReplayPrefix(runConfig, reloaded.getReconstructionFrames(), 3, null)).toBeNull();
    });
  });

  it('lands a live encounter command on the same tick when the replay rebuilds it', () => {
    const original = newRun();
    const config = original.getRunConfig();
    const recorder = new ReplayRecorder();
    const position = original.playerPosition;
    recorder.startRun(config);
    recorder.recordFrame(0, position, original.getState(), []);
    const command = { encounter: 'yama_p3', type: 'spawn-void-flare' } as const;
    for (let tick = 1; tick <= 8; tick++) {
      // What the debug button does: queue it and record it, between two ticks.
      if (tick === 4) {
        expect(original.queueEncounterCommand(command)).toBe(true);
        recorder.recordAction({ type: 'encounterCommand', command });
      }
      original.advanceTick(position);
      recorder.recordFrame(tick, position, original.getState(), original.getLastTickEvents());
    }
    const frames = recorder.exportData().frames;
    expect(frames[4]?.actions).toEqual([{ type: 'encounterCommand', command }]);

    const rebuilt = reconstructReplayPrefix(config, frames, 8, null);

    if (!rebuilt) throw new Error('Expected reconstructed prefix');
    // The practice tag is part of the recorded state, so the rebuild has to reproduce it too.
    const flareSpawns = (state: ReturnType<typeof original.getState>) =>
      state.npcs.filter((npc) => npc.archetypeId === 'voidflare').map((npc) => [npc.spawnTick, npc.spawnOrigin]);
    expect(flareSpawns(original.getState())).toEqual([[4, 'practice']]);
    expect(flareSpawns(rebuilt.getState())).toEqual([[4, 'practice']]);
    expect(diffResumableState(original.getState(), rebuilt.getState())).toEqual([]);
  });

  it('imposes no frame cap on a long local prefix', () => {
    const original = newRun();
    const recorder = new ReplayRecorder();
    const position = original.playerPosition;
    recorder.startRun(original.getRunConfig());
    recorder.recordFrame(0, position, original.getState(), []);
    const frame = recorder.exportData().frames[0];
    const work = new ReplayTakeoverWork();
    const rebuilt = reconstructReplayPrefix(
      original.getRunConfig(),
      Array.from({ length: 1502 }, () => frame),
      1501,
      null,
      work,
    );
    expect(rebuilt?.currentTick).toBe(1501);
    expect(work.getStats().ticks).toBe(1501);
  });
  it('rejects the 65536-command prefix before constructing any encounter', () => {
    const original = newRun({ encounterConfig: { kind: 'inferno', mechanics: ZUK_START } });
    const recorder = new ReplayRecorder();
    const state = original.getState();
    const runConfig = original.getRunConfig();
    recorder.startRun(runConfig);
    recorder.recordFrame(0, state.playerPosition, state, []);
    const baseline = recorder.exportData().frames[0];
    const action = { type: 'encounterCommand', command: { encounter: 'zuk', type: 'spawn-healers' } } as const;
    const frames = [
      baseline,
      ...Array.from({ length: 256 }, () => ({
        ...baseline,
        actions: Array.from({ length: 256 }, () => action),
      })),
    ];
    const create = vi.spyOn(encounterRegistry, 'create').mockImplementation(() => {
      throw new Error('Guard: engine construction reached');
    });

    expect(() => reconstructReplayPrefix(runConfig, frames, 256, null)).toThrow(
      expect.objectContaining({
        reason: 'takeover-work-limit',
      }),
    );
    expect(create).not.toHaveBeenCalled();
  });
  it('rebuilds an engine that matches the run it was captured from', () => {
    const original = newRun();
    const runConfig = original.getRunConfig();

    const rebuilt = createSimulationEngineFromRunConfig(runConfig, null);

    // Then: same landing tile and same encounter, before a single tick is replayed.
    expect(rebuilt).not.toBeNull();
    expect(diffResumableState(original.getState(), (rebuilt as NonNullable<typeof rebuilt>).getState())).toEqual([]);
  });

  it('carries the variant starting hitpoints through the rebuild', () => {
    const original = newRun({ startHp: 15 });

    const rebuilt = createSimulationEngineFromRunConfig(original.getRunConfig(), null);

    expect(rebuilt?.getState().playerHP).toBe(15);
  });

  it('reproduces the run seeds so the rebuilt fight is the same fight', () => {
    const original = newRun();
    const runConfig = original.getRunConfig();

    const first = createSimulationEngineFromRunConfig(runConfig, null);
    const second = createSimulationEngineFromRunConfig(runConfig, null);
    for (const engine of [first, second]) {
      for (let tick = 0; tick < 25; tick++) engine?.advanceTick(engine.playerPosition);
    }

    // Then: identical, which is what makes replaying a recorded prefix sound.
    expect(diffResumableState(first?.getState() as never, second?.getState() as never)).toEqual([]);
  });

  it('stays in step with the original across a void flare detonation and its delayed hit', () => {
    const original = newRun();
    const rebuilt = createSimulationEngineFromRunConfig(original.getRunConfig(), null);
    if (!rebuilt) throw new TypeError('Expected a rebuilt engine');

    // A flare's damage lands the tick AFTER it detonates, and that queue is deliberately absent
    // from the seed payload — a takeover that rebuilt the prefix wrongly would match on the
    // detonation tick and diverge only on the impact one, so compare every tick, not just the last.
    let sawFlareHit = false;
    for (let tick = 0; tick < 95; tick++) {
      original.advanceTick(original.playerPosition);
      rebuilt.advanceTick(rebuilt.playerPosition);
      expect(diffResumableState(original.getState(), rebuilt.getState())).toEqual([]);
      sawFlareHit ||= original.getDamageHistory().some((hit) => hit.source === 'VoidFlare');
    }

    // Without this the loop above passes just as happily on a window where nothing ever detonated.
    expect(sawFlareHit).toBe(true);
  });

  it('takes over a fresh run across drains, decay locks, recovery and Rapid Restore', () => {
    // A current-version bootstrap: every level change is re-simulated from the inputs, and the new
    // cycles and locks sit inside the strict takeover comparison.
    const DIVINE_SUPER_COMBAT = 23685;
    const SARADOMIN_BREW = 6685;
    const SATURATED_HEART = 27641;
    const inventory = createEmptyInventory();
    inventory[0] = { id: DIVINE_SUPER_COMBAT };
    inventory[1] = { id: SARADOMIN_BREW };
    inventory[2] = { id: SATURATED_HEART };
    const original = newRun({
      encounterConfig: {
        kind: 'inferno',
        mechanics: { ...ZUK_START, infiniteHealth: true, zukAttacks: false, zukSets: false, autoPrepot: true },
      },
      inventory,
    });
    // The live wiring applies Auto-Prepot at run start; the bootstrap records that it did.
    original.applyPrepotEffects();
    const config = original.getRunConfig();
    expect(config.bootstrap?.version).toBe(ENGINE_RUN_BOOTSTRAP_VERSION);
    expect(config.bootstrap?.prepotApplied).toBe(true);
    const recorder = new ReplayRecorder();
    const position = original.playerPosition;
    recorder.startRun(config);
    recorder.recordFrame(0, position, original.getState(), []);
    const inputs = new Map<number, EngineAction>([
      [3, { type: 'independentPrayer', prayer: PrayerType.RapidRestore }],
      [5, { type: 'itemAction', inventoryIndex: 1 }],
      [9, { type: 'itemAction', inventoryIndex: 1 }],
    ]);
    const TICKS = 140;
    for (let tick = 1; tick <= TICKS; tick++) {
      const action = inputs.get(tick);
      if (action) {
        recorder.recordAction(action);
        original.applyAction(action);
      }
      original.advanceTick(position);
      recorder.recordFrame(tick, position, original.getState(), original.getLastTickEvents());
    }
    const state = original.getState();
    expect(state.combatTimers.statDecayLocks.attack?.source).toBe('divine');
    expect(state.combatTimers.statDecayLocks.magic?.source).toBe('saturated_heart');
    expect(state.stats.ranged.current).toBeLessThan(state.stats.ranged.max);

    const rebuilt = reconstructReplayPrefix(
      config,
      recorder.exportData().frames,
      TICKS,
      null,
      new ReplayTakeoverWork(),
    );

    if (!rebuilt) throw new Error('Expected reconstructed prefix');
    expect(diffResumableState(state, rebuilt.getState())).toEqual([]);
  });

  it('takes over a fresh run across Rapid Heal toggles, regeneration and overheal loss', () => {
    const ANGLERFISH = 13441;
    const inventory = createEmptyInventory();
    inventory[0] = { id: ANGLERFISH };
    const original = newRun({
      encounterConfig: {
        kind: 'inferno',
        mechanics: { ...ZUK_START, infiniteHealth: false, zukAttacks: false, zukSets: false },
      },
      inventory,
    });
    const config = original.getRunConfig();
    expect(config.bootstrap?.version).toBe(ENGINE_RUN_BOOTSTRAP_VERSION);
    const recorder = new ReplayRecorder();
    const position = original.playerPosition;
    recorder.startRun(config);
    recorder.recordFrame(0, position, original.getState(), []);
    const rapidHeal: EngineAction = { type: 'independentPrayer', prayer: PrayerType.RapidHeal };
    const inputs = new Map<number, EngineAction[]>([
      [2, [{ type: 'itemAction', inventoryIndex: 0 }]], // overheal to 121
      [20, [rapidHeal]], // on
      [90, [rapidHeal]], // off
      [140, [rapidHeal, rapidHeal]], // same-tick flick from off: on, then off again
      [150, [rapidHeal]], // on
    ]);
    const TICKS = 260;
    for (let tick = 1; tick <= TICKS; tick++) {
      for (const action of inputs.get(tick) ?? []) {
        recorder.recordAction(action);
        original.applyAction(action);
      }
      original.advanceTick(position);
      recorder.recordFrame(tick, position, original.getState(), original.getLastTickEvents());
    }
    const state = original.getState();
    expect(state.playerHP).toBeGreaterThan(state.maxHP);
    expect(state.playerHP).toBeLessThan(121);
    expect(state.independentPrayers).toEqual([PrayerType.RapidHeal]);

    const rebuilt = reconstructReplayPrefix(
      config,
      recorder.exportData().frames,
      TICKS,
      null,
      new ReplayTakeoverWork(),
    );

    if (!rebuilt) throw new Error('Expected reconstructed prefix');
    expect(diffResumableState(state, rebuilt.getState())).toEqual([]);
  });

  it('takes over a fresh run fighting under stacked and swapped boost prayers', () => {
    const original = newRun();
    const config = original.getRunConfig();
    const recorder = new ReplayRecorder();
    const position = original.playerPosition;
    recorder.startRun(config);
    recorder.recordFrame(0, position, original.getState(), []);
    const boost = (prayer: PrayerType): EngineAction => ({ type: 'offensivePrayer', prayer });
    const inputs = new Map<number, EngineAction[]>([
      [1, [{ type: 'attackTarget', targetId: 'yama' }, boost(PrayerType.SteelSkin), boost(PrayerType.Deadeye)]],
      // Chivalry takes both down: it conflicts with Defence and ranged prayers.
      [30, [boost(PrayerType.Chivalry)]],
    ]);
    const TICKS = 60;
    for (let tick = 1; tick <= TICKS; tick++) {
      for (const action of inputs.get(tick) ?? []) {
        recorder.recordAction(action);
        original.applyAction(action);
      }
      original.advanceTick(position);
      recorder.recordFrame(tick, position, original.getState(), original.getLastTickEvents());
    }
    const state = original.getState();
    expect(recorder.exportData().frames[29]?.state.boostPrayers).toEqual([PrayerType.SteelSkin, PrayerType.Deadeye]);
    expect(state.boostPrayers).toEqual([PrayerType.Chivalry]);
    expect(state.damageHistory.some((hit) => hit.source === 'PlayerAttack')).toBe(true);

    const rebuilt = reconstructReplayPrefix(
      config,
      recorder.exportData().frames,
      TICKS,
      null,
      new ReplayTakeoverWork(),
    );

    if (!rebuilt) throw new Error('Expected reconstructed prefix');
    expect(diffResumableState(state, rebuilt.getState())).toEqual([]);
  });

  it('refuses a recording without a bootstrap', () => {
    const bootstrapless: EngineRunConfig = {
      completionOwnership: 'encounter-owned',
      encounter: { kind: 'yama_p3', seeds: {} },
    };

    // Then: null, never a hand-built approximation, which would produce wrong-state takeovers.
    expect(createSimulationEngineFromRunConfig(bootstrapless, null)).toBeNull();
  });

  it('refuses a corrupt bootstrap instead of throwing', () => {
    // Given: a loaded recording's bootstrap is untrusted input. The schema can only
    // check that `baseStats` is an object, and a hollow one throws deep inside construction.
    const runConfig = newRun().getRunConfig();
    const corrupt = {
      ...runConfig,
      bootstrap: { ...runConfig.bootstrap, baseStats: {} },
    } as EngineRunConfig;
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    // When / Then: the caller's contract is "null means it cannot be rebuilt", not a crash.
    expect(() => createSimulationEngineFromRunConfig(corrupt, null)).not.toThrow();
    expect(createSimulationEngineFromRunConfig(corrupt, null)).toBeNull();
    logged.mockRestore();
  });

  it('refuses a recording whose encounter has no seeds instead of rolling new ones', () => {
    const runConfig = newRun().getRunConfig();
    const { seeds: _seeds, ...encounter } = runConfig.encounter;
    const seedless = { ...runConfig, encounter } as EngineRunConfig;
    expect('seeds' in seedless.encounter).toBe(false);

    expect(createSimulationEngineFromRunConfig(runConfig, null)).not.toBeNull();
    expect(createSimulationEngineFromRunConfig(seedless, null)).toBeNull();
    const { encounter: _encounter, ...encounterless } = runConfig;
    expect(createSimulationEngineFromRunConfig(encounterless as EngineRunConfig, null)).toBeNull();
  });
});

describe('recordings of the retired zuk encounter kind', () => {
  function zukKindRunConfig(version: number): EngineRunConfig {
    const source = newRun({ encounterConfig: { kind: 'inferno', mechanics: ZUK_START } }).getRunConfig();
    if (!source.bootstrap) throw new TypeError('Expected a recorded bootstrap');
    return {
      ...source,
      encounter: { kind: 'zuk', seeds: { encounterSeed: 7 } },
      bootstrap: { ...source.bootstrap, version },
    };
  }

  it.each([
    11,
    ENGINE_RUN_BOOTSTRAP_VERSION,
  ])('plays back only, never rebuilt as an Inferno run (bootstrap version %i)', (version) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(createSimulationEngineFromRunConfig(zukKindRunConfig(version), null)).toBeNull();
  });

  it('reads their recorded Zuk state for the overlays that follow wave 69', () => {
    const zukSnapshot = {
      kind: 'zuk',
      state: {
        setTimer: 50,
        timerPaused: true,
        enraged: false,
        jadSpawned: false,
        shieldX: 30,
        shieldMovingEast: true,
        shieldNextX: 31,
      },
      visuals: {},
    } as const;
    expect(zukWaveState(zukSnapshot)).toBe(zukSnapshot.state);
    expect(readActualZukSetCountdown(zukSnapshot, true)).toEqual({ ticksRemaining: 50, frozen: true });
    const frames = [{ state: { currentTick: 0, encounter: zukSnapshot } }] as unknown as Parameters<
      typeof encounterReplayChapters
    >[1];
    expect(encounterReplayChapters('zuk', frames)).toBeNull();
  });
});
