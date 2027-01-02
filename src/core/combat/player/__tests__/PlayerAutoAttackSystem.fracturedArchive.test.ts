import { afterEach, describe, expect, it } from 'vitest';
import { createEmptyCombatSupplies } from '../../../../types/encounterLoadout';
import { createEmptyStats, type EquipmentStats } from '../../../../types/equipmentStats';
import type { NpcActor } from '../../../actors/NpcActor';
import type { PlayerActor } from '../../../actors/PlayerActor';
import { setArenaConfig } from '../../../constants';
import type { EncounterEngineRules } from '../../../encounters/types';
import { TickEvents } from '../../../events/TickEvents';
import { type GameEvent, isCoreEvent } from '../../../events/types';
import { WorldState } from '../../../WorldState';
import { CombatSystem } from '../../CombatSystem';
import { nextAscensionCrossbowSide } from '../ascensionCrossbows';
import {
  obligatorDamageRolls,
  obligatorLargeTargetBonus,
  obligatorMotion,
  obligatorRangeTiles,
  obligatorStrip,
  selectObligatorPierceTargets,
} from '../obligator';
import type { PlayerAutoAttackDeps } from '../PlayerAutoAttackSystem';
import { processPlayerAutoAttack } from '../PlayerAutoAttackSystem';
import { afterZoryasTomeAttack, tickZoryasFlowExpiry } from '../zoryasFlow';
import { baselineNpc, baselinePlayer } from './playerAttackActors';

// Real categories, ranges, timings, profiles and launch: each weapon's whole attack.
const OBLIGATOR = 34715;
const ZORYAS_TOME = 34725;
const ASCENSION_CROSSBOWS = 34681;
const DIAMOND_ASCENSION_BOLTS_E = 34696;
const THRUST = 0;
const SMASH = 2;
const TICK = 10;
/** Each weapon's cache speed and range; nothing else matters to these flows. */
const WEAPON_STATS: Readonly<Record<number, EquipmentStats>> = {
  [OBLIGATOR]: { ...createEmptyStats(), attackCrush: 120, meleeStrength: 40, attackSpeed: 5, attackRange: 1 },
  [ZORYAS_TOME]: { ...createEmptyStats(), attackMagic: 45, magicDamage: 15, attackSpeed: 3, attackRange: 7 },
  [ASCENSION_CROSSBOWS]: {
    ...createEmptyStats(),
    attackRanged: 34,
    rangedStrength: 58,
    attackSpeed: 3,
    attackRange: 6,
  },
};

const DIAMOND_ASCENSION_BOLT_STATS: EquipmentStats = { ...createEmptyStats(), rangedStrength: 58 };

afterEach(() => setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true));

function npc(id: string, position: [number, number], overrides: Partial<NpcActor> = {}): NpcActor {
  return baselineNpc(id, position, overrides);
}

function wielder(weaponId: number, position: [number, number], styleIndex: number): PlayerActor {
  return baselinePlayer({
    position,
    previousPosition: position,
    equipment: { weapon: weaponId },
    equipmentStats: WEAPON_STATS[weaponId] ?? createEmptyStats(),
    attackTarget: 'primary',
    selectedAttackStyleIndex: styleIndex,
  });
}

function fixture(
  weaponId: number,
  npcs: readonly NpcActor[],
  options: {
    readonly position?: [number, number];
    readonly styleIndex?: number;
    readonly encounterRules?: EncounterEngineRules;
    readonly random?: () => number;
  } = {},
) {
  setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  const player = wielder(weaponId, options.position ?? [10, 5], options.styleIndex ?? 0);
  const world = new WorldState();
  world.tick = TICK;
  world.actors.set(player.id, player);
  for (const actor of npcs) world.actors.set(actor.id, actor);
  const combatSupplies =
    weaponId === ASCENSION_CROSSBOWS
      ? { ...createEmptyCombatSupplies(), equippedAmmo: { id: DIAMOND_ASCENSION_BOLTS_E } }
      : createEmptyCombatSupplies();
  const deps: PlayerAutoAttackDeps = {
    world,
    tickEvents: new TickEvents(),
    combatSystem: new CombatSystem(),
    infiniteHealth: true,
    onDamageApplied: () => {},
    combatSupplies,
    ...(options.encounterRules === undefined ? {} : { encounterRules: options.encounterRules }),
    // The cache's +58 ranged strength for the bolts; nothing else is looked up.
    lookupItemStats: (itemId) => (itemId === DIAMOND_ASCENSION_BOLTS_E ? DIAMOND_ASCENSION_BOLT_STATS : null),
    // 0 lands every accuracy roll.
    random: options.random ?? (() => 0),
  };
  deps.tickEvents.setTick(TICK);
  /** Attacks on `tick`, the first one the cooldown allows when omitted. */
  const fire = (tick?: number): readonly GameEvent[] => {
    world.tick = tick ?? deps.combatSystem.getNextAttackTick(player.id) ?? TICK;
    deps.tickEvents.setTick(world.tick);
    processPlayerAutoAttack(player, deps);
    return deps.tickEvents.flush();
  };
  const started = (events: readonly GameEvent[]) => events.find((event) => isCoreEvent(event, 'attack_started'));
  const targetsHit = () => world.pendingHits.map((hit) => hit.targetId);
  const expectedHitOn = (targetId: string) => world.pendingHits.find((hit) => hit.targetId === targetId)?.expectedHit;
  return { player, world, deps, fire, started, targetsHit, expectedHitOn };
}

describe('Obligator', () => {
  it('reads Thrust and Smash from the selected style button', () => {
    expect(obligatorMotion(OBLIGATOR, 0)).toBe('thrust');
    expect(obligatorMotion(OBLIGATOR, 1)).toBe('thrust');
    expect(obligatorMotion(OBLIGATOR, SMASH)).toBe('smash');
    expect(obligatorMotion(4151, 0)).toBeUndefined();
  });

  it('rolls once more for each of stab and slash defence above crush defence', () => {
    expect(obligatorDamageRolls({ stab: 0, slash: 0, crush: 0 })).toBe(2);
    expect(obligatorDamageRolls({ stab: 10, slash: 0, crush: 5 })).toBe(3);
    expect(obligatorDamageRolls({ stab: 10, slash: 6, crush: 5 })).toBe(4);
    expect(obligatorDamageRolls({ stab: 5, slash: 5, crush: 5 })).toBe(2);
  });

  it('adds 20% for two of the target tiles in its 3x1 range and 40% for three', () => {
    expect(obligatorLargeTargetBonus(1)).toBeNull();
    expect(obligatorLargeTargetBonus(2)).toEqual({ numerator: 6, denominator: 5 });
    expect(obligatorLargeTargetBonus(3)).toEqual({ numerator: 7, denominator: 5 });
    const strip = obligatorStrip([10, 5], { position: [9, 6], size: 5 });
    expect(strip).toEqual([
      [10, 6],
      [10, 7],
      [10, 8],
    ]);
    expect(obligatorRangeTiles(strip ?? [], { position: [9, 6], size: 5 })).toBe(3);
    const twoByTwo = { position: [10, 6] as [number, number], size: 2 };
    expect(obligatorRangeTiles(obligatorStrip([10, 5], twoByTwo) ?? [], twoByTwo)).toBe(2);
    // A 3x3 behind a 1x1 primary, with one tile in the range.
    const lineToOneByOne = obligatorStrip([10, 5], { position: [10, 6], size: 1 }) ?? [];
    expect(obligatorRangeTiles(lineToOneByOne, { position: [9, 8], size: 3 })).toBe(1);
  });

  it('has no strip from a diagonal or a distant tile', () => {
    expect(obligatorStrip([10, 5], { position: [11, 6], size: 1 })).toBeUndefined();
    expect(obligatorStrip([10, 5], { position: [10, 7], size: 1 })).toBeUndefined();
  });

  it('picks the two nearest NPCs on or behind the target along the strip', () => {
    const primary = npc('primary', [10, 6]);
    const candidates = [npc('far', [10, 8]), npc('beside', [11, 7]), npc('near', [10, 7]), npc('out', [10, 9])];
    const strip = obligatorStrip([10, 5], primary) ?? [];
    expect(
      selectObligatorPierceTargets(primary, strip, [primary, ...candidates], () => true).map(({ id }) => id),
    ).toEqual(['near', 'far']);
  });

  it('pierces up to two NPCs behind its target with a Thrust, each with its own hit', () => {
    const { fire, started, targetsHit } = fixture(
      OBLIGATOR,
      [npc('primary', [10, 6]), npc('behind', [10, 7]), npc('last', [10, 8]), npc('beyond', [10, 9])],
      { styleIndex: THRUST },
    );

    const events = fire();

    expect(started(events)).toMatchObject({ targetId: 'primary', weaponMotion: 'thrust', impactDelayTicks: 1 });
    expect(targetsHit()).toEqual(['primary', 'behind', 'last']);
  });

  it('never pierces in single combat', () => {
    const line = () => [npc('primary', [10, 6]), npc('behind', [10, 7])];
    const single = fixture(OBLIGATOR, line(), { encounterRules: { multiCombat: false } as EncounterEngineRules });
    single.fire();
    expect(single.targetsHit()).toEqual(['primary']);
  });

  // The bonus counts each target's own tiles in the 3x1 range, not its size.
  it('raises a Thrust by the target tiles in its 3x1 range, for the primary and each pierced NPC', () => {
    const thrustAt = (target: NpcActor) => {
      const run = fixture(OBLIGATOR, [npc('primary', [10, 6]), target]);
      run.fire();
      return run.expectedHitOn(target.id);
    };
    const oneTile = thrustAt(npc('small', [10, 8]));
    // A 3x3 behind the primary with only [10, 8] in the range: one tile, no bonus.
    expect(thrustAt(npc('large', [9, 8], { size: 3 }))).toBeCloseTo(oneTile ?? Number.NaN, 9);
    // The same 3x3 one tile nearer covers [10, 7] and [10, 8]: +20%.
    expect(thrustAt(npc('large', [9, 7], { size: 3 }))).toBeGreaterThan((oneTile ?? 0) * 1.1);

    const primaryAt = (target: NpcActor) => {
      const run = fixture(OBLIGATOR, [target], { encounterRules: { multiCombat: false } as EncounterEngineRules });
      run.fire();
      return run.expectedHitOn('primary');
    };
    const small = primaryAt(npc('primary', [10, 6])) ?? Number.NaN;
    // A 5x5 primary fills all three tiles, even in single combat: +40%.
    expect(primaryAt(npc('primary', [8, 6], { size: 5 }))).toBeGreaterThan(small * 1.3);
  });

  it('smashes only its target, every 3 ticks instead of the Thrusts\u2019 5', () => {
    const { player, deps, fire, started, targetsHit } = fixture(
      OBLIGATOR,
      [npc('primary', [10, 6]), npc('behind', [10, 7])],
      { styleIndex: SMASH },
    );

    expect(started(fire())).toMatchObject({ weaponMotion: 'smash' });
    expect(targetsHit()).toEqual(['primary']);
    expect(deps.combatSystem.getNextAttackTick(player.id)).toBe(TICK + 3);

    player.selectedAttackStyleIndex = THRUST;
    fire();
    expect(deps.combatSystem.getNextAttackTick(player.id)).toBe(TICK + 3 + 5);
  });
});

describe('Ascension crossbows', () => {
  it('starts on the right and then alternates', () => {
    expect(nextAscensionCrossbowSide(undefined)).toBe('right');
    expect(nextAscensionCrossbowSide('right')).toBe('left');
    expect(nextAscensionCrossbowSide('left')).toBe('right');
  });

  it('fires right, left, right, keeping the side across a target switch', () => {
    const { player, world, fire, started } = fixture(ASCENSION_CROSSBOWS, [
      npc('primary', [10, 9]),
      npc('other', [12, 9]),
    ]);

    const sides = [started(fire())];
    player.attackTarget = 'other';
    sides.push(started(fire()), started(fire()));

    expect(sides.map((event) => event && isCoreEvent(event, 'attack_started') && event.weaponMotion)).toEqual([
      'right',
      'left',
      'right',
    ]);
    expect(sides.map((event) => event && isCoreEvent(event, 'attack_started') && event.targetId)).toEqual([
      'primary',
      'other',
      'other',
    ]);
    expect(player.ascensionCrossbowSide).toBe('right');
    // Each shot is a real planned hit: accurate, at the bolts' strength, not a 0-damage fallback.
    expect(world.pendingHits.map(({ targetId, accuracySucceeded }) => ({ targetId, accuracySucceeded }))).toEqual([
      { targetId: 'primary', accuracySucceeded: true },
      { targetId: 'other', accuracySucceeded: true },
      { targetId: 'other', accuracySucceeded: true },
    ]);
    expect(world.pendingHits.every((hit) => (hit.expectedHit ?? 0) > 0)).toBe(true);
  });

  it('fires only ascension bolts', () => {
    const { player, deps, fire, started } = fixture(ASCENSION_CROSSBOWS, [npc('primary', [10, 9])]);
    deps.combatSupplies = { ...deps.combatSupplies, equippedAmmo: { id: 9243 } };

    expect(started(fire(TICK))).toBeUndefined();
    expect(player.ascensionCrossbowSide).toBeUndefined();
  });
});

describe("Zorya's tome", () => {
  const special = { isSpecialAttack: true, successful: true };
  const missedSpecial = { isSpecialAttack: true, successful: false };
  const stored = (attacks: number) => (attacks === 0 ? undefined : { attacks, expiresTick: 100 });

  // The game's own count (varp 5926) through recorded casts; two landed specials in a row leaving five is
  // user-confirmed, and five is the wiki's most (/w/Zorya's_tome § Special attack).
  it.each([
    { what: 'a landed special', from: 0, attack: special, to: 3 },
    { what: 'a missed special', from: 0, attack: missedSpecial, to: 0 },
    { what: 'a landed special while empowered', from: 2, attack: special, to: 4 },
    { what: 'a missed special while empowered', from: 3, attack: missedSpecial, to: 2 },
    { what: 'a landed special right after another', from: 3, attack: special, to: 5 },
    { what: 'a landed special with five stored', from: 5, attack: special, to: 5 },
    { what: 'a cast', from: 3, attack: { isSpecialAttack: false, successful: true }, to: 2 },
    { what: 'a cast that misses', from: 1, attack: { isSpecialAttack: false, successful: false }, to: 0 },
  ])('goes from $from stored to $to on $what', ({ from, attack, to }) => {
    expect(afterZoryasTomeAttack(stored(from), 60, attack)?.attacks ?? 0).toBe(to);
  });

  it('keeps stored attacks for 30 seconds after the last one used', () => {
    const state = afterZoryasTomeAttack(stored(3), 60, { isSpecialAttack: false, successful: true });
    expect(tickZoryasFlowExpiry(state, 109)).toBe(state);
    expect(tickZoryasFlowExpiry(state, 110)).toBeUndefined();
  });

  it('casts every 3 ticks, and every 2 while empowered, drawn as empowered', () => {
    const { player, fire, started, deps } = fixture(ZORYAS_TOME, [npc('primary', [10, 9])]);
    player.isSpecialAttackActive = true;
    const gaps: number[] = [];
    const motions: unknown[] = [];
    for (let cast = 0; cast < 5; cast++) {
      const event = started(fire());
      if (!event || !isCoreEvent(event, 'attack_started')) throw new Error('no attack');
      motions.push(event.weaponMotion);
      gaps.push((deps.combatSystem.getNextAttackTick(player.id) ?? 0) - event.tick);
    }
    expect(player.specialAttack.energy).toBe(50);
    expect(gaps).toEqual([3, 2, 2, 2, 3]);
    expect(motions).toEqual([undefined, 'empowered', 'empowered', 'empowered', undefined]);
  });

  // Recorded: three of three specials cast while empowered were followed 2 ticks later.
  it('takes 2 ticks for a special cast while empowered', () => {
    const { player, fire, deps } = fixture(ZORYAS_TOME, [npc('primary', [10, 9])]);
    player.zoryasFlow = { attacks: 2, expiresTick: 100 };
    player.isSpecialAttackActive = true;
    fire();
    expect(deps.combatSystem.getNextAttackTick(player.id)).toBe(TICK + 2);
    expect(player.zoryasFlow?.attacks).toBe(4);
  });

  it('spends a stored attack on a second special, which is stronger, and leaves five', () => {
    const { player, world, fire, started } = fixture(ZORYAS_TOME, [npc('primary', [10, 9])]);
    const special = () => {
      world.pendingHits.length = 0;
      player.isSpecialAttackActive = true;
      fire();
      return world.pendingHits[0]?.expectedHit ?? 0;
    };
    const first = special();
    expect(player.zoryasFlow?.attacks).toBe(3);
    const second = special();
    expect(second).toBeGreaterThan(first);
    expect(player.specialAttack.energy).toBe(0);
    expect(player.zoryasFlow?.attacks).toBe(5);

    const motions = Array.from({ length: 6 }, () => {
      const event = started(fire());
      return event && isCoreEvent(event, 'attack_started') ? event.weaponMotion : 'none';
    });
    expect(motions).toEqual(['empowered', 'empowered', 'empowered', 'empowered', 'empowered', undefined]);
  });

  it('stores nothing on a special that misses', () => {
    const { player, fire } = fixture(ZORYAS_TOME, [npc('primary', [10, 9])], { random: () => 0.999999 });
    player.isSpecialAttackActive = true;
    fire();
    expect(player.zoryasFlow).toBeUndefined();
  });

  it('leaves the stored attacks alone on attacks with another weapon', () => {
    const flow = { attacks: 3, expiresTick: 100 };
    const other = fixture(OBLIGATOR, [npc('primary', [10, 6])]);
    other.player.zoryasFlow = flow;
    expect(other.started(other.fire())).toBeDefined();
    expect(other.player.zoryasFlow).toBe(flow);
    expect(other.deps.combatSystem.getNextAttackTick(other.player.id)).toBe(TICK + 5);
  });
});
