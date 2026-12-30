/**
 * Mystical Barrier entry for a P1 Great Olm start (`feat/olm-barrier-entry`):
 *
 * - Cache 2772 (map square `50,89`): 114 walkable anteroom tiles south of Mystical Barrier LOC `29879`
 *   at `[31..34, 33]` (solid, `clipType: 1`), Rope `29996` at `[32, 22..24]`, and Tiny storage units
 *   `29769` at `[28, 31]` and `[37, 31]`.
 * - Crossing (`oploc2` `Quick-pass`): follows OSRS `p_arrivedelay` — moving onto `[31..34, 32]` pauses
 *   1 tick before crossing (RSProx `sub-843`, `sub-3282`, `sub-3285`, `sub-3389`, 4/4), whereas
 *   clicking while already stationary on `[31..34, 32]` crosses on the click-processing tick itself
 *   (outside.wiki 4/4).
 * - Crossing tick (`b + 0`): spam line `"As you pass through the barrier, a sense of dread washes over you."`,
 *   one ordinary two-tile movement `(x, 32) -> (x, 34)` at walk speed (RSProx 5/5: no exact-move, sequence
 *   or graphic), movement bound on `b + 1` while prayers/gear/potions remain usable, free to run north on
 *   `b + 2` (RSProx 4/4; solo RuneLogs 37/37). Idle on `b + 1`, the player is turned to the barrier's center
 *   (RSProx: `1897` from `x = 32`, `151` from `x = 33`).
 * - Room clock: crossing onto `y = 34` wakes Olm's 4-tick room clock on `T_detect ∈ {b + 1..b + 4}`,
 *   spawning `7550–7552` at `T_detect + 6 ∈ {b + 7..b + 10}` (46/46 captures across RSProx,
 *   outside.wiki, and RuneLogs), with rise seqs + sound `3405` at `+2`, targetable at `+6`, and active
 *   LOCs + first head action at `+7`.
 */
import { describe, expect, it } from 'vitest';
import { isNpcTargetable } from '../../../core/actors/NpcActor';
import { getArenaConfig } from '../../../core/constants';
import type { ReplayFrame } from '../../../core/ReplayRecorder';
import { SimulationEngine } from '../../../core/SimulationEngine';
import {
  OLM_HEAD_ACTOR_ID,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
  OLM_SEQS,
} from '../../../npcs/olm/constants';
import type { PlayerEquipment } from '../../../rs/model/PlayerModelLoader';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../types/inventory';
import { createDefaultStats } from '../../../types/playerState';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../../types/simulation';
import { DEFAULT_SPELLBOOK } from '../../../types/spellbook';
import { createSimulationEngineForNewRun, reconstructReplayPrefix } from '../../simulationEngineFactory';
import {
  buildOlmArenaConfig,
  isOlmAnteroomTile,
  OLM_ARENA_PLAYER_START,
  OLM_BARRIER_APPROACH_Y,
  OLM_BARRIER_KEY,
  OLM_BARRIER_Y,
  OLM_EAST_ALCOVE,
  OLM_ENTRANCE_Y,
  OLM_PHASE_ANIM_EVENT,
  OLM_PLAYER_START,
  OLM_WEST_ALCOVE,
} from '../constants';
import { GreatOlmEncounter } from '../GreatOlmEncounter';
import {
  chatLinesOf,
  createOlmTestObjTypeLoader,
  headLaunchesOf,
  olmState,
  restoreArenaGlobalsAfterEach,
} from './olmTestHelpers';

restoreArenaGlobalsAfterEach();

const ANGLERFISH = 13441;
const BARRIER_CROSS_LINE = 'As you pass through the barrier, a sense of dread washes over you.';
const TRIDENT_GEAR: PlayerEquipment = { weapon: 12899, head: 21018, body: 21021, legs: 21024, amulet: 12002 };

function createBarrierEngine(
  mechanics: Partial<MechanicsConfig> = {},
  seed = 101,
  startPos?: Coordinate,
  startHp?: number,
): SimulationEngine {
  const engine = new SimulationEngine({
    encounter: new GreatOlmEncounter(seed),
    startPos,
    startHp,
    objTypeLoader: createOlmTestObjTypeLoader(),
    mechanics: {
      infiniteHealth: false,
      infiniteStamina: true,
      olmAttacks: true,
      olmSpecials: true,
      olmSide: 'east',
      olmStartPhase: '1',
      olmElement: 'flame',
      ...mechanics,
    },
    combatSeed: seed,
  });
  return engine;
}

/** The crossing as the state carries it: one walked step of two tiles, not a forced move. */
function expectWalkedCrossing(engine: SimulationEngine, x: number): void {
  const state = engine.getState();
  expect(state.playerPosition).toEqual([x, OLM_ENTRANCE_Y]);
  expect(state.playerPreviousPosition).toEqual([x, OLM_BARRIER_APPROACH_Y]);
  expect(state.playerMovementPath).toEqual([[x, OLM_ENTRANCE_Y]]);
  expect(state.playerIsMoving).toBe(true);
  expect(state.playerIsRunning).toBe(false);
  expect(state.playerFacingAngle).toBe(1024);
  expect(state.playerForcedMove).toBeUndefined();
  expect(engine.didLastTickDiscardWalkTarget()).toBe(true);
}

/** Issues a Quick-pass click on the Mystical Barrier and advances one tick toward its approach tile. */
function clickBarrierAndTick(engine: SimulationEngine): void {
  const dest = engine.getLocInteractionDestination(OLM_BARRIER_KEY);
  if (!dest) throw new Error('Expected barrier approach destination');
  engine.applyAction({ type: 'locInteraction', key: OLM_BARRIER_KEY });
  engine.advanceTick([...dest]);
}

describe('Great Olm Mystical Barrier entry', () => {
  it('opens P1 outside the barrier with the 114-tile anteroom walkable, barrier solid, and alcoves closed', () => {
    const engine = createBarrierEngine({ olmSide: 'random' }, 1);
    const state = engine.getState();
    const olm = olmState(engine);

    expect(state.playerPosition).toEqual(OLM_PLAYER_START);
    expect(olm.awaitingEntry).toBe(true);
    expect(state.npcs).toEqual([]);
    expect([olm.head.loc, olm.leftClaw.loc, olm.rightClaw.loc]).toEqual(['empty', 'empty', 'empty']);

    // Verify cache 2772 anteroom layout: 114 contiguous walkable tiles south of y = 33.
    let anteroomCount = 0;
    for (let x = 25; x <= 40; x++) {
      for (let y = 18; y <= 33; y++) {
        if (isOlmAnteroomTile(x, y)) anteroomCount++;
      }
    }
    expect(anteroomCount).toBe(114);
    expect(isOlmAnteroomTile(32, 22)).toBe(false); // Rope 29996
    expect(isOlmAnteroomTile(32, 23)).toBe(false);
    expect(isOlmAnteroomTile(32, 24)).toBe(false);
    expect(isOlmAnteroomTile(28, 31)).toBe(false); // West storage unit 29769
    expect(isOlmAnteroomTile(37, 31)).toBe(false); // East storage unit 29769
    for (let x = 31; x <= 34; x++) {
      expect(isOlmAnteroomTile(x, OLM_BARRIER_Y)).toBe(false); // Solid Mystical Barrier row
      expect(isOlmAnteroomTile(x, OLM_BARRIER_APPROACH_Y)).toBe(true);
    }

    // Both Shadow alcoves remain closed while awaiting entry so Random wall is never spoiled.
    const arena = getArenaConfig();
    expect(arena.walkableTiles?.has(`${OLM_EAST_ALCOVE[0]},${OLM_EAST_ALCOVE[1]}`)).toBe(false);
    expect(arena.walkableTiles?.has(`${OLM_WEST_ALCOVE[0]},${OLM_WEST_ALCOVE[1]}`)).toBe(false);

    // Direct walk clicks past y = 33 cannot cross the solid barrier and leave Olm dormant.
    for (let tick = 1; tick <= 20; tick++) {
      engine.advanceTick([32, 44]);
      expect(engine.getState().playerPosition[1]).toBeLessThanOrEqual(OLM_BARRIER_APPROACH_Y);
      expect(engine.getState().npcs).toEqual([]);
      expect(olmState(engine).awaitingEntry).toBe(true);
    }
  });

  it('applies p_arrivedelay when moving to the barrier, binds movement on b+1 while keeping actions usable, and frees b+2', () => {
    const engine = createBarrierEngine({}, 101, undefined, 80);
    const inv = createEmptyInventory();
    inv[0] = { id: ANGLERFISH };
    engine.setInventory(inv);
    engine.setEquipment({ weapon: 22978 });

    // Tick 1: walk from [32, 31] onto [32, 32]; p_arrivedelay pauses 1 tick before crossing.
    clickBarrierAndTick(engine);
    expect(engine.getState().playerPosition).toEqual([32, 32]);
    expect(engine.getState().playerFacingAngle).toBe(1024);
    expect(olmState(engine).awaitingEntry).toBe(true);
    expect(chatLinesOf(engine.getLastTickEvents())).toEqual([]);

    // Tick 2 (b + 0): crosses [32, 32] -> [32, 34] at a walk, facing north, with the spam line.
    // Prayers remain usable on b + 0 (RSProx sub-843@1388).
    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMagic });
    engine.advanceTick([32, 32]);
    const crossState = engine.getState();
    expectWalkedCrossing(engine, 32);
    expect(crossState.activePrayer).toBe(PrayerType.ProtectMagic);
    expect(olmState(engine).awaitingEntry).toBe(false);
    expect(engine.getLastTickEvents().filter((event) => event.type === 'game_message')).toMatchObject([
      { type: 'game_message', kind: 'spam', segments: [{ text: BARRIER_CROSS_LINE }] },
    ]);

    // Tick 3 (b + 1): movement stays bound on [32, 34] even if clicking north, while eating/swapping still work.
    engine.applyAction({ type: 'itemAction', inventoryIndex: 0 });
    engine.advanceTick([32, 44]);
    expect(engine.getState().playerPosition).toEqual([32, OLM_ENTRANCE_Y]);
    expect(engine.getState().inventory[0]).toBeNull();
    expect(engine.getState().playerHP).toBeGreaterThan(80);

    // Tick 4 (b + 2): movement is free; running north steps [32, 34] -> [32, 36].
    engine.advanceTick([32, 44]);
    expect(engine.getState().playerPosition).toEqual([32, 36]);
  });

  it('approaches from off-center anteroom tiles, faces north on arrival, and preserves column x on crossing', () => {
    const engine = createBarrierEngine({}, 101, [29, 31]);
    // Running from [29, 31] to nearest approach tile [31, 32] runs east to [31, 31] on tick 1
    // (row 32 west of x=31 is solid wall), then steps onto [31, 32] on tick 2 with p_arrivedelay.
    clickBarrierAndTick(engine);
    expect(engine.getState().playerPosition).toEqual([31, 31]);
    expect(olmState(engine).awaitingEntry).toBe(true);

    engine.advanceTick([31, OLM_BARRIER_APPROACH_Y]);
    expect(engine.getState().playerPosition).toEqual([31, OLM_BARRIER_APPROACH_Y]);
    expect(engine.getState().playerFacingAngle).toBe(1024);
    expect(olmState(engine).awaitingEntry).toBe(true);

    // Tick 3 crosses straight north across column 31.
    engine.advanceTick([31, OLM_BARRIER_APPROACH_Y]);
    expectWalkedCrossing(engine, 31);
  });

  it('crosses on the click-processing tick with no p_arrivedelay when already stationary on y = 32', () => {
    // 32 and 33 as recorded; 31 and 34 by the same bearing.
    const barrierBearings = { 31: 1728, 32: 1897, 33: 151, 34: 320 };
    for (const x of [31, 32, 33, 34] as const) {
      const engine = createBarrierEngine({}, 101, [x, OLM_BARRIER_APPROACH_Y]);
      // Stand still for 1 tick so previousPosition === position.
      engine.advanceTick([x, OLM_BARRIER_APPROACH_Y]);
      expect(engine.getState().playerPosition).toEqual([x, OLM_BARRIER_APPROACH_Y]);

      // Clicking the barrier now crosses immediately on tick 2 (b + 0).
      clickBarrierAndTick(engine);
      expect(engine.currentTick).toBe(2);
      expectWalkedCrossing(engine, x);
      expect(olmState(engine).awaitingEntry).toBe(false);
      expect(engine.getLastTickEvents().filter((event) => event.type === 'game_message')).toMatchObject([
        { type: 'game_message', kind: 'spam', segments: [{ text: BARRIER_CROSS_LINE }] },
      ]);

      // Still bound on b + 1 (tick 3), turned to the barrier's center, and free on b + 2 (tick 4).
      engine.advanceTick([x, 44]);
      expect(engine.getState().playerPosition).toEqual([x, OLM_ENTRANCE_Y]);
      expect(engine.getState().playerMovementPath).toEqual([]);
      expect(engine.getState().playerFacingAngle).toBe(barrierBearings[x]);
      engine.advanceTick([x, 44]);
      expect(engine.getState().playerPosition).toEqual([x, 36]);
      expect(engine.getState().playerFacingAngle).toBe(1024);
    }
  });

  it('ignores practice hazards before the crossing, which could warp or shove the player past it', () => {
    const engine = createBarrierEngine({ infiniteHealth: true });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-portal' });
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-burst' });
    for (let tick = 1; tick <= 12; tick++) {
      engine.advanceTick([...OLM_PLAYER_START]);
      expect(engine.getState().playerPosition).toEqual(OLM_PLAYER_START);
    }
    expect(olmState(engine).awaitingEntry).toBe(true);

    // The crossing still works, and a trigger inside does too.
    for (let tick = 0; tick < 2; tick++) clickBarrierAndTick(engine);
    expectWalkedCrossing(engine, 32);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-portal' });
    for (let tick = 1; tick <= 12; tick++) engine.advanceTick([32, OLM_ENTRANCE_Y]);
    expect(engine.getState().playerPosition).not.toEqual([32, OLM_ENTRANCE_Y]);
  });

  it('still jumps to a phase from outside the barrier', () => {
    const engine = createBarrierEngine();
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'jump-phase', phase: 2 });
    engine.advanceTick([...OLM_PLAYER_START]);
    expect(olmState(engine).awaitingEntry).toBe(false);
    expect(engine.getState().npcs.length).toBeGreaterThan(0);
  });

  it('refuses barrier clicks once inside the chamber and on in-room practice starts', () => {
    const engine = createBarrierEngine({}, 101, [32, OLM_BARRIER_APPROACH_Y]);
    expect(engine.acceptsEncounterInput({ kind: 'locInteraction', key: OLM_BARRIER_KEY })).toBe(true);
    clickBarrierAndTick(engine);
    expect(engine.getState().playerPosition).toEqual([32, OLM_ENTRANCE_Y]);
    expect(engine.acceptsEncounterInput({ kind: 'locInteraction', key: OLM_BARRIER_KEY })).toBe(false);

    // P2 and Start 4:1 open inside the chamber at [32, 38] and never accept barrier clicks.
    const p2 = createBarrierEngine({ olmStartPhase: '2' }, 101);
    expect(p2.getState().playerPosition).toEqual(OLM_ARENA_PLAYER_START);
    expect(olmState(p2).awaitingEntry).toBe(false);
    expect(p2.acceptsEncounterInput({ kind: 'locInteraction', key: OLM_BARRIER_KEY })).toBe(false);

    const fourToOne = createBarrierEngine({ olmMageHandDead: true }, 101);
    expect(fourToOne.getState().playerPosition).toEqual(OLM_ARENA_PLAYER_START);
    expect(olmState(fourToOne).awaitingEntry).toBe(false);
    expect(fourToOne.acceptsEncounterInput({ kind: 'locInteraction', key: OLM_BARRIER_KEY })).toBe(false);
  });

  it('spawns Olm on the 4-tick room clock (b + 7..10) even if stationary on y = 34, matching all rise offsets', () => {
    const delays = new Set<number>();
    const allPartIds = [OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID].sort();

    for (let seed = 1; seed <= 32; seed++) {
      const engine = createBarrierEngine({ olmSide: 'east', olmElement: 'acid' }, seed);
      // Cross via moving approach: tick 1 walks to [32, 32], tick 2 crosses to [32, 34].
      clickBarrierAndTick(engine);
      engine.advanceTick([32, 32]);
      const crossTick = engine.currentTick;
      expect(crossTick).toBe(2);
      expect(engine.getState().playerPosition).toEqual([32, OLM_ENTRANCE_Y]);

      // Stay completely stationary on [32, 34] (as in RuneLogs duo d1399697): crossing alone triggers Olm.
      let spawnTick = -1;
      let riseAnimTick = -1;
      let riseSoundTick = -1;
      let firstHeadActionTick = -1;
      for (let tick = crossTick + 1; tick <= crossTick + 22; tick++) {
        engine.advanceTick([32, OLM_ENTRANCE_Y]);
        const state = engine.getState();
        const olm = olmState(engine);
        const events = engine.getLastTickEvents();

        if (spawnTick === -1 && state.npcs.length > 0) {
          spawnTick = tick;
          expect(state.npcs.map((npc) => npc.id).sort()).toEqual(allPartIds);
          expect(state.npcs.every((npc) => npc.targetableFromTick === spawnTick + 6)).toBe(true);
          expect(state.npcs.every((npc) => !isNpcTargetable(npc, spawnTick + 5))).toBe(true);
          expect(state.npcs.every((npc) => isNpcTargetable(npc, spawnTick + 6))).toBe(true);
          expect(
            chatLinesOf(events)
              .map((segment) => segment.text)
              .join(''),
          ).toContain('The Great Olm rises with the power of acid.');
          // East wall is now active, so the opposite (West) Shadow alcove [27, 40] opens in the arena config.
          expect(getArenaConfig().walkableTiles?.has(`${OLM_WEST_ALCOVE[0]},${OLM_WEST_ALCOVE[1]}`)).toBe(true);
          expect(getArenaConfig().walkableTiles?.has(`${OLM_EAST_ALCOVE[0]},${OLM_EAST_ALCOVE[1]}`)).toBe(false);
        }
        if (riseAnimTick === -1 && olm.head.seqId === OLM_SEQS.headNormal.rise) riseAnimTick = tick;
        if (riseSoundTick === -1 && events.some((event) => event.type === OLM_PHASE_ANIM_EVENT)) riseSoundTick = tick;
        if (firstHeadActionTick === -1 && headLaunchesOf(events).length > 0) firstHeadActionTick = tick;
        if (spawnTick !== -1 && tick === spawnTick + 7) {
          expect([olm.head.loc, olm.leftClaw.loc, olm.rightClaw.loc]).toEqual(['active', 'active', 'active']);
        }
      }

      const delay = spawnTick - crossTick;
      expect(delay, `seed ${seed}`).toBeGreaterThanOrEqual(7);
      expect(delay, `seed ${seed}`).toBeLessThanOrEqual(10);
      expect(riseAnimTick, `seed ${seed}`).toBe(spawnTick + 2);
      expect(riseSoundTick, `seed ${seed}`).toBe(spawnTick + 2);
      // Standing on [32, 34] is outside MIDDLE LOS (y ∈ [39..49]), so Olm turns RIGHT on spawn + 7
      // and fires its deferred shifted auto on spawn + 11 (since [32, 34] is inside RIGHT LOS).
      expect(firstHeadActionTick, `seed ${seed}`).toBe(spawnTick + 11);
      expect(olmState(engine).headDirection).toBe('RIGHT');
      delays.add(delay);
    }

    // All four room-clock phases (b + 7, b + 8, b + 9, b + 10) appear across seeds.
    expect(delays).toEqual(new Set([7, 8, 9, 10]));

    // Waiting 0..3 extra ticks before crossing shifts the crossing across all 4 phases of the same seed's clock.
    const sameSeedDelays = new Set<number>();
    for (let wait = 0; wait < 4; wait++) {
      const engine = createBarrierEngine({ olmSide: 'east' }, 42, [32, OLM_BARRIER_APPROACH_Y]);
      for (let i = 0; i < wait; i++) engine.advanceTick([32, OLM_BARRIER_APPROACH_Y]);
      clickBarrierAndTick(engine);
      const crossTick = engine.currentTick;
      let spawnTick = -1;
      for (let tick = crossTick + 1; tick <= crossTick + 12; tick++) {
        engine.advanceTick([32, OLM_ENTRANCE_Y]);
        if (engine.getState().npcs.length > 0) {
          spawnTick = tick;
          break;
        }
      }
      sameSeedDelays.add(spawnTick - crossTick);
    }
    expect(sameSeedDelays).toEqual(new Set([7, 8, 9, 10]));
  });

  it.each([
    { side: 'east' as const, pinky: [37, 38] as Coordinate, mageMidTurn: [37, 45] as Coordinate },
    { side: 'west' as const, pinky: [28, 50] as Coordinate, mageMidTurn: [28, 43] as Coordinate },
  ])('supports 0-damage solo entry into Mage Hand cycle on the $side wall from outside the barrier', ({
    side,
    pinky,
    mageMidTurn,
  }) => {
    // Find a seed whose Trident Hit #1 on Mage Hand does not splash so RIGHT -> LEFT snaps cleanly.
    let verified = false;
    for (let seed = 1; seed <= 12; seed++) {
      const engine = createBarrierEngine({ olmSide: side, olmElement: 'flame' }, seed);
      engine.setEquipment(TRIDENT_GEAR);
      engine.setSelectedAttackStyleIndex(0); // Accurate (range 7)

      // Tick 1: click barrier (walks to [32, 32], p_arrivedelay).
      clickBarrierAndTick(engine);
      // Tick 2 (b + 0): cross to [32, 34].
      engine.advanceTick([32, 32]);
      const crossTick = engine.currentTick;
      expect(engine.getState().playerPosition).toEqual([32, OLM_ENTRANCE_Y]);
      // Tick 3 (b + 1): bound on [32, 34].
      engine.advanceTick([32, 44]);
      expect(engine.getState().playerPosition).toEqual([32, OLM_ENTRANCE_Y]);

      // Ticks b + 2 .. T_spawn: run straight north to center [32, 44] and watch for Olm's wall.
      let spawnTick = -1;
      for (let tick = crossTick + 2; tick <= crossTick + 12; tick++) {
        engine.advanceTick([32, 44]);
        if (engine.getState().npcs.length > 0) {
          spawnTick = tick;
          break;
        }
      }
      expect(spawnTick).toBeGreaterThanOrEqual(crossTick + 7);
      expect(spawnTick).toBeLessThanOrEqual(crossTick + 10);
      // Running 5 ticks (b + 2..b + 6) reaches center [32, 44] on or before the earliest possible spawn (b + 7).
      expect(engine.getState().playerPosition).toEqual([32, 44]);

      // React at T_spawn: run to Pinky (3 ticks away, arriving by T_spawn + 3, well before T_spawn + 7).
      for (let tick = spawnTick + 1; tick <= spawnTick + 6; tick++) {
        engine.advanceTick([...pinky]);
      }
      expect(engine.getState().playerPosition).toEqual(pinky);

      // T_spawn + 7: Band 3 evaluates player at Pinky (outside MIDDLE LOS) -> Olm skips AUTO_1 and turns
      // MIDDLE -> RIGHT with 0 damage. Band 4 attacks Right Claw (Mage Hand) from Pinky, dragging 2 tiles
      // north into range 7 on the same tick.
      engine.applyAction({ type: 'attackTarget', targetId: OLM_RIGHT_CLAW_ACTOR_ID });
      engine.advanceTick([...pinky]);
      expect(olmState(engine).headDirection).toBe('RIGHT');
      expect(olmState(engine).shiftedAuto).toBe(true);
      expect(headLaunchesOf(engine.getLastTickEvents())).toEqual([]);
      expect(engine.getState().playerPosition).not.toEqual(pinky); // dragged 2 tiles into range 7
      expect(
        engine.getLastTickEvents().some((event) => event.type === 'attack_started' && event.sourceId === 'player'),
      ).toBe(true);

      // T_spawn + 8 .. T_spawn + 10: ground-click Mage Mid / Turn (clears attack target) and run there before T_spawn + 11.
      engine.applyAction({ type: 'attackTarget', targetId: null });
      for (let tick = spawnTick + 8; tick <= spawnTick + 10; tick++) {
        engine.advanceTick([...mageMidTurn]);
      }
      expect(engine.getState().playerPosition).toEqual(mageMidTurn);

      // T_spawn + 11: Band 3 sees player out of RIGHT LOS; if Hit #1 did not splash, Olm skips the shifted
      // auto and snaps RIGHT -> LEFT with 0 damage taken across the entire entry and cycle setup!
      engine.advanceTick([...mageMidTurn]);
      expect(headLaunchesOf(engine.getLastTickEvents())).toEqual([]);
      expect(engine.getState().damageHistory.filter((entry) => entry.targetId === 'player')).toEqual([]);
      expect(engine.getState().playerHP).toBe(99);
      if (olmState(engine).headDirection !== 'LEFT') continue; // splashed on Hit #1 (turned MIDDLE); try next seed
      verified = true;
      break;
    }

    expect(verified, `expected an accurate Trident opening hit on ${side} wall`).toBe(true);
  });

  it('reconstructs replay takeover identically across every phase of barrier entry', () => {
    const live = createSimulationEngineForNewRun({
      encounterConfig: {
        kind: 'great_olm',
        mechanics: { olmSide: 'random', olmStartPhase: '1', olmElement: 'random', olmAttacks: true, olmSpecials: true },
      },
      enableIntro: false,
      stats: createDefaultStats(),
      inventory: createEmptyInventory(),
      equipment: TRIDENT_GEAR,
      combatSupplies: { ...createEmptyCombatSupplies(), spellbook: DEFAULT_SPELLBOOK },
      attackStylePerCategory: {},
      combatSeed: 55,
      objTypeLoader: createOlmTestObjTypeLoader(),
    });
    const runConfig = live.getRunConfig();
    const frames: Pick<ReplayFrame, 'input' | 'actions' | 'events' | 'state'>[] = [
      { input: [...OLM_PLAYER_START], actions: [], events: [], state: live.getState() },
    ];

    const dest = live.getLocInteractionDestination(OLM_BARRIER_KEY);
    if (!dest) throw new Error('Expected barrier destination');
    for (let tick = 1; tick <= 22; tick++) {
      const actions =
        tick === 1
          ? [{ type: 'locInteraction' as const, key: OLM_BARRIER_KEY }]
          : tick === 2
            ? [{ type: 'protectionPrayer' as const, prayer: PrayerType.ProtectMagic }]
            : [];
      const input: Coordinate = tick <= 2 ? [...dest] : [32, 44];
      for (const action of actions) live.applyAction(action);
      live.advanceTick([...input]);
      frames.push({ input, actions, events: [], state: live.getState() });
    }

    // Verify takeover from before click (0), p_arrivedelay (1), cross (2), bind (3), and pre-spawn wait (6).
    for (const handoffTick of [0, 1, 2, 3, 6]) {
      const rebuilt = reconstructReplayPrefix(
        runConfig,
        frames as ReplayFrame[],
        handoffTick,
        createOlmTestObjTypeLoader(),
      );
      if (!rebuilt) throw new Error(`Failed to rebuild from tick ${handoffTick}`);
      for (let tick = handoffTick + 1; tick <= 22; tick++) {
        for (const action of frames[tick].actions) rebuilt.applyAction(action);
        rebuilt.advanceTick([...frames[tick].input]);
      }
      expect(rebuilt.getState(), `handoff tick ${handoffTick}`).toEqual(live.getState());
    }
  });

  it('keeps the full 297-tile base arena (183 combat + 114 anteroom) with only the active wall alcove added on rise', () => {
    const neutral = buildOlmArenaConfig(null).walkableTiles;
    const east = buildOlmArenaConfig('east').walkableTiles;
    const west = buildOlmArenaConfig('west').walkableTiles;
    expect(neutral?.size).toBe(297);
    expect(east?.size).toBe(298);
    expect(west?.size).toBe(298);
    // Olm on East wall opens the West-wall alcove [27, 40]; Olm on West wall opens the East-wall alcove [38, 48].
    expect(east?.has(`${OLM_WEST_ALCOVE[0]},${OLM_WEST_ALCOVE[1]}`)).toBe(true);
    expect(east?.has(`${OLM_EAST_ALCOVE[0]},${OLM_EAST_ALCOVE[1]}`)).toBe(false);
    expect(west?.has(`${OLM_EAST_ALCOVE[0]},${OLM_EAST_ALCOVE[1]}`)).toBe(true);
    expect(west?.has(`${OLM_WEST_ALCOVE[0]},${OLM_WEST_ALCOVE[1]}`)).toBe(false);
  });
});
