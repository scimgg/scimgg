import { afterEach, describe, expect, it } from 'vitest';
import { createEmptyCombatSupplies } from '../../../../types/encounterLoadout';
import { createEmptyStats, type EquipmentStats } from '../../../../types/equipmentStats';
import { createDefaultSpecialAttack } from '../../../../types/playerState';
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
  obligatorStrip,
  obligatorStripTiles,
  selectObligatorPierceTargets,
} from '../obligator';
import type { PlayerAutoAttackDeps } from '../PlayerAutoAttackSystem';
import { processPlayerAutoAttack, resolvePlayerAttackParams } from '../PlayerAutoAttackSystem';
import { afterZoryasTomeAttack, tickZoryasFlowExpiry, type ZoryasFlowState } from '../zoryasFlow';

// Real categories, ranges, timings, profiles and launch: each weapon's whole attack.
const OBLIGATOR = 34715;
const OBLIGATOR_UNCHARGED = 34717;
const ZORYAS_TOME = 34725;
const ASCENSION_CROSSBOWS = 34681;
const DIAMOND_ASCENSION_BOLTS_E = 34696;
const THRUST = 0;
const SMASH = 2;
const TOME_ACCURATE = 0;
const TOME_LONGRANGE = 1;
const TICK = 10;
const STATS = {
  levels: { attack: 1, strength: 1, defence: 1, ranged: 1, magic: 1 },
  offensive: { atk: 0, ranged: 0, magic: 0, str: 0, rangedStr: 0, magicStr: 0 },
  defensive: { stab: 0, slash: 0, crush: 0, rangedLight: 0, rangedStandard: 0, rangedHeavy: 0, magic: 0 },
} satisfies NonNullable<NpcActor['formulaStats']>;
/** Each weapon's cache speed and range; nothing else matters to these flows. */
const WEAPON_STATS: Readonly<Record<number, EquipmentStats>> = {
  [OBLIGATOR]: { ...createEmptyStats(), attackCrush: 120, meleeStrength: 40, attackSpeed: 5, attackRange: 1 },
  [OBLIGATOR_UNCHARGED]: { ...createEmptyStats(), attackCrush: 120, meleeStrength: 40, attackSpeed: 5, attackRange: 1 },
  [ZORYAS_TOME]: { ...createEmptyStats(), attackMagic: 45, magicDamage: 15, attackSpeed: 3, attackRange: 7 },
  [ASCENSION_CROSSBOWS]: {
    ...createEmptyStats(),
    attackRanged: 34,
    rangedStrength: 58,
    attackSpeed: 3,
    attackRange: 6,
  },
};

afterEach(() => setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true));

function npc(id: string, position: [number, number], overrides: Partial<NpcActor> = {}): NpcActor {
  return {
    id,
    kind: 'npc',
    alive: true,
    position,
    previousPosition: position,
    facing: 0,
    size: 1,
    vitals: { hp: 1000, maxHp: 1000 },
    combat: { attackSpeed: 4, attackStyle: 'melee', attackRange: 1, nextActionTick: 0, targetId: null, animations: {} },
    npcTypeId: 1,
    formulaStats: STATS,
    ...overrides,
  } as NpcActor;
}

function wielder(weaponId: number, position: [number, number], styleIndex: number): PlayerActor {
  return {
    id: 'player',
    kind: 'player',
    alive: true,
    position,
    previousPosition: position,
    facing: 0,
    size: 1,
    vitals: { hp: 99, maxHp: 99 },
    movementPath: [],
    isMoving: false,
    isRunning: false,
    history: new Map(),
    activePrayer: null,
    boostPrayers: [],
    independentPrayers: [],
    prayerState: { points: 99, maxPoints: 99, drainCounter: 0, activePrayers: [], prayerActivationTicks: {} },
    stats: Object.fromEntries(
      ['attack', 'strength', 'defence', 'ranged', 'magic', 'prayer', 'hitpoints', 'agility'].map((skill) => [
        skill,
        { current: 99, max: 99 },
      ]),
    ),
    specialAttack: createDefaultSpecialAttack(),
    combatTimers: {
      saturatedHeartCooldownTicks: 0,
      markOfDarknessCooldownTicks: 0,
      markOfDarknessActiveTicks: 0,
      statBoostDecayTick: 100,
    },
    inventory: Array(28).fill(null),
    combatSupplies: createEmptyCombatSupplies(),
    isRunEnabled: true,
    isSpecialAttackActive: false,
    runEnergy: { energy: 10000 },
    ctrlClickOverride: false,
    equipment: { weapon: weaponId },
    equipmentStats: WEAPON_STATS[weaponId],
    cooldownTracks: { food: 0, potion: 0, combo_food: 0 },
    pendingInputOps: [],
    quickPrayersActive: false,
    activeEffects: [],
    attackTarget: 'primary',
    autoAttackPause: null,
    selectedAttackStyleIndex: styleIndex,
    pendingConflictionAttack: null,
    attackInteractionActive: true,
    xpCounters: {},
  } as unknown as PlayerActor;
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
    lookupItemStats: () => null,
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
  return { player, world, deps, fire, started, targetsHit };
}

describe('Obligator', () => {
  it('reads Thrust and Smash from the selected style button', () => {
    expect(obligatorMotion(OBLIGATOR, 0)).toBe('thrust');
    expect(obligatorMotion(OBLIGATOR, 1)).toBe('thrust');
    expect(obligatorMotion(OBLIGATOR, SMASH)).toBe('smash');
    expect(obligatorMotion(OBLIGATOR_UNCHARGED, SMASH)).toBe('smash');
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
    expect(obligatorStripTiles(strip ?? [], { position: [9, 6], size: 5 })).toBe(3);
    expect(obligatorStripTiles(strip ?? [], { position: [10, 6], size: 2 })).toBe(2);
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

  it('pierces with the uncharged Thrust too, but never in single combat', () => {
    const line = () => [npc('primary', [10, 6]), npc('behind', [10, 7])];
    const uncharged = fixture(OBLIGATOR_UNCHARGED, line());
    uncharged.fire();
    expect(uncharged.targetsHit()).toEqual(['primary', 'behind']);

    const single = fixture(OBLIGATOR, line(), { encounterRules: { multiCombat: false } as EncounterEngineRules });
    single.fire();
    expect(single.targetsHit()).toEqual(['primary']);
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

describe("Zorya's tome", () => {
  it('stores three buffed attacks on an accurate special, up to five, for 30 seconds', () => {
    let state: ZoryasFlowState | undefined = afterZoryasTomeAttack(undefined, 100, {
      isSpecialAttack: true,
      successful: true,
    });
    expect(state).toEqual({ attacks: 3, expiresTick: 150 });
    state = afterZoryasTomeAttack(state, 103, { isSpecialAttack: false, successful: false });
    expect(state).toEqual({ attacks: 2, expiresTick: 153 });
    state = afterZoryasTomeAttack(state, 105, { isSpecialAttack: true, successful: true });
    expect(state).toEqual({ attacks: 5, expiresTick: 155 });
    expect(afterZoryasTomeAttack(state, 106, { isSpecialAttack: true, successful: false })).toBe(state);
    expect(tickZoryasFlowExpiry(state, 154)).toBe(state);
    expect(tickZoryasFlowExpiry(state, 155)).toBeUndefined();
    expect(
      afterZoryasTomeAttack({ attacks: 1, expiresTick: 150 }, 110, { isSpecialAttack: false, successful: true }),
    ).toBe(undefined);
  });

  it('buffs the next three casts after a landed Zorya\u2019s flow, which attack every 2 ticks', () => {
    const { player, deps, fire, started } = fixture(ZORYAS_TOME, [npc('primary', [10, 9])], {
      styleIndex: TOME_ACCURATE,
    });
    player.isSpecialAttackActive = true;

    const special = started(fire());
    expect(special).toMatchObject({ usingSpecialAttack: true, style: 'magic' });
    expect(player.specialAttack.energy).toBe(50);
    expect(player.zoryasFlow).toEqual({ attacks: 3, expiresTick: TICK + 50 });
    expect(deps.combatSystem.getNextAttackTick(player.id)).toBe(TICK + 3);

    const ticks: number[] = [];
    for (let cast = 0; cast < 4; cast++) {
      fire();
      ticks.push(deps.combatSystem.getNextAttackTick(player.id) ?? -1);
    }
    expect(ticks).toEqual([TICK + 5, TICK + 7, TICK + 9, TICK + 12]);
    expect(player.zoryasFlow).toBeUndefined();
  });

  it('stores nothing when Zorya\u2019s flow misses', () => {
    const { player, fire } = fixture(ZORYAS_TOME, [npc('primary', [10, 9])], { random: () => 0.999999 });
    player.isSpecialAttackActive = true;
    fire();
    expect(player.zoryasFlow).toBeUndefined();
  });

  it('casts Zorya\u2019s flow without Longrange\u2019s extra 2 tiles', () => {
    const { player, deps } = fixture(ZORYAS_TOME, [npc('primary', [10, 9])], { styleIndex: TOME_LONGRANGE });

    expect(resolvePlayerAttackParams(player, deps).attackRange).toBe(9);
    player.isSpecialAttackActive = true;
    expect(resolvePlayerAttackParams(player, deps).attackRange).toBe(7);
    player.selectedAttackStyleIndex = TOME_ACCURATE;
    expect(resolvePlayerAttackParams(player, deps).attackRange).toBe(7);
  });
});

describe('Ascension crossbows', () => {
  it('starts on the right and then alternates', () => {
    expect(nextAscensionCrossbowSide(undefined)).toBe('right');
    expect(nextAscensionCrossbowSide('right')).toBe('left');
    expect(nextAscensionCrossbowSide('left')).toBe('right');
  });

  it('fires right, left, right, keeping the side across a target switch', () => {
    const { player, fire, started } = fixture(ASCENSION_CROSSBOWS, [npc('primary', [10, 9]), npc('other', [12, 9])]);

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
  });

  it('fires only ascension bolts', () => {
    const { player, deps, fire, started } = fixture(ASCENSION_CROSSBOWS, [npc('primary', [10, 9])]);
    deps.combatSupplies = { ...deps.combatSupplies, equippedAmmo: { id: 9243 } };

    expect(started(fire(TICK))).toBeUndefined();
    expect(player.ascensionCrossbowSide).toBeUndefined();
  });
});
