import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PrayerType } from '../../../types/simulation';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../constants';
import type { PlayerInput } from '../../playerInput';
import { COMBAT_PARAMS, type CombatPlan, combatController } from '../controller';
import { resolveParams } from '../params';
import type { PartnerView } from '../view';
import { carrying, SHARK, SUPER_RESTORE_4, viewWith } from './partnerFixtures';

const arena = getArenaConfig();
const unbounded = getArenaAllowUnboundedFallback();
beforeEach(() => setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true));
afterEach(() => setArenaConfig(arena, unbounded));

const ATTACK: PlayerInput = { kind: 'action', action: { type: 'attackTarget', targetId: 'boss' } };
const useSlot = (inventoryIndex: number): PlayerInput => ({
  kind: 'action',
  action: { type: 'itemAction', inventoryIndex },
});
const pray = (prayer: PrayerType): PlayerInput => ({ kind: 'action', action: { type: 'protectionPrayer', prayer } });
const AUGURY: PlayerInput = { kind: 'action', action: { type: 'offensivePrayer', prayer: PrayerType.Augury } };

const attackBoss = { target: () => 'boss' };
const decide = (view: PartnerView, plan: CombatPlan<PartnerView> = attackBoss) =>
  combatController(plan, resolveParams(COMBAT_PARAMS)).decide(view);
const fighting = { attackTarget: 'boss', attacking: true };

describe('a partner given only a target', () => {
  it('clicks it once, then leaves it alone while the attack is on', () => {
    expect(decide(viewWith())).toEqual([ATTACK]);
    expect(decide(viewWith(fighting))).toEqual([]);
  });

  it('clicks it again when a gear or food click left it walking to the target without attacking', () => {
    expect(decide(viewWith({ attackTarget: 'boss', attacking: false }))).toEqual([ATTACK]);
  });

  it('eats and drinks on its own, food first, then attacks again in the same tick', () => {
    const inventory = carrying(SUPER_RESTORE_4, SHARK);
    expect(decide(viewWith({ ...fighting, inventory, hp: 20, prayerPoints: 5 }))).toEqual([
      useSlot(1),
      useSlot(0),
      ATTACK,
    ]);
  });

  it('waits for a ready attack to eat, when food costs no delay, unless its HP is too low to wait', () => {
    const inventory = carrying(SHARK);
    expect(decide(viewWith({ ...fighting, inventory, hp: 45, nextAttackTick: 103 }))).toEqual([]);
    expect(decide(viewWith({ ...fighting, inventory, hp: 45, nextAttackTick: 101 }))).toEqual([useSlot(0), ATTACK]);
    expect(decide(viewWith({ ...fighting, inventory, hp: 30, nextAttackTick: 103 }))).toEqual([useSlot(0), ATTACK]);
  });

  it('does not click food that is still on its delay', () => {
    const cooling = { food: 102, potion: 0, combo_food: 0 };
    expect(decide(viewWith({ ...fighting, inventory: carrying(SHARK), hp: 10, itemCooldowns: cooling }))).toEqual([]);
  });
});

describe('gear', () => {
  const [WHIP, STAFF] = [4151, 11791];
  const attack = { attackRange: 10, attackSpeed: 5, meleeReach: 'cardinal' } as const;
  const wearing = (weapon: number) => ({
    ...attackBoss,
    gear: () => ({ worn: { weapon, amulet: undefined }, attack }),
  });
  const view = viewWith({ ...fighting, equipment: { weapon: WHIP, amulet: 1712 }, inventory: carrying(SHARK, STAFF) });

  it('is put on once, before attacking again, and what the set does not name stays on', () => {
    const equip = { type: 'equipFromInventory', inventoryIndex: 1, itemId: STAFF, slot: 'weapon' } as const;
    expect(decide(view, wearing(STAFF))).toEqual([{ kind: 'action', action: equip }, ATTACK]);
    expect(decide(view, wearing(WHIP))).toEqual([]);
  });

  it('is chosen for the target it is about to attack', () => {
    const targets: unknown[] = [];
    decide(view, {
      ...wearing(WHIP),
      gear: (_view, targetId) => {
        targets.push(targetId);
        return { worn: {}, attack };
      },
    });
    expect(targets).toEqual(['boss']);
  });

  it('it does not carry is an error, not a plan made in gear it is not wearing', () => {
    expect(() => decide(view, wearing(1305))).toThrow('no item 1305');
  });
});

describe('prayers', () => {
  const plan = (protection: PrayerType | null): CombatPlan<PartnerView> => ({
    ...attackBoss,
    protect: () => protection,
    boost: PrayerType.Augury,
  });
  const lit = { ...fighting, protection: PrayerType.ProtectMagic, boosts: [PrayerType.Augury] };

  it('lights what is missing and never clicks a lit prayer it wants, which would turn it off', () => {
    expect(decide(viewWith(fighting), plan(PrayerType.ProtectMagic))).toEqual([pray(PrayerType.ProtectMagic), AUGURY]);
    expect(decide(viewWith(lit), plan(PrayerType.ProtectMagic))).toEqual([]);
  });

  it('may light a different offensive prayer for each target', () => {
    const boost = (_view: PartnerView, targetId: string) =>
      targetId === 'boss' ? PrayerType.Rigour : PrayerType.Piety;
    expect(decide(viewWith(fighting), { ...attackBoss, boost })).toEqual([
      { kind: 'action', action: { type: 'offensivePrayer', prayer: PrayerType.Rigour } },
    ]);
    // Nothing to attack, nothing to boost.
    expect(decide(viewWith(), { target: () => null, boost })).toEqual([]);
  });

  it('turns a protection prayer off by clicking it', () => {
    expect(decide(viewWith(lit), plan(null))).toEqual([pray(PrayerType.ProtectMagic)]);
  });

  it('at no prayer points drinks before lighting, and clicks no prayer with nothing to drink', () => {
    const empty = { ...fighting, prayerPoints: 0 };
    expect(decide(viewWith({ ...empty, inventory: carrying(SUPER_RESTORE_4) }), plan(PrayerType.ProtectMagic))).toEqual(
      [useSlot(0), pray(PrayerType.ProtectMagic), AUGURY, ATTACK],
    );
    expect(decide(viewWith(empty), plan(PrayerType.ProtectMagic))).toEqual([]);
  });
});

describe('walking', () => {
  const onLava: CombatPlan<PartnerView> = {
    ...attackBoss,
    movement: () => ({
      outcome: (tick, held) => (tick >= 102 && held[0] === 10 ? { hits: 1, maxDamage: 10 } : null),
      distaste: () => 0,
    }),
  };

  it('does not repeat the ground click already in force', () => {
    const [step] = decide(viewWith(), onLava);
    if (step.kind !== 'walk') throw new Error('expected a step off the lava');
    expect(step.to[0]).not.toBe(10);
    expect(decide(viewWith({ walkTarget: step.to }), onLava)).toEqual([]);
  });

  it('with nothing to attack, calls the attack off by clicking its own tile, once', () => {
    const idle: CombatPlan<PartnerView> = { target: () => null };
    for (const plan of [idle, { ...onLava, target: () => null }]) {
      expect(decide(viewWith({ ...fighting, tile: [12, 10] }), plan)).toEqual([{ kind: 'walk', to: [12, 10] }]);
      expect(decide(viewWith({ tile: [12, 10], walkTarget: [12, 10] }), plan)).toEqual([]);
    }
  });

  it('stops on the only safe tile instead of walking to the target, clicking only when there is something to stop', () => {
    const island: CombatPlan<PartnerView> = {
      ...attackBoss,
      movement: () => ({
        outcome: (tick, [x, y]) => (tick >= 102 && !(x === 10 && y === 10) ? { hits: 1, maxDamage: 200 } : null),
        distaste: () => 0,
      }),
    };
    const melee = { attackRange: 1 };
    const stop = [{ kind: 'walk', to: [10, 10] }];
    expect(decide(viewWith({ ...melee, ...fighting }), island)).toEqual(stop);
    expect(decide(viewWith({ ...melee, walkTarget: [10, 13] }), island)).toEqual(stop);
    expect(decide(viewWith(melee), island)).toEqual([]);
    expect(decide(viewWith({ ...melee, walkTarget: [10, 10] }), island)).toEqual([]);
  });

  it('with nothing to attack, ends a walk by clicking its own tile', () => {
    const plan: CombatPlan<PartnerView> = { ...onLava, target: () => null };
    expect(decide(viewWith({ tile: [12, 10], walkTarget: [10, 10] }), plan)).toEqual([{ kind: 'walk', to: [12, 10] }]);
  });
});

describe('held by the game', () => {
  const plan: CombatPlan<PartnerView> = { ...attackBoss, protect: () => PrayerType.ProtectMagic };
  const hungry = { hp: 20, inventory: carrying(SHARK) };

  it('while stunned eats and prays but does not click a target it would lose', () => {
    const next = { move: false, attack: false, inputs: true };
    expect(decide(viewWith({ ...hungry, next }), plan)).toEqual([useSlot(0), pray(PrayerType.ProtectMagic)]);
  });

  it('while bound still attacks', () => {
    expect(decide(viewWith({ next: { move: false, attack: true, inputs: true } }))).toEqual([ATTACK]);
  });

  it('while locked, or dead, clicks nothing', () => {
    expect(decide(viewWith({ ...hungry, next: { move: false, attack: false, inputs: false } }), plan)).toEqual([]);
    expect(decide(viewWith({ ...hungry, alive: false }), plan)).toEqual([]);
  });
});

describe('parameters', () => {
  it('refuses defaults off their own range, and emergency food above normal food', () => {
    const specs = { broken: { default: 5, min: 10, max: 20, about: '' } };
    expect(() => resolveParams(specs)).toThrow(RangeError);
    const params = resolveParams(COMBAT_PARAMS, { eatAtHp: 20, eatNowHp: 40 });
    expect(() => combatController(attackBoss, params)).toThrow("'eatNowHp' (40) must not be above 'eatAtHp' (20)");
  });

  it('fills defaults and refuses what is not on the grid', () => {
    expect(resolveParams(COMBAT_PARAMS, { eatAtHp: 60 })).toEqual({ eatAtHp: 60, eatNowHp: 30, restoreAtPrayer: 20 });
    expect(() => resolveParams(COMBAT_PARAMS, { eatAtHp: 500 })).toThrow(RangeError);
    expect(() => resolveParams(COMBAT_PARAMS, { eatAtHp: 50.5 })).toThrow(RangeError);
    expect(() => resolveParams(COMBAT_PARAMS, { luck: 1 })).toThrow("no partner parameter 'luck'");
  });
});
