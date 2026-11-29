import { afterEach, describe, expect, it } from 'vitest';
import { RUNE } from '../../../../data/spellRunes';
import { createEmptyCombatSupplies } from '../../../../types/encounterLoadout';
import { createEmptyStats } from '../../../../types/equipmentStats';
import { createEmptyInventory } from '../../../../types/inventory';
import { createDefaultSpecialAttack, createDefaultTimers } from '../../../../types/playerState';
import type { SpellbookType } from '../../../../types/spellbook';
import type { NpcActor } from '../../../actors/NpcActor';
import type { PlayerActor } from '../../../actors/PlayerActor';
import { setArenaConfig } from '../../../constants';
import { TickEvents } from '../../../events/TickEvents';
import { isCoreEvent } from '../../../events/types';
import { WorldState } from '../../../WorldState';
import { CombatSystem } from '../../CombatSystem';
import type { PlayerAutoAttackDeps } from '../PlayerAutoAttackSystem';
import { processPlayerAutoAttack } from '../PlayerAutoAttackSystem';

// Real categories, spells, profiles and launch: the Blue Moon spear's set effect and special end to end.
const BLUE_MOON_SPEAR = 28988;
const BLUE_MOON_SET = { head: 29019, body: 29013, legs: 29016 } as const;
const TICK = 10;
const JAB = 0;
const FEND = 2;
const SPELL = 3;

afterEach(() => setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true));

function target(position: [number, number], defence = 1): NpcActor {
  return {
    id: 'target',
    kind: 'npc',
    alive: true,
    position,
    previousPosition: position,
    facing: 0,
    size: 1,
    vitals: { hp: 1000, maxHp: 1000 },
    combat: { attackSpeed: 4, attackStyle: 'melee', attackRange: 1, nextActionTick: 0, targetId: null, animations: {} },
    npcTypeId: 1,
    formulaStats: {
      levels: { attack: 1, strength: 1, defence, ranged: 1, magic: defence },
      offensive: { atk: 0, ranged: 0, magic: 0, str: 0, rangedStr: 0, magicStr: 0 },
      defensive: { stab: 0, slash: 0, crush: 0, rangedLight: 0, rangedStandard: 0, rangedHeavy: 0, magic: 0 },
    },
  } as NpcActor;
}

function wielder(equipment: PlayerActor['equipment'], styleIndex: number): PlayerActor {
  const inventory = createEmptyInventory();
  for (const [index, runeId] of Object.values(RUNE).entries()) inventory[index] = { id: runeId, quantity: 1_000 };
  return {
    id: 'player',
    kind: 'player',
    alive: true,
    position: [10, 5],
    previousPosition: [10, 5],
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
    combatTimers: createDefaultTimers(),
    inventory,
    combatSupplies: createEmptyCombatSupplies(),
    isRunEnabled: true,
    isSpecialAttackActive: false,
    runEnergy: { energy: 10000 },
    ctrlClickOverride: false,
    equipment,
    // The spear's cache stats that matter here: +70 stab, +62 crush, +71 strength, 5 ticks, 1 tile.
    equipmentStats: {
      ...createEmptyStats(),
      attackStab: 70,
      attackCrush: 62,
      meleeStrength: 71,
      attackSpeed: 5,
      attackRange: 1,
    },
    cooldownTracks: { food: 0, potion: 0, combo_food: 0 },
    pendingInputOps: [],
    quickPrayersActive: false,
    activeEffects: [],
    attackTarget: 'target',
    autoAttackPause: null,
    selectedAttackStyleIndex: styleIndex,
    pendingConflictionAttack: null,
    attackInteractionActive: true,
    xpCounters: {},
  } as unknown as PlayerActor;
}

function fixture(options: {
  readonly spell?: { readonly name: string; readonly spellbook: SpellbookType };
  readonly styleIndex?: number;
  readonly targetAt?: [number, number];
  readonly targetDefence?: number;
  readonly fullSet?: boolean;
  readonly random?: () => number;
}) {
  setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  const equipment = { weapon: BLUE_MOON_SPEAR, ...(options.fullSet === false ? {} : BLUE_MOON_SET) };
  const player = wielder(equipment, options.styleIndex ?? SPELL);
  const combatSupplies = {
    ...createEmptyCombatSupplies(),
    ...(options.spell === undefined ? {} : { selectedSpell: options.spell.name, spellbook: options.spell.spellbook }),
  };
  player.combatSupplies = combatSupplies;
  const npc = target(options.targetAt ?? [10, 6], options.targetDefence);
  const world = new WorldState();
  world.tick = TICK;
  world.actors.set(player.id, player);
  world.actors.set(npc.id, npc);
  const deps: PlayerAutoAttackDeps = {
    world,
    tickEvents: new TickEvents(),
    combatSystem: new CombatSystem(),
    infiniteHealth: true,
    onDamageApplied: () => {},
    combatSupplies,
    lookupItemStats: () => null,
    random: options.random ?? (() => 0),
  };
  deps.tickEvents.setTick(TICK);
  const fire = () => {
    processPlayerAutoAttack(player, deps);
    return deps.tickEvents.flush().filter((event) => isCoreEvent(event, 'attack_started'));
  };
  return { player, npc, world, deps, fire };
}

const ICE_BARRAGE = { name: 'Ice Barrage', spellbook: 'ancient' } as const;
const UNDEAD_GRASP = { name: 'Undead Grasp', spellbook: 'arceuus' } as const;

describe('Frostweaver', () => {
  it('follows a landed Ice Barrage with an instant jab, keeping the cast’s five-tick delay', () => {
    const { fire, world, deps } = fixture({ spell: ICE_BARRAGE });

    const started = fire();

    expect(started).toMatchObject([
      { style: 'magic', spellId: 'Ice Barrage', weaponId: BLUE_MOON_SPEAR },
      { style: 'melee', attackKind: 'melee_stab', weaponId: BLUE_MOON_SPEAR, usingSpecialAttack: false },
    ]);
    expect(world.pendingHits.map((hit) => [hit.style, hit.impactTick - TICK])).toContainEqual(['melee', 1]);
    expect(deps.combatSystem.getNextAttackTick('player')).toBe(TICK + 5);
  });

  it.each([
    // A 30% draw is under Grasp's 50% but not Ice's 20% (/w/Blue_Moon_armour § Set effect).
    { spell: UNDEAD_GRASP, jabs: 1 },
    { spell: ICE_BARRAGE, jabs: 0 },
  ])('rolls its chance per spell family: $spell.name', ({ spell, jabs }) => {
    const { fire } = fixture({ spell, random: () => 0.3 });

    expect(fire().filter((event) => event.style === 'melee')).toHaveLength(jabs);
  });

  it.each([
    ['without the full set', { fullSet: false }],
    ['two tiles from the target', { targetAt: [10, 7] as [number, number] }],
    // The 30% draw splashes a cast with almost no chance to land, and would trigger Grasp's 50%.
    ['after a cast that splashes', { targetDefence: 5000 }],
  ])('makes no jab %s', (_case, options) => {
    const { fire } = fixture({ spell: UNDEAD_GRASP, random: () => 0.3, ...options });

    expect(fire().map((event) => event.style)).toEqual(['magic']);
  });

  it('reaches a diagonal target', () => {
    const { fire } = fixture({ spell: UNDEAD_GRASP, targetAt: [11, 6] });

    expect(fire().map((event) => event.style)).toEqual(['magic', 'melee']);
  });
});

describe('Break Shackles', () => {
  it('waits through a cast, armed and unspent, then fires on the next melee attack', () => {
    const { fire, player, world, deps } = fixture({ spell: UNDEAD_GRASP, random: () => 0.9 });
    player.isSpecialAttackActive = true;

    expect(fire()).toMatchObject([{ style: 'magic', usingSpecialAttack: false }]);
    expect(player.isSpecialAttackActive).toBe(true);
    expect(player.specialAttack.energy).toBe(100);

    player.selectedAttackStyleIndex = FEND;
    world.tick = TICK + 5;
    deps.tickEvents.setTick(world.tick);
    expect(fire()).toMatchObject([{ style: 'melee', attackKind: 'melee_crush', usingSpecialAttack: true }]);
    expect(player.isSpecialAttackActive).toBe(false);
    expect(player.specialAttack.energy).toBe(50);
  });

  it('is refused without the full set: an ordinary swing, no energy spent', () => {
    const { fire, player } = fixture({ styleIndex: JAB, fullSet: false });
    player.isSpecialAttackActive = true;

    expect(fire()).toMatchObject([{ style: 'melee', usingSpecialAttack: false }]);
    expect(player.isSpecialAttackActive).toBe(false);
    expect(player.specialAttack.energy).toBe(100);
  });

  it('ends the bind it scaled from when its hit lands', () => {
    const { fire, player, npc, world, deps } = fixture({ styleIndex: FEND });
    // An Ice Barrage cast on tick 9 holds [10, 42).
    npc.debuffs = { boundFromTick: TICK, boundUntilTick: TICK + 32 };
    player.isSpecialAttackActive = true;

    fire();
    const [hit] = world.pendingHits;
    expect(hit?.postHitEffects).toEqual([{ effect: 'unbind' }]);
    expect(player.specialAttack.energy).toBe(50);
    expect(deps.combatSystem.getNextAttackTick('player')).toBe(TICK + 5);
  });
});
