import { describe, expect, it } from 'vitest';
import { selectInfoboxes } from '../../components/InfoBox/selectInfoboxes';
import { findInventoryItem } from '../../data/inventoryItemCatalog';
import { ITEM_ACTIONS, isItemForbidden } from '../../data/itemEffects';
import { TOA_SUPPLY_ACTIONS } from '../../data/toaSupplies';
import { TOA_AMBROSIA_USES, TOA_KERIS_SUN_USES } from '../../encounters/wardens/__tests__/fixtures/wardensCapture';
import { YamaEncounter } from '../../encounters/yamaP3/YamaEncounter';
import { createStatsFromBaseLevels, type PlayerStats } from '../../types/playerState';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../types/simulation';
import { CombatSystem } from '../combat/CombatSystem';
import { processPlayerAutoAttack } from '../combat/player/PlayerAutoAttackSystem';
import type { EncounterEngineRules } from '../encounters/types';
import { TickEvents } from '../events/TickEvents';
import { isCoreEvent } from '../events/types';
import { VENOM_THRESHOLD } from '../poison';
import { SimulationEngine } from '../SimulationEngine';

// Formulas and their sources: docs/research/toa-supplies.md.

const PLAYER_START: Coordinate = [31, 37];
const SUN_KERIS = 27291;
const [AMBROSIA_2, AMBROSIA_1] = [27347, 27349];
const [ADRENALINE_2, ADRENALINE_1] = [27339, 27341];
const SMELLING_SALTS_2 = 27343;
const SILK_DRESSING_2 = 27323;
const SCARAB_2 = 27335;
const TEARS_4 = 27327;
const NECTAR_4 = 27315;
const HONEY_LOCUST = 27351;
const SARADOMIN_BREW_4 = 6685;
const OUTSIDE_MESSAGE = 'This special attack can only be used within the Tombs of Amascut.';

/** A quiet encounter that declares whatever rules a test gives it. */
class RuledEncounter extends YamaEncounter {
  constructor(private readonly rules: EncounterEngineRules) {
    super();
  }
  override getEngineRules(): EncounterEngineRules {
    return this.rules;
  }
}

const IN_TOMBS: EncounterEngineRules = { raid: 'tombs_of_amascut' };
const DEHYDRATION: EncounterEngineRules = { ...IN_TOMBS, itemRestrictions: { blockHealingPotions: true } };

function levels(overrides: Partial<Record<keyof PlayerStats, number>> = {}): PlayerStats {
  return createStatsFromBaseLevels({
    attack: 99,
    strength: 99,
    defence: 99,
    ranged: 99,
    magic: 99,
    prayer: 99,
    hitpoints: 99,
    agility: 99,
    ...overrides,
  });
}

interface Setup {
  readonly rules?: EncounterEngineRules;
  readonly stats?: PlayerStats;
  readonly weapon?: number;
  readonly mechanics?: Partial<MechanicsConfig>;
}

function createEngine(
  items: readonly (number | { id: number; quantity: number })[],
  { rules = IN_TOMBS, stats = levels(), weapon, mechanics }: Setup = {},
): SimulationEngine {
  const engine = new SimulationEngine({ encounter: new RuledEncounter(rules), startPos: PLAYER_START });
  engine.setMechanicsConfig({
    yamaMageRange: false,
    waves: false,
    fireballs: false,
    voidFlares: false,
    infiniteHealth: true,
    ...mechanics,
  });
  engine.setPlayerStats(stats);
  engine.setInventory(items.map((item) => (typeof item === 'number' ? { id: item } : item)));
  if (weapon !== undefined) engine.setEquipment({ weapon });
  return engine;
}

const actor = (engine: SimulationEngine) => engine['worldState'].getPlayer()!;

function setVitals(engine: SimulationEngine, { hp, prayer }: { hp?: number; prayer?: number }): void {
  const player = actor(engine);
  if (hp !== undefined) {
    player.vitals.hp = hp;
    player.stats.hitpoints.current = hp;
  }
  if (prayer !== undefined) {
    player.prayerState.points = prayer;
    player.stats.prayer.current = prayer;
  }
}

function advance(engine: SimulationEngine, ticks = 1): void {
  for (let tick = 0; tick < ticks; tick++) engine.advanceTick(engine.getState().playerPosition);
}

function use(engine: SimulationEngine, slot = 0): void {
  engine.queueItemAction(slot);
  advance(engine);
}

function special(engine: SimulationEngine): string[] {
  engine.queueSpecialAttackToggle();
  advance(engine);
  return engine
    .getLastTickEvents()
    .flatMap((event) => (isCoreEvent(event, 'game_message') ? [event.segments.map(({ text }) => text).join('')] : []));
}

describe('ambrosia', () => {
  it.each([
    [99, 125, 123],
    [77, 98, 97],
    [50, 64, 65],
  ])('at level %i restores and boosts to %i Hitpoints and %i Prayer', (level, hp, prayer) => {
    const engine = createEngine([AMBROSIA_2], { stats: levels({ hitpoints: level, prayer: level }) });
    setVitals(engine, { hp: 1, prayer: 0 });
    actor(engine).runEnergy = { energy: 0 };
    actor(engine).poisonState = { poisonVarp: VENOM_THRESHOLD, poisonTickCounter: 30, startedTick: null };

    use(engine);

    expect(actor(engine).vitals.hp).toBe(hp);
    expect(actor(engine).prayerState.points).toBe(prayer);
    expect(actor(engine).runEnergy.energy).toBe(10000);
    expect(actor(engine).poisonState.poisonVarp).toBe(-40);
    expect(engine.inventory[0]).toEqual({ id: AMBROSIA_1 });

    // The second dose restores to the same boost rather than adding to it, and leaves nothing.
    advance(engine, 2);
    use(engine);
    expect(actor(engine).vitals.hp).toBe(hp);
    expect(actor(engine).prayerState.points).toBe(prayer);
    expect(engine.inventory[0]).toBeNull();
  });

  // One recorded use at 88 Hitpoints ended a Hitpoint short (111, against 112 on the five others).
  it.each(
    TOA_AMBROSIA_USES.filter(([, , hp]) => hp !== 111),
  )('at %i Hitpoints and %i Prayer gives the recorded %i and %i', (hitpoints, prayer, hpAfter, prayerAfter) => {
    const engine = createEngine([AMBROSIA_2], { stats: levels({ hitpoints, prayer }) });
    use(engine);
    expect([actor(engine).vitals.hp, actor(engine).prayerState.points]).toEqual([hpAfter, prayerAfter]);
  });

  it('lights a prayer clicked after it at zero points, on the click as well as on the tick', () => {
    const engine = createEngine([AMBROSIA_2]);
    setVitals(engine, { prayer: 0 });
    engine.queueItemAction(0);
    engine.queueProtectionPrayer(PrayerType.ProtectMagic);
    expect(engine.resolvePendingPrayerInput().protection).toBe(PrayerType.ProtectMagic);
    advance(engine);
    expect(actor(engine).activePrayer).toBe(PrayerType.ProtectMagic);
  });

  it('keeps the boosted points through a restore, which never lowers them, and drains from them', () => {
    const engine = createEngine([AMBROSIA_2, TEARS_4], { weapon: SUN_KERIS });
    use(engine);
    advance(engine, 2);
    use(engine, 1);
    expect(actor(engine).prayerState.points).toBe(123);
    special(engine);
    expect(actor(engine).prayerState.points).toBe(73);
  });
});

describe('liquid adrenaline', () => {
  it('halves special costs exactly for 250 ticks', () => {
    const engine = createEngine([ADRENALINE_2], { weapon: SUN_KERIS });
    use(engine);
    expect(engine.inventory[0]).toEqual({ id: ADRENALINE_1 });
    expect(engine.getState().raidSupplyTicksRemaining).toEqual({ liquid_adrenaline: 250 });
    expect(selectInfoboxes(engine.getState()).some(({ id }) => id === 'liquid-adrenaline')).toBe(true);

    advance(engine, 248);
    special(engine);
    expect(actor(engine).specialAttack.energy).toBe(62.5);

    actor(engine).specialAttack.energy = 100;
    setVitals(engine, { prayer: 99 });
    advance(engine);
    expect(engine.getState().raidSupplyTicksRemaining).toBeUndefined();
    special(engine);
    expect(actor(engine).specialAttack.energy).toBe(25);
  });

  // The sip's own tick counts: the 249 after it are the last covered, for either kind of special.
  it.each([
    [249, 62.5, 75],
    [250, 25, 50],
  ])('covers an instant and an attacking special alike %i ticks after the sip', (after, light, whip) => {
    const instant = createEngine([ADRENALINE_2], { weapon: SUN_KERIS });
    use(instant);
    advance(instant, after - 1);
    special(instant);
    expect(actor(instant).specialAttack.energy).toBe(light);

    const attacking = createEngine([ADRENALINE_2], { weapon: 4151 });
    use(attacking);
    advance(attacking, after - 1);
    const target = attacking['worldState'].getNpcs()[0];
    actor(attacking).position = [target.position[0] - 1, target.position[1]];
    attacking.queueSpecialAttackToggle();
    attacking.setAttackTarget(target.id);
    advance(attacking);
    expect(actor(attacking).isSpecialAttackActive).toBe(false);
    expect(actor(attacking).specialAttack.energy).toBe(whip);
  });

  it('restarts at 250 ticks with another sip', () => {
    const engine = createEngine([ADRENALINE_2]);
    use(engine);
    advance(engine, 100);
    use(engine);
    expect(engine.getState().raidSupplyTicksRemaining).toEqual({ liquid_adrenaline: 250 });
  });

  it.each([
    // [weapon, encounter multiplier, energy left]: 75%, 50% and 25% specials, then the encounter's rule first.
    [8872, undefined, 62.5],
    [4151, undefined, 75],
    [26219, undefined, 87.5],
    [4151, 2, 50],
    [26219, 0.5, 94],
  ])('halves an attacking special of %i under multiplier %s, leaving %f', (weapon, energyCostMultiplier, left) => {
    const engine = createEngine([ADRENALINE_2], { weapon });
    use(engine);
    const player = actor(engine);
    const target = engine['worldState'].getNpcs()[0];
    player.position = [target.position[0] - 1, target.position[1]];
    player.attackTarget = target.id;
    player.attackInteractionActive = true;
    player.isSpecialAttackActive = true;
    processPlayerAutoAttack(player, {
      world: engine['worldState'],
      tickEvents: new TickEvents(),
      combatSystem: new CombatSystem({ random: () => 0.5 }),
      infiniteHealth: false,
      onDamageApplied: () => undefined,
      combatSupplies: player.combatSupplies,
      random: () => 0.5,
      encounterRules: { ...IN_TOMBS, specialAttacks: { energyCostMultiplier } },
    });
    expect(player.isSpecialAttackActive).toBe(false);
    expect(player.specialAttack.energy).toBe(left);
  });
});

describe("Tumeken's Light", () => {
  it('heals to 20% over full, cures, and restores run energy and drained stats for 75% and 50 prayer', () => {
    const engine = createEngine([], { weapon: SUN_KERIS });
    setVitals(engine, { hp: 5, prayer: 60 });
    const player = actor(engine);
    player.runEnergy = { energy: 0 };
    player.poisonState = { poisonVarp: VENOM_THRESHOLD, poisonTickCounter: 30, startedTick: null };
    player.stats.attack.current = 40;
    player.stats.strength.current = 110;

    expect(special(engine)).toEqual([]);

    // Recorded (docs/encounters/wardens-facts-spec.md, 7 uses): 9546 with 2112, 118 Hitpoints at 99.
    expect(engine.getLastTickEvents().filter(({ type }) => type === 'player_graphic_applied')).toEqual([
      expect.objectContaining({ spotAnimId: 2112, sequenceId: 9546 }),
    ]);
    expect(player.vitals.hp).toBe(118);
    expect(player.prayerState.points).toBe(10);
    expect(player.specialAttack.energy).toBe(25);
    expect(player.isSpecialAttackActive).toBe(false);
    expect(player.runEnergy.energy).toBe(10000);
    expect(player.poisonState.poisonVarp).toBe(0);
    expect(player.stats.attack.current).toBe(99);
    expect(player.stats.strength.current).toBe(110);
  });

  it.each(TOA_KERIS_SUN_USES)('matches the recorded use from $hitpoints.0 Hitpoints', (recorded) => {
    const engine = createEngine(recorded.adrenaline ? [ADRENALINE_2] : [], {
      weapon: SUN_KERIS,
      stats: levels({ hitpoints: recorded.hitpointsLevel }),
    });
    if (recorded.adrenaline) use(engine);
    setVitals(engine, { hp: recorded.hitpoints[0], prayer: recorded.prayer[0] });
    actor(engine).specialAttack.energy = recorded.energy[0] / 10;
    special(engine);
    expect(actor(engine).vitals.hp).toBe(recorded.hitpoints[1]);
    expect(actor(engine).specialAttack.energy).toBe(recorded.energy[1] / 10);
    // Two of the recorded uses also lost a point to a lit prayer on the tick.
    expect(actor(engine).prayerState.points).toBe(recorded.prayer[0] - 50);
    expect([0, 1]).toContain(actor(engine).prayerState.points - recorded.prayer[1]);
  });

  it('heals twice on one full bar with liquid adrenaline, prayer allowing', () => {
    const engine = createEngine([ADRENALINE_2], { weapon: SUN_KERIS, rules: DEHYDRATION });
    setVitals(engine, { hp: 1, prayer: 99 });
    use(engine);
    special(engine);
    expect([actor(engine).vitals.hp, actor(engine).specialAttack.energy]).toEqual([118, 62.5]);
    expect(actor(engine).prayerState.points).toBe(49);

    setVitals(engine, { hp: 1 });
    special(engine);
    expect([actor(engine).vitals.hp, actor(engine).specialAttack.energy]).toEqual([1, 62.5]);

    setVitals(engine, { prayer: 50 });
    engine.queueSpecialAttackToggle();
    expect(engine.projectSpecialAttackState()).toBe(false);
    advance(engine);
    expect([actor(engine).vitals.hp, actor(engine).specialAttack.energy]).toEqual([118, 25]);
    expect(actor(engine).prayerState.points).toBe(0);
  });

  // Recorded: a stab on the tick after the special, and 4- and 5-tick weapons kept their pace across a sip.
  it('and the sips leave the attack timer alone', () => {
    const engine = createEngine([AMBROSIA_2, ADRENALINE_2, SMELLING_SALTS_2], { weapon: SUN_KERIS });
    const combat = engine['combatSystem'];
    engine.setAttackTarget(engine['worldState'].getNpcs()[0].id);
    actor(engine).position = [
      engine['worldState'].getNpcs()[0].position[0] - 1,
      engine['worldState'].getNpcs()[0].position[1],
    ];
    advance(engine);
    const ready = combat.getNextAttackTick('player');
    expect(ready).toBeGreaterThan(engine.getState().currentTick);
    special(engine);
    expect(actor(engine).specialAttack.energy).toBe(25);
    expect(combat.getNextAttackTick('player')).toBe(ready);
    for (const slot of [0, 1, 2]) {
      const before = combat.getNextAttackTick('player');
      use(engine, slot);
      expect(engine.inventory[slot]?.id).not.toBe([AMBROSIA_2, ADRENALINE_2, SMELLING_SALTS_2][slot]);
      expect(combat.getNextAttackTick('player')).toBe(before);
      advance(engine, 2);
    }
  });

  it.each([
    [50, null],
    [51, PrayerType.ProtectMagic],
  ])('leaves a prayer clicked after it with what is left of %i points, on the click as on the tick', (prayer, lit) => {
    const engine = createEngine([], { weapon: SUN_KERIS });
    setVitals(engine, { prayer });
    engine.queueSpecialAttackToggle();
    engine.queueProtectionPrayer(PrayerType.ProtectMagic);
    expect(engine.resolvePendingPrayerInput().protection).toBe(lit);
    expect(engine.getState().pendingProtectionPrayer[1]).toBe(lit);
    advance(engine);
    expect(actor(engine).activePrayer).toBe(lit);
  });

  it('is refused below 50 prayer, spending nothing', () => {
    const engine = createEngine([], { weapon: SUN_KERIS });
    setVitals(engine, { hp: 5, prayer: 49 });
    special(engine);
    expect(actor(engine)).toMatchObject({
      vitals: { hp: 5 },
      prayerState: { points: 49 },
      isSpecialAttackActive: false,
    });
    expect(actor(engine).specialAttack.energy).toBe(100);
  });

  it('is refused outside the Tombs with the game message, spending nothing', () => {
    const engine = createEngine([], { weapon: SUN_KERIS, rules: {} });
    setVitals(engine, { hp: 5 });
    expect(special(engine)).toEqual([OUTSIDE_MESSAGE]);
    expect(engine.getLastTickEvents().some(({ type }) => type === 'player_graphic_applied')).toBe(false);
    expect(actor(engine)).toMatchObject({
      vitals: { hp: 5 },
      prayerState: { points: 99 },
      isSpecialAttackActive: false,
    });
    expect(actor(engine).specialAttack.energy).toBe(100);
  });

  it('switches every prayer off when it spends the last 50 points, and costs none under Infinite Prayer', () => {
    const engine = createEngine([], { weapon: SUN_KERIS });
    setVitals(engine, { prayer: 50 });
    engine.queueProtectionPrayer(PrayerType.ProtectMelee);
    special(engine);
    expect(actor(engine).prayerState.points).toBe(0);
    expect(actor(engine).activePrayer).toBeNull();

    const infinite = createEngine([], { weapon: SUN_KERIS, mechanics: { infinitePrayer: true } });
    setVitals(infinite, { hp: 5, prayer: 0 });
    special(infinite);
    expect(actor(infinite).vitals.hp).toBe(118);
    expect(actor(infinite).prayerState.points).toBe(99);
  });
});

describe("Tumeken's shadow", () => {
  it('shows the same max hit and accuracy it attacks with, higher in the Tombs', () => {
    const measure = (rules: EncounterEngineRules) => {
      const engine = createEngine([], { weapon: 27275, rules });
      const player = actor(engine);
      player.equipmentStats = {
        ...player.equipmentStats,
        attackMagic: 100,
        magicDamage: 25,
        attackSpeed: 5,
        attackRange: 8,
      };
      const target = engine['worldState'].getNpcs()[0];
      player.position = [target.position[0] - 1, target.position[1]];
      engine.setAttackTarget(target.id);
      const shown = engine.getAdjustedTheoreticalDps();
      processPlayerAutoAttack(player, {
        world: engine['worldState'],
        tickEvents: new TickEvents(),
        combatSystem: new CombatSystem({ random: () => 0.5 }),
        infiniteHealth: false,
        onDamageApplied: () => undefined,
        combatSupplies: player.combatSupplies,
        random: () => 0.5,
        encounterRules: rules,
      });
      const [hit] = engine['worldState'].pendingHits;
      expect(hit.maxDamage).toBe(shown?.baseMaxHit);
      expect(hit.expectedHit).toBeCloseTo(shown?.expectedAppliedDamagePerAttack ?? Number.NaN);
      return shown;
    };
    const outside = measure({});
    const inside = measure(IN_TOMBS);
    expect([outside?.baseMaxHit, inside?.baseMaxHit]).toEqual([59, 68]);
    expect(inside?.accuracy).toBeGreaterThan(outside?.accuracy ?? 1);
  });
});

describe('Dehydration', () => {
  it('refuses every potion that restores Hitpoints, and nothing else', () => {
    const blocked = Object.keys(ITEM_ACTIONS)
      .map(Number)
      .filter((id) => isItemForbidden(ITEM_ACTIONS[id], { raid: 'tombs_of_amascut', blockHealingPotions: true }));
    const healing = {
      nectar: [27315, 27317, 27319, 27321],
      ambrosia: [27347, 27349],
      saradominBrew: [6685, 6687, 6689, 6691],
      armadylBrew: [31650, 31653, 31656, 31659],
      xericsAidPlus: [20984, 20983, 20982, 20981],
      guthixRest: [4417, 4419, 4421, 4423],
      snowyKnightMix: [29183, 29201],
    };
    expect(blocked).toEqual(
      Object.values(healing)
        .flat()
        .sort((a, b) => a - b),
    );
  });

  it.each([AMBROSIA_2, NECTAR_4, SARADOMIN_BREW_4])('refuses %i but not the Keris', (id) => {
    const engine = createEngine([id], { weapon: SUN_KERIS, rules: DEHYDRATION });
    setVitals(engine, { hp: 5 });
    use(engine);
    expect(engine.inventory[0]).toEqual({ id });
    expect(actor(engine).vitals.hp).toBe(5);
    expect(actor(engine).cooldownTracks.potion).toBe(0);
    special(engine);
    expect(actor(engine).vitals.hp).toBe(118);
  });

  it('does not predict a prayer off a refused ambrosia', () => {
    const engine = createEngine([AMBROSIA_2], { rules: DEHYDRATION });
    setVitals(engine, { prayer: 0 });
    engine.queueItemAction(0);
    engine.queueProtectionPrayer(PrayerType.ProtectMagic);
    expect(engine.resolvePendingPrayerInput().protection).toBeNull();
  });
});

describe('the other supplies', () => {
  it.each(Object.keys(TOA_SUPPLY_ACTIONS).map(Number))('%i is named and does nothing outside the Tombs', (id) => {
    expect(findInventoryItem(id)?.name).toBeDefined();
    const engine = createEngine([id], { rules: {}, mechanics: { autoPrepot: true } });
    engine.applyPrepotEffects();
    setVitals(engine, { hp: 40, prayer: 40 });
    const before = structuredClone(actor(engine).stats);
    use(engine);
    expect(engine.inventory[0]).toEqual({ id });
    expect(actor(engine).stats).toEqual(before);
    expect(actor(engine).activeEffects).toEqual([]);
  });

  // The page's own tables.
  it.each([
    [10, 4],
    [20, 6],
    [40, 9],
    [60, 12],
    [80, 15],
    [99, 17],
  ])('nectar at %i Hitpoints overheals by %i', (level, heal) => {
    const engine = createEngine([NECTAR_4], { stats: levels({ hitpoints: level }) });
    use(engine);
    expect(actor(engine).vitals.hp).toBe(level + heal);
  });

  it('nectar drains floor(current / 20) + 5 from each combat stat', () => {
    const engine = createEngine([NECTAR_4], { stats: levels({ attack: 60, magic: 19 }) });
    actor(engine).stats.strength.current = 120;
    use(engine);
    const { attack, strength, defence, ranged, magic } = actor(engine).stats;
    expect([attack, strength, defence, ranged, magic].map(({ current }) => current)).toEqual([52, 109, 90, 90, 14]);
  });

  it('tears of Elidinis restore 27 to drained stats and 34 prayer at 99', () => {
    const engine = createEngine([TEARS_4]);
    actor(engine).stats.ranged.current = 50;
    setVitals(engine, { prayer: 10 });
    use(engine);
    expect(actor(engine).stats.ranged.current).toBe(77);
    expect(actor(engine).prayerState.points).toBe(44);
  });

  it('smelling salts boost by 16% + 11 and 25% run energy, again every 25 ticks for 800', () => {
    const engine = createEngine([SMELLING_SALTS_2], { stats: levels({ magic: 50 }) });
    actor(engine).runEnergy = { energy: 0 };
    use(engine);
    expect(actor(engine).stats.attack.current).toBe(125);
    expect(actor(engine).stats.magic.current).toBe(69);
    expect(actor(engine).runEnergy.energy).toBeGreaterThanOrEqual(2500);
    expect(actor(engine).runEnergy.energy).toBeLessThan(2600);

    // Like an overload, a pulse lifts a drained stat by one boost, not straight to the top.
    actor(engine).stats.attack.current = 60;
    advance(engine, 24);
    expect(actor(engine).stats.attack.current).toBe(60);
    advance(engine);
    expect(actor(engine).stats.attack.current).toBe(86);

    advance(engine, 750);
    actor(engine).stats.attack.current = 60;
    advance(engine, 24);
    expect(engine.getState().raidSupplyTicksRemaining).toEqual({ smelling_salts: 1 });
    advance(engine);
    expect(engine.getState().raidSupplyTicksRemaining).toBeUndefined();
    expect(actor(engine).stats.attack.current).toBeLessThan(65);
  });

  it('a silk dressing heals 5 every 5 ticks, 20 times, to at most 5 over full', () => {
    const engine = createEngine([SILK_DRESSING_2]);
    use(engine);
    const healedAt: number[] = [];
    for (let tick = 1; tick <= 105; tick++) {
      setVitals(engine, { hp: 50 });
      advance(engine);
      if (actor(engine).vitals.hp >= 55) healedAt.push(tick);
    }
    expect(healedAt).toEqual(Array.from({ length: 20 }, (_, index) => (index + 1) * 5));

    const full = createEngine([SILK_DRESSING_2]);
    use(full);
    advance(full, 20);
    expect(actor(full).vitals.hp).toBe(104);
  });

  it('a blessed crystal scarab restores 8 prayer 9 times, 4 ticks apart, to at most full', () => {
    const engine = createEngine([SCARAB_2]);
    setVitals(engine, { prayer: 0 });
    use(engine);
    expect(actor(engine).prayerState.points).toBe(0);
    advance(engine, 4);
    expect(actor(engine).prayerState.points).toBe(8);
    advance(engine, 40);
    expect(actor(engine).prayerState.points).toBe(72);
  });

  it('a honey locust is one of a stack, heals 20 over full and restores prayer and stats', () => {
    const engine = createEngine([{ id: HONEY_LOCUST, quantity: 2 }]);
    actor(engine).stats.attack.current = 40;
    setVitals(engine, { prayer: 0 });
    use(engine);
    expect(engine.inventory[0]).toEqual({ id: HONEY_LOCUST, quantity: 1 });
    expect(actor(engine).vitals.hp).toBe(119);
    expect(actor(engine).prayerState.points).toBe(31);
    expect(actor(engine).stats.attack.current).toBe(72);
  });

  it.each([
    ['nectar', NECTAR_4],
    ['a honey locust', HONEY_LOCUST],
  ])('%s never lowers Hitpoints already above what it can overheal to', (_, id) => {
    const engine = createEngine([id]);
    setVitals(engine, { hp: 125 });
    use(engine);
    expect(engine.inventory[0]).not.toEqual({ id });
    expect(actor(engine).vitals.hp).toBe(125);
  });

  it('Auto-Prepot starts smelling salts but keeps the other supplies for the fight', () => {
    const engine = createEngine([SMELLING_SALTS_2, ADRENALINE_2, SILK_DRESSING_2, SCARAB_2, AMBROSIA_2], {
      mechanics: { autoPrepot: true },
    });
    engine.applyPrepotEffects();
    expect(actor(engine).activeEffects.map(({ type }) => type)).toEqual(['smelling_salts']);
    // Not ambrosia's venom immunity without the drink.
    expect(actor(engine).poisonState.poisonVarp).toBe(0);
    expect(actor(engine).stats.attack.current).toBe(125);
  });
});
