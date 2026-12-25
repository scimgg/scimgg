/**
 * A new attempt at delve 8 is the app's ordinary Restart fight (`SimulationEngine.reset`), and leaving
 * the encounter and coming back builds a new run. Neither may carry anything of the attempt before:
 * no hit in flight, no rock in the arena, no larva, acid or charge. And a run replays tick for tick
 * from its own recording.
 */
import { describe, expect, it } from 'vitest';
import { getArenaConfig } from '../../../core/constants';
import { isDoomSnapshot } from '../../../core/encounters/snapshot';
import { ReplayRecorder } from '../../../core/ReplayRecorder';
import type { SimulationEngine } from '../../../core/SimulationEngine';
import type { WorldState } from '../../../core/WorldState';
import { EQUIPMENT_PRESETS } from '../../../data/playerPresets';
import { diffResumableState } from '../../../replay/resumableState';
import { createDefaultStats } from '../../../types/playerState';
import { PrayerType } from '../../../types/simulation';
import {
  createSimulationEngineForNewRun,
  createSimulationEngineFromRunConfig,
  reconstructReplayPrefix,
} from '../../simulationEngineFactory';
import { DOOM_BOSS_ID } from '../constants';
import { DOOM_PHASE_JUMPS, DOOM_START_PHASE_KEY, type DoomJumpPhase } from '../controls';
import type { DoomPublicState, DoomVisuals } from '../snapshot';
import { doomStartingPools } from '../startingAcid';
import { createDoomFixtureObjTypeLoader } from '../trace';
import { restoreArenaAfterEach } from './doomTestKit';

restoreArenaAfterEach();

const loader = createDoomFixtureObjTypeLoader();
const BUDGET = EQUIPMENT_PRESETS.doom!.budget_scorching_bow!;

/** A new run as the app starts one, on the Budget set. With `runSeed`, the Doom's rolls are pinned too. */
function newRun(combatSeed = 0x5eed, runSeed?: number): SimulationEngine {
  const engine = createSimulationEngineForNewRun({
    encounterConfig: { kind: 'doom', mechanics: {} },
    objTypeLoader: loader,
    enableIntro: false,
    stats: createDefaultStats(),
    inventory: BUDGET.inventory,
    equipment: BUDGET.equipment,
    combatSupplies: BUDGET.supplies!,
    attackStylePerCategory: {},
    combatSeed,
  });
  if (runSeed === undefined) return engine;
  const config = engine.getRunConfig();
  const pinned = createSimulationEngineFromRunConfig(
    { ...config, encounter: { ...config.encounter!, seeds: { runSeed } } },
    loader,
  );
  if (!pinned) throw new Error('The run could not be built with a pinned seed');
  return pinned;
}

function doom(engine: SimulationEngine): DoomPublicState {
  const snapshot = engine.getEncounterSnapshot();
  if (!isDoomSnapshot(snapshot)) throw new TypeError('Not a Doom run');
  return snapshot.state;
}

const worldOf = (engine: SimulationEngine): WorldState => (engine as unknown as { worldState: WorldState }).worldState;

/** Attacks him and prays for a while, then stops praying and stands still until dead (or `maxTicks`). */
function playUntilDead(engine: SimulationEngine, recorder?: ReplayRecorder, maxTicks = 600): void {
  const act = (action: Parameters<SimulationEngine['applyAction']>[0]) => {
    recorder?.recordAction(action);
    engine.applyAction(action);
  };
  for (let tick = 1; tick <= maxTicks && engine.getState().isAlive; tick++) {
    const state = doom(engine);
    if (state.stage === 'fight' && engine.currentTick === (state.bossSpawnTick ?? 0) + 1) {
      act({ type: 'attackTarget', targetId: DOOM_BOSS_ID });
      act({ type: 'protectionPrayer', prayer: PrayerType.ProtectMagic });
    }
    if (state.bossSpawnTick !== null && engine.currentTick === state.bossSpawnTick + 30) {
      act({ type: 'protectionPrayer', prayer: null });
    }
    const input = engine.getState().playerPosition;
    engine.advanceTick(input);
    recorder?.recordFrame(engine.currentTick, input, engine.getState(), engine.getLastTickEvents());
  }
}

describe('Restart fight', () => {
  it('after a death with his next hit in flight and rocks on the floor, opens delve 8 afresh', () => {
    // Found rather than pinned: the first combat seed whose death leaves a Doom hit due after it.
    let engine: SimulationEngine | null = null;
    for (let seed = 1; seed <= 40 && engine === null; seed++) {
      const candidate = newRun(seed, seed);
      playUntilDead(candidate);
      const due = worldOf(candidate).pendingHits.filter(
        (hit) => hit.sourceId === DOOM_BOSS_ID && hit.impactTick > candidate.currentTick,
      );
      if (!candidate.getState().isAlive && due.length > 0) engine = candidate;
    }
    expect(engine).not.toBeNull();
    newRun(0x77, 5);
    const pristineArena = structuredClone(getArenaConfig());
    // The app's Restart: the same engine, reset for a new run. (The loadout it re-equips is the app's.)
    engine!.reset();
    expect(worldOf(engine!).pendingHits).toEqual([]);
    expect(engine!.getState().isAlive).toBe(true);
    expect(engine!.getState().npcs).toEqual([]);
    expect(doom(engine!)).toMatchObject({ stage: 'arrival', phase: 'normal', demonicCharge: 0, charge: null });
    // The floor is the new run's own opening acid (policy 23), with nothing of the attempt before on it.
    const opening = doomStartingPools(
      'delve8',
      (engine!.getRunConfig().encounter!.seeds as { runSeed: number }).runSeed,
    );
    const keys = (tiles: readonly (readonly number[])[]) => tiles.map(([x, y]) => `${x},${y}`).sort();
    const snapshot = engine!.getEncounterSnapshot() as unknown as { visuals: DoomVisuals };
    expect(keys(snapshot.visuals.acid)).toEqual(keys(opening.map((pool) => pool.tile)));
    expect(snapshot.visuals).toMatchObject({ rocks: [], hole: null });
    expect(getArenaConfig()).toEqual(pristineArena);
  });
});

describe('Restart fight from a later start (policy 39)', () => {
  const toAppearance = (engine: SimulationEngine) => {
    while (doom(engine).stage === 'arrival') engine.advanceTick(engine.getState().playerPosition);
    return doom(engine);
  };

  it('opens at the phase of the setup, never the last chip', () => {
    for (const [start, chip] of [
      ['burrow', 'shield'],
      ['opening', 'shield'],
    ] as const) {
      const engine = newRun(0x5eed, 21);
      engine.setMechanicsConfig({ infiniteHealth: true, [DOOM_START_PHASE_KEY]: start });
      const phase = start === 'opening' ? 'normal' : start;
      expect(toAppearance(engine)).toMatchObject({ phase, bossSpawnTick: engine.currentTick });
      const { hp } = DOOM_PHASE_JUMPS.find((entry) => entry.phase === chip)!;
      engine.applyAction({ type: 'applyBossHpPreset', hp, phase: chip });
      engine.advanceTick(engine.getState().playerPosition);
      expect(doom(engine).phase).toBe(chip);
      // A chip still waiting for its tick goes with the attempt too.
      engine.applyAction({ type: 'applyBossHpPreset', hp, phase: chip });
      engine.reset();
      expect(doom(engine)).toMatchObject({ stage: 'arrival', phase: 'normal', charge: null });
      expect(toAppearance(engine)).toMatchObject({ phase, bossSpawnTick: engine.currentTick });
    }
  });
});

describe('leaving the encounter and coming back', () => {
  it('opens a clean run, whatever the last run left behind', () => {
    const pristine = newRun(0x5eed, 11).getState();
    const pristineArena = structuredClone(getArenaConfig());
    const left = newRun(0x5eed, 12);
    playUntilDead(left);
    expect(left.getState().isAlive).toBe(false);
    // Back in through the encounter picker: a new run, built the way the app builds one.
    const back = newRun(0x5eed, 11);
    expect(diffResumableState(pristine, back.getState())).toEqual([]);
    expect(getArenaConfig()).toEqual(pristineArena);
  });
});

describe('a recorded run', () => {
  it('replays the phase chips picked in it, tick for tick', () => {
    const engine = newRun(0x5eed, 21);
    engine.setMechanicsConfig({ infiniteHealth: true });
    const recorder = new ReplayRecorder();
    recorder.startRun(engine.getRunConfig());
    recorder.recordFrame(0, engine.getState().playerPosition, engine.getState(), []);
    const picks = new Map<number, DoomJumpPhase>([
      [2, 'shield'],
      [12, 'burrow'],
      [30, 'shield'],
      [31, 'shield'],
      [44, 'shockwaves'],
      [90, 'opening'],
    ]);
    const phases = new Set<string>();
    for (let tick = 1; tick <= 140; tick++) {
      const phase = picks.get(tick);
      const chip = DOOM_PHASE_JUMPS.find((entry) => entry.phase === phase);
      if (chip) {
        const action = { type: 'applyBossHpPreset', hp: chip.hp, phase: chip.phase } as const;
        recorder.recordAction(action);
        engine.applyAction(action);
      }
      const input = engine.getState().playerPosition;
      engine.advanceTick(input);
      recorder.recordFrame(engine.currentTick, input, engine.getState(), engine.getLastTickEvents());
      phases.add(doom(engine).phase);
    }
    expect([...phases].sort()).toEqual(['burrow', 'normal', 'shield']);
    const frames = recorder.getReconstructionFrames();
    const rebuilt = reconstructReplayPrefix(recorder.getRunConfig()!, frames, 0, loader)!;
    for (let index = 1; index < frames.length; index++) {
      const frame = frames[index]!;
      for (const action of frame.actions) rebuilt.applyAction(action);
      rebuilt.advanceTick(frame.input);
      expect(diffResumableState(recorder.getFrame(index)!.state, rebuilt.getState()), `tick ${index}`).toEqual([]);
    }
  });

  it("opens at its own starting phase, whatever the viewer's setup says, and replays tick for tick", () => {
    for (const start of ['shield', 'burrow', 'shockwaves'] as const) {
      const engine = newRun(0x5eed, 21);
      engine.setMechanicsConfig({ infiniteHealth: true, [DOOM_START_PHASE_KEY]: start });
      const recorder = new ReplayRecorder();
      recorder.startRun(engine.getRunConfig());
      recorder.recordFrame(0, engine.getState().playerPosition, engine.getState(), []);
      for (let tick = 1; tick <= 80; tick++) {
        const input = engine.getState().playerPosition;
        engine.advanceTick(input);
        recorder.recordFrame(engine.currentTick, input, engine.getState(), engine.getLastTickEvents());
      }
      const frames = recorder.getReconstructionFrames();
      const rebuilt = reconstructReplayPrefix(recorder.getRunConfig()!, frames, 0, loader)!;
      rebuilt.setMechanicsConfig({ infiniteHealth: true, [DOOM_START_PHASE_KEY]: 'opening' });
      for (let index = 1; index < frames.length; index++) {
        rebuilt.advanceTick(frames[index]!.input);
        const differences = diffResumableState(recorder.getFrame(index)!.state, rebuilt.getState());
        expect(differences, `${start}, tick ${index}`).toEqual([]);
      }
    }
  });

  it('replays tick for tick from its own recording, and a different input changes it', () => {
    const engine = newRun(0x5eed, 21);
    const recorder = new ReplayRecorder();
    recorder.startRun(engine.getRunConfig());
    recorder.recordFrame(0, engine.getState().playerPosition, engine.getState(), []);
    playUntilDead(engine, recorder, 400);
    const frames = recorder.getReconstructionFrames();
    const last = recorder.getFrame(frames.length - 1)!;
    const rebuilt = reconstructReplayPrefix(recorder.getRunConfig()!, frames, 0, loader)!;
    for (let index = 1; index < frames.length; index++) {
      const frame = frames[index]!;
      for (const action of frame.actions) rebuilt.applyAction(action);
      rebuilt.advanceTick(frame.input);
    }
    expect(rebuilt.currentTick).toBe(last.state.currentTick);
    expect(diffResumableState(last.state, rebuilt.getState())).toEqual([]);
    // The same recording without the attack on him: a different fight.
    const again = reconstructReplayPrefix(recorder.getRunConfig()!, frames, 0, loader)!;
    for (let index = 1; index < frames.length; index++) {
      const frame = frames[index]!;
      for (const action of frame.actions) {
        if (action.type === 'attackTarget') continue;
        again.applyAction(action);
      }
      again.advanceTick(frame.input);
    }
    expect(diffResumableState(last.state, again.getState())).not.toEqual([]);
  });
});
