import { afterEach, describe, expect, it } from 'vitest';
import { RUNE } from '../../../../data/spellRunes';
import { createEmptyCombatSupplies } from '../../../../types/encounterLoadout';
import { createEmptyStats } from '../../../../types/equipmentStats';
import type { NpcActor } from '../../../actors/NpcActor';
import type { PlayerActor } from '../../../actors/PlayerActor';
import { setArenaConfig } from '../../../constants';
import type { EncounterEngineRules } from '../../../encounters/types';
import { TickEvents } from '../../../events/TickEvents';
import { type GameEvent, isCoreEvent } from '../../../events/types';
import { WorldState } from '../../../WorldState';
import { CombatSystem, type DamageAppliedInfo } from '../../CombatSystem';
import { HALBERD_SWEEP_MAX_TARGETS, halberdSweepArea, selectHalberdSweepTargets } from '../halberdSweep';
import { AMULET_OF_BLOOD_FURY, BLOOD_FURY_SPOTANIM } from '../onHitPassives';
import type { PlayerAutoAttackDeps } from '../PlayerAutoAttackSystem';
import { processPlayerAutoAttack } from '../PlayerAutoAttackSystem';
import { selectPlayerAttackProfile } from '../playerAttackProfileSelection';
import { getSpecialAttackDef } from '../specialAttacks/registry';
import { baselineNpc, baselinePlayer } from './playerAttackActors';

const DRAGON_HALBERD = 3204;
const DRAGON_HALBERD_CR = 28049;
const CRYSTAL_HALBERD = 23987;
const CRYSTAL_HALBERD_NEW = 24125;
const SWIPE = 1;
const TICK = 10;
afterEach(() => setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true));

function npc(id: string, position: [number, number], size = 1): NpcActor {
  return baselineNpc(id, position, { size });
}

function wielder(weaponId: number): PlayerActor {
  return baselinePlayer({
    isSpecialAttackActive: true,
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
    attackTarget: 'primary',
    selectedAttackStyleIndex: SWIPE,
  });
}

function sweep(
  weaponId: number,
  npcs: readonly NpcActor[],
  options: {
    readonly encounterRules?: EncounterEngineRules;
    readonly manualCastSpell?: string;
    readonly amulet?: number;
    readonly hp?: number;
    /** 0, the default, lands every accuracy roll. */
    readonly random?: () => number;
  } = {},
) {
  const { encounterRules, manualCastSpell } = options;
  setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  const player = wielder(weaponId);
  if (options.amulet !== undefined) player.equipment.amulet = options.amulet;
  if (options.hp !== undefined) {
    player.vitals.hp = options.hp;
    player.stats.hitpoints.current = options.hp;
  }
  if (manualCastSpell !== undefined) {
    player.manualCastSpell = manualCastSpell;
    player.inventory[0] = { id: RUNE.air, quantity: 100 };
    player.inventory[1] = { id: RUNE.fire, quantity: 100 };
    player.inventory[2] = { id: RUNE.chaos, quantity: 100 };
  }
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
    random: options.random ?? (() => 0),
  };
  deps.tickEvents.setTick(TICK);
  processPlayerAutoAttack(player, deps);
  const events: readonly GameEvent[] = deps.tickEvents.flush();
  return {
    player,
    world,
    deps,
    events,
    started: events.find((event) => isCoreEvent(event, 'attack_started')),
    hits: world.pendingHits.map((hit) => ({ targetId: hit.targetId, impactTick: hit.impactTick })),
    styles: world.pendingHits.map((hit) => hit.style),
    damages: world.pendingHits.map((hit) => hit.rolledDamage),
  };
}

describe('Sweep, the halberd special', () => {
  it('belongs to the dragon and crystal halberds, their (cr) and new copies, and nothing else', () => {
    for (const id of [DRAGON_HALBERD, DRAGON_HALBERD_CR, CRYSTAL_HALBERD, CRYSTAL_HALBERD_NEW]) {
      expect(getSpecialAttackDef(id)?.profile).toBe('sweep');
    }
    for (const id of [23989, 29796, 3202, 23986]) expect(getSpecialAttackDef(id)?.profile).toBeUndefined();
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

  // Each other target's landed hitsplats roll the amulet of blood fury too, and show its graphic on
  // that target: here the primary is forced to miss (an encounter refusal) and both others land.
  it('rolls the amulet of blood fury on each swept target that is hit, not only the primary', () => {
    const { player, events } = sweep(
      DRAGON_HALBERD,
      [npc('primary', [10, 7]), npc('west', [9, 7]), npc('east', [11, 7])],
      {
        encounterRules: { validateAttack: (_kind, targetId) => targetId !== 'primary' } as EncounterEngineRules,
        amulet: AMULET_OF_BLOOD_FURY,
        hp: 50,
        // Below the 20% proc chance and every accuracy chance, and high enough to roll damage.
        random: () => 0.19,
      },
    );

    const graphics = events.flatMap((event) =>
      isCoreEvent(event, 'npc_graphic_applied') && event.spotAnimId === BLOOD_FURY_SPOTANIM.spotAnimId
        ? [event.targetId]
        : [],
    );
    expect(graphics).toEqual(['west', 'east']);
    expect(player.vitals.hp).toBeGreaterThan(50);
    expect(player.stats.hitpoints.current).toBe(player.vitals.hp);
  });

  // A landed hit deals at least 1, so a rolled 0 that lands still rolls the amulet (its graphic shows;
  // 30% of 1 heals nothing); a hit an encounter damps to 0 deals nothing and does not roll.
  it.each([
    ['an accurate rolled 0', 1, ['west']],
    ['a hit damped to 0', 0, []],
  ] as const)('rolls blood fury on %s on a swept target only when it deals damage', (_case, multiplier, graphics) => {
    const { events } = sweep(DRAGON_HALBERD, [npc('primary', [10, 7]), npc('west', [9, 7])], {
      encounterRules: {
        validateAttack: (_kind, targetId) => targetId !== 'primary',
        outgoingDamageMultiplier: multiplier,
      } as EncounterEngineRules,
      amulet: AMULET_OF_BLOOD_FURY,
      hp: 50,
      // Lands every roll, rolls 0 damage, and procs.
      random: () => 0,
    });

    expect(
      events.flatMap((event) =>
        isCoreEvent(event, 'npc_graphic_applied') && event.spotAnimId === BLOOD_FURY_SPOTANIM.spotAnimId
          ? [event.targetId]
          : [],
      ),
    ).toEqual(graphics);
  });

  it('never lowers Hitpoints boosted above the maximum with a blood fury heal', () => {
    const { player } = sweep(DRAGON_HALBERD, [npc('primary', [10, 7]), npc('west', [9, 7])], {
      amulet: AMULET_OF_BLOOD_FURY,
      hp: 110,
      random: () => 0.19,
    });

    expect(player.vitals.hp).toBe(110);
  });

  // The HUD sums the expected damage booked on each history entry: a large target swept beside a 1x1
  // one takes two hits, and is booked its whole expected damage once, on the first, as the primary is.
  it("books a swept large target's expected damage once, not on each of its two hits", () => {
    const { world, deps } = sweep(DRAGON_HALBERD, [npc('primary', [10, 7]), npc('large', [11, 7], 2)]);
    const history: DamageAppliedInfo[] = [];
    world.tick = TICK + 1;
    deps.combatSystem.processPendingHits(world, {
      events: deps.tickEvents,
      infiniteHealth: true,
      onDamageApplied: (info) => history.push(info),
    });

    const large = history.filter((entry) => entry.targetId === 'large');
    expect(large).toHaveLength(2);
    expect(large.map((entry) => entry.expectedHit !== undefined)).toEqual([true, false]);
    expect(large[0]?.expectedHit).toBeGreaterThan(0);
  });

  it('hits only its target in single combat', () => {
    const { hits } = sweep(DRAGON_HALBERD, [npc('primary', [10, 7]), npc('west', [9, 7])], {
      encounterRules: { multiCombat: false } as EncounterEngineRules,
    });

    expect(hits.map(({ targetId }) => targetId)).toEqual(['primary']);
  });
});

describe('a weapon special armed through a manual spell', () => {
  // Fire Bolt from 8 tiles: the spell is cast as an ordinary one, and the special is held, unspent and
  // still armed, for the next attack it rides on (`SpecialAttackDef.attackType`).
  it.each([
    [DRAGON_HALBERD, 'the melee Sweep'],
    [11785, "the Armadyl crossbow's ranged Armadyl Eye, with no bolts"],
    // A magic special is held too: only Condemn replaces a manual spell.
    [22516, "the Dawnbringer's magic Pulsate"],
  ])('holds %i (%s) and casts the spell alone', (weaponId) => {
    const { player, started, hits, styles, damages } = sweep(
      weaponId,
      [npc('primary', [10, 13]), npc('west', [9, 13]), npc('east', [11, 13])],
      // The highest roll: a Fire Bolt's own max, never a special's.
      { manualCastSpell: 'Fire Bolt', random: () => 0.999 },
    );

    expect(started).toMatchObject({ targetId: 'primary', usingSpecialAttack: false, spellId: 'Fire Bolt' });
    expect(hits.map(({ targetId }) => targetId)).toEqual(['primary']);
    expect(styles).toEqual(['magic']);
    expect(damages[0]).toBeLessThanOrEqual(12);
    expect(player.specialAttack.energy).toBe(100);
    expect(player.isSpecialAttackActive).toBe(true);
  });
});
