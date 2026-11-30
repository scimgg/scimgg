import { afterEach, describe, expect, it } from 'vitest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../../core/constants';
import type { EncounterModifierSelection } from '../../../../core/encounters/encounterFactory';
import type { EncounterPracticeRestart } from '../../../../core/encounters/types';
import { ReplayRecorder } from '../../../../core/ReplayRecorder';
import type { WorldState } from '../../../../core/WorldState';
import { SOL_ACTOR_ID } from '../../../../npcs/colosseum/constants';
import { diffResumableState } from '../../../../replay/resumableState';
import { createEmptyCombatSupplies } from '../../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../../types/inventory';
import { createDefaultStats } from '../../../../types/playerState';
import type { Coordinate } from '../../../../types/simulation';
import { encounterCountsDownFightStart } from '../../../modules';
import { createSimulationEngineForNewRun, reconstructReplayPrefix } from '../../../simulationEngineFactory';
import { SOL_PLAYER_START } from '../../../solHeredit/constants';
import {
  COLOSSEUM_RETRY_KEY,
  COLOSSEUM_START_WAVE_KEY,
  parseColosseumRetry,
  serializeColosseumRetry,
} from '../../../solHeredit/controls';
import type { SolHereditEncounter } from '../../../solHeredit/SolHereditEncounter';
import { COLOSSEUM_FIRST_OFFERS } from '../../modifiers/offers';
import { colosseumCameThroughWaves } from '../../runChrome';
import { COLOSSEUM_WAVE_START_TILE, isColosseumStartTileOpen } from '../spawnLayout';
import { SOL_WAVE } from '../waveTable';
import {
  advanceTo,
  clearWave,
  confirm,
  confirmAndStart,
  type Run,
  runState,
  snapshotState,
  startRun,
  step,
} from './waveRunHarness';

const originalArena = getArenaConfig();
const originalFallback = getArenaAllowUnboundedFallback();
afterEach(() => setArenaConfig(originalArena, originalFallback));

const RETRY = { encounter: 'sol_heredit', type: 'retry-wave' } as const;
/** A floor tile off the default wave start, where the player is standing when they press Retry. */
const STAND: Coordinate = [27, 38];

function walkTo(run: Run, tile: Coordinate): void {
  for (let i = 0; i < 20; i++) {
    const [x, y] = run.engine.getState().playerPosition;
    if (x === tile[0] && y === tile[1]) return;
    step(run, tile);
  }
  throw new Error(`Did not reach ${tile.join(',')}`);
}

/** The engine's half of a practice restart, as `useSimulationWiring.resetRun` performs it. */
function perform(run: Run, plan: EncounterPracticeRestart | null): void {
  if (!plan) throw new Error('Expected a practice restart');
  expect(plan.encounterSeeds).toBeUndefined();
  run.engine.reset(plan.startPosition, undefined, plan.runMechanics);
}

/** The modifiers the run has in force now. */
const inForce = (run: Run): EncounterModifierSelection => snapshotState(run).modifiers;

/** The set owned before the choice going into `wave`: the configured set and the earlier waves' picks. */
function ownedBefore(run: Run, wave: number): EncounterModifierSelection {
  const owned: Record<string, number> = {};
  for (const pick of runState(run).picks) {
    if (pick.origin === 'live' && pick.wave >= wave) continue;
    owned[pick.id] = Math.max(owned[pick.id] ?? 0, pick.tier);
  }
  return owned as EncounterModifierSelection;
}

const tiers = (selection: EncounterModifierSelection) => Object.values(selection).reduce((sum, t) => sum + t, 0);
/** The run's picks are exactly `selection`, as its configured set (catalog order). */
function expectOwnsAsSet(run: Run, selection: EncounterModifierSelection): void {
  const picks = runState(run).picks;
  expect(picks.every((pick) => pick.origin === 'set')).toBe(true);
  expect(Object.fromEntries(picks.map((pick) => [pick.id, pick.tier]))).toEqual(selection);
}

describe('the colosseumRetry run override', () => {
  it('round-trips a set in catalog order and refuses anything that is not one', () => {
    const value = serializeColosseumRetry({ blasphemy: 3, bees: 1 });
    expect(value).toBe('bees:1,blasphemy:3');
    expect(parseColosseumRetry(value)).toEqual({ bees: 1, blasphemy: 3 });
    expect(serializeColosseumRetry({})).toBe('none');
    expect(parseColosseumRetry('none')).toEqual({});
    for (const bad of [undefined, '', 'bees:4', 'mantimayhem:1', 'bees:1,bees:2', 'wave|bees:1', 'bees:1,']) {
      expect(parseColosseumRetry(bad)).toBeNull();
    }
  });
});

describe('Retry (Ctrl+R)', () => {
  it('goes back to the choice before the wave being fought, where the player stands, with the set owned before it', () => {
    expect(isColosseumStartTileOpen(STAND)).toBe(true);
    const run = startRun(3, 7, {}, { blasphemy: 2 });
    confirmAndStart(run);
    clearWave(run);
    confirmAndStart(run);
    expect(runState(run)).toMatchObject({ wave: 4, stage: 'wave' });
    walkTo(run, STAND);
    const before = ownedBefore(run, 4);
    // The set and the pick going into wave 3, not the one going into wave 4.
    expect(tiers(before)).toBe(3);
    expect(tiers(inForce(run))).toBe(4);

    const plan = run.engine.planPracticeRestart(RETRY);
    expect(plan).toEqual({
      runMechanics: { [COLOSSEUM_START_WAVE_KEY]: '4', [COLOSSEUM_RETRY_KEY]: serializeColosseumRetry(before) },
      startPosition: STAND,
    });
    perform(run, plan);
    expect(run.engine.currentTick).toBe(0);
    expect(run.engine.getState()).toMatchObject({ playerPosition: STAND, playerFacingAngle: 1536 });
    expect(colosseumCameThroughWaves(snapshotState(run))).toBe(true);
    // As a start on wave 4 opens: on its choice, owning the set, which goes into force with the pick.
    expect(runState(run)).toMatchObject({ startWave: 4, wave: 4, stage: 'intermission', waveStartTick: null });
    expect(runState(run).offer?.wave).toBe(4);
    expectOwnsAsSet(run, before);
    expect(encounterCountsDownFightStart('sol_heredit', run.engine.getMechanicsConfig())).toBe(false);
    confirmAndStart(run);
    expect(runState(run)).toMatchObject({ wave: 4, stage: 'wave' });
    expect(tiers(inForce(run))).toBe(tiers(before) + 1);

    // Again, from the retried run: the same wave and set, from wherever the player now is.
    walkTo(run, COLOSSEUM_WAVE_START_TILE as Coordinate);
    const again = run.engine.planPracticeRestart(RETRY);
    expect(again?.runMechanics).toEqual(plan?.runMechanics);
    // On the default tile there is nothing to keep.
    expect(again?.startPosition).toBeUndefined();
  });

  it('retries an intermission’s wave from its choice, before and after the pick is made', () => {
    const run = startRun(3, 7, {}, { blasphemy: 2 });
    confirmAndStart(run);
    clearWave(run);
    while (runState(run).offer === null) step(run);
    const open = run.engine.planPracticeRestart(RETRY);
    expect(open?.runMechanics).toEqual({
      [COLOSSEUM_START_WAVE_KEY]: '4',
      [COLOSSEUM_RETRY_KEY]: serializeColosseumRetry(inForce(run)),
    });
    confirm(run);
    step(run);
    expect(runState(run).waveStartTick).not.toBeNull();
    // The pick going into wave 4 is not carried: the retry offers that choice again.
    expect(run.engine.planPracticeRestart(RETRY)?.runMechanics).toEqual(open?.runMechanics);
  });

  it('retries wave 1 owning nothing, on its fixed offer, whatever the set and the pick', () => {
    const run = startRun(1, 7, {}, { bees: 2, doom: 1 });
    const before = run.engine.planPracticeRestart(RETRY);
    expect(before?.runMechanics).toEqual({ [COLOSSEUM_START_WAVE_KEY]: '1', [COLOSSEUM_RETRY_KEY]: 'none' });
    perform(run, before);
    expect(runState(run)).toMatchObject({ startWave: 1, picks: [], offer: { options: COLOSSEUM_FIRST_OFFERS } });

    confirmAndStart(run, 'frailty');
    expect(inForce(run)).toEqual({ frailty: 1 });
    const after = run.engine.planPracticeRestart(RETRY);
    expect(after?.runMechanics).toEqual(before?.runMechanics);
    perform(run, after);
    expect(runState(run)).toMatchObject({ startWave: 1, picks: [], offer: { options: COLOSSEUM_FIRST_OFFERS } });

    // Restart fight: wave 1's choice again, still owning nothing.
    perform(run, { runMechanics: {} });
    expect(runState(run)).toMatchObject({ startWave: 1, picks: [], offer: { options: COLOSSEUM_FIRST_OFFERS } });
  });

  it('retries Sol from the choice going into wave 12, then hands off to him as a run through the waves does', () => {
    const run = startRun(11, 7, {}, { doom: 1 });
    confirmAndStart(run);
    clearWave(run);
    confirmAndStart(run);
    expect(runState(run)).toMatchObject({ wave: SOL_WAVE, stage: 'sol' });
    advanceTo(run, runState(run).solControlTick! + 1);
    const before = ownedBefore(run, SOL_WAVE);
    expect(tiers(before)).toBe(2);
    const plan = run.engine.planPracticeRestart(RETRY);
    expect(plan?.runMechanics).toEqual({
      [COLOSSEUM_START_WAVE_KEY]: '12',
      [COLOSSEUM_RETRY_KEY]: serializeColosseumRetry(before),
    });
    perform(run, plan);
    // No Sol and no fence yet: the open arena, on wave 12's choice, facing east as a wave start does.
    expect(run.engine.getState().npcs.some((npc) => npc.id === SOL_ACTOR_ID)).toBe(false);
    expect(run.engine.getState().playerFacingAngle).toBe(1536);
    expect(runState(run)).toMatchObject({ startWave: 12, wave: 12, stage: 'intermission', solControlTick: null });
    expect(runState(run).offer?.wave).toBe(SOL_WAVE);
    expectOwnsAsSet(run, before);
    expect(colosseumCameThroughWaves(snapshotState(run))).toBe(true);
    expect(encounterCountsDownFightStart('sol_heredit', run.engine.getMechanicsConfig())).toBe(false);

    // The pick, the jump to his arena and Sol at C, with the set and the pick in force.
    confirmAndStart(run);
    expect(runState(run).stage).toBe('sol');
    advanceTo(run, runState(run).solControlTick!);
    expect(run.engine.getState().npcs.some((npc) => npc.id === SOL_ACTOR_ID)).toBe(true);
    expect(run.engine.getState().playerPosition).toEqual([...SOL_PLAYER_START]);
    expect(tiers(inForce(run))).toBe(tiers(before) + 1);

    // Retry from there is wave 12's choice again; Restart fight leaves Sol's stage for the start wave's tile.
    step(run);
    expect(run.engine.planPracticeRestart(RETRY)?.runMechanics).toEqual(plan?.runMechanics);
    expect(run.engine.planRestartStart()).toBeNull();
    perform(run, { runMechanics: {} });
    expect(runState(run)).toMatchObject({ startWave: 11, wave: 11 });
    expect(run.engine.getMechanicsConfig()[COLOSSEUM_RETRY_KEY]).toBeUndefined();
  });

  it('keeps a direct Sol start as it was: Sol again from his start, with the configured set', () => {
    const run = startRun(12, 7, {}, { blasphemy: 3 });
    advanceTo(run, 3);
    const plan = run.engine.planPracticeRestart(RETRY);
    expect(plan).toEqual({ runMechanics: { [COLOSSEUM_START_WAVE_KEY]: '12' } });
    perform(run, plan);
    expect(run.engine.getState()).toMatchObject({ playerPosition: [...SOL_PLAYER_START], playerFacingAngle: 1024 });
    expect(run.engine.getState().npcs.some((npc) => npc.id === SOL_ACTOR_ID)).toBe(true);
    expect(inForce(run)).toEqual({ blasphemy: 3 });
    expect(colosseumCameThroughWaves(snapshotState(run))).toBe(false);
    expect(encounterCountsDownFightStart('sol_heredit', run.engine.getMechanicsConfig())).toBe(true);
  });
});

describe('Restart fight', () => {
  it('returns to the configured start wave and set where the player stands', () => {
    const run = startRun(3, 7, {}, { blasphemy: 2 });
    confirmAndStart(run);
    clearWave(run);
    confirmAndStart(run);
    walkTo(run, STAND);
    perform(run, run.engine.planPracticeRestart(RETRY));
    confirmAndStart(run);
    const start = run.engine.planRestartStart();
    expect(start).toEqual(STAND);
    run.engine.reset(start ?? undefined);
    expect(run.engine.getState().playerPosition).toEqual(STAND);
    expect(run.engine.getMechanicsConfig()[COLOSSEUM_RETRY_KEY]).toBeUndefined();
    // The configured start wave, opening on its choice with the configured set pending.
    expect(runState(run)).toMatchObject({ startWave: 3, wave: 3, stage: 'intermission' });
    expect(runState(run).offer?.wave).toBe(3);
    expect(runState(run).picks).toEqual([{ origin: 'set', wave: null, id: 'blasphemy', tier: 2, tick: null }]);
  });

  it('opens a direct Sol start on his own tile, and a tile off the waves floor on the start tile', () => {
    const run = startRun(4);
    walkTo(run, STAND);
    const encounter = Reflect.get(run.engine, 'encounter') as SolHereditEncounter;
    expect(encounter.planRestartStart({ [COLOSSEUM_START_WAVE_KEY]: '12' }, { playerPos: STAND })).toBeUndefined();
    // A Retry of wave 12 opens on its choice, where the player stands.
    expect(
      encounter.planRestartStart(
        { [COLOSSEUM_START_WAVE_KEY]: '12', [COLOSSEUM_RETRY_KEY]: 'none' },
        { playerPos: STAND },
      ),
    ).toEqual(STAND);
    expect(encounter.planRestartStart({ [COLOSSEUM_START_WAVE_KEY]: '6' }, { playerPos: STAND })).toEqual(STAND);
    expect(encounter.planRestartStart({ [COLOSSEUM_START_WAVE_KEY]: '6' }, { playerPos: [0, 0] })).toBeUndefined();
  });
});

describe('recording a retried run', () => {
  function newRun(startWave: string, modifiers: EncounterModifierSelection): Run {
    const engine = createSimulationEngineForNewRun({
      encounterConfig: {
        kind: 'sol_heredit',
        mechanics: { infiniteHealth: true, [COLOSSEUM_START_WAVE_KEY]: startWave },
        options: { modifiers },
      },
      enableIntro: false,
      stats: createDefaultStats(),
      inventory: createEmptyInventory(),
      equipment: {},
      combatSupplies: createEmptyCombatSupplies(),
      attackStylePerCategory: {},
      combatSeed: 0x1234abcd,
    });
    return {
      engine,
      encounter: Reflect.get(engine, 'encounter') as SolHereditEncounter,
      world: Reflect.get(engine, 'worldState') as WorldState,
    };
  }

  /**
   * Records the retried run from tick 0, taking each choice it opens on, until `done`; then rebuilds it
   * from the recording at every `at` tick and at the end, as Take Over does.
   */
  function recordAndRebuild(run: Run, stand: Coordinate, done: (run: Run) => boolean, at: (run: Run) => number[]) {
    const config = run.engine.getRunConfig();
    const recorder = new ReplayRecorder();
    recorder.startRun(config);
    recorder.recordFrame(0, stand, run.engine.getState(), []);
    const marks: number[] = [];
    for (let tick = 1; tick <= 200 && !done(run); tick++) {
      const offer = runState(run).offer;
      if (offer) {
        const command = {
          encounter: 'sol_heredit',
          type: 'confirm-modifier',
          wave: offer.wave,
          modifierId: offer.options[0]!.id,
        } as const;
        expect(run.engine.queueEncounterCommand(command)).toBe(true);
        recorder.recordAction({ type: 'encounterCommand', command });
      }
      run.engine.advanceTick(stand);
      recorder.recordFrame(tick, stand, run.engine.getState(), run.engine.getLastTickEvents());
      marks.push(...at(run).filter((mark) => mark === tick));
    }
    expect(done(run)).toBe(true);
    const frames = recorder.exportData().frames;
    for (const tick of [0, ...marks, frames.length - 1]) {
      const rebuilt = reconstructReplayPrefix(config, frames, tick, null);
      if (!rebuilt) throw new Error(`No rebuild at ${tick}`);
      expect([tick, diffResumableState(recorder.getFrame(tick)!.state, rebuilt.getState())]).toEqual([tick, []]);
    }
    return config;
  }

  it('rebuilds a retried wave, its set, choice and kept tile, from the recording', () => {
    const run = newRun('3', { blasphemy: 2 });
    confirmAndStart(run);
    clearWave(run);
    confirmAndStart(run);
    walkTo(run, STAND);
    perform(run, run.engine.planPracticeRestart(RETRY));
    const config = recordAndRebuild(
      run,
      STAND,
      (current) => current.engine.currentTick >= (runState(current).waveStartTick ?? Number.POSITIVE_INFINITY) + 8,
      (current) => [runState(current).waveStartTick ?? -1],
    );
    expect(config.bootstrap).toMatchObject({
      startPosition: STAND,
      encounterConfig: { modifiers: { blasphemy: 2 } },
      mechanicsConfig: { [COLOSSEUM_START_WAVE_KEY]: '4', [COLOSSEUM_RETRY_KEY]: expect.any(String) },
    });
  });

  it('rebuilds a retried wave 12 through its choice, the hand-off and Sol', () => {
    const run = newRun('11', { doom: 1 });
    confirmAndStart(run);
    clearWave(run);
    confirmAndStart(run);
    advanceTo(run, runState(run).solControlTick! + 1);
    perform(run, run.engine.planPracticeRestart(RETRY));
    const stand = run.engine.getState().playerPosition as Coordinate;
    recordAndRebuild(
      run,
      stand,
      (current) => {
        const control = runState(current).solControlTick;
        return control !== null && current.engine.currentTick >= control + 5;
      },
      (current) => [runState(current).waveStartTick ?? -1, runState(current).solControlTick ?? -1],
    );
  });
});
