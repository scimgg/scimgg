import { describe, expect, it } from 'vitest';
import type { EncounterPlayerAttackContext } from '../../../core/encounters/types';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID, OLM_SEQS } from '../../../npcs/olm/constants';
import { type Coordinate, PrayerType } from '../../../types/simulation';
import {
  isInOlmFov,
  lateralOffset,
  OLM_CYCLE_STEP,
  OLM_EAST_ALCOVE,
  OLM_WEST_ALCOVE,
  type OlmSide,
} from '../constants';
import type { GreatOlmEncounter } from '../GreatOlmEncounter';
import {
  createOlmTestEngine,
  createOlmTestObjTypeLoader,
  olmState,
  RisenOlmEncounter,
  restoreArenaGlobalsAfterEach,
} from './olmTestHelpers';

restoreArenaGlobalsAfterEach();

describe('Great Olm LOS geometry, 4-tick cycle, and head turning', () => {
  it('computes exact OSRS LOS boundaries for East, West, and Shadow alcoves', () => {
    // East wall: centerY = 44, s = 44 - y.
    expect(lateralOffset('east', 50)).toBe(-6); // Mage Far (LEFT only)
    expect(lateralOffset('east', 45)).toBe(-1); // Mage Mid / Turn (LEFT + MIDDLE; first tile outside RIGHT!)
    expect(lateralOffset('east', 44)).toBe(0); // Center row (LEFT + MIDDLE + RIGHT)
    expect(lateralOffset('east', 43)).toBe(1); // Mage Back (MIDDLE + RIGHT; first tile outside LEFT!)
    expect(lateralOffset('east', 39)).toBe(5); // 1 tile left of Pinky (MIDDLE + RIGHT)
    expect(lateralOffset('east', 38)).toBe(6); // Pinky (RIGHT only)

    // LEFT (LHS / Mage side): s <= 0 -> East y >= 44; first tile outside is Mage Back [37, 43] (s = +1).
    expect(isInOlmFov('LEFT', 'east', [37, 51])).toBe(true);
    expect(isInOlmFov('LEFT', 'east', [37, 50])).toBe(true);
    expect(isInOlmFov('LEFT', 'east', [37, 45])).toBe(true);
    expect(isInOlmFov('LEFT', 'east', [37, 44])).toBe(true);
    expect(isInOlmFov('LEFT', 'east', [37, 43])).toBe(false);
    expect(isInOlmFov('LEFT', 'east', [37, 41])).toBe(false);

    // MIDDLE (Center): s in [-5, +5] -> East y in [39..49]; Mage Far (y=50) and Pinky (y=38) are outside.
    expect(isInOlmFov('MIDDLE', 'east', [37, 49])).toBe(true);
    expect(isInOlmFov('MIDDLE', 'east', [37, 45])).toBe(true);
    expect(isInOlmFov('MIDDLE', 'east', [37, 43])).toBe(true);
    expect(isInOlmFov('MIDDLE', 'east', [37, 39])).toBe(true); // 1 tile left of Pinky stays MIDDLE!
    expect(isInOlmFov('MIDDLE', 'east', [37, 50])).toBe(false); // Mage Far turns MIDDLE -> LEFT
    expect(isInOlmFov('MIDDLE', 'east', [37, 38])).toBe(false); // Pinky turns MIDDLE -> RIGHT
    expect(isInOlmFov('MIDDLE', 'east', [37, 35])).toBe(false); // Right of Pinky turns MIDDLE -> RIGHT

    // RIGHT (RHS / Melee side): s >= 0 -> East y <= 44; [37, 43] is STILL in RIGHT LOS!
    // First tile outside RIGHT LOS is Mage Mid / Turn [37, 45] (s = -1, LHS of room).
    expect(isInOlmFov('RIGHT', 'east', [37, 44])).toBe(true);
    expect(isInOlmFov('RIGHT', 'east', [37, 43])).toBe(true); // Olm facing RHS still sees [37, 43]!
    expect(isInOlmFov('RIGHT', 'east', [37, 41])).toBe(true); // Thumb
    expect(isInOlmFov('RIGHT', 'east', [37, 38])).toBe(true); // Pinky
    expect(isInOlmFov('RIGHT', 'east', [37, 35])).toBe(true); // Right of Pinky stays in RIGHT LOS
    expect(isInOlmFov('RIGHT', 'east', [37, 45])).toBe(false); // Mage Mid / Turn moves to LHS, out of RIGHT LOS!
    expect(isInOlmFov('RIGHT', 'east', [37, 50])).toBe(false);

    // West alcove [27, 40]: s = +4 -> inside both MIDDLE and RIGHT when Olm is East.
    expect(isInOlmFov('RIGHT', 'east', OLM_WEST_ALCOVE)).toBe(true);
    expect(isInOlmFov('MIDDLE', 'east', OLM_WEST_ALCOVE)).toBe(true);

    // West wall mirrors north/south around y = 44: s = y - 44.
    expect(lateralOffset('west', 38)).toBe(-6); // West Mage Far (LEFT only)
    expect(lateralOffset('west', 43)).toBe(-1); // West Mage Mid / Turn (LEFT + MIDDLE; outside RIGHT)
    expect(lateralOffset('west', 45)).toBe(1); // West Mage Back (MIDDLE + RIGHT; outside LEFT)
    expect(lateralOffset('west', 49)).toBe(5); // 1 tile left of West Pinky (MIDDLE + RIGHT)
    expect(lateralOffset('west', 50)).toBe(6); // West Pinky (RIGHT only)
    expect(isInOlmFov('LEFT', 'west', [28, 38])).toBe(true);
    expect(isInOlmFov('LEFT', 'west', [28, 43])).toBe(true);
    expect(isInOlmFov('LEFT', 'west', [28, 44])).toBe(true);
    expect(isInOlmFov('LEFT', 'west', [28, 45])).toBe(false); // West Mage Back turns LEFT -> MIDDLE
    expect(isInOlmFov('MIDDLE', 'west', [28, 49])).toBe(true); // 1 tile left of West Pinky stays MIDDLE
    expect(isInOlmFov('MIDDLE', 'west', [28, 50])).toBe(false); // West Pinky turns MIDDLE -> RIGHT
    expect(isInOlmFov('RIGHT', 'west', [28, 44])).toBe(true);
    expect(isInOlmFov('RIGHT', 'west', [28, 45])).toBe(true); // Olm facing West RHS still sees [28, 45]
    expect(isInOlmFov('RIGHT', 'west', [28, 47])).toBe(true); // West Thumb
    expect(isInOlmFov('RIGHT', 'west', [28, 43])).toBe(false); // West Mage Mid / Turn is out of RIGHT LOS
    expect(isInOlmFov('RIGHT', 'west', [28, 50])).toBe(true);
    expect(isInOlmFov('RIGHT', 'west', OLM_EAST_ALCOVE)).toBe(true);
    expect(isInOlmFov('MIDDLE', 'west', OLM_EAST_ALCOVE)).toBe(true);
  });

  it('keeps Olm facing MIDDLE when standing 1 tile left of Pinky, and turns RIGHT on Pinky or right of Pinky', () => {
    // 1 tile left of East Pinky is [37, 39] (s = +5): Olm must stay facing MIDDLE.
    const leftOfPinky = createOlmTestEngine([37, 39], { olmSide: 'east', olmSpecials: false });
    for (let i = 0; i < 8; i++) leftOfPinky.advanceTick([37, 39]);
    expect(olmState(leftOfPinky).headDirection).toBe('MIDDLE');

    // Stepping onto Pinky [37, 38] turns Olm MIDDLE -> RIGHT, and stepping right of Pinky to [37, 36] keeps RIGHT.
    for (let i = 0; i < 4; i++) leftOfPinky.advanceTick([37, 38]);
    expect(leftOfPinky.getState().playerPosition).toEqual([37, 38]);
    expect(olmState(leftOfPinky).headDirection).toBe('RIGHT');

    for (let i = 0; i < 4; i++) leftOfPinky.advanceTick([37, 36]);
    expect(leftOfPinky.getState().playerPosition).toEqual([37, 36]);
    expect(olmState(leftOfPinky).headDirection).toBe('RIGHT');
  });

  it('keeps Olm facing RIGHT on [37, 43] and turns RIGHT -> MIDDLE on LHS [37, 45] without a Mage Hand hit', () => {
    const engine = createOlmTestEngine([37, 38], { olmSide: 'east', olmSpecials: false });

    // Tick 7 (AUTO_1): on Pinky [37, 38] -> Olm turns MIDDLE -> RIGHT (shiftedAuto = true).
    for (let i = 0; i < 7; i++) engine.advanceTick([37, 38]);
    expect(olmState(engine).headDirection).toBe('RIGHT');

    // Ticks 8..11: step to [37, 43] (s = +1, STILL in RIGHT LOS!). Olm must stay RIGHT and fire an auto attack!
    for (let i = 0; i < 4; i++) engine.advanceTick([37, 43]);
    expect(engine.getState().playerPosition).toEqual([37, 43]);
    expect(olmState(engine).headDirection).toBe('RIGHT');
    expect(olmState(engine).head.seqId).toBe(OLM_SEQS.headNormal.attackRight);

    // Ticks 12..15: step 2 tiles left onto Mage Mid / Turn [37, 45] (s = -1, LHS, out of RIGHT LOS!).
    // With no Mage Hand hit, Olm turns RIGHT -> MIDDLE and skips AUTO_2.
    for (let i = 0; i < 4; i++) engine.advanceTick([37, 45]);
    expect(engine.getState().playerPosition).toEqual([37, 45]);
    expect(olmState(engine).headDirection).toBe('MIDDLE');
    expect(olmState(engine).head.seqId).toBe(OLM_SEQS.headNormal.turnRightToMiddle);
  });

  it('snaps RIGHT -> LEFT (7343) on [37, 45] after a non-splash Mage Hand hit, but turns RIGHT -> MIDDLE (7342) on splash', () => {
    // Hit case: high magic accuracy gear (Ancestral + Occult + Sang + Overload) lands Hit #1 after dragging from Pinky.
    const hitEngine = createOlmTestEngine([37, 38], { olmSide: 'east', olmSpecials: false }, 3001);
    hitEngine.setEquipment({
      weapon: 22323,
      head: 21018,
      body: 21021,
      legs: 21024,
      amulet: 12002,
      cape: 21791,
      shield: 27251,
      hands: 31106,
      boots: 31097,
      ring: 28307,
    });
    hitEngine.setSelectedAttackStyleIndex(0);
    hitEngine.setInventory([{ id: 20996 }, ...Array(27).fill(null)]);
    hitEngine.applyPrepotEffects();

    for (let i = 0; i < 6; i++) hitEngine.advanceTick([37, 38]);
    expect(olmState(hitEngine).headDirection).toBe('MIDDLE');

    // Tick 7 (AUTO_1): click Attack Right Claw while standing on Pinky [37, 38] ->
    // Band 3 turns MIDDLE -> RIGHT from [37, 38], then Band 4 drags to [37, 40] + lands Hit #1!
    hitEngine.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);
    hitEngine.advanceTick([37, 38]);
    expect(olmState(hitEngine).headDirection).toBe('RIGHT');
    expect(hitEngine.getState().playerPosition).toEqual([37, 40]);

    // Ticks 8..11: run to Mage Mid / Turn [37, 45] (arrives tick 10) -> tick 11 (NULL) snaps RIGHT -> LEFT!
    hitEngine.setAttackTarget(null);
    for (let i = 0; i < 4; i++) hitEngine.advanceTick([37, 45]);
    expect(hitEngine.getState().playerPosition).toEqual([37, 45]);
    expect(olmState(hitEngine).headDirection).toBe('LEFT');
    expect(olmState(hitEngine).head.seqId).toBe(OLM_SEQS.headNormal.turnRightToLeft);

    // Splash case: heavy negative magic accuracy gear causes Hit #1 to splash on [37, 40].
    const splashEngine = createOlmTestEngine([37, 38], { olmSide: 'east', olmSpecials: false }, 3001);
    splashEngine.setEquipment({
      weapon: 22323,
      body: 30779,
      legs: 30781,
      shield: 12954,
      boots: 31097,
    });
    splashEngine.setSelectedAttackStyleIndex(0);

    for (let i = 0; i < 6; i++) splashEngine.advanceTick([37, 38]);
    splashEngine.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);
    splashEngine.advanceTick([37, 38]);
    expect(olmState(splashEngine).headDirection).toBe('RIGHT');
    expect(splashEngine.getState().playerPosition).toEqual([37, 40]);

    // Ticks 8..11: run to Mage Mid / Turn [37, 45] -> because Hit #1 splashed, tick 11 turns RIGHT -> MIDDLE!
    splashEngine.setAttackTarget(null);
    for (let i = 0; i < 4; i++) splashEngine.advanceTick([37, 45]);
    expect(splashEngine.getState().playerPosition).toEqual([37, 45]);
    expect(olmState(splashEngine).headDirection).toBe('MIDDLE');
    expect(olmState(splashEngine).head.seqId).toBe(OLM_SEQS.headNormal.turnRightToMiddle);
    // Confirm the spell actually splashed (Right Claw stayed at full 600 HP after projectile impact).
    for (let i = 0; i < 4; i++) splashEngine.advanceTick([37, 45]);
    expect(splashEngine.getState().npcs.find((n) => n.id === OLM_RIGHT_CLAW_ACTOR_ID)?.hp).toBe(600);
  });

  it('cycles AUTO_1 -> NULL -> AUTO_2 -> SPECIAL every 4 ticks starting at tick 7 in P1 when the player stays in FOV', () => {
    const engine = createOlmTestEngine([35, 44]); // Center tile, always in MIDDLE FOV

    const steps: number[] = [];
    const attackTicks: number[] = [];
    for (let tick = 1; tick <= 19; tick++) {
      engine.advanceTick([35, 44]);
      const snap = olmState(engine);
      if (tick >= 7 && (tick - 7) % 4 === 0) {
        steps.push(snap.cycleStep);
        if (snap.head.seqStartTick === tick && snap.head.seqId === OLM_SEQS.headNormal.attackMiddle) {
          attackTicks.push(tick);
        }
      }
    }
    // After AUTO_1 (0) -> NULL (1), after NULL -> AUTO_2 (2), after AUTO_2 -> SPECIAL (3), after SPECIAL -> AUTO_1 (0).
    expect(steps).toEqual([OLM_CYCLE_STEP.NULL, OLM_CYCLE_STEP.AUTO_2, OLM_CYCLE_STEP.SPECIAL, OLM_CYCLE_STEP.AUTO_1]);
    expect(attackTicks).toEqual([7, 15]);
  });

  it('turns sequentially one step at a time (LEFT <-> MIDDLE <-> RIGHT) without skipping MIDDLE', () => {
    // Stay far north (Mage side, y = 50 -> s = -6) ticks 1..6, then start running south on tick 7.
    // Tick 7 Band 3 sees [35, 50] -> turns MIDDLE -> LEFT before stepping 50 -> 48.
    const engine = createOlmTestEngine([35, 50]);
    for (let i = 0; i < 6; i++) engine.advanceTick([35, 50]);
    engine.advanceTick([35, 38]);
    expect(engine.getState().playerPosition).toEqual([35, 48]);
    expect(olmState(engine).headDirection).toBe('LEFT');

    // Ticks 8..10 reach [35, 42] (s = +2, outside LEFT LOS s <= 0); tick 11 Band 3 turns LEFT -> MIDDLE before 42 -> 40.
    for (let i = 0; i < 4; i++) engine.advanceTick([35, 38]);
    expect(engine.getState().playerPosition).toEqual([35, 40]);
    expect(olmState(engine).headDirection).toBe('MIDDLE');

    // Ticks 12..14 reach [35, 38] (s = +6, outside MIDDLE LOS [-5..+5]), so tick 15 turns MIDDLE -> RIGHT.
    for (let i = 0; i < 4; i++) engine.advanceTick([35, 38]);
    expect(engine.getState().playerPosition).toEqual([35, 38]);
    expect(olmState(engine).headDirection).toBe('RIGHT');
  });

  it('triggers Double Auto (shiftedAuto) when turning on AUTO_1 and stepping into FOV before NULL', () => {
    // Start outside MIDDLE FOV at y = 50 (s = -6).
    const engine = createOlmTestEngine([35, 50]);

    // Tick 7 (AUTO_1): player is outside MIDDLE FOV -> turns MIDDLE -> LEFT, sets shiftedAuto = true, no attack.
    for (let i = 0; i < 7; i++) engine.advanceTick([35, 50]);
    expect(olmState(engine).headDirection).toBe('LEFT');
    expect(olmState(engine).shiftedAuto).toBe(true);
    expect(engine.getState().damageHistory).toHaveLength(0);

    // Stay in LEFT FOV at [35, 50] through Tick 11 (NULL with shiftedAuto = true) -> fires catchup auto attack!
    for (let i = 0; i < 4; i++) engine.advanceTick([35, 50]);
    expect(olmState(engine).shiftedAuto).toBe(false);
    expect(olmState(engine).head.seqStartTick).toBe(11);
    expect(olmState(engine).head.seqId).toBe(OLM_SEQS.headNormal.attackLeft);
    // Advance projectile travel ticks so either a standard auto or Prayer Sphere lands (a sphere's
    // damage comes a tick after its 6-tick flight).
    for (let i = 0; i < 7; i++) engine.advanceTick([35, 50]);
    expect(engine.getState().damageHistory.some((h) => h.source === 'GreatOlm' || h.source === 'OlmPrayerSphere')).toBe(
      true,
    );
  });

  it('handles in-LOS MIDDLE claw-damage turns, AUTO stays, s=0 snaps, shifted AUTO_2 -> SPECIAL, unshifted SPECIAL turns, and Head return', () => {
    const MAGE_GEAR = {
      weapon: 22323,
      head: 21018,
      body: 21021,
      legs: 21024,
      amulet: 12002,
      cape: 21791,
      shield: 27251,
      hands: 31106,
      boots: 31097,
      ring: 28307,
    };

    // 1) Inside MIDDLE [-5..+5]: AUTO ticks stay MIDDLE; NULL turns toward Mage Hand when s <= 0 (East & West).
    const mageInLosCases: ReadonlyArray<readonly [OlmSide, Coordinate]> = [
      ['east', [37, 45]], // s = -1
      ['east', [35, 44]], // s = 0 center line
      ['west', [28, 43]], // s = -1
      ['west', [30, 44]], // s = 0 center line
    ];
    for (const [side, pos] of mageInLosCases) {
      const mage = createOlmTestEngine(pos, { olmSide: side, olmSpecials: false }, 3001);
      mage.setEquipment(MAGE_GEAR);
      mage.setInventory([{ id: 20996 }, ...Array(27).fill(null)]);
      mage.applyPrepotEffects();
      mage.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);

      // Tick 1..7 (AUTO_1 on tick 7): stays MIDDLE on AUTO_1 even though Right Claw was hit.
      for (let t = 1; t <= 7; t++) mage.advanceTick(pos);
      expect(olmState(mage).headDirection).toBe('MIDDLE');

      // Tick 8..11 (NULL on tick 11): Mage Hand hit with s <= 0 turns MIDDLE -> LEFT.
      for (let t = 8; t <= 11; t++) mage.advanceTick(pos);
      expect(olmState(mage).headDirection).toBe('LEFT');
    }

    // 2) Mage Hand hit from strictly the Melee half (s > 0) keeps MIDDLE on NULL.
    const mageCrossHalfCases: ReadonlyArray<readonly [OlmSide, Coordinate]> = [
      ['east', [35, 42]], // s = +2
      ['west', [30, 46]], // s = +2
    ];
    for (const [side, pos] of mageCrossHalfCases) {
      const crossHalf = createOlmTestEngine(pos, { olmSide: side, olmSpecials: false }, 3001);
      crossHalf.setEquipment(MAGE_GEAR);
      crossHalf.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);
      for (let t = 1; t <= 11; t++) {
        crossHalf.advanceTick(pos);
        expect(olmState(crossHalf).headDirection).toBe('MIDDLE');
      }
    }

    // 3) Melee Hand hit from s >= 0 inside MIDDLE turns MIDDLE -> RIGHT on NULL (East & West).
    const meleeInLosCases: ReadonlyArray<readonly [OlmSide, Coordinate]> = [
      ['east', [37, 41]], // s = +3
      ['west', [28, 47]], // s = +3
    ];
    for (const [side, pos] of meleeInLosCases) {
      const melee = createOlmTestEngine(pos, { olmSide: side, olmSpecials: false, olmMageHandDead: true }, 99);
      melee.setEquipment({ weapon: 22978, amulet: 29804, body: 30779, legs: 30781 });
      melee.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
      for (let t = 1; t <= 7; t++) melee.advanceTick(pos);
      expect(olmState(melee).headDirection).toBe('MIDDLE');
      for (let t = 8; t <= 11; t++) melee.advanceTick(pos);
      expect(olmState(melee).headDirection).toBe('RIGHT');
    }

    // 4) From RIGHT at center row s = 0 (y = 44): Mage Hand hit snaps RIGHT -> LEFT on non-auto ticks (West & East).
    const centerSnapCases: ReadonlyArray<readonly [OlmSide, Coordinate, Coordinate]> = [
      ['west', [28, 50], [30, 44]],
      ['east', [37, 38], [35, 44]],
    ];
    for (const [side, pinky, center] of centerSnapCases) {
      const centerSnap = createOlmTestEngine(pinky, { olmSide: side, olmSpecials: false }, 3001);
      centerSnap.setEquipment(MAGE_GEAR);
      centerSnap.setInventory([{ id: 20996 }, ...Array(27).fill(null)]);
      centerSnap.applyPrepotEffects();

      // Tick 7 (AUTO_1): Pinky -> RIGHT.
      for (let t = 1; t <= 7; t++) centerSnap.advanceTick(pinky);
      expect(olmState(centerSnap).headDirection).toBe('RIGHT');

      // Tick 8..15: walk onto center [x, 44] (s = 0) without attacking; tick 11 (NULL shiftedAuto) & 15 (AUTO_2) stay RIGHT.
      centerSnap.setAttackTarget(null);
      for (let t = 8; t <= 15; t++) centerSnap.advanceTick(center);
      expect(centerSnap.getState().playerPosition).toEqual(center);
      expect(olmState(centerSnap).headDirection).toBe('RIGHT');

      // Tick 16..19: damage Mage Hand from center s = 0 -> tick 19 (SPECIAL, non-auto) snaps RIGHT -> LEFT!
      centerSnap.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);
      for (let t = 16; t <= 19; t++) centerSnap.advanceTick(center);
      expect(centerSnap.getState().playerPosition).toEqual(center);
      expect(olmState(centerSnap).headDirection).toBe('LEFT');
    }

    // 5) AUTO_2 turn sets shiftedAuto and co-fires Head auto + Left Claw special on SPECIAL when visible.
    const auto2Shift = createOlmTestEngine([37, 45], { olmSide: 'east', olmSpecials: true }, 505);
    // Ticks 1..10: stay MIDDLE at [37, 45]. Tick 11 (NULL) still sees [37, 45], then runs [37, 45] -> [37, 38] arriving tick 14.
    for (let t = 1; t <= 10; t++) auto2Shift.advanceTick([37, 45]);
    for (let t = 11; t <= 15; t++) auto2Shift.advanceTick([37, 38]);
    expect(olmState(auto2Shift).headDirection).toBe('RIGHT');
    expect(olmState(auto2Shift).shiftedAuto).toBe(true);
    // Stay in RIGHT FOV on Tick 19 (SPECIAL): co-fires both Head auto AND Left Claw Crystal Burst!
    for (let t = 16; t <= 19; t++) auto2Shift.advanceTick([37, 41]);
    expect(olmState(auto2Shift).shiftedAuto).toBe(false);
    expect(olmState(auto2Shift).head.seqStartTick).toBe(19);
    expect(olmState(auto2Shift).head.seqId).toBe(OLM_SEQS.headNormal.attackRight);
    expect(olmState(auto2Shift).leftClaw.seqStartTick).toBe(19);
    expect(olmState(auto2Shift).leftClaw.seqId).toBe(OLM_SEQS.leftClaw.crystalBurstSpec);

    // 6) Unshifted SPECIAL turn from MIDDLE -> RIGHT still fires Left Claw special on that same tick.
    const specTurn = createOlmTestEngine([37, 41], { olmSide: 'east', olmSpecials: true, olmMageHandDead: true }, 609);
    specTurn.setEquipment({
      weapon: 22978,
      shield: 12954,
      amulet: 29804,
      body: 30779,
      legs: 30781,
      hands: 22981,
      ring: 28307,
    });
    specTurn.queueBoostPrayer(PrayerType.Piety);
    specTurn.setInventory([{ id: 20996 }, ...Array(27).fill(null)]);
    specTurn.applyPrepotEffects();
    for (let t = 1; t <= 15; t++) specTurn.advanceTick([37, 41]);
    expect(olmState(specTurn).headDirection).toBe('MIDDLE');
    // Hit Left Claw during ticks 16..18 so tick 19 (SPECIAL, visible in MIDDLE) both turns RIGHT and fires solo burst (7366).
    specTurn.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
    for (let t = 16; t <= 19; t++) specTurn.advanceTick([37, 41]);
    expect(olmState(specTurn).headDirection).toBe('RIGHT');
    expect(olmState(specTurn).head.seqId).toBe(OLM_SEQS.headNormal.turnMiddleToRight);
    expect(olmState(specTurn).leftClaw.seqStartTick).toBe(19);
    expect(olmState(specTurn).leftClaw.seqId).toBe(OLM_SEQS.leftClaw.crystalBurstSoloSpec);

    // 7) Head phase (starts at headActionTimer = 4): non-auto slot returns LEFT/RIGHT -> MIDDLE when |s| <= 2.
    const headReturn = createOlmTestEngine(
      [33, 50],
      { olmSide: 'east', olmStartPhase: 'head', olmSpecials: false },
      707,
    );
    for (let t = 1; t <= 4; t++) headReturn.advanceTick([33, 50]); // AUTO_1 turns MIDDLE -> LEFT, sets shiftedAuto = true
    expect(olmState(headReturn).headDirection).toBe('LEFT');
    for (let t = 5; t <= 12; t++) headReturn.advanceTick([33, 46]); // t=8 shifted NULL auto & t=12 AUTO_2 stay LEFT
    expect(olmState(headReturn).headDirection).toBe('LEFT');
    for (let t = 13; t <= 16; t++) headReturn.advanceTick([33, 46]); // t=16 unshifted SPECIAL at s=-2 returns LEFT -> MIDDLE
    expect(olmState(headReturn).headDirection).toBe('MIDDLE');
  });

  it('returns RIGHT -> MIDDLE on a free NULL slot in a claw phase when |s| <= 2 and the Melee Hand was not hit', () => {
    const near = createOlmTestEngine([37, 38], { olmSide: 'east', olmStartPhase: '1' }, 707);
    const far = createOlmTestEngine([37, 38], { olmSide: 'east', olmStartPhase: '1' }, 707);
    // Tick 7 (AUTO_1): Pinky [37, 38] turns MIDDLE -> RIGHT and shifts the auto.
    for (let t = 1; t <= 7; t++) {
      near.advanceTick([37, 38]);
      far.advanceTick([37, 38]);
    }
    expect(olmState(near).headDirection).toBe('RIGHT');

    // Ticks 8..15: tick 11 (shifted NULL_1) and tick 15 (AUTO_2) attack, so the head stays RIGHT.
    for (let t = 8; t <= 15; t++) {
      near.advanceTick([37, 43]); // s = +1
      far.advanceTick([37, 41]); // s = +3
    }
    expect(olmState(near).headDirection).toBe('RIGHT');
    expect(olmState(far).headDirection).toBe('RIGHT');

    // Tick 19 (NULL_2, free): |s| <= 2 returns to MIDDLE in phase 1 too; s = +3 stays RIGHT.
    for (let t = 16; t <= 19; t++) {
      near.advanceTick([37, 43]);
      far.advanceTick([37, 41]);
    }
    expect(olmState(near).headDirection).toBe('MIDDLE');
    expect(olmState(near).head.seqId).toBe(OLM_SEQS.headNormal.turnRightToMiddle);
    expect(olmState(near).head.seqStartTick).toBe(19);
    expect(olmState(far).headDirection).toBe('RIGHT');
  });

  it('snaps directly LEFT -> RIGHT (7344) when the player runs exclusively into the opposite outer zone', () => {
    // Turn Olm MIDDLE -> LEFT on tick 7 at Mage Far [37, 50].
    const engine = createOlmTestEngine([37, 50], { olmSpecials: false });
    for (let i = 0; i < 7; i++) engine.advanceTick([37, 50]);
    expect(olmState(engine).headDirection).toBe('LEFT');

    // Move to [37, 46] on ticks 8..10 (arrives tick 9), then start running to Pinky [37, 38] on tick 11.
    // Tick 11 Band 3 sees [37, 46] (still inside LEFT LOS s = -2), and Band 4 steps south, reaching [37, 38] at end of tick 14.
    for (let i = 0; i < 3; i++) engine.advanceTick([37, 46]);
    expect(engine.getState().playerPosition).toEqual([37, 46]);
    engine.advanceTick([37, 38]);
    expect(olmState(engine).headDirection).toBe('LEFT');

    // Tick 15 Band 3 sees Pinky [37, 38] (s = +6, exclusively in RIGHT LOS, outside MIDDLE) -> snaps LEFT -> RIGHT (7344)!
    for (let i = 0; i < 4; i++) engine.advanceTick([37, 38]);
    expect(engine.getState().playerPosition).toEqual([37, 38]);
    expect(olmState(engine).headDirection).toBe('RIGHT');
    expect(olmState(engine).head.seqId).toBe(OLM_SEQS.headNormal.turnLeftToRight);
  });

  it('pulls Olm from MIDDLE on accurate rolledDamage: 0 on-style hits (Project Rebalance) but ignores splashes and off-style 0s', () => {
    const noopAttackCtx = {
      world: {},
      tickEvents: { emit: () => {} },
      spawnNpc: () => {},
      despawnNpc: () => {},
    } as unknown as EncounterPlayerAttackContext;

    const stepUntilNullWithAttack = (
      startPos: Coordinate,
      attack: Parameters<GreatOlmEncounter['onPlayerAttackStarted']>[0],
    ) => {
      const encounter = new RisenOlmEncounter(101);
      const engine = new SimulationEngine({
        encounter,
        startPos,
        objTypeLoader: createOlmTestObjTypeLoader(),
        mechanics: {
          infiniteHealth: true,
          infiniteStamina: true,
          olmAttacks: true,
          olmSpecials: false,
          olmSide: 'east',
          olmStartPhase: '1',
        },
        combatSeed: 101,
      });
      // Advance through AUTO_1 (tick 7) and 3 idle ticks (8..10) so tick 11 is the free NULL slot.
      for (let i = 0; i < 10; i++) engine.advanceTick(startPos);
      expect(olmState(engine).headDirection).toBe('MIDDLE');
      encounter.onPlayerAttackStarted(attack, noopAttackCtx);
      engine.advanceTick(startPos);
      return olmState(engine).headDirection;
    };

    // On-style accurate roll of 0 -> Project Rebalance boosts to 1 -> pulls MIDDLE -> LEFT / RIGHT.
    expect(
      stepUntilNullWithAttack([37, 45], {
        tick: 10,
        sourceId: 'player',
        targetId: OLM_RIGHT_CLAW_ACTOR_ID,
        attackType: 'magic',
        attackKind: 'magic_fire',
        accurate: true,
        rolledDamage: 0,
      }),
    ).toBe('LEFT');

    expect(
      stepUntilNullWithAttack([37, 41], {
        tick: 10,
        sourceId: 'player',
        targetId: OLM_LEFT_CLAW_ACTOR_ID,
        attackType: 'melee',
        attackKind: 'melee_stab',
        accurate: true,
        rolledDamage: 0,
      }),
    ).toBe('RIGHT');

    // A missed opal or pearl bolt still deals its bonus: 4, an off-style floor(4 / 3) = 1 here.
    const missedBolt = {
      tick: 10,
      sourceId: 'player',
      targetId: OLM_RIGHT_CLAW_ACTOR_ID,
      attackType: 'range',
      attackKind: 'range_arrow',
      accurate: false,
      rolledDamage: 4,
    } as const;
    expect(stepUntilNullWithAttack([37, 45], { ...missedBolt, dealsDamageOnMiss: true })).toBe('LEFT');
    expect(stepUntilNullWithAttack([37, 45], missedBolt)).toBe('MIDDLE');

    // Splash (accurate: false) or off-style rolledDamage: 0 (floor(1 / 3) = 0) does NOT pull Olm from MIDDLE.
    expect(
      stepUntilNullWithAttack([37, 45], {
        tick: 10,
        sourceId: 'player',
        targetId: OLM_RIGHT_CLAW_ACTOR_ID,
        attackType: 'magic',
        attackKind: 'magic_fire',
        accurate: false,
        rolledDamage: 0,
      }),
    ).toBe('MIDDLE');

    expect(
      stepUntilNullWithAttack([37, 41], {
        tick: 10,
        sourceId: 'player',
        targetId: OLM_LEFT_CLAW_ACTOR_ID,
        attackType: 'range',
        attackKind: 'range_arrow',
        accurate: true,
        rolledDamage: 0,
      }),
    ).toBe('MIDDLE');
  });

  it('evaluates head turning before Band 4 player movement/drag and attacks (OSRS NPC-before-Player tick order)', () => {
    const MAGE_GEAR = {
      weapon: 22323,
      head: 21018,
      body: 21021,
      legs: 21024,
      amulet: 12002,
      cape: 21791,
      shield: 27251,
      hands: 31106,
      boots: 31097,
      ring: 28307,
    };

    // 1) East Pinky [37, 38] ticks 1..6 -> queue Mage Hand attack for tick 7:
    //    Band 3 turns MIDDLE -> RIGHT (7341) from [37, 38], while Band 4 drags to [37, 40] + attacks on tick 7!
    const eastAttack = createOlmTestEngine([37, 38], { olmSide: 'east', olmSpecials: false }, 3001);
    eastAttack.setEquipment(MAGE_GEAR);
    eastAttack.setSelectedAttackStyleIndex(0);
    for (let t = 1; t <= 6; t++) eastAttack.advanceTick([37, 38]);
    expect(olmState(eastAttack).headDirection).toBe('MIDDLE');

    eastAttack.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);
    eastAttack.advanceTick([37, 38]);
    expect(olmState(eastAttack).headDirection).toBe('RIGHT');
    expect(olmState(eastAttack).head.seqId).toBe(OLM_SEQS.headNormal.turnMiddleToRight);
    expect(eastAttack.getState().playerPosition).toEqual([37, 40]);
    expect(eastAttack.getLastTickEvents().some((e) => e.type === 'attack_started' && e.sourceId === 'player')).toBe(
      true,
    );

    // 2) West Pinky [28, 50] ticks 1..6 -> queue Mage Hand attack for tick 7:
    //    Band 3 turns MIDDLE -> RIGHT (7341) from [28, 50], while Band 4 drags to [28, 48] + attacks on tick 7!
    const westAttack = createOlmTestEngine([28, 50], { olmSide: 'west', olmSpecials: false }, 3001);
    westAttack.setEquipment(MAGE_GEAR);
    westAttack.setSelectedAttackStyleIndex(0);
    for (let t = 1; t <= 6; t++) westAttack.advanceTick([28, 50]);
    expect(olmState(westAttack).headDirection).toBe('MIDDLE');

    westAttack.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);
    westAttack.advanceTick([28, 50]);
    expect(olmState(westAttack).headDirection).toBe('RIGHT');
    expect(olmState(westAttack).head.seqId).toBe(OLM_SEQS.headNormal.turnMiddleToRight);
    expect(westAttack.getState().playerPosition).toEqual([28, 48]);
    expect(westAttack.getLastTickEvents().some((e) => e.type === 'attack_started' && e.sourceId === 'player')).toBe(
      true,
    );

    // 3) East Pinky [37, 38] ticks 1..6 -> queue plain move to [37, 45] on tick 7:
    //    Band 3 still evaluates Pinky [37, 38] and turns MIDDLE -> RIGHT before Band 4 steps to [37, 40]!
    const queuedMove = createOlmTestEngine([37, 38], { olmSide: 'east', olmSpecials: false }, 3001);
    for (let t = 1; t <= 6; t++) queuedMove.advanceTick([37, 38]);
    queuedMove.advanceTick([37, 45]);
    expect(olmState(queuedMove).headDirection).toBe('RIGHT');
    expect(olmState(queuedMove).head.seqId).toBe(OLM_SEQS.headNormal.turnMiddleToRight);
    expect(queuedMove.getState().playerPosition).toEqual([37, 40]);

    // 4) A Mage Hand hit started in Band 4 of tick 11 (NULL slot at [37, 45]) does NOT turn Olm on tick 11
    //    because Band 3 already ran; it takes effect on the next non-auto slot (tick 19, SPECIAL).
    const sameTickHit = createOlmTestEngine([37, 45], { olmSide: 'east', olmSpecials: false }, 3001);
    sameTickHit.setEquipment(MAGE_GEAR);
    sameTickHit.setInventory([{ id: 20996 }, ...Array(27).fill(null)]);
    sameTickHit.applyPrepotEffects();
    for (let t = 1; t <= 10; t++) sameTickHit.advanceTick([37, 45]);
    expect(olmState(sameTickHit).headDirection).toBe('MIDDLE');

    sameTickHit.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);
    sameTickHit.advanceTick([37, 45]); // Tick 11 (NULL Band 3 saw no hit yet, then Band 4 swings)
    expect(sameTickHit.getLastTickEvents().some((e) => e.type === 'attack_started' && e.sourceId === 'player')).toBe(
      true,
    );
    expect(olmState(sameTickHit).headDirection).toBe('MIDDLE');

    sameTickHit.setAttackTarget(null);
    for (let t = 12; t <= 15; t++) sameTickHit.advanceTick([37, 45]); // Tick 15 (AUTO_2) preserves leftSideHit
    expect(olmState(sameTickHit).headDirection).toBe('MIDDLE');
    for (let t = 16; t <= 19; t++) sameTickHit.advanceTick([37, 45]); // Tick 19 (SPECIAL) consumes leftSideHit -> LEFT
    expect(olmState(sameTickHit).headDirection).toBe('LEFT');
  });
});
