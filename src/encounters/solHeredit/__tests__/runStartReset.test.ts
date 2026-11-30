import { afterEach, describe, expect, it } from 'vitest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import type { EncounterModifierSelection } from '../../../core/encounters/encounterFactory';
import { isSolHereditSnapshot } from '../../../core/encounters/snapshot';
import type { EngineRunConfig } from '../../../core/engineRunConfig';
import { ReplayRecorder } from '../../../core/ReplayRecorder';
import type { SimulationEngine } from '../../../core/SimulationEngine';
import { BEAM_CRYSTAL_ACTOR_PREFIX, SOL_ACTOR_ID } from '../../../npcs/colosseum/constants';
import { diffResumableState } from '../../../replay/resumableState';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../types/inventory';
import { createDefaultStats } from '../../../types/playerState';
import { COLOSSEUM_FIRST_OFFERS } from '../../colosseum/modifiers/offers';
import { colosseumRunState } from '../../colosseum/waves/snapshot';
import {
  createSimulationEngineForNewRun,
  createSimulationEngineFromRunConfig,
  reconstructReplayPrefix,
} from '../../simulationEngineFactory';
import { SOL_PLAYER_START } from '../constants';
import { COLOSSEUM_START_WAVE_KEY } from '../controls';

const originalArena = getArenaConfig();
const originalFallback = getArenaAllowUnboundedFallback();
afterEach(() => setArenaConfig(originalArena, originalFallback));

/** Frailty I: a direct start fights at 90 from tick 0, a wave run only from its start wave's T0. */
const SET: EncounterModifierSelection = { frailty: 1 };

function newRun(startWave: string) {
  return createSimulationEngineForNewRun({
    encounterConfig: {
      kind: 'sol_heredit',
      mechanics: { [COLOSSEUM_START_WAVE_KEY]: startWave },
      options: { modifiers: SET },
    },
    enableIntro: false,
    stats: createDefaultStats(),
    inventory: createEmptyInventory(),
    equipment: {},
    combatSupplies: createEmptyCombatSupplies(),
    attackStylePerCategory: {},
    combatSeed: 0x5eed,
  });
}

function run(engine: SimulationEngine) {
  const snapshot = engine.getEncounterSnapshot();
  if (!isSolHereditSnapshot(snapshot)) throw new TypeError('Not a Sol Heredit run');
  return { run: colosseumRunState(snapshot.state), visuals: snapshot.visuals };
}

/** The engine a fresh run of `config` opens with, and the arena it installs. */
function reference(config: EngineRunConfig) {
  const engine = createSimulationEngineFromRunConfig(config, null);
  if (!engine) throw new TypeError('Expected a rebuilt engine');
  return { engine, arena: getArenaConfig() };
}

/** Both engines walk the same path and stay identical, tick by tick. */
function expectSameRun(expected: SimulationEngine, actual: SimulationEngine, ticks: number): string[] {
  const eventTypes: string[] = [];
  for (let tick = 1; tick <= ticks; tick++) {
    const target = expected.getState().playerPosition;
    expected.advanceTick(target);
    actual.advanceTick(target);
    expect([tick, diffResumableState(expected.getState(), actual.getState())]).toEqual([tick, []]);
    eventTypes.push(...expected.getLastTickEvents().map((event) => event.type));
  }
  return eventTypes;
}

describe('a tick-zero reset with a recorded run across the start stages', () => {
  it('opens a direct Sol start from an unadvanced wave run: one Sol at C = 0, his fence, HP and tile', () => {
    const direct = newRun('12').getRunConfig();
    const { engine: expected, arena: solArena } = reference(direct);
    const engine = newRun('1');
    const waveArena = getArenaConfig();
    expect(engine.getState().npcs).toEqual([]);
    expect(engine.getState().maxHP).toBe(99);
    expect(waveArena).not.toEqual(solArena);

    engine.reset(undefined, direct);

    expect(engine.getState().npcs.map((npc) => npc.id)).toEqual([SOL_ACTOR_ID]);
    expect(run(engine)).toEqual({
      run: expect.objectContaining({ stage: 'sol', solControlTick: 0 }),
      visuals: { solControlTick: 0 },
    });
    expect(engine.getState().playerPosition).toEqual([...SOL_PLAYER_START]);
    expect(engine.getState()).toMatchObject({ maxHP: 90, playerHP: 90 });
    expect(getArenaConfig()).toEqual(solArena);
    expect(diffResumableState(expected.getState(), engine.getState())).toEqual([]);
    // Sol takes his opening turns: the taunt, then his first attack landing.
    expect(expectSameRun(expected, engine, 12)).toEqual(expect.arrayContaining(['overhead_text', 'hit_applied']));
    expect(engine.getState().npcs.filter((npc) => npc.id === SOL_ACTOR_ID)).toHaveLength(1);
  });

  it('opens a wave run from an unadvanced direct start with no Sol', () => {
    const wave = newRun('1').getRunConfig();
    const { engine: expected, arena: waveArena } = reference(wave);
    const engine = newRun('12');
    expect(engine.getState().npcs.map((npc) => npc.id)).toEqual([SOL_ACTOR_ID]);

    engine.reset(undefined, wave);

    expect(engine.getState().npcs).toEqual([]);
    expect(run(engine)).toEqual({
      run: expect.objectContaining({ startWave: 1, stage: 'intermission', solControlTick: null }),
      visuals: { solControlTick: null },
    });
    expect(engine.getState()).toMatchObject({ maxHP: 99, playerHP: 99 });
    expect(getArenaConfig()).toEqual(waveArena);
    expect(diffResumableState(expected.getState(), engine.getState())).toEqual([]);
    expectSameRun(expected, engine, 12);
    expect(engine.getState().npcs.some((npc) => npc.id === SOL_ACTOR_ID)).toBe(false);
  });
});

describe('a tick-zero start-wave edit of an installed opening', () => {
  const setStartWave = (engine: SimulationEngine, wave: string) =>
    engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), [COLOSSEUM_START_WAVE_KEY]: wave });
  /** A preset that puts Sol into a phase with crystals (Jump to phase), applied as Practice applies it. */
  const halfHpPreset = (engine: SimulationEngine) => {
    const sol = engine.getState().npcs.find((npc) => npc.id === SOL_ACTOR_ID);
    if (!sol) throw new TypeError('Expected Sol');
    return { type: 'applyBossHpPreset', hp: Math.floor(sol.maxHp / 2) } as const;
  };

  it("rebuilds it completely: a preset's crystals leave with Sol, and the recording rebuilds the same run", () => {
    const engine = newRun('12');
    const recorder = new ReplayRecorder();
    recorder.startRun(engine.getRunConfig());
    recorder.recordFrame(0, engine.getState().playerPosition, engine.getState(), []);
    const preset = halfHpPreset(engine);
    recorder.recordAction(preset);
    engine.applyAction(preset);
    expect(engine.getState().npcs.filter((npc) => npc.id.startsWith(BEAM_CRYSTAL_ACTOR_PREFIX)).length).toBeGreaterThan(
      0,
    );

    setStartWave(engine, '1');

    expect(engine.getState().npcs).toEqual([]);
    // Exactly the opening a fresh wave-1 start of this run opens on.
    const { engine: fresh } = reference(engine.getRunConfig());
    expect(diffResumableState(fresh.getState(), engine.getState())).toEqual([]);
    for (let tick = 1; tick <= 3; tick++) {
      engine.advanceTick(engine.getState().playerPosition);
      recorder.recordFrame(tick, engine.getState().playerPosition, engine.getState(), engine.getLastTickEvents());
    }
    // Take Over applies frame 1's setup before its preset, which then finds no boss.
    const { runConfig, frames } = recorder.exportData();
    if (!runConfig) throw new TypeError('Expected a recorded run');
    const rebuilt = reconstructReplayPrefix(runConfig, frames, 3, null);
    if (!rebuilt) throw new TypeError('Expected the recording to rebuild');
    expect(diffResumableState(engine.getState(), rebuilt.getState())).toEqual([]);
  });

  it('opens a fresh Sol again after an edit away and back, whatever was done to the first', () => {
    const engine = newRun('12');
    engine.applyAction(halfHpPreset(engine));
    setStartWave(engine, '4');
    setStartWave(engine, '12');
    const { engine: fresh } = reference(engine.getRunConfig());
    expect(diffResumableState(fresh.getState(), engine.getState())).toEqual([]);
    expect(engine.getState().npcs.map((npc) => npc.id)).toEqual([SOL_ACTOR_ID]);
    expectSameRun(fresh, engine, 12);
  });
});

describe("a tick-zero start-wave edit of a run's modifier set", () => {
  function newSetRun(startWave: string, options: Record<string, unknown>) {
    return createSimulationEngineForNewRun({
      encounterConfig: { kind: 'sol_heredit', mechanics: { [COLOSSEUM_START_WAVE_KEY]: startWave }, options },
      enableIntro: false,
      stats: createDefaultStats(),
      inventory: createEmptyInventory(),
      equipment: {},
      combatSupplies: createEmptyCombatSupplies(),
      attackStylePerCategory: {},
      combatSeed: 0x5eed,
    });
  }
  const state = (engine: SimulationEngine) => {
    const snapshot = engine.getEncounterSnapshot();
    if (!isSolHereditSnapshot(snapshot)) throw new TypeError('Not a Sol Heredit run');
    return snapshot.state;
  };

  it("takes the new start wave's default for a set that follows it, as a fresh entry would", () => {
    const engine = newSetRun('12', { modifiersFollowSetup: true });
    expect(state(engine).modifiers).toEqual({ blasphemy: 3 });
    engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), [COLOSSEUM_START_WAVE_KEY]: '1' });
    expect(state(engine).modifiers).toEqual({});
    expect(colosseumRunState(state(engine))).toMatchObject({ picks: [], offer: { options: COLOSSEUM_FIRST_OFFERS } });
    const entered = newSetRun('1', { modifiersFollowSetup: true });
    expect(colosseumRunState(state(engine)).offer).toEqual(colosseumRunState(state(entered)).offer);
    // Back to the direct start: its default again, in force from tick 0.
    engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), [COLOSSEUM_START_WAVE_KEY]: '12' });
    expect(state(engine).modifiers).toEqual({ blasphemy: 3 });
  });

  // Wave 2, not 1: wave 1 owns no set whatever the source, which would hide the tier.
  it('rebuilds a set that follows the setup from the recorded bootstrap after a tick-zero 12 -> 2 edit', () => {
    const engine = newSetRun('12', { modifiersFollowSetup: true });
    engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), [COLOSSEUM_START_WAVE_KEY]: '2' });
    const config = engine.getRunConfig();
    // The source is recorded, not the set the run was entered with.
    expect(config.bootstrap?.encounterConfig).toEqual({ modifiersFollowSetup: true });
    const { engine: rebuilt } = reference(config);
    const owned = (run: SimulationEngine) => colosseumRunState(state(run)).picks.map(({ id, tier }) => [id, tier]);
    expect(owned(engine)).toEqual([['blasphemy', 1]]);
    expect(owned(rebuilt)).toEqual(owned(engine));
    expect(rebuilt.getConfiguredModifiers()).toEqual({ blasphemy: 1 });
    expect(diffResumableState(rebuilt.getState(), engine.getState())).toEqual([]);
    // A reset of the live run opens the same set again.
    engine.reset(undefined, config);
    expect(owned(engine)).toEqual([['blasphemy', 1]]);
  });

  it('refuses a set given with modifiersFollowSetup, which resolves its own', () => {
    expect(() => newSetRun('12', { modifiers: { blasphemy: 3 }, modifiersFollowSetup: true })).toThrow();
  });

  it.each([{}, { blasphemy: 3 }, { doom: 2 }])('keeps an explicit set (%o) unchanged', (set) => {
    const engine = newSetRun('12', Object.keys(set).length > 0 ? { modifiers: set } : {});
    engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), [COLOSSEUM_START_WAVE_KEY]: '4' });
    expect(colosseumRunState(state(engine)).picks.map(({ id, tier }) => [id, tier])).toEqual(Object.entries(set));
  });

  it('owns nothing on wave 1 whatever the set, and owns the set again on the next start wave', () => {
    const engine = newSetRun('5', { modifiers: { bees: 2, doom: 1 } });
    engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), [COLOSSEUM_START_WAVE_KEY]: '1' });
    expect(colosseumRunState(state(engine))).toMatchObject({ picks: [], offer: { options: COLOSSEUM_FIRST_OFFERS } });
    const entered = newSetRun('1', { modifiers: { bees: 2, doom: 1 } });
    expect(colosseumRunState(state(entered))).toMatchObject({ picks: [], offer: { options: COLOSSEUM_FIRST_OFFERS } });
    engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), [COLOSSEUM_START_WAVE_KEY]: '5' });
    expect(colosseumRunState(state(engine)).picks.map(({ id, tier }) => [id, tier])).toEqual([
      ['bees', 2],
      ['doom', 1],
    ]);
  });
});
