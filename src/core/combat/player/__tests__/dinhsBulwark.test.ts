import { afterEach, describe, expect, it } from 'vitest';
import { CollisionFlag } from '../../../../rs/collision/CollisionFlag';
import type { CollisionMap } from '../../../../rs/collision/WalkabilityAnalyzer';
import { getWeaponCategoryKey } from '../../../../types/attackStyles';
import { createEmptyCombatSupplies } from '../../../../types/encounterLoadout';
import { createEmptyStats } from '../../../../types/equipmentStats';
import type { Coordinate } from '../../../../types/simulation';
import type { NpcActor } from '../../../actors/NpcActor';
import { setArenaConfig } from '../../../constants';
import type { EncounterEngineRules } from '../../../encounters/types';
import { TickEvents } from '../../../events/TickEvents';
import { WorldState } from '../../../WorldState';
import { CombatSystem } from '../../CombatSystem';
import { npcFormulaActor } from '../../npcAttackRequest';
import {
  advanceNpcRegeneration,
  initializeNpcHitpointRegen,
  NPC_HITPOINT_REGEN_INTERVAL_TICKS,
} from '../../npcRegeneration';
import { weaponAttackGap } from '../../weaponAttackGap';
import {
  applyBulwarkBlock,
  BULWARK_STANCE_DELAY_TICKS,
  bulwarkAttackRefusal,
  bulwarkStrengthBonus,
  selectShieldBashTargets,
  updateBulwarkBlock,
} from '../dinhsBulwark';
import { planFirstPartyPlayerAttack } from '../firstPartyPlayerAttack';
import { processPlayerAutoAttack } from '../PlayerAutoAttackSystem';
import { selectPlayerAttackProfile } from '../playerAttackProfileSelection';
import { applySpecialAttackEffects } from '../specialAttacks/postHitEffects';
import { baselineNpc, baselinePlayer } from './playerAttackActors';

const BULWARK = 21015;
const BLAZING_BULWARK = 28682;
const WHIP = 4151;
const PUMMEL = 0;
const BLOCK = 1;
const TICK = 10;
/** The bulwark's own bonuses (/w/Dinh's_bulwark, rev 15445034). */
const BULWARK_STATS = {
  ...createEmptyStats(),
  attackCrush: 124,
  defenceStab: 106,
  defenceSlash: 109,
  defenceCrush: 109,
  defenceMagic: -10,
  defenceRanged: 148,
  meleeStrength: 38,
  attackSpeed: 5,
};

afterEach(() => setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true));

function wearer(styleIndex: number, overrides: Parameters<typeof baselinePlayer>[0] = {}) {
  return baselinePlayer({
    equipment: { weapon: BULWARK },
    equipmentStats: BULWARK_STATS,
    attackTarget: 'primary',
    selectedAttackStyleIndex: styleIndex,
    ...overrides,
  });
}

function beside(player: { position: readonly number[] }, id: string, dx: number, dy = 0, size = 1): NpcActor {
  return baselineNpc(id, [player.position[0] + dx, player.position[1] + dy], { size });
}

function attack(
  player: ReturnType<typeof wearer>,
  npcs: readonly NpcActor[],
  encounterRules?: EncounterEngineRules,
  random = () => 0,
) {
  setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  const world = new WorldState();
  world.tick = TICK;
  world.actors.set(player.id, player);
  for (const npc of npcs) world.actors.set(npc.id, npc);
  const tickEvents = new TickEvents();
  tickEvents.setTick(TICK);
  const combatSystem = new CombatSystem();
  processPlayerAutoAttack(player, {
    world,
    tickEvents,
    combatSystem,
    infiniteHealth: true,
    onDamageApplied: () => {},
    combatSupplies: createEmptyCombatSupplies(),
    ...(encounterRules === undefined ? {} : { encounterRules }),
    lookupItemStats: () => null,
    random,
  });
  return { world, events: tickEvents.flush(), nextAttackTick: combatSystem.getNextAttackTick(player.id) };
}

describe("Dinh's bulwark on Pummel", () => {
  it('adds Strength from the worn defence, and nothing under an average of 314', () => {
    const even = (average: number) =>
      bulwarkStrengthBonus({
        defenceStab: average,
        defenceSlash: average,
        defenceCrush: average,
        defenceRanged: average,
      });
    expect(even(100)).toBe(0);
    expect(even(314)).toBe(0);
    expect(even(317)).toBe(1);
    expect(even(500)).toBe(62);
  });

  it('raises the max hit by that bonus, for the ornament too but no other weapon', () => {
    const stats = { ...BULWARK_STATS, defenceStab: 500, defenceSlash: 500, defenceCrush: 500, defenceRanged: 500 };
    const maxHit = (weapon: number, equipmentStats: typeof stats) => {
      const player = wearer(PUMMEL, { equipment: { weapon }, equipmentStats });
      const plan = planFirstPartyPlayerAttack({
        player,
        target: beside(player, 'primary', 1),
        formulaStyle: 'melee_crush',
        resources: { kind: 'none' } as never,
        attackSpeedTicks: 5,
        delivery: { style: 'melee', attackKind: 'melee_crush', impactDelayTicks: 1 },
        application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
        manualCast: false,
        isSpecialAttack: false,
        standardAccuracyMode: 'single_roll',
      });
      if (plan === null || plan.kind === 'unsupported') throw new Error('no plan');
      return plan.diagnostics?.baseMaxHit;
    };
    const withBonus = maxHit(WHIP, { ...stats, meleeStrength: 38 + 62 });
    expect(maxHit(BULWARK, stats)).toBe(withBonus);
    expect(maxHit(BLAZING_BULWARK, stats)).toBe(withBonus);
    expect(maxHit(WHIP, stats)).toBeLessThan(withBonus ?? 0);
  });

  it('attacks every 5 ticks', () => {
    const player = wearer(PUMMEL);
    expect(attack(player, [beside(player, 'primary', 1)]).nextAttackTick).toBe(TICK + 5);
  });

  it('refuses a combat spell, and no other weapon does', () => {
    expect(bulwarkAttackRefusal(wearer(PUMMEL, { manualCastSpell: 'Fire Bolt' }), TICK)).toBe('message');
    expect(bulwarkAttackRefusal(wearer(PUMMEL), TICK)).toBeUndefined();
    const whip = wearer(PUMMEL, { equipment: { weapon: WHIP }, manualCastSpell: 'Fire Bolt' });
    expect(bulwarkAttackRefusal(whip, TICK)).toBeUndefined();
  });
});

describe("Dinh's bulwark on Block", () => {
  it('takes a fifth off damage from 8 ticks after it goes up, and restarts once it has come down', () => {
    const player = wearer(BLOCK);
    expect(applyBulwarkBlock(50, player, TICK)).toBe(50);
    updateBulwarkBlock(player, TICK);
    updateBulwarkBlock(player, TICK + 1);
    const ready = TICK + BULWARK_STANCE_DELAY_TICKS;
    expect(applyBulwarkBlock(50, player, ready - 1)).toBe(50);
    expect(applyBulwarkBlock(50, player, ready)).toBe(40);
    expect(applyBulwarkBlock(13, player, ready)).toBe(10);

    player.equipment = { weapon: WHIP };
    expect(applyBulwarkBlock(50, player, ready)).toBe(50);
    updateBulwarkBlock(player, ready);
    player.equipment = { weapon: BULWARK };
    updateBulwarkBlock(player, ready + 1);
    expect(applyBulwarkBlock(50, player, ready + 8)).toBe(50);
    expect(applyBulwarkBlock(50, player, ready + 9)).toBe(40);
  });
});

describe('Shield Bash', () => {
  const armed = () => wearer(PUMMEL, { isSpecialAttackActive: true });

  it('hits the clicked target twice and the others around the player once, a tick after the swing', () => {
    const player = armed();
    const npcs = [
      beside(player, 'near', -5, 5),
      beside(player, 'primary', 1),
      beside(player, 'far', 6),
      beside(player, 'large', -5, 0, 4),
      beside(player, 'overhanging', -6, 0, 4),
    ];
    const { world } = attack(player, npcs);
    const hits = world.pendingHits.map(({ targetId, impactTick }) => [targetId, impactTick]);
    expect(hits).toHaveLength(4);
    expect(hits.filter(([id]) => id === 'primary')).toHaveLength(2);
    expect(hits).toEqual(
      expect.arrayContaining([
        ['near', TICK + 1],
        ['large', TICK + 1],
      ]),
    );
    expect(hits.every(([, tick]) => tick === TICK + 1)).toBe(true);
    expect(player.specialAttack.energy).toBe(50);

    const drains = world.pendingHits.filter((hit) =>
      hit.postHitEffects?.some(({ effect }) => effect === 'drain_highest_offensive'),
    );
    expect(drains.map((hit) => hit.targetId).sort()).toEqual(['large', 'near', 'primary']);
  });

  // docs/research/dinhs-bulwark.md: once on 4 of 4 with no other enemy to hit.
  it('hits a target alone once, in multicombat too', () => {
    const player = armed();
    const { world } = attack(player, [beside(player, 'primary', 1), beside(player, 'far', 6)]);
    expect(world.pendingHits.map((hit) => hit.targetId)).toEqual(['primary']);
  });

  it('hits its target once, and no one else, outside multicombat', () => {
    const player = armed();
    const { world } = attack(player, [beside(player, 'primary', 1), beside(player, 'near', 2)], { multiCombat: false });
    expect(world.pendingHits.map((hit) => hit.targetId)).toEqual(['primary']);
  });

  const bash = (player: ReturnType<typeof wearer>, primary: NpcActor, npcs: readonly NpcActor[]) => {
    const { others, primaryDoubled } = selectShieldBashTargets(
      player.position,
      primary,
      [...npcs, primary],
      TICK,
      () => true,
    );
    return { others: others.map((npc) => npc.id), primaryDoubled };
  };
  /** Gives the NPC a past: on `before` up to the tick it arrived where it stands. */
  const arrived = (npc: NpcActor, tick: number, before: Coordinate = [0, 0]): NpcActor => {
    npc.history.set(tick - 1, before);
    for (let at = tick; at <= TICK; at++) npc.history.set(at, npc.position);
    return npc;
  };

  // The player stands at [10, 5]: map areas start at x 8 and 16, and at y 0 and 8.
  it('hits 9 enemies, the clicked one twice, or 10 once each when 9 others come before the clicked one', () => {
    const player = armed();
    const crowd = Array.from({ length: 12 }, (_, index) => beside(player, `npc-${index}`, 2));
    const among = bash(
      player,
      arrived(beside(player, 'primary', 1), TICK),
      crowd.map((npc) => arrived(npc, TICK - 3)),
    );
    expect(among.others).toHaveLength(8);
    expect(among.primaryDoubled).toBe(true);

    const primary = arrived(beside(player, 'primary', 1), TICK - 5);
    const after = bash(
      player,
      primary,
      crowd.map((npc) => arrived(npc, TICK - 3)),
    );
    expect(after.others).toHaveLength(9);
    expect(after.primaryDoubled).toBe(false);

    const { world } = attack(player, [...crowd, primary]);
    const targets = world.pendingHits.map((hit) => hit.targetId);
    expect(targets).toHaveLength(10);
    expect(new Set(targets).size).toBe(10);
  });

  it('takes map areas from the east, then the north, whatever the tile', () => {
    const player = armed();
    const at = (id: string, count: number, x: number, y: number) =>
      Array.from({ length: count }, (_, index) => baselineNpc(`${id}-${index}`, [x, y]));
    // More than 9 in the east, so its northern area and the easternmost tiles compete for the places.
    const npcs = [...at('south-east', 10, 15, 7), ...at('north-east', 3, 8, 8), ...at('north-west', 3, 7, 10)];
    const { others } = bash(player, arrived(beside(player, 'primary', 1), TICK - 9), npcs);
    const count = (id: string) => others.filter((other) => other.startsWith(id)).length;
    expect([count('north-east'), count('south-east'), count('north-west')]).toEqual([3, 6, 0]);
  });

  // docs/research/dinhs-bulwark.md, policy: its second hit is the area's, which does not reach it.
  it('hits a large clicked target once when its south-west tile is out of the area', () => {
    const player = armed();
    const { world } = attack(player, [beside(player, 'primary', -6, 0, 6), beside(player, 'near', 2)]);
    expect(world.pendingHits.map((hit) => hit.targetId).sort()).toEqual(['near', 'primary']);
  });

  it('takes the newest arrival in an area first, a return to it included', () => {
    const player = armed();
    const settled = Array.from({ length: 9 }, (_, index) => arrived(beside(player, `npc-${index}`, 2), TICK - 4));
    const primary = arrived(beside(player, 'primary', 1), TICK);
    const returned = beside(player, 'returned', -2);
    for (let at = 0; at <= TICK; at++) returned.history.set(at, at === TICK - 3 ? [7, 5] : [8, 5]);
    expect(bash(player, primary, [...settled, returned]).others[0]).toBe('returned');

    // Moving about inside the area is not a new arrival.
    const wandered = beside(player, 'wandered', -2);
    for (let at = 0; at <= TICK; at++) wandered.history.set(at, [8 + (at % 2), 5]);
    expect(bash(player, primary, [...settled, wandered]).others).not.toContain('wandered');
  });

  it('takes the last to spawn first of those that arrived together', () => {
    const player = armed();
    const world = new WorldState();
    const npcs = Array.from({ length: 10 }, (_, index) => beside(player, `npc-${index}`, 2));
    for (const npc of npcs) world.registerNpc(npc);
    expect(bash(player, arrived(beside(player, 'primary', 1), TICK - 1), npcs).others).toEqual(
      [9, 8, 7, 6, 5, 4, 3, 2, 1].map((index) => `npc-${index}`),
    );
  });

  it('gives no place to an enemy already dead', () => {
    const player = armed();
    const dead = Array.from({ length: 9 }, (_, index) =>
      baselineNpc(`dead-${index}`, [12, 5], { alive: false, vitals: { hp: 0, maxHp: 8 } }),
    );
    const { world } = attack(player, [...dead, beside(player, 'primary', 1), beside(player, 'near', -4)]);
    expect(world.pendingHits.map((hit) => hit.targetId).sort()).toEqual(['near', 'primary', 'primary']);
  });

  /**
   * A solo Nylocas room on Blert, t246 (https://blert.io/raids/tob/f62f7efc-e587-4468-a504-726559d0b576/nylocas):
   * each visible live Nylocas in reach, by tile, size and the tick it entered its 8x8 map area (235 for
   * any that were there by then). Of the melee ones, `hit` lost hitpoints on t247 and `spared` did not; the clicked one did too.
   */
  it('hits whom a recorded swing hit, with the clicked one tenth in line', () => {
    const rows: readonly (readonly [id: string, x: number, y: number, size: number, arrival: number])[] = [
      ['hit-1', 3300, 4248, 2, 242],
      ['hit-2', 3296, 4243, 1, 243],
      ['ranged-1', 3297, 4247, 1, 242],
      ['hit-3', 3299, 4244, 1, 235],
      ['magic-1', 3299, 4243, 1, 235],
      ['hit-4', 3299, 4245, 1, 235],
      ['hit-5', 3298, 4244, 2, 235],
      ['hit-6', 3300, 4245, 1, 235],
      ['hit-7', 3290, 4247, 2, 246],
      ['ranged-2', 3290, 4245, 1, 238],
      ['spared-1', 3295, 4245, 1, 235],
      ['spared-2', 3292, 4244, 1, 235],
    ];
    const recorded = (id: string, x: number, y: number, size: number, arrival: number): NpcActor => {
      const npc = baselineNpc(id, [x, y], { size });
      for (let at = arrival; at <= 246; at++) npc.history.set(at, [x, y]);
      return npc;
    };
    const primary = recorded('primary', 3295, 4243, 1, 243);
    const { others, primaryDoubled } = selectShieldBashTargets(
      [3295, 4244],
      primary,
      [primary, ...rows.map((row) => recorded(...row))],
      246,
      () => true,
    );
    expect(others.map((npc) => npc.id).sort()).toEqual(
      rows
        .slice(0, 9)
        .map(([id]) => id)
        .sort(),
    );
    expect(primaryDoubled).toBe(false);
  });

  it('does not reach behind a wall', () => {
    const player = armed();
    const [x, y] = player.position;
    const collisionMap = {
      getFlag: (tileX: number, tileY: number) =>
        tileX === x + 2 && tileY === y ? CollisionFlag.OBJECT_PROJECTILE_BLOCKER : 0,
    } as CollisionMap;
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap }, true);
    const npcs = [beside(player, 'behind', 3), beside(player, 'open', -3)];
    expect(bash(player, beside(player, 'primary', 0, 1), npcs).others).toEqual(['open']);
  });

  it('has 20% more accuracy and no more damage', () => {
    expect(selectPlayerAttackProfile({ weaponId: BULWARK, targetSize: 1, isSpecialAttack: true })).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'base' },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 6, denominator: 5 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  it.each([
    {
      levels: { attack: 200, strength: 200, ranged: 200, magic: 200 },
      drained: { attackDrain: 10, strengthDrain: 10 },
    },
    { levels: { attack: 100, strength: 200, ranged: 200, magic: 200 }, drained: { strengthDrain: 10 } },
    { levels: { attack: 1, strength: 1, ranged: 200, magic: 200 }, drained: { rangedDrain: 10 } },
    { levels: { attack: 1, strength: 1, ranged: 1, magic: 210 }, drained: { magicDrain: 10 } },
  ])('drains 5% of the highest offensive stat: $drained', ({ levels, drained }) => {
    const player = armed();
    const npc = beside(player, 'primary', 1);
    if (npc.formulaStats === undefined) throw new Error('fixture needs stats');
    npc.formulaStats = { ...npc.formulaStats, levels: { ...npc.formulaStats.levels, ...levels } };
    applySpecialAttackEffects(player, npc, 5, [{ effect: 'drain_highest_offensive', percent: 5 }], TICK);
    expect(npc.debuffs).toEqual(drained);
  });

  it('drains what an earlier bash left, never below the floor, and the levels come back', () => {
    const player = armed();
    const npc = beside(player, 'primary', 1);
    if (npc.formulaStats === undefined) throw new Error('fixture needs stats');
    npc.formulaStats = {
      ...npc.formulaStats,
      levels: { ...npc.formulaStats.levels, attack: 1, strength: 1, ranged: 200, magic: 1 },
    };
    const bash = () =>
      applySpecialAttackEffects(player, npc, 5, [{ effect: 'drain_highest_offensive', percent: 5 }], TICK);
    bash();
    bash();
    expect(npc.debuffs).toEqual({ rangedDrain: 19 });
    expect(npcFormulaActor(npc)?.levels.ranged).toBe(181);

    initializeNpcHitpointRegen(npc, TICK);
    advanceNpcRegeneration(npc, TICK + 1 + NPC_HITPOINT_REGEN_INTERVAL_TICKS);
    expect(npcFormulaActor(npc)?.levels.ranged).toBe(182);

    npc.debuffs = {};
    npc.attackStrengthDrainFloor = 195;
    npc.formulaStats = { ...npc.formulaStats, levels: { ...npc.formulaStats.levels, attack: 200, strength: 200 } };
    bash();
    expect(npc.debuffs).toEqual({ attackDrain: 5, strengthDrain: 5 });
  });

  it('takes the bonuses of worn gear before its own accuracy, on one hit or two', () => {
    const profile = (shieldBashDoubled: boolean) =>
      selectPlayerAttackProfile({
        weaponId: BLAZING_BULWARK,
        headId: 11865,
        bodyId: 24420,
        legsId: 24421,
        formulaStyle: 'melee_crush',
        targetSize: 1,
        isSpecialAttack: true,
        targetSlayerTaskEligible: true,
        shieldBashDoubled,
      });
    const slayer = { numerator: 7, denominator: 6 };
    const inquisitor = { numerator: 1020, denominator: 1000 };
    const accuracy = { kind: 'standard', attackRollStages: [slayer, inquisitor, { numerator: 6, denominator: 5 }] };
    expect(profile(false)).toMatchObject({
      maxHit: { kind: 'staged', stages: [slayer, inquisitor] },
      hit: { accuracy },
    });
    expect(profile(true)).toMatchObject({ kind: 'independentMultiHit', accuracy });
    expect(profile(true)).toMatchObject({
      maxHit: { kind: 'staged', stages: expect.arrayContaining([slayer, inquisitor]) },
    });
  });

  it('misses a clicked enemy the encounter protects with both hits, and still hits the others', () => {
    const player = armed();
    const { world } = attack(player, [beside(player, 'primary', 1), beside(player, 'near', 2)], {
      validateAttack: (_kind, targetId) => targetId !== 'primary',
    });
    expect(world.pendingHits.map((hit) => [hit.targetId, hit.accuracySucceeded]).sort()).toEqual([
      ['near', true],
      ['primary', false],
      ['primary', false],
    ]);
  });
});

it.each([BULWARK, BLAZING_BULWARK])('gives bulwark %i its own attack and category', (weaponId) => {
  expect(weaponAttackGap(weaponId)).toBeUndefined();
  expect(getWeaponCategoryKey(weaponId)).toBe('bulwark');
});
