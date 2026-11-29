import { afterEach, describe, expect, it } from 'vitest';
import { createEmptyCombatSupplies } from '../../../../types/encounterLoadout';
import { createEmptyStats } from '../../../../types/equipmentStats';
import { createDefaultSpecialAttack } from '../../../../types/playerState';
import type { NpcActor } from '../../../actors/NpcActor';
import type { PlayerActor } from '../../../actors/PlayerActor';
import { setArenaConfig } from '../../../constants';
import type { EncounterEngineRules } from '../../../encounters/types';
import { TickEvents } from '../../../events/TickEvents';
import { type GameEvent, isCoreEvent } from '../../../events/types';
import { WorldState } from '../../../WorldState';
import { CombatSystem } from '../../CombatSystem';
import {
  HALBERD_SWEEP_MAX_TARGETS,
  halberdSweepArea,
  isHalberdSweep,
  selectHalberdSweepTargets,
} from '../halberdSweep';
import type { PlayerAutoAttackDeps } from '../PlayerAutoAttackSystem';
import { processPlayerAutoAttack } from '../PlayerAutoAttackSystem';
import { selectPlayerAttackProfile } from '../playerAttackProfileSelection';

const DRAGON_HALBERD = 3204;
const DRAGON_HALBERD_CR = 28049;
const CRYSTAL_HALBERD = 23987;
const CRYSTAL_HALBERD_NEW = 24125;
const SWIPE = 1;
const TICK = 10;
const STATS = {
  levels: { attack: 1, strength: 1, defence: 1, ranged: 1, magic: 1 },
  offensive: { atk: 0, ranged: 0, magic: 0, str: 0, rangedStr: 0, magicStr: 0 },
  defensive: { stab: 0, slash: 0, crush: 0, rangedLight: 0, rangedStandard: 0, rangedHeavy: 0, magic: 0 },
} satisfies NonNullable<NpcActor['formulaStats']>;

afterEach(() => setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true));

function npc(id: string, position: [number, number], size = 1): NpcActor {
  return {
    id,
    kind: 'npc',
    alive: true,
    position,
    previousPosition: position,
    facing: 0,
    size,
    vitals: { hp: 1000, maxHp: 1000 },
    combat: { attackSpeed: 4, attackStyle: 'melee', attackRange: 1, nextActionTick: 0, targetId: null, animations: {} },
    npcTypeId: 1,
    formulaStats: STATS,
  } as NpcActor;
}

function wielder(weaponId: number): PlayerActor {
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
    combatTimers: {
      saturatedHeartCooldownTicks: 0,
      markOfDarknessCooldownTicks: 0,
      markOfDarknessActiveTicks: 0,
      statBoostDecayTick: 100,
    },
    inventory: Array(28).fill(null),
    combatSupplies: createEmptyCombatSupplies(),
    isRunEnabled: true,
    isSpecialAttackActive: true,
    runEnergy: { energy: 10000 },
    ctrlClickOverride: false,
    equipment: { weapon: weaponId },
    // The dragon halberd's cache bonuses, speed and reach.
    equipmentStats: {
      ...createEmptyStats(),
      attackStab: 70,
      attackSlash: 95,
      meleeStrength: 89,
      attackSpeed: 7,
      attackRange: 2,
    },
    cooldownTracks: { food: 0, potion: 0, combo_food: 0 },
    pendingInputOps: [],
    quickPrayersActive: false,
    activeEffects: [],
    attackTarget: 'primary',
    autoAttackPause: null,
    selectedAttackStyleIndex: SWIPE,
    pendingConflictionAttack: null,
    attackInteractionActive: true,
    xpCounters: {},
  } as unknown as PlayerActor;
}

function sweep(weaponId: number, npcs: readonly NpcActor[], encounterRules?: EncounterEngineRules) {
  setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  const player = wielder(weaponId);
  const world = new WorldState();
  world.tick = TICK;
  world.actors.set(player.id, player);
  for (const actor of npcs) world.actors.set(actor.id, actor);
  const deps: PlayerAutoAttackDeps = {
    world,
    tickEvents: new TickEvents(),
    combatSystem: new CombatSystem(),
    infiniteHealth: true,
    onDamageApplied: () => {},
    combatSupplies: createEmptyCombatSupplies(),
    ...(encounterRules === undefined ? {} : { encounterRules }),
    lookupItemStats: () => null,
    // 0 lands every accuracy roll.
    random: () => 0,
  };
  deps.tickEvents.setTick(TICK);
  processPlayerAutoAttack(player, deps);
  const events: readonly GameEvent[] = deps.tickEvents.flush();
  return {
    player,
    started: events.find((event) => isCoreEvent(event, 'attack_started')),
    hits: world.pendingHits.map((hit) => ({ targetId: hit.targetId, impactTick: hit.impactTick })),
  };
}

describe('Sweep, the halberd special', () => {
  it('belongs to the dragon and crystal halberds, their (cr) and new copies, and nothing else', () => {
    for (const id of [DRAGON_HALBERD, DRAGON_HALBERD_CR, CRYSTAL_HALBERD, CRYSTAL_HALBERD_NEW]) {
      expect(isHalberdSweep(id)).toBe(true);
    }
    for (const id of [23989, 29796, 3202, 23986, undefined]) expect(isHalberdSweep(id)).toBe(false);
  });

  it('raises the max hit by 10%, and hits a large target twice, the second at 25% less accuracy', () => {
    const profile = (targetSize: number) =>
      selectPlayerAttackProfile({ weaponId: CRYSTAL_HALBERD, targetSize, isSpecialAttack: true });
    const tenth = { numerator: 11, denominator: 10 };
    expect(profile(1)).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [tenth] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 1, denominator: 1 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
    expect(profile(2)).toEqual({
      kind: 'independentHits',
      maxHit: { kind: 'staged', stages: [tenth] },
      hits: [
        { accuracy: { kind: 'standard' }, damage: { kind: 'uniformToMaxHit' } },
        {
          accuracy: { kind: 'standard', attackRollStages: [{ numerator: 3, denominator: 4 }] },
          damage: { kind: 'uniformToMaxHit' },
        },
      ],
    });
    expect(profile(5)).toEqual(profile(2));
  });

  it('lays its 3x1 area across the line of attack, only around a 1x1 target straight ahead', () => {
    expect(halberdSweepArea([10, 5], { position: [10, 7], size: 1 })).toEqual([
      [9, 7],
      [10, 7],
      [11, 7],
    ]);
    expect(halberdSweepArea([10, 5], { position: [11, 5], size: 1 })).toEqual([
      [11, 4],
      [11, 5],
      [11, 6],
    ]);
    expect(halberdSweepArea([10, 5], { position: [11, 6], size: 1 })).toBeUndefined();
    expect(halberdSweepArea([10, 5], { position: [9, 6], size: 3 })).toBeUndefined();
  });

  it('takes up to nine NPCs besides the target in the area', () => {
    const primary = npc('primary', [10, 7]);
    const crowd = Array.from({ length: 12 }, (_, index) => npc(`n${index}`, [9 + (index % 3), 7]));
    const area = halberdSweepArea([10, 5], primary) ?? [];
    expect(selectHalberdSweepTargets(primary, area, [primary, ...crowd], () => true)).toHaveLength(
      HALBERD_SWEEP_MAX_TARGETS - 1,
    );
  });

  it('sweeps the NPCs beside a 1x1 target for 30% energy, each with its own hit', () => {
    const { player, started, hits } = sweep(DRAGON_HALBERD, [
      npc('primary', [10, 7]),
      npc('west', [9, 7]),
      npc('behind', [10, 8]),
      npc('east', [11, 7]),
      npc('outside', [12, 7]),
    ]);

    expect(started).toMatchObject({ targetId: 'primary', usingSpecialAttack: true, impactDelayTicks: 1 });
    expect(player.specialAttack.energy).toBe(70);
    expect(hits.map(({ targetId }) => targetId)).toEqual(['primary', 'west', 'east']);
  });

  it('hits a large target twice on the same tick and nothing beside it', () => {
    const { hits } = sweep(CRYSTAL_HALBERD, [npc('primary', [9, 6], 3), npc('beside', [12, 6])]);

    expect(hits).toEqual([
      { targetId: 'primary', impactTick: TICK + 1 },
      { targetId: 'primary', impactTick: TICK + 1 },
    ]);
  });

  it('hits only its target in single combat', () => {
    const { hits } = sweep(DRAGON_HALBERD, [npc('primary', [10, 7]), npc('west', [9, 7])], {
      multiCombat: false,
    } as EncounterEngineRules);

    expect(hits.map(({ targetId }) => targetId)).toEqual(['primary']);
  });
});
