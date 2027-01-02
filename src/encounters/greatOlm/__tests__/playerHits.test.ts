import { describe, expect, it } from 'vitest';
import type { NpcActor } from '../../../core/actors/NpcActor';
import type { DamageType } from '../../../core/actors/types';
import { layBurnStack } from '../../../core/combat/burnStacks';
import type { EncounterEngineContext, EncounterPlayerAttackContext } from '../../../core/encounters/types';
import { type GameEvent, isCoreEvent } from '../../../core/events/types';
import { mulberry32 } from '../../../core/rng';
import { SimulationEngine } from '../../../core/SimulationEngine';
import type { ThrallSystem } from '../../../core/thralls/ThrallSystem';
import { createThrallActor } from '../../../core/thralls/thrall';
import { THRALL_VARIANTS } from '../../../core/thralls/thrallData';
import {
  OLM_HEAD_ACTOR_ID,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
  OLM_SEQS,
} from '../../../npcs/olm/constants';
import type { ObjType } from '../../../rs/config/objtype/ObjType';
import type { ObjTypeLoader } from '../../../rs/config/objtype/ObjTypeLoader';
import { PARAM_ATTACK_RANGE, PARAM_ATTACK_SPEED } from '../../../types/equipmentStats';
import type { Coordinate, MechanicsConfig } from '../../../types/simulation';
import {
  OLM_GHOST_THRALL_AUTO_HEAL,
  OLM_GHOST_THRALL_SPLATS,
  OLM_SCYTHE_SPLIT_SWINGS,
  OLM_THRALL_AUTO_HEAL_EDGES,
} from './fixtures/olmPlayerHitsCapture';
import {
  createOlmTestObjTypeLoader,
  olmState,
  RisenOlmEncounter,
  restoreArenaGlobalsAfterEach,
} from './olmTestHelpers';

restoreArenaGlobalsAfterEach();

const SCYTHE_OF_VITUR = 22325;
/** Beside the Melee Hand on the East wall, inside the head's MIDDLE and RIGHT sight. */
const MELEE_HAND_TILE: Coordinate = [37, 41];
const greaterThrall = (thrallKind: 'ghost' | 'zombie') =>
  THRALL_VARIANTS.find(({ kind, tier }) => kind === thrallKind && tier === 'greater')!;

/** The Olm test items plus a Scythe of vitur; its rolls are scripted, so only its speed and reach matter. */
function scytheObjTypeLoader(): ObjTypeLoader {
  const base = createOlmTestObjTypeLoader();
  return {
    ...base,
    load(id: number): ObjType {
      if (id !== SCYTHE_OF_VITUR) return base.load(id);
      return {
        id,
        name: `item-${id}`,
        params: new Map<number, number>([
          [PARAM_ATTACK_SPEED, 5],
          [PARAM_ATTACK_RANGE, 1],
        ]),
        weight: 0,
        isEquippable: () => true,
        wearPos1: 3,
      } as unknown as ObjType;
    },
  };
}

function hitsplatsOn(events: readonly GameEvent[], targetId: string) {
  return events.flatMap((event) =>
    isCoreEvent(event, 'hitsplat_spawned') && event.targetId === targetId
      ? [{ amount: event.amount, type: event.hitsplatType }]
      : [],
  );
}

/**
 * One Scythe swing on the Melee Hand on tick 11, a free (NULL) slot the head has already used, with the
 * combat stream scripted for the swing: accuracy, then damage for a hit that landed. The swing's turn
 * request carries over the AUTO on tick 15 to the SPECIAL on tick 19 (`cycleAndTurning.test.ts`).
 */
function swingScytheAtMeleeHand(swingRolls: readonly number[]) {
  // Empty until the swing, so nothing before it draws from the script.
  const script: number[] = [];
  const seeded = mulberry32(101);
  const engine = new SimulationEngine({
    encounter: new RisenOlmEncounter(101),
    startPos: MELEE_HAND_TILE,
    objTypeLoader: scytheObjTypeLoader(),
    mechanics: {
      infiniteHealth: true,
      infiniteStamina: true,
      olmAttacks: true,
      olmSpecials: false,
      olmSide: 'east',
      olmStartPhase: '1',
    },
    combatSeed: 101,
    combatRandom: () => script.shift() ?? seeded(),
  });
  engine.setEquipment({ weapon: SCYTHE_OF_VITUR });
  for (let t = 1; t <= 10; t++) engine.advanceTick(MELEE_HAND_TILE);
  expect(olmState(engine).headDirection).toBe('MIDDLE');

  script.push(...swingRolls);
  engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
  engine.advanceTick(MELEE_HAND_TILE);
  const swung = engine
    .getLastTickEvents()
    .some((event) => event.type === 'attack_started' && event.sourceId === 'player');
  expect(swung).toBe(true);
  expect(script).toEqual([]);
  engine.setAttackTarget(null);

  engine.advanceTick(MELEE_HAND_TILE);
  const splats = hitsplatsOn(engine.getLastTickEvents(), OLM_LEFT_CLAW_ACTOR_ID).map(({ amount }) => amount);
  for (let t = 13; t <= 19; t++) engine.advanceTick(MELEE_HAND_TILE);
  return { splats, direction: olmState(engine).headDirection, headSeq: olmState(engine).head.seqId };
}

const MISS = 0.999_999;
const HIT = 0;

describe('Great Olm head turning on a multi-hit attack', () => {
  it('records Scythe swings whose first hitsplat is 0 turning the head', () => {
    for (const swing of OLM_SCYTHE_SPLIT_SWINGS) {
      expect(swing.splats[0]).toBe(0);
      expect(swing.splats.some((splat) => splat > 0)).toBe(true);
      expect(swing.turnTick).toBeGreaterThan(swing.swingTick);
    }
  });

  it('turns toward the Melee Hand for a Scythe swing of [miss, hit, miss]', () => {
    const swing = swingScytheAtMeleeHand([MISS, HIT, 0.5, MISS]);
    expect(swing.splats).toHaveLength(3);
    expect(swing.splats[0]).toBe(0);
    expect(swing.splats[1]).toBeGreaterThan(0);
    expect(swing.splats[2]).toBe(0);
    expect(swing.direction).toBe('RIGHT');
    expect(swing.headSeq).toBe(OLM_SEQS.headNormal.turnMiddleToRight);
  });

  it('stays in the middle for a Scythe swing that misses with every hit', () => {
    const swing = swingScytheAtMeleeHand([MISS, MISS, MISS]);
    expect(swing.splats).toEqual([0, 0, 0]);
    expect(swing.direction).toBe('MIDDLE');
  });

  it('judges each later hit by its own style and roll on the claw it lands on', () => {
    const noopAttackCtx = {} as EncounterPlayerAttackContext;
    const turnsFor = (
      targetId: string,
      attackType: DamageType,
      additionalHits: { attackType: DamageType; accurate: boolean; rolledDamage: number }[],
    ) => {
      const encounter = new RisenOlmEncounter(101);
      const engine = new SimulationEngine({
        encounter,
        startPos: MELEE_HAND_TILE,
        objTypeLoader: createOlmTestObjTypeLoader(),
        mechanics: { infiniteHealth: true, olmAttacks: true, olmSpecials: false, olmSide: 'east', olmStartPhase: '1' },
        combatSeed: 101,
      });
      for (let t = 1; t <= 10; t++) engine.advanceTick(MELEE_HAND_TILE);
      encounter.onPlayerAttackStarted(
        {
          tick: 10,
          sourceId: 'player',
          targetId,
          attackType,
          attackKind: attackType === 'range' ? 'range_arrow' : 'melee_slash',
          accurate: false,
          rolledDamage: 0,
          additionalHits,
        },
        noopAttackCtx,
      );
      engine.advanceTick(MELEE_HAND_TILE);
      return olmState(engine).headDirection;
    };
    // An off-style hit counts only if a third of it is at least 1.
    expect(turnsFor(OLM_LEFT_CLAW_ACTOR_ID, 'range', [{ attackType: 'range', accurate: true, rolledDamage: 2 }])).toBe(
      'MIDDLE',
    );
    expect(turnsFor(OLM_LEFT_CLAW_ACTOR_ID, 'range', [{ attackType: 'range', accurate: true, rolledDamage: 3 }])).toBe(
      'RIGHT',
    );
    // An accurate on-style 0 is a 1 (Project Rebalance), as for the first hit.
    expect(turnsFor(OLM_LEFT_CLAW_ACTOR_ID, 'melee', [{ attackType: 'melee', accurate: true, rolledDamage: 0 }])).toBe(
      'RIGHT',
    );
    expect(turnsFor(OLM_LEFT_CLAW_ACTOR_ID, 'melee', [{ attackType: 'melee', accurate: false, rolledDamage: 0 }])).toBe(
      'MIDDLE',
    );
  });
});

/** A greater thrall beside the Melee Hand, kept on `targetId` as if the player attacked it every tick. */
function thrallOn(
  engine: SimulationEngine,
  targetId: string,
  kind: 'ghost' | 'zombie' = 'ghost',
  position: Coordinate = [35, 44],
) {
  const thrall = createThrallActor({
    variant: greaterThrall(kind),
    position,
    tick: engine.currentTick,
    durationTicks: 2000,
    ownerId: 'player',
  });
  (Reflect.get(engine, 'spawnEncounterNpc') as (actor: NpcActor) => void).call(engine, thrall);
  const system = Reflect.get(engine, 'thrallSystem') as ThrallSystem;
  return {
    advance(walkTarget: Coordinate): void {
      system.onPlayerAttackStarted(targetId, engine.currentTick);
      engine.advanceTick(walkTarget);
    },
    hits: () => engine.getDamageHistory().filter((entry) => entry.via === 'thrall' && entry.targetId === targetId),
  };
}

function ghostThrallHits(targetId: string, mechanics: Partial<MechanicsConfig> = {}) {
  const engine = new SimulationEngine({
    encounter: new RisenOlmEncounter(77),
    startPos: [37, 45],
    objTypeLoader: createOlmTestObjTypeLoader(),
    mechanics: {
      infiniteHealth: true,
      infiniteStamina: true,
      olmAttacks: false,
      olmSpecials: false,
      olmSide: 'east',
      olmStartPhase: '1',
      ...mechanics,
    },
    combatSeed: 77,
  });
  const thrall = thrallOn(engine, targetId);
  for (let t = 0; t < 240; t++) thrall.advance([37, 45]);
  return thrall.hits();
}

const ghostThrallDamage = (targetId: string, mechanics?: Partial<MechanicsConfig>): number[] =>
  ghostThrallHits(targetId, mechanics).map((hit) => hit.effectiveDamage);

describe('Great Olm part rules on thrall hits', () => {
  it('records a ghost thrall landing whole on the Mage Hand and as a third on the Melee Hand and head', () => {
    // A third of a 0-3 roll is 1 only for a 3: about a quarter of the hits.
    for (const off of [OLM_GHOST_THRALL_SPLATS.meleeHand, OLM_GHOST_THRALL_SPLATS.head]) {
      expect(off.slice(2)).toEqual([0, 0]);
      expect(off[1] / (off[0] + off[1])).toBeGreaterThan(0.2);
      expect(off[1] / (off[0] + off[1])).toBeLessThan(0.3);
    }
    expect(OLM_GHOST_THRALL_SPLATS.mageHand.every((count) => count > 0)).toBe(true);
  });

  it('deals an off-style ghost thrall hit as a third, and an on-style one whole', () => {
    const meleeHand = ghostThrallDamage(OLM_LEFT_CLAW_ACTOR_ID);
    expect(meleeHand.length).toBeGreaterThan(20);
    expect(Math.max(...meleeHand)).toBe(1);
    expect(meleeHand).toContain(0);

    const head = ghostThrallDamage(OLM_HEAD_ACTOR_ID);
    expect(head.length).toBeGreaterThan(20);
    expect(Math.max(...head)).toBe(1);

    // What the Expected reading counts for each: the mean of 0 0 0 1, and of 0 1 2 3.
    expect(new Set(ghostThrallHits(OLM_LEFT_CLAW_ACTOR_ID).map((hit) => hit.expectedHit))).toEqual(new Set([0.25]));
    expect(new Set(ghostThrallHits(OLM_RIGHT_CLAW_ACTOR_ID).map((hit) => hit.expectedHit))).toEqual(new Set([1.5]));

    const mageHand = ghostThrallDamage(OLM_RIGHT_CLAW_ACTOR_ID);
    expect(mageHand.length).toBeGreaterThan(20);
    expect(new Set(mageHand)).toEqual(new Set([0, 1, 2, 3]));
  });

  it('opts thrall hits into the part rules, a third of an off-style roll', () => {
    const encounter = new RisenOlmEncounter(77);
    const rules = encounter.getEngineRules();
    expect(rules.resolveCreditedTargetHits).toBe(true);
    const meleeHand = encounter.createNpcs().find((npc) => npc.id === OLM_LEFT_CLAW_ACTOR_ID)!;
    const resolve = (damage: number) =>
      rules.resolveTargetHitDamage?.(
        {
          target: meleeHand,
          style: 'magic',
          attackKind: 'magic_fire',
          damage,
          accurate: true,
          launchTick: 5,
          via: 'thrall',
        },
        { tick: 6 } as EncounterEngineContext,
      );
    expect([0, 1, 2, 3].map(resolve)).toEqual([0, 0, 0, 1].map((damage) => ({ kind: 'damage', damage })));
  });
});

describe('Great Olm part rules on the player', () => {
  function olmFight() {
    const engine = new SimulationEngine({
      encounter: new RisenOlmEncounter(77),
      startPos: [37, 45],
      objTypeLoader: createOlmTestObjTypeLoader(),
      mechanics: {
        infiniteHealth: true,
        infiniteStamina: true,
        olmAttacks: false,
        olmSpecials: false,
        olmSide: 'east',
        olmStartPhase: '1',
      },
      combatSeed: 77,
    });
    engine.advanceTick([37, 45]);
    return engine;
  }

  // Observed in game (community encounter recordings, solo): 798 burn splats on the Melee Hand, off-style for Ranged, read one per
  // stack: 677 of 1, 121 of 2 and no 0. A third of a 1 or a 2 would be 0.
  it('deals a burn to an off-style hand in full, not at a third', () => {
    const engine = olmFight();
    const hand = engine['worldState'].getNpc(OLM_LEFT_CLAW_ACTOR_ID)!;
    const burn = { target: hand, origin: 'special-attack', sourceId: 'player', pulses: 2, severity: 'normal' } as const;
    for (let stack = 0; stack < 2; stack++) expect(layBurnStack({ ...burn, tick: engine.currentTick })).toBe(true);
    const splats: number[] = [];
    for (let t = 0; t < 8; t++) {
      engine.advanceTick([37, 45]);
      for (const { amount, type } of hitsplatsOn(engine.getLastTickEvents(), hand.id)) {
        if (type === 'burn') splats.push(amount);
      }
    }
    expect(splats).toEqual([2, 2]);
  });

  it('projects an off-style swing at a third, roll by roll, and an on-style one whole', () => {
    const engine = olmFight();
    const projected = (targetId: string) => {
      engine.setAttackTarget(targetId);
      const projection = engine.getAdjustedTheoreticalDps();
      if (!projection) throw new Error('No projection');
      return projection;
    };
    // Unarmed: a melee punch.
    const meleeHand = projected(OLM_LEFT_CLAW_ACTOR_ID);
    const mageHand = projected(OLM_RIGHT_CLAW_ACTOR_ID);
    const max = meleeHand.maximumRolledDamagePerAttack;
    expect(max).toBeGreaterThan(3);
    expect([meleeHand.maxHit, mageHand.maxHit]).toEqual([max, Math.floor(max / 3)]);
    const mean = (share: (roll: number) => number) =>
      Array.from({ length: max + 1 }, (_, roll) => share(Math.max(1, roll))).reduce((sum, hit) => sum + hit) /
      (max + 1);
    expect(meleeHand.expectedAppliedDamagePerAttack).toBeCloseTo(meleeHand.accuracy * mean((roll) => roll));
    expect(mageHand.expectedAppliedDamagePerAttack).toBeCloseTo(
      mageHand.accuracy * mean((roll) => Math.floor(roll / 3)),
    );
  });
});

describe('Great Olm Auto-Heal on thrall hits', () => {
  /** P3 with the Mage Hand dead, run to its first Auto-Heal cast (`specialsAndPhases.test.ts`). */
  function toAutoHealCast(withThrall = false) {
    const encounter = new RisenOlmEncounter(14);
    const engine = new SimulationEngine({
      encounter,
      startPos: [37, 41],
      objTypeLoader: createOlmTestObjTypeLoader(),
      mechanics: {
        infiniteHealth: true,
        infiniteStamina: true,
        olmAttacks: true,
        olmSpecials: true,
        olmSide: 'east',
        olmStartPhase: '3',
        olmMageHandDead: true,
      },
      combatSeed: 14,
    });
    const thrall = withThrall ? thrallOn(engine, OLM_LEFT_CLAW_ACTOR_ID) : null;
    const step = (): void => (thrall ? thrall.advance([37, 45]) : engine.advanceTick([37, 41]));
    for (let t = 1; t <= 300; t++) {
      step();
      const claw = olmState(engine).leftClaw;
      if (claw.seqStartTick === engine.currentTick && claw.seqId === OLM_SEQS.leftClaw.autoHealSoloSpec) {
        return { encounter, engine, castTick: engine.currentTick, thrall, step };
      }
    }
    throw new Error('No Auto-Heal cast');
  }

  it('heals a third of an off-style thrall roll, at most 1, and the player hit its full roll', () => {
    const { encounter, castTick } = toAutoHealCast();
    const rules = encounter.getEngineRules();
    const meleeHand = encounter.createNpcs().find((npc) => npc.id === OLM_LEFT_CLAW_ACTOR_ID)!;
    const thrallHit = (damage: number, launched: number, landed: number) =>
      rules.resolveTargetHitDamage?.(
        {
          target: meleeHand,
          style: 'magic',
          attackKind: 'magic_fire',
          damage,
          accurate: true,
          launchTick: castTick + launched,
          via: 'thrall',
        },
        { tick: castTick + landed } as EncounterEngineContext,
      );
    expect([0, 1, 2, 3].map((roll) => thrallHit(roll, 1, 2))).toEqual(
      [0, 0, 0, 1].map((amount) => ({ kind: 'heal', amount })),
    );
    // Judged on the tick the thrall attacks, whatever tick the hit lands on.
    expect(thrallHit(3, -1, 1)).toEqual({ kind: 'damage', damage: 1 });
    expect(thrallHit(3, 0, 1)).toEqual({ kind: 'damage', damage: 1 });
    expect(thrallHit(3, 16, 17)).toEqual({ kind: 'heal', amount: 1 });
    expect(thrallHit(3, 16, 18)).toEqual({ kind: 'heal', amount: 1 });
    expect(thrallHit(3, 17, 18)).toEqual({ kind: 'damage', damage: 1 });

    // A player's hit is judged on the tick it lands.
    const playerHit = (launched: number, landed: number) =>
      rules.resolveTargetHitDamage?.(
        {
          target: meleeHand,
          style: 'melee',
          attackKind: 'melee_slash',
          damage: 40,
          accurate: true,
          launchTick: castTick + launched,
        },
        { tick: castTick + landed } as EncounterEngineContext,
      );
    expect(playerHit(0, 1)).toEqual({ kind: 'heal', amount: 40 });
    expect(playerHit(16, 17)).toEqual({ kind: 'damage', damage: 40 });
  });

  it('damages with a thrall attack on the cast tick and heals with one 16 ticks later, as recorded', () => {
    // A zombie on-style, so most hits show a splat; it attacks every 4 ticks, on the head's beat.
    const mechanics: Partial<MechanicsConfig> = {
      infiniteHealth: true,
      infiniteStamina: true,
      olmAttacks: true,
      olmSpecials: false,
      olmSide: 'east',
      olmStartPhase: '3',
    };
    const byOffset = new Map<number, Set<string>>();
    for (let seed = 1; seed <= 6; seed++) {
      const engine = new SimulationEngine({
        encounter: new RisenOlmEncounter(seed),
        startPos: MELEE_HAND_TILE,
        objTypeLoader: createOlmTestObjTypeLoader(),
        mechanics,
        combatSeed: seed,
      });
      const step = (thrall?: ReturnType<typeof thrallOn>) => {
        engine.setMechanicsConfig({ ...mechanics, olmSpecials: engine.currentTick + 1 === 64 });
        const before = engine.currentTick;
        if (thrall) thrall.advance(MELEE_HAND_TILE);
        else engine.advanceTick(MELEE_HAND_TILE);
        expect(engine.currentTick).toBe(before + 1);
      };
      while (engine.currentTick < 40) step();
      const thrall = thrallOn(engine, OLM_LEFT_CLAW_ACTOR_ID, 'zombie', [37, 40]);
      // Hold its first attack to a beat of the head's.
      while (engine.currentTick < 47) step();
      while (engine.currentTick < 64 + 24) {
        step(thrall);
        const offset = engine.currentTick - 64;
        if (offset === 0) expect(olmState(engine).leftClaw.autoHealTicks).toBe(16);
        if (offset > 0) {
          for (const { amount, type } of hitsplatsOn(engine.getLastTickEvents(), OLM_LEFT_CLAW_ACTOR_ID)) {
            if (amount === 0) continue;
            byOffset.set(offset, (byOffset.get(offset) ?? new Set()).add(type === 'heal' ? 'heal' : 'damage'));
          }
        }
        // Its healing attacks, the one on cast + 16 included, do not turn the head; the next one, on + 20, does.
        if (offset >= 8) expect(olmState(engine).headDirection).toBe(offset < 24 ? 'MIDDLE' : 'RIGHT');
      }
    }
    for (const { castTick, attackTick, splatTick, splat } of OLM_THRALL_AUTO_HEAL_EDGES) {
      expect(splatTick).toBe(attackTick + 1);
      expect(byOffset.get(splatTick - castTick), `an attack on cast + ${attackTick - castTick}`).toEqual(
        new Set([splat]),
      );
    }
    expect(Object.fromEntries([...byOffset].map(([offset, kinds]) => [offset, [...kinds]]))).toEqual({
      1: ['damage'],
      5: ['heal'],
      9: ['heal'],
      13: ['heal'],
      17: ['heal'],
      21: ['damage'],
    });
  });

  it('lets no ghost thrall hit damage the Melee Hand through the window, healing 1 at most', () => {
    const { fight, heals } = OLM_GHOST_THRALL_AUTO_HEAL;
    expect(fight).toBe('ByLHHnoS');
    expect(heals.every(({ amount }) => amount === 1)).toBe(true);

    const { engine, castTick, thrall, step } = toAutoHealCast(true);
    if (!thrall) throw new Error('No thrall');
    const healSplats: number[] = [];
    while (engine.currentTick < castTick + 16) {
      step();
      healSplats.push(
        ...hitsplatsOn(engine.getLastTickEvents(), OLM_LEFT_CLAW_ACTOR_ID)
          .filter(({ type }) => type === 'heal')
          .map(({ amount }) => amount),
      );
    }
    // From cast + 3: a ghost's hit lands within 2 ticks here, so these were all launched after the cast tick.
    const inWindow = thrall.hits().filter(({ tick }) => tick > castTick + 2 && tick <= castTick + 16);
    expect(inWindow.length).toBeGreaterThanOrEqual(3);
    expect(inWindow.every(({ effectiveDamage }) => effectiveDamage === 0)).toBe(true);
    expect(healSplats.every((amount) => amount <= 1)).toBe(true);
  });
});
