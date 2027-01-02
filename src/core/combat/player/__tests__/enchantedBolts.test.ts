import { afterEach, describe, expect, it } from 'vitest';
import type { BoltEffectKind } from '../../../../data/enchantedBolts';
import { createEmptyCombatSupplies } from '../../../../types/encounterLoadout';
import { createEmptyStats } from '../../../../types/equipmentStats';
import { createDefaultStats } from '../../../../types/playerState';
import { createDefaultPrayerState } from '../../../../types/simulation';
import type { NpcActor } from '../../../actors/NpcActor';
import type { PlayerActor } from '../../../actors/PlayerActor';
import { setArenaConfig } from '../../../constants';
import type { EncounterEngineRules, EncounterPlayerAttackStartedInfo } from '../../../encounters/types';
import { TickEvents } from '../../../events/TickEvents';
import { isCoreEvent } from '../../../events/types';
import { WorldState } from '../../../WorldState';
import { CombatSystem } from '../../CombatSystem';
import { type EnchantedBoltInput, enchantedBoltEffect } from '../enchantedBolts';
import type { PlayerAutoAttackDeps } from '../PlayerAutoAttackSystem';
import { processPlayerAutoAttack } from '../PlayerAutoAttackSystem';
import { baselineNpc, baselinePlayer } from './playerAttackActors';

const RUNE_CROSSBOW = 9185;
const ARMADYL_CROSSBOW = 11785;
const ZARYTE_CROSSBOW = 26374;
const ASCENSION_CROSSBOWS = 34681;
const OPAL = 9236;
const JADE = 9237;
const PEARL = 9238;
const TOPAZ = 9239;
const SAPPHIRE = 9240;
const EMERALD = 9241;
const RUBY = 9242;
const DIAMOND = 9243;
const DRAGONSTONE = 9244;
const ONYX = 9245;
const ONYX_ASCENSION = 34708;

// Every value from the bolt's wiki page, docs/research/enchanted-bolts.md.
describe('enchantedBoltEffect', () => {
  const effect = (
    weaponId: number,
    ammoId: number,
    overrides: Partial<EnchantedBoltInput> = {},
    special?: 'armadylEye' | 'evoke',
  ) =>
    enchantedBoltEffect(
      {
        weaponId,
        resources: { kind: 'ammo', source: 'equipped', ammoId },
        targetCurrentHp: 1_000,
        targetRangedLevel: 335,
        playerCurrentHp: 99,
        // 99 on a ranging potion.
        playerRangedLevel: 112,
        ...overrides,
      },
      special,
    );

  it.each([
    // floor(112 / 10), floor(112 / 9).
    { bolt: 'opal', ammoId: OPAL, chance: 0.05, damage: 11, zaryte: 12 },
    // floor(112 / 20), floor(112 / 18).
    { bolt: 'pearl', ammoId: PEARL, chance: 0.06, damage: 5, zaryte: 6 },
  ])('adds the $bolt bonus at $chance, rolled before accuracy', ({ bolt, ammoId, chance, damage, zaryte }) => {
    const hitBonus = { chance, damage, rolledBeforeAccuracy: true };
    expect(effect(RUNE_CROSSBOW, ammoId)).toEqual({ boltEffect: { kind: bolt }, hitBonus });
    expect(effect(ZARYTE_CROSSBOW, ammoId)).toEqual({
      boltEffect: { kind: bolt },
      hitBonus: { ...hitBonus, damage: zaryte },
    });
    // Evoke keeps the ordinary chance rolling first and forces the effect on an accurate roll.
    expect(effect(ZARYTE_CROSSBOW, ammoId, {}, 'evoke').hitBonus).toEqual({
      ...hitBonus,
      damage: zaryte,
      guaranteedOnAccurateHit: true,
    });
    expect(effect(ARMADYL_CROSSBOW, ammoId, {}, 'armadylEye').hitBonus).toEqual({ ...hitBonus, chance: chance * 2 });
  });

  it('raises the pearl bonus against fiery targets', () => {
    const fiery = { targetAttributes: ['fiery'] };
    // floor(112 / 15), floor(112 / 13).
    expect(effect(RUNE_CROSSBOW, PEARL, fiery).hitBonus?.damage).toBe(7);
    expect(effect(ZARYTE_CROSSBOW, PEARL, fiery).hitBonus?.damage).toBe(8);
    expect(effect(RUNE_CROSSBOW, OPAL, fiery).hitBonus?.damage).toBe(11);
  });

  it('adds a fifth of the Ranged level for dragonstone, once the shot is accurate', () => {
    // floor(112 x 20%), floor(112 x 22%).
    expect(effect(RUNE_CROSSBOW, DRAGONSTONE)).toEqual({
      boltEffect: { kind: 'dragonstone' },
      hitBonus: { chance: 0.06, damage: 22 },
    });
    expect(effect(ZARYTE_CROSSBOW, DRAGONSTONE).hitBonus).toEqual({ chance: 0.06, damage: 24 });
    expect(effect(ZARYTE_CROSSBOW, DRAGONSTONE, {}, 'evoke').hitBonus).toEqual({
      chance: 0.06,
      damage: 24,
      guaranteedOnAccurateHit: true,
    });
    expect(effect(ARMADYL_CROSSBOW, DRAGONSTONE, {}, 'armadylEye').hitBonus).toEqual({ chance: 0.12, damage: 22 });
  });

  it('spares a dragon or a fiery target from dragonstone, and nothing else', () => {
    for (const targetAttributes of [['dragon'], ['fiery'], ['dragon', 'fiery']]) {
      expect(effect(RUNE_CROSSBOW, DRAGONSTONE, { targetAttributes }), String(targetAttributes)).toEqual({});
    }
    expect(effect(RUNE_CROSSBOW, DRAGONSTONE, { targetAttributes: ['demon'] })).not.toEqual({});
  });

  it('rolls onyx to 120% of the max hit, 132% with the Zaryte crossbow, and not on the undead', () => {
    const onyx = { kind: 'onyxBolt', chancePercent: 11, maxHitPercent: 120 };
    expect(effect(RUNE_CROSSBOW, ONYX)).toEqual({ boltEffect: { kind: 'onyx', healPercent: 25 }, proc: onyx });
    expect(effect(ZARYTE_CROSSBOW, ONYX).proc).toEqual({ ...onyx, maxHitPercent: 132 });
    expect(effect(ZARYTE_CROSSBOW, ONYX, {}, 'evoke').proc).toEqual({
      ...onyx,
      maxHitPercent: 132,
      guaranteedOnAccurateHit: true,
    });
    expect(effect(ARMADYL_CROSSBOW, ONYX, {}, 'armadylEye').proc).toEqual({ ...onyx, chancePercent: 22 });
    expect(effect(RUNE_CROSSBOW, ONYX, { targetAttributes: ['undead'] })).toEqual({});
  });

  // /w/Onyx_ascension_bolts_(e) (rev 15406633): 5.5%, the crossbows' halved 11%.
  it('halves the onyx chance on the ascension crossbows', () => {
    expect(effect(ASCENSION_CROSSBOWS, ONYX_ASCENSION).proc).toEqual({
      kind: 'onyxBolt',
      chancePercent: 5.5,
      maxHitPercent: 120,
    });
  });

  it('poisons with emerald unless the target is immune', () => {
    expect(effect(RUNE_CROSSBOW, EMERALD)).toEqual({
      boltEffect: { kind: 'emerald', poisonSeverity: 25 },
      hitBonus: { chance: 0.55, damage: 0 },
    });
    expect(effect(ZARYTE_CROSSBOW, EMERALD, {}, 'evoke')).toEqual({
      boltEffect: { kind: 'emerald', poisonSeverity: 27 },
      hitBonus: { chance: 0.55, damage: 0, guaranteedOnAccurateHit: true },
    });
    // 55% doubled is certain, never above it.
    expect(effect(ARMADYL_CROSSBOW, EMERALD, {}, 'armadylEye').hitBonus?.chance).toBe(1);
    expect(effect(RUNE_CROSSBOW, EMERALD, { targetImmuneToPoison: true })).toEqual({});
  });

  it("restores an eighth of a tenth of the target's Ranged level with sapphire, whatever the crossbow", () => {
    for (const weaponId of [RUNE_CROSSBOW, ZARYTE_CROSSBOW]) {
      // floor(floor(335 / 10) / 8).
      expect(effect(weaponId, SAPPHIRE)).toEqual({
        boltEffect: { kind: 'sapphire', prayerRestore: 4 },
        hitBonus: { chance: 0.25, damage: 0 },
      });
    }
    // Each division floors: 79 is 7 tenths, not 7.9, so nothing; the effect still activates.
    expect(effect(RUNE_CROSSBOW, SAPPHIRE, { targetRangedLevel: 79 })).toEqual({
      boltEffect: { kind: 'sapphire', prayerRestore: 0 },
      hitBonus: { chance: 0.25, damage: 0 },
    });
  });

  it('gives jade, topaz and plain bolts nothing', () => {
    for (const ammoId of [JADE, TOPAZ, 21934, 21938, 9144]) {
      expect(effect(ZARYTE_CROSSBOW, ammoId, {}, 'evoke'), String(ammoId)).toEqual({});
    }
  });

  it('gives each dragon bolt, and the Last Man Standing opal copy, its regular bolt’s effect', () => {
    for (let gem = 0; gem < 10; gem += 1) {
      const dragon = 21932 + gem * 2;
      expect(effect(RUNE_CROSSBOW, dragon), String(dragon)).toEqual(effect(RUNE_CROSSBOW, OPAL + gem));
    }
    expect(effect(RUNE_CROSSBOW, 27192)).toEqual(effect(RUNE_CROSSBOW, OPAL));
  });
});

describe('enchanted bolt shots', () => {
  const TICK = 10;

  afterEach(() => setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true));

  /** One rune crossbow shot (or `weaponId`'s) at an NPC five tiles away, through the real launch and landing. */
  function shoot(
    ammoId: number,
    draws: readonly number[],
    options: {
      readonly weaponId?: number;
      readonly special?: boolean;
      readonly player?: Partial<PlayerActor>;
      readonly npc?: Partial<NpcActor>;
      readonly encounterRules?: EncounterEngineRules;
    } = {},
  ) {
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
    const player = baselinePlayer({
      equipment: { weapon: options.weaponId ?? RUNE_CROSSBOW },
      equipmentStats: { ...createEmptyStats(), attackRanged: 90, attackSpeed: 6, attackRange: 8 },
      attackTarget: 'target',
      isSpecialAttackActive: options.special ?? false,
      ...options.player,
    });
    const target = baselineNpc('target', [10, 10], options.npc);
    const world = new WorldState();
    world.tick = TICK;
    world.actors.set(player.id, player);
    world.actors.set(target.id, target);
    const remaining = [...draws];
    const launches: EncounterPlayerAttackStartedInfo[] = [];
    const deps: PlayerAutoAttackDeps = {
      world,
      tickEvents: new TickEvents(),
      combatSystem: new CombatSystem(),
      infiniteHealth: false,
      onDamageApplied: () => {},
      onPlayerAttackStarted: (info) => launches.push(info),
      combatSupplies: { ...createEmptyCombatSupplies(), equippedAmmo: { id: ammoId } },
      ...(options.encounterRules === undefined ? {} : { encounterRules: options.encounterRules }),
      lookupItemStats: (itemId) => (itemId === ammoId ? { ...createEmptyStats(), rangedStrength: 122 } : null),
      random: () => remaining.shift() ?? expect.fail('drew more than expected'),
    };
    deps.tickEvents.setTick(TICK);
    processPlayerAutoAttack(player, deps);
    expect(remaining, 'draws left over').toEqual([]);
    const events = deps.tickEvents.flush();
    const started = events.find((event) => isCoreEvent(event, 'attack_started'));
    const graphics = events.flatMap((event) =>
      isCoreEvent(event, 'npc_graphic_applied') ? [[event.spotAnimId, event.delayCycles, event.height]] : [],
    );
    const pending = world.pendingHits[0];
    if (pending === undefined) return expect.fail('expected a shot');
    const poisonAtLaunch = target.poison;
    const atLaunch = {
      hp: player.vitals.hp,
      hitpoints: player.stats.hitpoints.current,
      points: player.prayerState.points,
      prayer: player.stats.prayer.current,
    };
    world.tick = pending.impactTick;
    const landing = new TickEvents();
    landing.setTick(world.tick);
    deps.combatSystem.processPendingHits(world, { events: landing });
    const damage = 1_000 - target.vitals.hp;
    const xp = events.flatMap((event) => (isCoreEvent(event, 'xp_drop') ? [event] : []));
    return { player, target, started, graphics, launches, damage, pending, poisonAtLaunch, atLaunch, xp };
  }

  const MISS = 1 - 1e-9;
  // docs/research/enchanted-bolts.md § Graphics and sounds, apart from the table the app draws from: graphic,
  // cycles from the shot, height.
  const GRAPHICS: Readonly<Record<BoltEffectKind, readonly [number, number, number]>> = {
    opal: [749, 2, 0],
    pearl: [750, 2, 0],
    sapphire: [751, 2, 0],
    emerald: [752, 2, 0],
    onyx: [753, 2, 0],
    ruby: [754, 2, 0],
    dragonstone: [756, 2, 0],
    diamond: [758, 1, 0],
  };

  // Each activation's draws: its chance and accuracy in the bolt's own order, then damage. Ruby's
  // fixed damage draws nothing, and an activated ruby or diamond draws no accuracy.
  it.each([
    { kind: 'opal', ammoId: OPAL, draws: [0, 0, 0] },
    { kind: 'pearl', ammoId: PEARL, draws: [0, 0, 0] },
    { kind: 'sapphire', ammoId: SAPPHIRE, draws: [0, 0, 0] },
    { kind: 'emerald', ammoId: EMERALD, draws: [0, 0, 0] },
    { kind: 'dragonstone', ammoId: DRAGONSTONE, draws: [0, 0, 0] },
    { kind: 'onyx', ammoId: ONYX, draws: [0, 0, 0] },
    { kind: 'ruby', ammoId: RUBY, draws: [0] },
    { kind: 'diamond', ammoId: DIAMOND, draws: [0, 0] },
  ] as const)('shows the $kind cue when the effect activates', ({ kind, ammoId, draws }) => {
    const { started, graphics } = shoot(ammoId, draws);
    expect(started).toMatchObject({ boltEffect: kind });
    expect(graphics).toEqual([GRAPHICS[kind]]);
  });

  // The same bolts with a chance that fails: before accuracy for four, after the damage for three,
  // and between the two for onyx.
  it.each([
    { kind: 'opal', ammoId: OPAL, draws: [0.05, 0, 0] },
    { kind: 'pearl', ammoId: PEARL, draws: [0.06, 0, 0] },
    { kind: 'ruby', ammoId: RUBY, draws: [0.06, 0, 0] },
    { kind: 'diamond', ammoId: DIAMOND, draws: [0.1, 0, 0] },
    { kind: 'onyx', ammoId: ONYX, draws: [0, 0.11, 0] },
    { kind: 'sapphire', ammoId: SAPPHIRE, draws: [0, 0, 0.25] },
    { kind: 'emerald', ammoId: EMERALD, draws: [0, 0, 0.55] },
    { kind: 'dragonstone', ammoId: DRAGONSTONE, draws: [0, 0, 0.06] },
  ])('shows no cue when the $kind effect does not activate', ({ ammoId, draws }) => {
    const { started, graphics, target } = shoot(ammoId, draws);
    expect(started).not.toHaveProperty('boltEffect');
    expect(graphics).toEqual([]);
    expect(target.poison).toBeUndefined();
  });

  it('deals an opal bonus on a miss, with its cue and experience, and reports the miss as dealing damage', () => {
    const { started, graphics, damage, launches, pending, xp } = shoot(OPAL, [0, MISS]);
    expect(pending.accuracySucceeded).toBe(false);
    expect(damage).toBe(9);
    expect(started).toMatchObject({ boltEffect: 'opal' });
    expect(graphics).toEqual([GRAPHICS.opal]);
    expect(launches).toMatchObject([{ accurate: false, rolledDamage: 9, dealsDamageOnMiss: true }]);
    expect(xp.length).toBeGreaterThan(0);
  });

  it('deals nothing on an ordinary miss', () => {
    const { damage, launches, graphics, xp } = shoot(OPAL, [0.5, MISS]);
    expect(damage).toBe(0);
    expect(graphics).toEqual([]);
    expect(launches[0]).not.toHaveProperty('dealsDamageOnMiss');
    expect(xp).toEqual([]);
  });

  it('adds the bonus at the boosted Ranged level to an accurate shot', () => {
    const stats = createDefaultStats();
    const player = { stats: { ...stats, ranged: { ...stats.ranged, current: 112 } } };
    const plain = shoot(OPAL, [0.5, 0, 0.5], { player }).damage;
    expect(plain).toBeGreaterThan(1);
    expect(shoot(OPAL, [0, 0, 0.5], { player }).damage).toBe(plain + 11);
    expect(shoot(DRAGONSTONE, [0, 0.5, 0], { player }).damage).toBe(plain + 22);
  });

  it('drops the effect, its damage and its cue on a shot the encounter makes miss', () => {
    const { started, graphics, damage } = shoot(OPAL, [0, 0, 0.5], {
      encounterRules: { validateAttack: () => false } as EncounterEngineRules,
    });
    expect(started).not.toHaveProperty('boltEffect');
    expect(graphics).toEqual([]);
    expect(damage).toBe(0);
  });

  it('fires a disabled ruby bolt as an ordinary one: no chance rolled, no damage to the player, no cue', () => {
    const encounterRules = { disabledBoltEffects: ['ruby', 'diamond'] } as EncounterEngineRules;
    const evoke = { weaponId: ZARYTE_CROSSBOW, special: true };
    // The first draw is accuracy, not the effect's chance: it lands, then the damage roll is 0, raised to 1.
    const disabled = shoot(RUBY, [0, 0], { ...evoke, encounterRules });
    expect(disabled.started).not.toHaveProperty('boltEffect');
    expect(disabled.graphics).toEqual([]);
    expect(disabled.damage).toBe(1);
    expect(disabled.player.vitals.hp).toBe(disabled.player.vitals.maxHp);
    // Another gem is untouched.
    expect(shoot(OPAL, [0, 0, 0], { encounterRules }).started).toMatchObject({ boltEffect: 'opal' });
    // The same Evoke, with the rule absent, activates.
    expect(shoot(RUBY, [0.9, 0], evoke).started).toMatchObject({ boltEffect: 'ruby' });
  });

  it('lays emerald poison when the shot lands, at 5 damage and 6 with the Zaryte crossbow', () => {
    const rune = shoot(EMERALD, [0, 0.5, 0]);
    expect(rune.poisonAtLaunch).toBeUndefined();
    expect(rune.target.poison).toMatchObject({ severity: 25, nextPulseTick: rune.pending.impactTick + 30 });
    expect(rune.launches).toMatchObject([{ carriesPoison: true }]);
    expect(shoot(EMERALD, [0, 0.5, 0], { weaponId: ZARYTE_CROSSBOW }).target.poison).toMatchObject({ severity: 27 });
  });

  it('neither poisons nor shows a cue on a poison-immune target', () => {
    const immune = baselineNpc('immune', [0, 0]).formulaStats;
    if (immune === undefined) return expect.fail('expected formula stats');
    // Accuracy and damage alone are drawn: there is no chance to roll.
    const { target, started, graphics } = shoot(EMERALD, [0, 0.5], {
      npc: { formulaStats: { ...immune, poisonResistance: 100 } },
    });
    expect(target.poison).toBeUndefined();
    expect(started).not.toHaveProperty('boltEffect');
    expect(graphics).toEqual([]);
  });

  // 110 is boosted above the maximum, as an anglerfish leaves it: never lowered.
  it.each([50, 98, 110])('heals a quarter of an onyx shot on the launch tick, from %i to at most the maximum', (hp) => {
    const { player, damage, atLaunch } = shoot(ONYX, [0, 0, 0.9], { player: { vitals: { hp, maxHp: 99 } } });
    expect(Math.floor(damage / 4)).toBeGreaterThan(1);
    const healed = hp > 99 ? hp : Math.min(99, hp + Math.floor(damage / 4));
    expect(atLaunch.hp).toBe(healed);
    if (hp < 99) expect(atLaunch.hitpoints).toBe(healed);
    // The landing does not heal again.
    expect(player.vitals.hp).toBe(healed);
  });

  it.each([
    { points: 50, after: 54 },
    { points: 97, after: 99 },
    { points: 105, after: 105 },
  ])('restores sapphire prayer on the launch tick, $points to $after', ({ points, after }) => {
    const formulaStats = baselineNpc('ranger', [0, 0]).formulaStats;
    if (formulaStats === undefined) return expect.fail('expected formula stats');
    const { player, atLaunch } = shoot(SAPPHIRE, [0, 0.5, 0], {
      player: { prayerState: { ...createDefaultPrayerState(), points, maxPoints: 99 } },
      npc: { formulaStats: { ...formulaStats, levels: { ...formulaStats.levels, ranged: 335 } } },
    });
    expect(atLaunch.points).toBe(after);
    if (points < 99) expect(atLaunch.prayer).toBe(after);
    // The landing does not restore again.
    expect(player.prayerState.points).toBe(after);
  });

  it('restores sapphire prayer by the Ranged level a drain leaves', () => {
    const formulaStats = baselineNpc('ranger', [0, 0]).formulaStats;
    if (formulaStats === undefined) return expect.fail('expected formula stats');
    const points = (rangedDrain: number) =>
      shoot(SAPPHIRE, [0, 0.5, 0], {
        player: { prayerState: { ...createDefaultPrayerState(), points: 50, maxPoints: 99 } },
        npc: {
          formulaStats: { ...formulaStats, levels: { ...formulaStats.levels, ranged: 335 } },
          debuffs: { rangedDrain },
        },
      }).atLaunch.points;
    // floor(floor(335 / 10) / 8) = 4; at 235, 2.
    expect([points(0), points(100)]).toEqual([54, 52]);
  });

  it("forces the effect on an accurate Evoke, and leaves a missed one to the bolt's own chance", () => {
    const evoke = { weaponId: ZARYTE_CROSSBOW, special: true };
    // Opal's chance fails, then the accurate roll forces it; a chance that follows accuracy is never
    // rolled, so those draw accuracy and damage alone.
    expect(shoot(OPAL, [0.9, 0, 0], evoke).started).toMatchObject({ boltEffect: 'opal', usingSpecialAttack: true });
    expect(shoot(ONYX, [0, 0], evoke).started).toMatchObject({ boltEffect: 'onyx' });
    expect(shoot(DRAGONSTONE, [0, 0], evoke).started).toMatchObject({ boltEffect: 'dragonstone' });
    expect(shoot(EMERALD, [0, 0], evoke).started).toMatchObject({ boltEffect: 'emerald' });
    expect(shoot(SAPPHIRE, [0, 0], evoke).started).toMatchObject({ boltEffect: 'sapphire' });
    expect(shoot(OPAL, [0.9, MISS], evoke).started).not.toHaveProperty('boltEffect');
    expect(shoot(OPAL, [0, MISS], evoke)).toMatchObject({ started: { boltEffect: 'opal' }, damage: 11 });
    expect(shoot(DRAGONSTONE, [MISS], evoke).started).not.toHaveProperty('boltEffect');
  });
});
