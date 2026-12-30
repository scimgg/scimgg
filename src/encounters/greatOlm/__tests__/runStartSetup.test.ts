/**
 * The run's setup at tick 0: the engine hands every tick-zero mechanics change to `configureRunStart`,
 * which must rebuild the opening only when the setup itself changed.
 */
import { describe, expect, it } from 'vitest';
import { isNpcTargetable } from '../../../core/actors/NpcActor';
import { resolveRunBootstrap } from '../../../core/engineRunConfig';
import type { GameEvent } from '../../../core/events/types';
import type { ReplayFrame } from '../../../core/ReplayRecorder';
import { type EngineAction, SimulationEngine } from '../../../core/SimulationEngine';
import type { WorldState } from '../../../core/WorldState';
import {
  OLM_HEAD_ACTOR_ID,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
  OLM_SEQS,
} from '../../../npcs/olm/constants';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../types/inventory';
import { createDefaultStats } from '../../../types/playerState';
import type { Coordinate, MechanicsConfig } from '../../../types/simulation';
import { DEFAULT_SPELLBOOK } from '../../../types/spellbook';
import { encounterReplayVersion } from '../../catalog';
import { createSimulationEngineForNewRun, reconstructReplayPrefix } from '../../simulationEngineFactory';
import { OLM_ARENA_PLAYER_START, OLM_NPC_SPAWNS, OLM_PHASE_ANIM_EVENT, OLM_PLAYER_START } from '../constants';
import { buildGreatOlmControls, OLM_SIDE_KEY } from '../controls';
import { GreatOlmEncounter } from '../GreatOlmEncounter';
import {
  advanceToTick,
  chatLinesOf,
  headLaunchesOf,
  OLM_HEAD_ATTACK_SEQS,
  olmState,
  restoreArenaGlobalsAfterEach,
} from './olmTestHelpers';

restoreArenaGlobalsAfterEach();

const STAND: Coordinate = [33, 44];
const MECHANICS: Partial<MechanicsConfig> = {
  infiniteHealth: true,
  olmAttacks: true,
  olmSpecials: true,
  olmStartPhase: '1',
  olmSide: 'east',
};
/** The `Head 50%` phase chip. */
const HEAD_HALF_CHIP: EngineAction = { type: 'applyBossHpPreset', hp: 400, phase: 'head' };

/** A P2 start, whose parts stand from tick 0 so a phase chip can apply before tick 1. */
const P2_MECHANICS: Partial<MechanicsConfig> = { ...MECHANICS, olmStartPhase: '2' };

function newRun(mechanics: Partial<MechanicsConfig> = MECHANICS): SimulationEngine {
  return createSimulationEngineForNewRun({
    encounterConfig: { kind: 'great_olm', mechanics },
    enableIntro: false,
    stats: createDefaultStats(),
    inventory: createEmptyInventory(),
    equipment: {},
    combatSupplies: { ...createEmptyCombatSupplies(), spellbook: DEFAULT_SPELLBOOK },
    attackStylePerCategory: {},
    combatSeed: 7,
    startPosition: STAND,
  });
}

const npcIds = (engine: SimulationEngine) =>
  engine
    .getState()
    .npcs.map((npc) => npc.id)
    .sort();

describe('Great Olm run start setup', () => {
  const ALL_PARTS = [OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID].sort();
  const processingOrders = (engine: SimulationEngine) =>
    (Reflect.get(engine, 'worldState') as WorldState)
      .getNpcs()
      .map((npc) => npc.processingOrder)
      .sort();

  it('opens with one set of parts: a P1 start rising on tick 1, a P2 start at once', () => {
    const p1 = newRun();
    expect(npcIds(p1)).toEqual([]);
    p1.advanceTick([...STAND]);
    expect(npcIds(p1)).toEqual(ALL_PARTS);
    // Registered once each: the first registrations of the run.
    expect(processingOrders(p1)).toEqual([0, 1, 2]);

    const p2 = newRun(P2_MECHANICS);
    expect(npcIds(p2)).toEqual(ALL_PARTS);
    expect(processingOrders(p2)).toEqual([0, 1, 2]);
  });

  it('rebuilds an empty P1 opening on a tick-zero setup change, and empties it again', () => {
    const engine = newRun();
    engine.setMechanicsConfig(P2_MECHANICS);
    expect(olmState(engine).phase).toBe(2);
    expect(npcIds(engine)).toEqual(ALL_PARTS);
    engine.setMechanicsConfig(MECHANICS);
    expect(olmState(engine).phase).toBe(1);
    expect(npcIds(engine)).toEqual([]);
    expect(olmState(engine).head.loc).toBe('empty');
    engine.advanceTick([...STAND]);
    expect(npcIds(engine)).toEqual(ALL_PARTS);
  });

  it('leaves a P1 start as it is on a phase chip before its parts rise (none is there to set)', () => {
    const engine = newRun();
    engine.applyAction(HEAD_HALF_CHIP);
    expect(olmState(engine).phase).toBe(1);
    expect(npcIds(engine)).toEqual([]);
  });

  it('keeps a phase chip through an unrelated toggle before tick 1, and rebuilds on a setup change', () => {
    const engine = newRun(P2_MECHANICS);
    engine.applyAction(HEAD_HALF_CHIP);
    expect(olmState(engine).phase).toBe('head');
    engine.setMechanicsConfig({ ...P2_MECHANICS, olmShowFov: true });
    expect(olmState(engine).phase).toBe('head');
    expect(npcIds(engine)).toEqual([OLM_HEAD_ACTOR_ID]);
    expect(engine.getState().npcs[0].hp).toBe(400);
    engine.advanceTick([...STAND]);
    expect(olmState(engine).phase).toBe('head');
    expect(engine.getState().npcs.find((npc) => npc.id === OLM_HEAD_ACTOR_ID)?.hp).toBe(400);

    // A changed setup still reopens the run on it.
    const changed = newRun(P2_MECHANICS);
    changed.applyAction(HEAD_HALF_CHIP);
    changed.setMechanicsConfig({ ...P2_MECHANICS, olmStartPhase: '3' });
    expect(olmState(changed).phase).toBe(3);
    expect(npcIds(changed)).toEqual(ALL_PARTS);
  });

  it('relocates between the outside-barrier P1 start and the in-room start on tick-zero setup switches', () => {
    const engine = createSimulationEngineForNewRun({
      encounterConfig: { kind: 'great_olm', mechanics: MECHANICS },
      enableIntro: false,
      stats: createDefaultStats(),
      inventory: createEmptyInventory(),
      equipment: {},
      combatSupplies: { ...createEmptyCombatSupplies(), spellbook: DEFAULT_SPELLBOOK },
      attackStylePerCategory: {},
      combatSeed: 7,
    });
    expect(engine.getState().playerPosition).toEqual(OLM_PLAYER_START);
    expect(olmState(engine).awaitingEntry).toBe(true);
    expect(npcIds(engine)).toEqual([]);

    engine.setMechanicsConfig(P2_MECHANICS);
    expect(engine.getState().playerPosition).toEqual(OLM_ARENA_PLAYER_START);
    expect(olmState(engine).awaitingEntry).toBe(false);
    expect(npcIds(engine)).toEqual(ALL_PARTS);

    engine.setMechanicsConfig({ ...MECHANICS, olmMageHandDead: true });
    expect(engine.getState().playerPosition).toEqual(OLM_ARENA_PLAYER_START);
    expect(olmState(engine).awaitingEntry).toBe(false);
    expect(npcIds(engine)).toEqual([OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID].sort());

    engine.setMechanicsConfig(MECHANICS);
    expect(engine.getState().playerPosition).toEqual(OLM_PLAYER_START);
    expect(olmState(engine).awaitingEntry).toBe(true);
    expect(npcIds(engine)).toEqual([]);
  });

  it('takes over a run opened with a phase chip and a toggle the same as it was recorded', () => {
    const live = newRun(P2_MECHANICS);
    const runConfig = live.getRunConfig();
    const frames: Pick<ReplayFrame, 'input' | 'actions' | 'events' | 'state'>[] = [
      { input: STAND, actions: [], events: [], state: live.getState() },
    ];
    // Recorded as live play does it: the chip, then the toggle, both before tick 1.
    live.applyAction(HEAD_HALF_CHIP);
    live.setMechanicsConfig({ ...P2_MECHANICS, olmShowFov: true });
    for (let tick = 1; tick <= 30; tick++) {
      live.advanceTick([...STAND]);
      frames.push({ input: STAND, actions: tick === 1 ? [HEAD_HALF_CHIP] : [], events: [], state: live.getState() });
    }
    // A rebuild applies each frame's mechanics before its actions: the toggle, then the chip.
    const rebuilt = reconstructReplayPrefix(runConfig, frames as ReplayFrame[], 30, null);
    if (!rebuilt) throw new Error('The recorded run could not be taken over');
    expect(olmState(live).phase).toBe('head');
    expect(rebuilt.getState()).toEqual(live.getState());
  });
});

/**
 * A P1 start as the game opens it (RSProx `sub-843@1395`, `sub-3282@7081`, `sub-3285@16303`,
 * `sub-3389@4809`, spawn = the tick the `*_spawning` parts appear): both pockets empty before it, then
 * the parts and the rise line together, the rise seqs and sound at spawn + 1 or + 2 (the simulator keeps
 * the later timing's + 2), attackable from + 6 and the head's first action, an attack to the front, at
 * + 7. The run's first tick is the spawn.
 */
describe('Great Olm P1 opening rise', () => {
  const SPAWN = 1;

  function openingRun(mechanics: Partial<MechanicsConfig> = MECHANICS, seed = 5) {
    const engine = new SimulationEngine({
      encounter: new GreatOlmEncounter(seed),
      startPos: STAND,
      mechanics,
      combatSeed: seed,
    });
    const ticks = [{ state: olmState(engine), npcs: engine.getState().npcs, events: engine.getLastTickEvents() }];
    for (let tick = 1; tick <= SPAWN + 12; tick++) {
      engine.advanceTick([...STAND]);
      ticks.push({ state: olmState(engine), npcs: engine.getState().npcs, events: engine.getLastTickEvents() });
    }
    return { engine, ticks };
  }
  const partLocs = (state: ReturnType<typeof olmState>) => [state.head.loc, state.leftClaw.loc, state.rightClaw.loc];
  const riseLine = (events: readonly GameEvent[]) =>
    chatLinesOf(events).some((line) => line.text === 'The Great Olm rises with the power of ');

  it('opens on empty pockets and raises the parts with the rise line on the first tick', () => {
    const { ticks } = openingRun();
    expect(ticks[0].npcs).toEqual([]);
    expect(partLocs(ticks[0].state)).toEqual(['empty', 'empty', 'empty']);
    expect(riseLine(ticks[0].events)).toBe(false);

    expect(ticks[SPAWN].npcs.map((npc) => npc.id).sort()).toEqual(
      [OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID].sort(),
    );
    expect(ticks[SPAWN].npcs.every((npc) => npc.spawnTick === SPAWN)).toBe(true);
    expect(ticks.flatMap(({ events }, tick) => (riseLine(events) ? [tick] : []))).toEqual([SPAWN]);
    // The hidden objects at once, the active ones when the rise seqs end (the later timing's + 7).
    for (let tick = SPAWN; tick < SPAWN + 7; tick++) {
      expect(partLocs(ticks[tick].state), `tick ${tick}`).toEqual(['hidden', 'hidden', 'hidden']);
    }
    expect(partLocs(ticks[SPAWN + 7].state)).toEqual(['active', 'active', 'active']);
  });

  it('keeps the parts unattackable until spawn + 6 and plays the rise seqs from spawn + 2', () => {
    const { ticks } = openingRun();
    for (const npc of ticks[SPAWN].npcs) expect(npc.targetableFromTick, npc.id).toBe(SPAWN + 6);
    const claw = ticks[SPAWN].npcs.find((npc) => npc.id === OLM_LEFT_CLAW_ACTOR_ID);
    if (!claw) throw new Error('missing Left Claw');
    for (let tick = SPAWN; tick < SPAWN + 6; tick++) expect(isNpcTargetable(claw, tick), `tick ${tick}`).toBe(false);
    expect(isNpcTargetable(claw, SPAWN + 6)).toBe(true);

    const rise = ticks[SPAWN + 2].state;
    expect([rise.head.seqId, rise.leftClaw.seqId, rise.rightClaw.seqId]).toEqual([
      OLM_SEQS.headNormal.rise,
      OLM_SEQS.leftClaw.rise,
      OLM_SEQS.rightClaw.rise,
    ]);
    expect([rise.head.seqStartTick, rise.leftClaw.seqStartTick, rise.rightClaw.seqStartTick]).toEqual([
      SPAWN + 2,
      SPAWN + 2,
      SPAWN + 2,
    ]);
    expect(ticks[SPAWN + 1].state.head.seqId).toBe(OLM_SEQS.headNormal.hidden);
    const riseSounds = ticks.flatMap(({ events }, tick) =>
      events.some((event) => event.type === OLM_PHASE_ANIM_EVENT) ? [tick] : [],
    );
    expect(riseSounds).toEqual([SPAWN + 2]);
  });

  it("makes the head's first action at spawn + 7, an attack to the front", () => {
    const { ticks } = openingRun();
    const headActions = ticks.flatMap(({ state }, tick) =>
      tick > SPAWN + 2 && state.head.seqStartTick === tick && OLM_HEAD_ATTACK_SEQS.has(state.head.seqId) ? [tick] : [],
    );
    expect(headActions[0]).toBe(SPAWN + 7);
    const first = ticks[SPAWN + 7].state;
    expect(first.head.seqId).toBe(OLM_SEQS.headNormal.attackMiddle);
    expect(first.headDirection).toBe('MIDDLE');
    // Nothing from the head before it: no launch, no turn.
    for (let tick = 0; tick < SPAWN + 7; tick++) {
      expect(headLaunchesOf(ticks[tick].events), `tick ${tick}`).toEqual([]);
      expect(ticks[tick].state.headDirection).toBe('MIDDLE');
    }
  });

  it('opens Start 4:1, a P2 start and a phase chip already risen', () => {
    const fourToOne = new SimulationEngine({
      encounter: new GreatOlmEncounter(5),
      startPos: STAND,
      mechanics: { ...MECHANICS, olmMageHandDead: true },
    });
    expect(npcIds(fourToOne)).toEqual([OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID].sort());
    expect(partLocs(olmState(fourToOne))).toEqual(['active', 'active', 'empty']);
    expect(fourToOne.getState().npcs.every((npc) => isNpcTargetable(npc, 0))).toBe(true);

    const p2 = newRun(P2_MECHANICS);
    expect(partLocs(olmState(p2))).toEqual(['active', 'active', 'active']);
    expect(p2.getState().npcs.every((npc) => isNpcTargetable(npc, 0))).toBe(true);

    // The P1 chip mid-rise rebuilds P1 risen and attackable at once.
    const rising = newRun();
    advanceToTick(rising, SPAWN + 2, STAND);
    rising.applyAction({ type: 'applyBossHpPreset', hp: 800, phase: '1' });
    expect(partLocs(olmState(rising))).toEqual(['active', 'active', 'active']);
    expect(olmState(rising).risingTicks).toBe(0);
    expect(rising.getState().npcs.every((npc) => isNpcTargetable(npc, rising.currentTick + 1))).toBe(true);
  });

  it('draws a Random wall from the run seed: the same wall for a seed, both walls across seeds', () => {
    expect(buildGreatOlmControls().defaultMechanicsConfig[OLM_SIDE_KEY]).toBe('random');
    const side = (seed: number) => openingRun({ ...MECHANICS, olmSide: 'random' }, seed).ticks[SPAWN].state.side;
    const sides = [1, 2, 3, 4, 5, 6, 7, 8].map(side);
    expect(new Set(sides)).toEqual(new Set(['east', 'west']));
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(side)).toEqual(sides);
    // The parts rise on the drawn wall.
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const { ticks } = openingRun({ ...MECHANICS, olmSide: 'random' }, seed);
      const head = ticks[SPAWN].npcs.find((npc) => npc.id === OLM_HEAD_ACTOR_ID);
      expect(head?.position, `seed ${seed}`).toEqual(OLM_NPC_SPAWNS[ticks[SPAWN].state.side].head);
    }
  });

  it('takes over a run across its opening rise the same as it was recorded', () => {
    const live = newRun();
    const runConfig = live.getRunConfig();
    const frames: Pick<ReplayFrame, 'input' | 'actions' | 'events' | 'state'>[] = [
      { input: STAND, actions: [], events: [], state: live.getState() },
    ];
    for (let tick = 1; tick <= 12; tick++) {
      live.advanceTick([...STAND]);
      frames.push({ input: STAND, actions: [], events: [], state: live.getState() });
    }
    const rebuilt = reconstructReplayPrefix(runConfig, frames as ReplayFrame[], 3, null);
    if (!rebuilt) throw new Error('The recorded run could not be taken over');
    while (rebuilt.currentTick < 12) rebuilt.advanceTick([...STAND]);
    expect(rebuilt.getState()).toEqual(live.getState());
  });

  it('refuses takeover of recordings made under older opening versions (replay versions 7 and 8)', () => {
    const runConfig = newRun().getRunConfig();
    expect(resolveRunBootstrap(runConfig)).not.toBeNull();
    const bootstrap = runConfig.bootstrap;
    if (!bootstrap) throw new Error('a live run records its bootstrap');
    expect(bootstrap.encounterVersion).toBe(encounterReplayVersion('great_olm'));
    expect(bootstrap.encounterVersion).toBeGreaterThanOrEqual(9);
    // Playback still shows its recorded frames; only rebuilding it under this build is refused.
    expect(resolveRunBootstrap({ ...runConfig, bootstrap: { ...bootstrap, encounterVersion: 7 } })).toBeNull();
    expect(resolveRunBootstrap({ ...runConfig, bootstrap: { ...bootstrap, encounterVersion: 8 } })).toBeNull();
  });
});
