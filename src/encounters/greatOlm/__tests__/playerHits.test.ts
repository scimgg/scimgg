import { describe, expect, it } from 'vitest';
import type { NpcActor } from '../../../core/actors/NpcActor';
import type { DamageType } from '../../../core/actors/types';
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
const GREATER_GHOST = THRALL_VARIANTS.find(({ kind, tier }) => kind === 'ghost' && tier === 'greater')!;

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

/** A greater ghost thrall beside the Melee Hand, kept on `targetId` as if the player attacked it every tick. */
function ghostThrallOn(engine: SimulationEngine, targetId: string) {
  const thrall = createThrallActor({
    variant: GREATER_GHOST,
    position: [35, 44],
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

function ghostThrallDamage(targetId: string, mechanics: Partial<MechanicsConfig> = {}): number[] {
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
  const thrall = ghostThrallOn(engine, targetId);
  for (let t = 0; t < 240; t++) thrall.advance([37, 45]);
  return thrall.hits().map((hit) => hit.effectiveDamage);
}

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
    const thrall = withThrall ? ghostThrallOn(engine, OLM_LEFT_CLAW_ACTOR_ID) : null;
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
    const at = { tick: castTick + 1 } as EncounterEngineContext;
    const thrallHit = (damage: number) =>
      rules.resolveTargetHitDamage?.(
        {
          target: meleeHand,
          style: 'magic',
          attackKind: 'magic_fire',
          damage,
          accurate: true,
          launchTick: castTick,
          via: 'thrall',
        },
        at,
      );
    expect([0, 1, 2, 3].map(thrallHit)).toEqual([0, 0, 0, 1].map((amount) => ({ kind: 'heal', amount })));
    expect(
      rules.resolveTargetHitDamage?.(
        {
          target: meleeHand,
          style: 'melee',
          attackKind: 'melee_slash',
          damage: 40,
          accurate: true,
          launchTick: castTick,
        },
        at,
      ),
    ).toEqual({ kind: 'heal', amount: 40 });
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
    const inWindow = thrall.hits().filter(({ tick }) => tick > castTick && tick <= castTick + 16);
    expect(inWindow.length).toBeGreaterThanOrEqual(3);
    expect(inWindow.every(({ effectiveDamage }) => effectiveDamage === 0)).toBe(true);
    expect(healSplats.every((amount) => amount <= 1)).toBe(true);
  });
});
