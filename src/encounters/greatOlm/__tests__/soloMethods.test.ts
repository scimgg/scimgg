import { describe, expect, it } from 'vitest';
import type { SimulationEngine } from '../../../core/SimulationEngine';
import { getPresetById } from '../../../data/tilePackPresets';
import {
  OLM_HEAD_ACTOR_ID,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
  OLM_SEQS,
} from '../../../npcs/olm/constants';
import type { PlayerEquipment } from '../../../rs/model/PlayerModelLoader';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../../types/simulation';
import { OLM_EAST_ALCOVE, OLM_WEST_ALCOVE, type OlmHeadDirection } from '../constants';
import { createOlmTestEngine, olmState } from './olmTestHelpers';

const TRIDENT_GEAR: PlayerEquipment = { weapon: 12899, head: 21018, body: 21021, legs: 21024, amulet: 12002 };
const SANG_GEAR: PlayerEquipment = {
  head: 21018,
  cape: 21791,
  amulet: 12002,
  weapon: 22323,
  shield: 27251,
  body: 21021,
  legs: 21024,
  hands: 31106,
  boots: 31097,
  ring: 28307,
};
const MELEE_GEAR: PlayerEquipment = {
  head: 21018,
  cape: 21295,
  amulet: 29804,
  weapon: 22978,
  shield: 12954,
  body: 30779,
  legs: 30781,
  hands: 22981,
  boots: 31097,
  ring: 28307,
};
const SHADOW_GEAR: PlayerEquipment = { weapon: 27275, head: 21018, body: 21021, legs: 21024, amulet: 12002 };

const HEAD_ATTACK_SEQS = new Set<number>([
  OLM_SEQS.headNormal.attackLeft,
  OLM_SEQS.headNormal.attackMiddle,
  OLM_SEQS.headNormal.attackRight,
  OLM_SEQS.headEmpowered.attackLeft,
  OLM_SEQS.headEmpowered.attackMiddle,
  OLM_SEQS.headEmpowered.attackRight,
]);

const CLAW_SPECIAL_SEQS = new Set<number>([
  OLM_SEQS.leftClaw.crystalBurstSpec,
  OLM_SEQS.leftClaw.lightningSpec,
  OLM_SEQS.leftClaw.portalsSpec,
  OLM_SEQS.leftClaw.crystalBurstSoloSpec,
  OLM_SEQS.leftClaw.lightningSoloSpec,
  OLM_SEQS.leftClaw.portalsSoloSpec,
  OLM_SEQS.leftClaw.autoHealSpec,
]);

interface OlmStandardTiles {
  readonly mageFar: Coordinate;
  readonly mageMidTurn: Coordinate;
  readonly mageBack: Coordinate;
  readonly thumb: Coordinate;
  readonly pinky: Coordinate;
}

function loadStandardTiles(presetId: 'great_olm_standard_east' | 'great_olm_standard_west'): OlmStandardTiles {
  const preset = getPresetById(presetId);
  if (!preset) throw new Error(`Expected ${presetId} tile preset`);

  const findTile = (label: string): Coordinate => {
    const marker = preset.markers.find((m) => m.label === label);
    if (!marker) throw new Error(`Missing "${label}" tile in ${presetId} preset`);
    return [marker.x, marker.y];
  };

  return {
    mageFar: findTile('Mage Far'),
    mageMidTurn: findTile('Mage Mid / Turn'),
    mageBack: findTile('Mage Back'),
    thumb: findTile('Thumb'),
    pinky: findTile('Pinky'),
  };
}

function setupSoloEngine(
  startPos: Coordinate,
  mechanics: Partial<MechanicsConfig>,
  equipment: PlayerEquipment,
  seed = 777,
): SimulationEngine {
  const engine = createOlmTestEngine(startPos, { olmAttacks: true, olmSpecials: true, ...mechanics }, seed);
  engine.setEquipment(equipment);
  if (equipment.weapon === 12899 || equipment.weapon === 22323) {
    // Accurate (range 7) for canonical 3:0 Pinky drag.
    engine.setSelectedAttackStyleIndex(0);
  }
  return engine;
}

interface SoloRunMetrics {
  readonly headAttackTicks: number[];
  readonly clawSpecialTicks: number[];
  readonly playerAttackTicks: number[];
  readonly headDirectionHistory: OlmHeadDirection[];
  readonly visitedPositions: Coordinate[];
  readonly dragObserved: boolean;
}

interface SoloRunResult {
  readonly engine: SimulationEngine;
  readonly metrics: SoloRunMetrics;
}

interface RunSession {
  readonly engine: SimulationEngine;
  readonly headAttackTicks: number[];
  readonly clawSpecialTicks: number[];
  readonly playerAttackTicks: number[];
  readonly headDirectionHistory: OlmHeadDirection[];
  readonly visitedPositions: Coordinate[];
  dragObserved: boolean;
  step: (
    moveTarget: Coordinate,
    options?: { readonly attackTarget?: string | null; readonly checkDragFrom?: Coordinate },
  ) => void;
  setPrayers: (protection: PrayerType | null, offensive: PrayerType | null) => void;
  finish: () => SoloRunResult;
}

function startSoloOlmSession(
  startPos: Coordinate,
  mechanics: Partial<MechanicsConfig>,
  equipment: PlayerEquipment,
  options: { readonly seed: number; readonly prepotOverload?: boolean },
): RunSession {
  const engine = setupSoloEngine(startPos, mechanics, equipment, options.seed);
  if (options.prepotOverload) {
    engine.setInventory([{ id: 20996 }, ...Array(27).fill(null)]);
    engine.applyPrepotEffects();
  }

  const initState = engine.getState();
  const headAttackTicks: number[] = [];
  const clawSpecialTicks: number[] = [];
  const playerAttackTicks: number[] = [];
  const headDirectionHistory: OlmHeadDirection[] = [olmState(engine).headDirection];
  const visitedPositions: Coordinate[] = [[...initState.playerPosition] as Coordinate];
  let currentAttackTarget: string | null = null;

  const session: RunSession = {
    engine,
    headAttackTicks,
    clawSpecialTicks,
    playerAttackTicks,
    headDirectionHistory,
    visitedPositions,
    dragObserved: false,
    setPrayers(protection, offensive) {
      engine.applyAction({ type: 'protectionPrayer', prayer: protection });
      engine.applyAction({ type: 'offensivePrayer', prayer: offensive });
    },
    step(moveTarget, stepOpts) {
      const posBefore = [...engine.getState().playerPosition] as Coordinate;
      if (stepOpts?.attackTarget !== undefined && stepOpts.attackTarget !== currentAttackTarget) {
        currentAttackTarget = stepOpts.attackTarget;
        engine.applyAction({ type: 'attackTarget', targetId: currentAttackTarget });
      }

      engine.advanceTick(moveTarget);
      const state = engine.getState();
      const events = engine.getLastTickEvents();

      visitedPositions.push([...state.playerPosition] as Coordinate);
      const snap = olmState(engine);
      headDirectionHistory.push(snap.headDirection);

      if (snap.head.seqStartTick === state.currentTick && HEAD_ATTACK_SEQS.has(snap.head.seqId)) {
        headAttackTicks.push(state.currentTick);
      }
      if (snap.leftClaw.seqStartTick === state.currentTick && CLAW_SPECIAL_SEQS.has(snap.leftClaw.seqId)) {
        clawSpecialTicks.push(state.currentTick);
      }
      if (events.some((event) => event.type === 'attack_started' && event.sourceId === 'player')) {
        playerAttackTicks.push(state.currentTick);
      }
      if (
        stepOpts?.checkDragFrom &&
        posBefore[0] === stepOpts.checkDragFrom[0] &&
        posBefore[1] === stepOpts.checkDragFrom[1] &&
        (state.playerPosition[0] !== posBefore[0] || state.playerPosition[1] !== posBefore[1])
      ) {
        session.dragObserved = true;
      }
    },
    finish() {
      return {
        engine,
        metrics: {
          headAttackTicks,
          clawSpecialTicks,
          playerAttackTicks,
          headDirectionHistory,
          visitedPositions,
          dragObserved: session.dragObserved,
        },
      };
    },
  };
  return session;
}

/**
 * Simulates canonical 12-tick 0-lost-tick Mage 3:0 (East or West) using the marked tiles:
 * - Starts on `Pinky` for ticks `1..3`.
 * - Each 12-tick loop starts on the exact turn tick (`4, 16, 28, ...`):
 *   - `+0` (`tick 4`): Click Attack Mage Hand from `Pinky` -> Band 3 turns **`MIDDLE -> RIGHT`** from `Pinky`, while Band 4 drags 2 tiles inward + **Hit #1**!
 *   - `+1..+3` (`ticks 5..7`): Run to `Mage Mid / Turn` (LHS, first tile out of `RIGHT` LOS; 5 tiles = 3 running ticks).
 *   - `+4` (`tick 8`): Click Attack Mage Hand on `Mage Mid / Turn` (**Hit #2**) -> Band 3 sees `Mage Mid / Turn`:
 *     - **Hit #1 landed**: Olm snaps **`RIGHT -> LEFT`** on `+4`!
 *       - `+5..+7` (`ticks 9..11`): Run back toward `Pinky`, stopping on `Mage Back` (first tile out of `LEFT` LOS).
 *       - `+8` (`tick 12`): Click Attack Mage Hand on `Mage Back` (**Hit #3**, 4 ticks after Hit #2!) -> Band 3 sees `Mage Back` and turns **`LEFT -> MIDDLE`**!
 *       - `+9..+11` (`ticks 13..15`): Finish running `Mage Back -> Pinky` (5 tiles = 3 running ticks -> arrives on `+11`, so next loop's `+0` sees `Pinky` and turns **`MIDDLE -> RIGHT`** while dragging + attacking!).
 *     - **Hit #1 splashed**: Olm turns **`RIGHT -> MIDDLE`** on `+4`!
 *       - With `recoverOnSplash: true`: run `Mage Mid / Turn -> Mage Far` (`+5..+7`), run `Mage Far -> Mage Back` (`+8..+11`, Band 3 of `+8` sees `Mage Far` -> turns **`MIDDLE -> LEFT`**!),
 *         **Hit #3** on `+12` at `Mage Back` (Band 3 turns **`LEFT -> MIDDLE`**!), run `Mage Back -> Pinky` (`+13..+15`), re-entering 12-tick 3:0 on `+16` (`tick 20`) with 0 Olm attacks!
 *       - With `recoverOnSplash: false`: ignores the splash and runs back south to `Mage Back`, staying in `MIDDLE` LOS -> takes Olm autos!
 *
 * Fault injection options validate realistic 1-tick mistakes:
 * - `pinkyLeaveDelayTicks`: clicking `Pinky` 1 tick late (`+10` instead of `+9`) lands 1 tile short (`[37, 39]`) at end of `+11`!
 * - `mageMidLeaveDelayTicks`: leaving drag tile 1 tick late (`+2` instead of `+1`) lands on `[37, 44]` (still in `RIGHT` LOS!) at end of `+3`!
 */
function runMage30(
  tiles: OlmStandardTiles,
  options: {
    readonly side?: 'east' | 'west';
    readonly loops?: number;
    readonly seed?: number;
    readonly equipment?: PlayerEquipment;
    readonly prepotOverload?: boolean;
    readonly recoverOnSplash?: boolean;
    readonly pinkyLeaveDelayTicks?: number;
    readonly mageMidLeaveDelayTicks?: number;
  } = {},
): SoloRunResult & { readonly splashLoops: number } {
  const side = options.side ?? 'east';
  const loops = options.loops ?? 4;
  const recoverOnSplash = options.recoverOnSplash ?? true;
  const pinkyLeaveDelay = options.pinkyLeaveDelayTicks ?? 0;
  const mageMidLeaveDelay = options.mageMidLeaveDelayTicks ?? 0;

  const session = startSoloOlmSession(
    tiles.pinky,
    { olmSide: side, olmStartPhase: '1', olmElement: 'crystal', olmAttacks: true, olmSpecials: true },
    options.equipment ?? SANG_GEAR,
    { seed: options.seed ?? 3001, prepotOverload: options.prepotOverload ?? true },
  );
  session.setPrayers(PrayerType.ProtectMagic, PrayerType.Augury);

  // Ticks 1..6: wait on Pinky so tick 7 (P1 AUTO_1, loop 1 +0) turns Olm MIDDLE -> RIGHT as the player drags.
  for (let t = 1; t <= 6; t++) {
    session.step(tiles.pinky, { attackTarget: null });
  }
  expect(olmState(session.engine).headDirection).toBe('MIDDLE');

  let splashLoops = 0;

  for (let loop = 0; loop < loops; loop++) {
    // +0 (turn tick 4, 16, 28...): Click Attack Mage Hand from Pinky ->
    // Band 3 turns MIDDLE -> RIGHT from Pinky, while Band 4 drags 2 tiles inward + Hit #1!
    session.step(tiles.pinky, { attackTarget: OLM_RIGHT_CLAW_ACTOR_ID, checkDragFrom: tiles.pinky });
    const postDragPos = [...session.engine.getState().playerPosition] as Coordinate;
    if (loop === 0) {
      expect(olmState(session.engine).headDirection).toBe('RIGHT');
    }

    // +1..+3: Run from drag tile to Mage Mid / Turn (5 tiles = 3 running ticks).
    // Leaving 1 tick late (+2 instead of +1) lands on center row y=44 (still in RIGHT LOS!) at end of +3.
    for (let t = 1; t <= 3; t++) {
      const delayed = t - 1 < mageMidLeaveDelay;
      session.step(delayed ? postDragPos : tiles.mageMidTurn, { attackTarget: null });
    }

    // +4: Click Attack Mage Hand on Mage Mid / Turn (Hit #2, 4 ticks after Hit #1!) ->
    // Band 3 sees Mage Mid / Turn: snaps RIGHT -> LEFT if Hit #1 landed, or turns RIGHT -> MIDDLE on splash!
    session.step(tiles.mageMidTurn, { attackTarget: OLM_RIGHT_CLAW_ACTOR_ID });
    const dirAfterHit1 = olmState(session.engine).headDirection;
    const splashed = dirAfterHit1 === 'MIDDLE';
    if (splashed) {
      splashLoops++;
    }

    if (splashed && recoverOnSplash) {
      // Splash recovery: run to Mage Far (+5..+7, arrives end of +7).
      for (let t = 5; t <= 7; t++) {
        session.step(tiles.mageFar, { attackTarget: null });
      }
      // Run Mage Far -> Mage Back (+8..+11, 7 tiles = 4 running ticks; +8 Band 3 turns MIDDLE -> LEFT!).
      for (let t = 8; t <= 11; t++) {
        session.step(tiles.mageBack, { attackTarget: null });
      }
      // +12: Hit #3 on Mage Back (Band 3 turns LEFT -> MIDDLE), then run Mage Back -> Pinky (+13..+15)!
      session.step(tiles.mageBack, { attackTarget: OLM_RIGHT_CLAW_ACTOR_ID });
      for (let t = 13; t <= 15; t++) {
        const delayed = t - 13 < pinkyLeaveDelay;
        session.step(delayed ? tiles.mageBack : tiles.pinky, { attackTarget: null });
      }
    } else {
      // Normal 12-tick rotation (or failing to react to a splash):
      // +5..+7: Step onto Mage Back (first tile out of LEFT LOS).
      for (let t = 5; t <= 7; t++) {
        session.step(tiles.mageBack, { attackTarget: null });
      }
      // +8: Hit #3 on Mage Back (4 ticks after Hit #2, no drag! Band 3 turns LEFT -> MIDDLE!).
      session.step(tiles.mageBack, { attackTarget: OLM_RIGHT_CLAW_ACTOR_ID });
      // +9..+11: Run Mage Back -> Pinky (5 tiles = 3 running ticks -> arrives end of +11, ready for next loop's +0 turn!).
      // Clicking Pinky 1 tick late (+10 instead of +9) lands 1 tile short ([37, 39], MIDDLE LOS) at end of +11!
      for (let t = 9; t <= 11; t++) {
        const delayed = t - 9 < pinkyLeaveDelay;
        session.step(delayed ? tiles.mageBack : tiles.pinky, { attackTarget: null });
      }
    }
  }

  return { ...session.finish(), splashLoops };
}

/**
 * Simulates canonical 16-tick 0-lost-tick East Melee 4:1 (Mage Hand dead, 4-tick Dragon hunter lance)
 * using the marked `OLM_STANDARD_EAST` tiles (`Thumb [37, 41]`, `Mage Mid / Turn [37, 45]`, `Pinky [37, 38]`):
 * - 16-tick setup puts Olm facing `RIGHT` at end of tick 16 with next action = `AUTO_1` on tick 20 (`+4`).
 * - Each 16-tick 4:1 loop (`+1..+16`, hits on `+1, +5, +9, +13` = 0 lost ticks, 1 Olm auto at `+4`, 0 specials):
 *   - `+1`: Hit #4 on `Pinky [37, 38]`.
 *   - `+2..+3`: Run `Pinky -> Thumb [37, 41]` (arrives end of `+3`).
 *   - `+4` (`AUTO_1`): Stay on `Thumb` -> takes exact 1 Olm auto.
 *   - `+5`: Hit #1 on `Thumb [37, 41]`.
 *   - `+6..+8`: Stay on `Thumb` through silent `NULL` (`+8`).
 *   - `+9`: Hit #2 on `Thumb [37, 41]`.
 *   - `+10..+11`: Run `Thumb [37, 41] -> Mage Mid / Turn [37, 45]` (4 tiles = 2 running ticks: `41 -> 43 -> 45`, arrives end of `+11`).
 *   - `+12..+13`: Click Attack Left Claw from `Mage Mid / Turn [37, 45]` -> `+12` (`AUTO_2`) Band 3 sees LHS (`s = -1`, out of `RIGHT` LOS) and turns **`RIGHT -> MIDDLE`** (skips `AUTO_2`!), while Band 4 drags `+12: 45 -> 43` and `+13: 43 -> 41` (`Thumb`) + **Hit #3**!
 *   - `+14..+15`: Run `Thumb [37, 41] -> Pinky [37, 38]` (3 tiles = 2 running ticks: `41 -> 39 -> 38`, arrives end of `+15`).
 *   - `+16` (`SPECIAL`): Stay on `Pinky` (`s = +6`, out of `MIDDLE` LOS) -> turns **`MIDDLE -> RIGHT`** (skips shifted auto & `SPECIAL`!).
 *
 * Fault injection options validate realistic mistakes:
 * - `turnTileOverride`: e.g. stepping only to `[37, 43]` (still in `RIGHT` LOS -> Olm stays `RIGHT` & attacks!)
 * - `meleeTurnClickDelayTicks`: clicking `Mage Mid / Turn` 1 tick late (`+11` instead of `+10`) stops at `[37, 43]` at end of `+11`!
 * - `pinkyClickDelayTicks`: clicking `Pinky` 1 tick late (`+15` instead of `+14`) stops at `[37, 39]` at end of `+15`!
 * - `skipPinky`: staying on `Thumb [37, 41]` instead of running to `Pinky [37, 38]`!
 */
function runEastMelee41(
  tiles: OlmStandardTiles,
  options: {
    readonly loops?: number;
    readonly seed?: number;
    readonly turnTileOverride?: Coordinate;
    readonly meleeTurnClickDelayTicks?: number;
    readonly pinkyClickDelayTicks?: number;
    readonly skipPinky?: boolean;
  } = {},
): SoloRunResult & { readonly setupEndTick: number } {
  const loops = options.loops ?? 3;
  const turnTile = options.turnTileOverride ?? tiles.mageMidTurn;
  const meleeTurnDelay = options.meleeTurnClickDelayTicks ?? 0;
  const pinkyDelay = options.pinkyClickDelayTicks ?? 0;
  const skipPinky = options.skipPinky ?? false;

  const session = startSoloOlmSession(
    tiles.pinky,
    {
      olmSide: 'east',
      olmStartPhase: '1',
      olmElement: 'crystal',
      olmMageHandDead: true,
      olmAttacks: true,
      olmSpecials: true,
    },
    MELEE_GEAR,
    { seed: options.seed ?? 4101, prepotOverload: true },
  );
  session.setPrayers(PrayerType.ProtectMagic, PrayerType.Piety);

  // Authentic setup to sync Olm facing RIGHT at tick 19 with next action = AUTO_1 on tick 23:
  // Ticks 1..6: wait on Pinky [37, 38].
  for (let t = 1; t <= 6; t++) {
    session.step(tiles.pinky, { attackTarget: null });
  }
  // Ticks 7..10: tick 7 Band 3 sees Pinky -> turns MIDDLE -> RIGHT (shiftedAuto = true), then runs to Mage Mid / Turn (arrives tick 10).
  for (let t = 7; t <= 10; t++) {
    session.step(tiles.mageMidTurn, { attackTarget: null });
  }
  // Ticks 11..12: click Attack Left Claw from Mage Mid / Turn [37, 45] ->
  // tick 11 (NULL shifted) turns RIGHT -> MIDDLE (skips shifted auto) and drags 45->43; tick 12 drags 43->41 + hits!
  session.step(tiles.mageMidTurn, { attackTarget: OLM_LEFT_CLAW_ACTOR_ID });
  session.step(tiles.mageMidTurn, { attackTarget: OLM_LEFT_CLAW_ACTOR_ID });
  // Ticks 13..15: stay on Thumb [37, 41] -> tick 15 (AUTO_2) fires setup auto.
  for (let t = 13; t <= 15; t++) {
    session.step(tiles.thumb, { attackTarget: null });
  }
  // Tick 16: setup hit at Thumb; Ticks 17..18: run Thumb -> Pinky; Tick 19 (SPECIAL): on Pinky -> MIDDLE -> RIGHT!
  session.step(tiles.thumb, { attackTarget: OLM_LEFT_CLAW_ACTOR_ID });
  for (let t = 17; t <= 19; t++) {
    session.step(tiles.pinky, { attackTarget: null });
  }

  const setupEndTick = session.engine.getState().currentTick;
  expect(olmState(session.engine).headDirection).toBe('RIGHT');

  for (let loop = 0; loop < loops; loop++) {
    // +1: Hit #4 on Pinky [37, 38] (or on Thumb if skipPinky left us there).
    session.step(skipPinky ? tiles.thumb : tiles.pinky, { attackTarget: OLM_LEFT_CLAW_ACTOR_ID });
    // +2..+3: Run Pinky [37, 38] -> Thumb [37, 41] (arrives end of +3).
    session.step(tiles.thumb, { attackTarget: null });
    session.step(tiles.thumb, { attackTarget: null });
    // +4 (AUTO_1): on Thumb -> takes exact 1 Olm auto.
    session.step(tiles.thumb, { attackTarget: null });
    // +5: Hit #1 on Thumb [37, 41].
    session.step(tiles.thumb, { attackTarget: OLM_LEFT_CLAW_ACTOR_ID });
    // +6..+8: stay on Thumb through NULL (+8).
    for (let t = 6; t <= 8; t++) {
      session.step(tiles.thumb, { attackTarget: null });
    }
    // +9: Hit #2 on Thumb [37, 41].
    session.step(tiles.thumb, { attackTarget: OLM_LEFT_CLAW_ACTOR_ID });
    // +10..+11: Run Thumb [37, 41] -> Mage Mid / Turn [37, 45] (4 tiles = 2 running ticks: 41->43->45, arrives end of +11).
    // Clicking 1 tick late (+11 instead of +10) lands on [37, 43] (STILL in RIGHT LOS!) at end of +11!
    const meleeTurnStart = 10 + meleeTurnDelay;
    for (let t = 10; t <= 11; t++) {
      session.step(t >= meleeTurnStart ? turnTile : tiles.thumb, { attackTarget: null });
    }
    // +12..+13: Click Attack Left Claw from Mage Mid / Turn [37, 45] ->
    // +12 (AUTO_2) Band 3 turns RIGHT -> MIDDLE while Band 4 drags 45->43; +13 drags 43->41 + Hit #3!
    session.step(turnTile, { attackTarget: OLM_LEFT_CLAW_ACTOR_ID, checkDragFrom: turnTile });
    session.step(turnTile, { attackTarget: OLM_LEFT_CLAW_ACTOR_ID });
    // +14..+15: Run Thumb [37, 41] -> Pinky [37, 38] (2 running ticks: 41->39->38, arrives end of +15);
    // +16 (SPECIAL): Band 3 sees Pinky -> turns MIDDLE -> RIGHT (skipping SPECIAL!).
    // Clicking 1 tick late (+15 instead of +14) lands on [37, 39] (still MIDDLE LOS!) at end of +15!
    const pinkyStartTick = 14 + pinkyDelay;
    for (let t = 14; t <= 16; t++) {
      const moveTarget = skipPinky || t < pinkyStartTick ? tiles.thumb : tiles.pinky;
      session.step(moveTarget, { attackTarget: null });
    }
  }

  return { ...session.finish(), setupEndTick };
}

describe('Great Olm solo running methods (headless SimulationEngine)', () => {
  it.each([
    ['Trident of the Swamp (12899)', TRIDENT_GEAR],
    ['Sanguinesti staff (22323)', SANG_GEAR],
  ])('drags from Pinky [37, 38] to [37, 40] on Accurate (range 7) when clicking Mage hand with %s', (_label, gear) => {
    const engine = setupSoloEngine([37, 38], { olmSide: 'east', olmStartPhase: '1', olmAttacks: false }, gear, 100);
    expect(engine.getState().selectedAttackStyleIndex).toBe(0);

    engine.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);
    engine.advanceTick([37, 38]);
    expect(engine.getState().playerPosition).toEqual([37, 40]);
  });

  describe('East Mage 3:0 (OLM_STANDARD_EAST marked tiles)', () => {
    const tiles = loadStandardTiles('great_olm_standard_east');

    it('executes 12-tick 0-lost-tick Mage 3:0 from Pinky -> Mage Mid / Turn -> Mage Back -> Pinky without visiting Mage Far', () => {
      // Seed 3002 lands all Hit #1 casts across 4 loops (0 splashes, 0 lost ticks, never visits Mage Far!).
      const result = runMage30(tiles, { side: 'east', loops: 4, seed: 3002 });
      const rightClaw = result.engine.getState().npcs.find((n) => n.id === OLM_RIGHT_CLAW_ACTOR_ID);

      expect(result.splashLoops).toBe(0);
      expect(result.metrics.dragObserved).toBe(true);
      // 3 hits per 12-tick loop × 4 loops = 12 hits on an exact 4-tick cadence (7, 11, 15, ..., 51) -> 0 lost ticks!
      expect(result.metrics.playerAttackTicks).toEqual([7, 11, 15, 19, 23, 27, 31, 35, 39, 43, 47, 51]);
      // Never runs past Mage Mid / Turn [37, 45] (never wastes run energy visiting Mage Far [37, 50])!
      expect(Math.max(...result.metrics.visitedPositions.map((p) => p[1]))).toBe(tiles.mageMidTurn[1]);
      expect(rightClaw?.hp ?? 600).toBeLessThan(600);
      expect(result.metrics.headAttackTicks).toHaveLength(0);
      expect(result.metrics.clawSpecialTicks).toHaveLength(0);
      expect(result.engine.getState().damageHistory.filter((h) => h.source === 'GreatOlm')).toHaveLength(0);
      expect(new Set(result.metrics.headDirectionHistory)).toEqual(new Set(['LEFT', 'MIDDLE', 'RIGHT']));
    });

    it('runs to Mage Far [37, 50] only when Hit #1 splashes to avoid Olm attacks, and fails if the splash is ignored', () => {
      // Find a deterministic seed where Loop 1 Hit #1 naturally splashes with SANG_GEAR + Overload + Augury.
      let splashSeed: number | null = null;
      for (let candidate = 1; candidate <= 500; candidate++) {
        const probe = runMage30(tiles, { side: 'east', loops: 1, seed: candidate, recoverOnSplash: true });
        if (probe.splashLoops === 1) {
          splashSeed = candidate;
          break;
        }
      }
      expect(splashSeed).not.toBeNull();
      if (splashSeed === null) return;

      // With splash recovery: Loop 1 splashes -> runs to Mage Far [37, 50] -> turns MIDDLE -> LEFT -> 0 Olm attacks!
      const recovered = runMage30(tiles, { side: 'east', loops: 3, seed: splashSeed, recoverOnSplash: true });
      expect(recovered.splashLoops).toBeGreaterThanOrEqual(1);
      expect(
        recovered.metrics.visitedPositions.some((p) => p[0] === tiles.mageFar[0] && p[1] === tiles.mageFar[1]),
      ).toBe(true);
      expect(recovered.metrics.headAttackTicks).toHaveLength(0);
      expect(recovered.metrics.clawSpecialTicks).toHaveLength(0);
      expect(recovered.engine.getState().damageHistory.filter((h) => h.source === 'GreatOlm')).toHaveLength(0);

      // Without splash recovery: running back south to Mage Back stays in MIDDLE LOS -> Olm fires auto-attacks!
      const failed = runMage30(tiles, { side: 'east', loops: 3, seed: splashSeed, recoverOnSplash: false });
      expect(failed.splashLoops).toBeGreaterThanOrEqual(1);
      expect(failed.metrics.headAttackTicks.length).toBeGreaterThan(0);
    });

    it('fails Mage 3:0 when leaving Mage Back -> Pinky 1 tick late (lands on [37, 39], takes Olm autos & specials)', () => {
      const result = runMage30(tiles, { side: 'east', loops: 3, seed: 3001, pinkyLeaveDelayTicks: 1 });

      expect(result.metrics.headAttackTicks.length).toBeGreaterThan(0);
      expect(result.metrics.clawSpecialTicks.length).toBeGreaterThan(0);
    });

    it('fails Mage 3:0 when leaving drag tile -> Mage Mid / Turn 1 tick late (lands on center row [37, 44], still in RIGHT LOS)', () => {
      const result = runMage30(tiles, { side: 'east', loops: 3, seed: 3001, mageMidLeaveDelayTicks: 1 });

      expect(result.metrics.headAttackTicks.length).toBeGreaterThan(0);
    });
  });

  describe('East Melee 4:1 (OLM_STANDARD_EAST marked tiles)', () => {
    const tiles = loadStandardTiles('great_olm_standard_east');

    it('executes 16-tick 0-lost-tick Melee 4:1 using Mage Mid / Turn [37, 45] (12 melee hits : 3 Olm autos : 0 specials)', () => {
      const result = runEastMelee41(tiles, { loops: 3, seed: 4101 });
      const loopHeadAttacks = result.metrics.headAttackTicks.filter((tick) => tick > result.setupEndTick);
      const loopSpecials = result.metrics.clawSpecialTicks.filter((tick) => tick > result.setupEndTick);
      const loopPlayerAttacks = result.metrics.playerAttackTicks.filter((tick) => tick > result.setupEndTick);
      const leftClaw = result.engine.getState().npcs.find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID);

      expect(result.metrics.dragObserved).toBe(true);
      // 4 melee hits per 16-tick loop × 3 loops on exact 4-tick cadence -> 0 lost ticks!
      expect(loopPlayerAttacks).toEqual([20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64]);
      expect(leftClaw?.hp ?? 600).toBeLessThan(600);
      expect(loopHeadAttacks).toEqual([23, 39, 55]); // Exactly 1 Olm auto per 16-tick loop (4:1!)
      expect(loopSpecials).toHaveLength(0); // All SPECIAL slots skipped on Pinky!
    });

    it('fails Melee 4:1 when stepping only to [37, 43] instead of LHS [37, 45] (Olm facing RHS still sees [37, 43]!)', () => {
      const result = runEastMelee41(tiles, { loops: 3, seed: 4101, turnTileOverride: tiles.mageBack });
      const loopHeadAttacks = result.metrics.headAttackTicks.filter((tick) => tick > result.setupEndTick);
      const loopSpecials = result.metrics.clawSpecialTicks.filter((tick) => tick > result.setupEndTick);

      expect(loopHeadAttacks.length).toBeGreaterThan(3);
      expect(loopSpecials.length).toBeGreaterThan(0);
    });

    it('fails Melee 4:1 when clicking Mage Mid / Turn [37, 45] 1 tick late (lands on [37, 43] on AUTO_2, takes extra autos & specials)', () => {
      const result = runEastMelee41(tiles, { loops: 3, seed: 4101, meleeTurnClickDelayTicks: 1 });
      const loopHeadAttacks = result.metrics.headAttackTicks.filter((tick) => tick > result.setupEndTick);
      const loopSpecials = result.metrics.clawSpecialTicks.filter((tick) => tick > result.setupEndTick);

      expect(loopHeadAttacks.length).toBeGreaterThan(3);
      expect(loopSpecials.length).toBeGreaterThan(0);
    });

    it('fails Melee 4:1 when clicking Pinky 1 tick late (lands on [37, 39], triggers specials & extra autos)', () => {
      const result = runEastMelee41(tiles, { loops: 3, seed: 4101, pinkyClickDelayTicks: 1 });
      const loopHeadAttacks = result.metrics.headAttackTicks.filter((tick) => tick > result.setupEndTick);
      const loopSpecials = result.metrics.clawSpecialTicks.filter((tick) => tick > result.setupEndTick);

      expect(loopSpecials.length).toBeGreaterThan(0);
      expect(loopHeadAttacks.length).toBeGreaterThan(3);
    });

    it('fails Melee 4:1 when staying on Thumb instead of running to Pinky (staying inside MIDDLE LOS on SPECIAL takes the shifted auto & claw special)', () => {
      const result = runEastMelee41(tiles, { loops: 3, seed: 4101, skipPinky: true });
      const loopHeadAttacks = result.metrics.headAttackTicks.filter((tick) => tick > result.setupEndTick);
      const loopSpecials = result.metrics.clawSpecialTicks.filter((tick) => tick > result.setupEndTick);

      expect(loopSpecials.length).toBeGreaterThan(0);
      expect(loopHeadAttacks.length).toBeGreaterThan(3);
    });
  });

  it('validates mirrored 12-tick 3:0 Mage Hand running on West wall (OLM_STANDARD_WEST marked tiles)', () => {
    const westTiles = loadStandardTiles('great_olm_standard_west');
    const result = runMage30(westTiles, { side: 'west', loops: 3, seed: 3002 });
    const rightClaw = result.engine.getState().npcs.find((n) => n.id === OLM_RIGHT_CLAW_ACTOR_ID);

    expect(olmState(result.engine).side).toBe('west');
    expect(result.splashLoops).toBe(0);
    expect(result.metrics.dragObserved).toBe(true);
    expect(result.metrics.playerAttackTicks).toEqual([7, 11, 15, 19, 23, 27, 31, 35, 39]);
    // On West wall, Mage Mid / Turn is y = 43 and Mage Far is y = 38; never runs south past y = 43!
    expect(Math.min(...result.metrics.visitedPositions.map((p) => p[1]))).toBe(westTiles.mageMidTurn[1]);
    expect(rightClaw?.hp ?? 600).toBeLessThan(600);
    expect(result.metrics.headAttackTicks).toHaveLength(0);
    expect(result.metrics.clawSpecialTicks).toHaveLength(0);
    expect(result.engine.getState().damageHistory.filter((h) => h.source === 'GreatOlm')).toHaveLength(0);
  });

  it('validates 12:0 East Shadow cycle reaching the walkable West alcove [27, 40]', () => {
    const engine = setupSoloEngine([31, 38], { olmSide: 'east', olmStartPhase: '1' }, SHADOW_GEAR, 202);
    // Ticks 1..6 stand at [31, 38] (s = +6); tick 7 Band 3 turns MIDDLE -> RIGHT before Band 4 starts running north to [34, 50].
    for (let i = 0; i < 6; i++) engine.advanceTick([31, 38]);
    engine.advanceTick([34, 50]);
    expect(olmState(engine).headDirection).toBe('RIGHT');

    // Ticks 8..11 finish running north across y = 44 (arriving [34, 46] at end of tick 10) -> tick 11 turns RIGHT -> MIDDLE.
    for (let i = 0; i < 4; i++) engine.advanceTick([34, 50]);
    expect(olmState(engine).headDirection).toBe('MIDDLE');

    // Run Shadow north/south cycles crossing y = 44 by the tick before each turn -> damages Mage Hand with 0 Olm hits.
    const startHp = engine.getState().npcs.find((n) => n.id === OLM_RIGHT_CLAW_ACTOR_ID)?.hp ?? 0;
    for (let loop = 0; loop < 2; loop++) {
      // Ticks +1..+3: finish reaching [34, 50] (s = -6) and cast Shadow on +3; +4 Band 3 turns MIDDLE -> LEFT before running south!
      for (let t = 1; t <= 4; t++) {
        engine.setAttackTarget(t === 3 ? OLM_RIGHT_CLAW_ACTOR_ID : null);
        engine.advanceTick(t <= 3 ? [34, 50] : [31, 38]);
      }
      // Ticks +5..+7 reach [31, 42] (s = +2, outside LEFT LOS); +8 Band 3 turns LEFT -> MIDDLE before continuing south.
      for (let t = 5; t <= 8; t++) {
        engine.setAttackTarget(null);
        engine.advanceTick([31, 38]);
      }
      // Ticks +9..+11: cast on +9 at [31, 40], reach [31, 38] (s = +6) at end of +11; +12 Band 3 turns MIDDLE -> RIGHT before running north.
      for (let t = 9; t <= 12; t++) {
        engine.setAttackTarget(t === 9 ? OLM_RIGHT_CLAW_ACTOR_ID : null);
        engine.advanceTick(t <= 11 ? [31, 38] : [34, 50]);
      }
      // Ticks +13..+15 reach [34, 46] (s = -2, outside RIGHT LOS); +16 Band 3 turns RIGHT -> MIDDLE before reaching [34, 48].
      for (let t = 13; t <= 16; t++) {
        engine.setAttackTarget(null);
        engine.advanceTick([34, 50]);
      }
    }
    const endHp = engine.getState().npcs.find((n) => n.id === OLM_RIGHT_CLAW_ACTOR_ID)?.hp ?? 0;
    expect(endHp).toBeLessThan(startHp);
    expect(engine.getState().damageHistory.filter((h) => h.source === 'GreatOlm')).toHaveLength(0);

    // Also verify the East-wall West alcove [27, 40] is reachable during a Shadow cycle.
    for (let i = 0; i < 6; i++) engine.advanceTick(OLM_WEST_ALCOVE);
    expect(engine.getState().playerPosition).toEqual(OLM_WEST_ALCOVE);
  });

  it('validates 8:1 West Shadow cycle reaching the walkable East alcove [38, 48]', () => {
    const engine = setupSoloEngine([33, 50], { olmSide: 'west', olmStartPhase: '1' }, SHADOW_GEAR, 203);
    for (let i = 0; i < 6; i++) engine.advanceTick([33, 50]);
    // Tick 7 Band 3 sees [33, 50] -> turns MIDDLE -> RIGHT before running to East alcove [38, 48].
    engine.advanceTick(OLM_EAST_ALCOVE);
    expect(olmState(engine).headDirection).toBe('RIGHT');

    // Step into the East alcove [38, 48] (s = +4, inside West RIGHT LOS -> tick 8 tanks the single 8:1 shifted auto before running south).
    for (let i = 0; i < 3; i++) engine.advanceTick(OLM_EAST_ALCOVE);
    expect(engine.getState().playerPosition).toEqual(OLM_EAST_ALCOVE);
    engine.advanceTick([31, 38]);
    expect(olmState(engine).headDirection).toBe('RIGHT');

    // Ticks 9..12 reach [31, 40] (West s = -4, outside West RIGHT LOS) by end of tick 11 -> tick 12 turns RIGHT -> MIDDLE.
    for (let i = 0; i < 4; i++) engine.advanceTick([31, 38]);
    expect(olmState(engine).headDirection).toBe('MIDDLE');

    const startHp = engine.getState().npcs.find((n) => n.id === OLM_RIGHT_CLAW_ACTOR_ID)?.hp ?? 0;
    for (let loop = 0; loop < 2; loop++) {
      // +1..+3: at [31, 38] (West s = -6), cast on +3; +4 Band 3 turns MIDDLE -> LEFT before running north!
      for (let t = 1; t <= 4; t++) {
        engine.setAttackTarget(t === 3 ? OLM_RIGHT_CLAW_ACTOR_ID : null);
        engine.advanceTick(t <= 3 ? [31, 38] : [33, 50]);
      }
      // +5..+7 reach [33, 46] (West s = +2, outside LEFT LOS); +8 Band 3 turns LEFT -> MIDDLE.
      for (let t = 5; t <= 8; t++) {
        engine.setAttackTarget(null);
        engine.advanceTick([33, 50]);
      }
      // +9..+11: cast on +9 at [33, 46..48], finish reaching [33, 50] (West s = +6); +12 Band 3 turns MIDDLE -> RIGHT before running south.
      for (let t = 9; t <= 12; t++) {
        engine.setAttackTarget(t === 9 ? OLM_RIGHT_CLAW_ACTOR_ID : null);
        engine.advanceTick(t <= 11 ? [33, 50] : [31, 38]);
      }
      // +13..+15 reach [31, 42] (West s = -2, outside RIGHT LOS); +16 Band 3 turns RIGHT -> MIDDLE.
      for (let t = 13; t <= 16; t++) {
        engine.setAttackTarget(null);
        engine.advanceTick([31, 38]);
      }
    }
    const endHp = engine.getState().npcs.find((n) => n.id === OLM_RIGHT_CLAW_ACTOR_ID)?.hp ?? 0;
    expect(endHp).toBeLessThan(startHp);
    expect(engine.getState().damageHistory.filter((h) => h.source === 'GreatOlm').length).toBeLessThanOrEqual(1);
  });

  it('validates 2:0 Head Phase ranged running against Great Olm Head (7554) with Twisted bow', () => {
    const engine = setupSoloEngine(
      [33, 50],
      { olmSide: 'east', olmStartPhase: 'head', olmSpecials: false },
      { weapon: 20997 },
      404,
    );
    engine.setSelectedAttackStyleIndex(1); // Rapid (5-tick)
    engine.setCombatSupplies({
      equippedAmmo: { id: 11212 },
      quiverAmmo: null,
      runePouch: null,
      blowpipe: null,
      selectedSpell: null,
      spellbook: 'standard',
    });

    const startHeadHp = engine.getState().npcs.find((n) => n.id === OLM_HEAD_ACTOR_ID)?.hp ?? 0;
    for (let loop = 0; loop < 2; loop++) {
      // +1..+3: reach/stand on [33, 50] (s = -6), shoot on +3; +4 Band 3 turns MIDDLE -> LEFT before running south!
      for (let t = 1; t <= 4; t++) {
        engine.setAttackTarget(t === 3 ? OLM_HEAD_ACTOR_ID : null);
        engine.advanceTick(t <= 3 ? [33, 50] : [33, 38]);
      }
      // +5..+7 reach [33, 42] (s = +2, outside LEFT LOS); +8 Band 3 turns LEFT -> MIDDLE while shooting +8 (5t after +3)!
      for (let t = 5; t <= 8; t++) {
        engine.setAttackTarget(t === 8 ? OLM_HEAD_ACTOR_ID : null);
        engine.advanceTick(t <= 7 ? [33, 38] : [33, 42]);
      }
      // +9..+11 run south to [33, 38] (s = +6); +12 Band 3 turns MIDDLE -> RIGHT before running north!
      for (let t = 9; t <= 12; t++) {
        engine.setAttackTarget(null);
        engine.advanceTick(t <= 11 ? [33, 38] : [33, 50]);
      }
      // +13..+15 reach [33, 46] (s = -2, outside RIGHT LOS); +16 Band 3 turns RIGHT -> MIDDLE before finishing north run.
      for (let t = 13; t <= 16; t++) {
        engine.setAttackTarget(null);
        engine.advanceTick([33, 50]);
      }
    }

    const endHeadHp = engine.getState().npcs.find((n) => n.id === OLM_HEAD_ACTOR_ID)?.hp ?? 0;
    expect(endHeadHp).toBeLessThan(startHeadHp);
    expect(engine.getState().damageHistory.filter((h) => h.source === 'GreatOlm')).toHaveLength(0);
  });
});
