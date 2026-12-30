import { describe, expect, it } from 'vitest';
import { FOOD_ACTIONS } from '../../data/foods';
import { findInventoryItem } from '../../data/inventoryItemCatalog';
import { getAttackDelayForTrack, ITEM_ACTIONS } from '../../data/itemEffects';
import { YamaEncounter } from '../../encounters/yamaP3/YamaEncounter';
import type { CombatSystem } from '../combat/CombatSystem';
import { SimulationEngine } from '../SimulationEngine';
import type { WorldState } from '../WorldState';

/** Standing still at 99 Agility: floor(99 / 10) + 15, in hundredths of a percent. */
const RUN_REGEN_PER_TICK = 24;

function createEngine(itemIds: readonly number[], hp = 40): SimulationEngine {
  const engine = new SimulationEngine({ encounter: new YamaEncounter(), startPos: [31, 37] });
  engine.setMechanicsConfig({ yamaMageRange: false, waves: false, fireballs: false, voidFlares: false });
  engine.setInventory(itemIds.map((id) => ({ id })));
  setHp(engine, hp);
  return engine;
}

function setHp(engine: SimulationEngine, hp: number): void {
  const player = (engine as unknown as { worldState: WorldState }).worldState.getPlayer();
  if (!player) throw new Error('no player');
  player.vitals.hp = hp;
  player.stats.hitpoints.current = hp;
}

function advance(engine: SimulationEngine, ticks = 1): void {
  for (let tick = 0; tick < ticks; tick++) engine.advanceTick(engine.playerPosition);
}

function eat(engine: SimulationEngine, slot = 0): void {
  engine.queueItemAction(slot);
  advance(engine);
}

/** Ticks between bites when the slot is clicked every tick, until it holds no food. */
function biteTicks(engine: SimulationEngine): number[] {
  const ticks: number[] = [];
  for (let tick = 0; tick < 12; tick++) {
    const before = engine.getState().playerHP;
    eat(engine);
    if (engine.getState().playerHP > before) ticks.push(tick);
  }
  return ticks;
}

describe('food', () => {
  // Heals: https://oldschool.runescape.wiki/w/Food/All_food?oldid=15438387
  it.each([
    [361, 'Tuna', 10],
    [373, 'Swordfish', 14],
    [379, 'Lobster', 12],
    [385, 'Shark', 20],
    [391, 'Manta ray', 22],
    [7946, 'Monkfish', 16],
    [7060, 'Tuna potato', 22],
    [32312, 'Giant krill', 17],
    [32352, 'Marlin', 24],
    [31703, 'Rainbow crab meat', 19],
  ])('eats %i (%s) for %i and empties the slot', (id, name, heal) => {
    const engine = createEngine([id]);
    eat(engine);
    expect(engine.getState().playerHP).toBe(40 + heal);
    expect(engine.inventory[0]).toBeNull();
    expect(findInventoryItem(id)).toEqual({ id, name, verified: true, category: 'food' });
  });

  it.each([
    [2003, 1923],
    [2011, 1923],
    [1993, 1935],
  ])('leaves the container of %i behind', (id, container) => {
    const engine = createEngine([id]);
    eat(engine);
    expect(engine.inventory[0]).toEqual({ id: container });
  });

  // Eating delays: https://oldschool.runescape.wiki/w/Template:Fast_foods_table?oldid=15316794
  it.each([
    ['cake', 1891, [0, 2, 4], 12, null],
    ['anchovy pizza', 2297, [0, 1], 18, null],
    ['meat pie', 2327, [0, 1], 12, 2313],
    ['wild pie', 7208, [0, 1], 22, 2313],
  ])('eats a %s bite by bite', (_name, id, ticks, heal, left) => {
    const engine = createEngine([id]);
    expect(biteTicks(engine)).toEqual(ticks);
    expect(engine.getState().playerHP).toBe(40 + heal);
    expect(engine.inventory[0]).toEqual(left === null ? null : { id: left });
  });

  it('waits for the last bite of a food as its own table row says', () => {
    expect([1891, 1893, 1895].map((id) => FOOD_ACTIONS[id].delayTicks)).toEqual([2, 2, 3]);
    expect([2297, 2299].map((id) => FOOD_ACTIONS[id].delayTicks)).toEqual([1, 2]);
    expect([2327, 2331].map((id) => FOOD_ACTIONS[id].delayTicks)).toEqual([1, 2]);
    expect([7208, 7210].map((id) => FOOD_ACTIONS[id].delayTicks)).toEqual([1, 1]);
  });

  it('combo-eats gnome food on the tick of a shark, but not a second fish', () => {
    const gnome = createEngine([385, 2185]);
    gnome.queueItemAction(0);
    gnome.queueItemAction(1);
    advance(gnome);
    expect(gnome.getState().playerHP).toBe(75);
    expect(getAttackDelayForTrack('combo_food')).toBe(2);

    const fish = createEngine([385, 373]);
    fish.queueItemAction(0);
    fish.queueItemAction(1);
    advance(fish);
    expect(fish.getState().playerHP).toBe(60);
  });

  // https://oldschool.runescape.wiki/w/Food/Fast_foods, "Pseudo combo eating": a 1-tick food, then the
  // three-food combo on the next tick.
  it.each([
    ['anchovy pizza', 2297, 9],
    ['wild pie', 7208, 11],
  ])('quad eats: a bite of %s, then marlin, Saradomin brew and karambwan on the next tick', (_name, id, bite) => {
    const engine = createEngine([id, 32352, 6685, 3144], 20);
    eat(engine);
    expect(engine.getState().playerHP).toBe(20 + bite);
    for (const slot of [1, 2, 3]) engine.queueItemAction(slot);
    advance(engine);
    expect(engine.getState().playerHP).toBe(20 + bite + 24 + 16 + 18);
  });

  it('refuses the main food on the same tick as the pizza bite', () => {
    const engine = createEngine([2297, 32352, 6685, 3144], 20);
    for (const slot of [0, 1, 2, 3]) engine.queueItemAction(slot);
    advance(engine);
    expect(engine.getState().playerHP).toBe(20 + 9 + 16 + 18);
    expect(engine.inventory[1]).toEqual({ id: 32352 });
  });

  // Attack delays: https://oldschool.runescape.wiki/w/Template:Fast_foods_table?oldid=15316794
  it.each([
    ['both bites of an anchovy pizza', [2297], [[0], [0]], 6],
    ['both bites of a wild pie', [7208], [[0], [0]], 6],
    ['gnome food', [2185], [[0]], 2],
    ['a quad eat', [2297, 32352, 6685, 3144], [[0], [1, 2, 3]], 3 + 3 + 0 + 2],
  ])('delays an attack on cooldown for %s', (_name, ids, clicks, delay) => {
    const engine = createEngine(ids);
    const { combatSystem, worldState } = engine as unknown as {
      combatSystem: CombatSystem;
      worldState: WorldState;
    };
    const due = worldState.tick + 5;
    combatSystem.resetNextAttackTick('player', due);
    for (const slots of clicks) {
      for (const slot of slots) engine.queueItemAction(slot);
      advance(engine);
    }
    expect(combatSystem.getNextAttackTick('player')).toBe(due + delay);
  });

  it('heals above maximum with haddock by at most 10', () => {
    const full = createEngine([32320], 99);
    eat(full);
    expect(full.getState().playerHP).toBe(109);
    const hurt = createEngine([32320], 95);
    eat(hurt);
    expect(hurt.getState().playerHP).toBe(109);
    const shark = createEngine([385], 99);
    eat(shark);
    expect(shark.getState().playerHP).toBe(99);
  });

  it('limits haddock to 20% above base when that is under 10', () => {
    const engine = createEngine([32320]);
    engine.setPlayerStats({ ...engine.stats, hitpoints: { current: 49, max: 49 } });
    eat(engine);
    expect(engine.getState().playerHP).toBe(49 + 9);
  });

  it('never lowers Hitpoints already above the haddock limit', () => {
    const engine = createEngine([32320], 121);
    eat(engine);
    expect(engine.getState().playerHP).toBe(121);
  });

  it('restores prayer with bluefin and run energy with yellowfin', () => {
    const bluefin = createEngine([32344]);
    bluefin.prayerState.points = 20;
    bluefin.stats.prayer.current = 20;
    eat(bluefin);
    expect(bluefin.prayerState.points).toBe(25);
    expect(bluefin.getState().playerHP).toBe(62);

    const yellowfin = createEngine([32328]);
    yellowfin.runEnergy.energy = 1000;
    eat(yellowfin);
    expect(yellowfin.getState().playerHP).toBe(40 + 19);
    expect(yellowfin.runEnergy.energy).toBe(1000 + 2000 + RUN_REGEN_PER_TICK);
  });

  it('lands the second heal of a dashing kebbit 7 ticks later, with its run energy', () => {
    const engine = createEngine([29134]);
    engine.runEnergy.energy = 1000;
    eat(engine);
    expect(engine.getState().playerHP).toBe(53);
    advance(engine, 6);
    expect(engine.getState().playerHP).toBe(53);
    const before = engine.runEnergy.energy;
    advance(engine);
    expect(engine.getState().playerHP).toBe(63);
    expect(engine.runEnergy.energy - before).toBeGreaterThanOrEqual(1000);
  });

  it('drops a pending dashing kebbit heal, and its run energy, for a moonlight antelope', () => {
    const engine = createEngine([29134, 29143]);
    engine.runEnergy.energy = 1000;
    eat(engine);
    advance(engine, 2);
    eat(engine, 1);
    expect(engine.getState().playerHP).toBe(40 + 13 + 14);
    // Tick 8, when the kebbit's second heal was due.
    advance(engine, 4);
    expect(engine.getState().playerHP).toBe(67);
    expect(engine.runEnergy.energy).toBe(1000 + 8 * RUN_REGEN_PER_TICK);
    advance(engine, 2);
    expect(engine.getState().playerHP).toBe(67);
    // Tick 11, 7 ticks after the antelope.
    advance(engine);
    expect(engine.getState().playerHP).toBe(67 + 12);
    expect(engine.runEnergy.energy).toBe(1000 + 11 * RUN_REGEN_PER_TICK);
  });

  it('leaves the boosts of wild pie, summer pie and t-bone steak out of Auto-Prepot', () => {
    const engine = createEngine([7208, 7218, 33109]);
    engine.setMechanicsConfig({ autoPrepot: true });
    engine.applyPrepotEffects();
    const { ranged, agility, strength } = engine.stats;
    expect([ranged.current, agility.current, strength.current]).toEqual([ranged.max, agility.max, strength.max]);
  });

  it('changes the levels that wild pie, summer pie, t-bone steak and wine say they do', () => {
    const engine = createEngine([7208, 7218, 33109, 1993]);
    const { ranged, agility, strength, attack } = engine.stats;
    const base = [ranged.max, agility.max, strength.max, attack.max];
    for (let slot = 0; slot < 4; slot++) {
      eat(engine, slot);
      advance(engine, 3);
    }
    const now = engine.stats;
    expect([now.ranged.current, now.agility.current, now.strength.current, now.attack.current]).toEqual([
      base[0] + 4,
      base[1] + 5,
      base[2] + 2,
      base[3] - 2,
    ]);
  });

  it('replaces no item that already had an action', () => {
    for (const id of [13441, 3144, 29143, 32336]) expect(FOOD_ACTIONS[id]).toBeUndefined();
    for (const [id, action] of Object.entries(FOOD_ACTIONS)) expect(ITEM_ACTIONS[Number(id)]).toBe(action);
  });
});
