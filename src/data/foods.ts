import type { EffectOp, ItemActionDef } from './itemEffects';

/**
 * Food without a rule of its own elsewhere. Healing is each item's page and
 * https://oldschool.runescape.wiki/w/Food/All_food?oldid=15438387; eating and attack delays are
 * https://oldschool.runescape.wiki/w/Template:Fast_foods_table?oldid=15316794. Ids match
 * RuneLite (BSD-2-Clause) gameval `ItemID`, and the healing matches its `itemstats/ItemStatChanges.java`
 * for every food listed there, at 75590423cde5fbd6a7e6fe089b8a0c9a60ed68b1.
 *
 * The worm and toad batta pages say 12 Hitpoints; both tables and RuneLite say 11, used here.
 * The All food table says cooked chompy heals 11; its page
 * (https://oldschool.runescape.wiki/w/Cooked_chompy?oldid=15373796) and RuneLite say 10, used here.
 * That table also puts hunter meat's second heal at 3 seconds; the meat pages (such as
 * https://oldschool.runescape.wiki/w/Cooked_dashing_kebbit?oldid=15373819) say 7 ticks (4.2 seconds),
 * used here.
 * Boosts to skills the simulator does not model (Fishing, Slayer and so on) are left out.
 */
interface FoodDef {
  readonly name: string;
  readonly action: ItemActionDef;
}

const STANDARD_EAT_DELAY_TICKS = 3;

const BOWL_ITEM_ID = 1923;
const JUG_ITEM_ID = 1935;
const PIE_DISH_ITEM_ID = 2313;

interface FoodOptions {
  /** What is left in the slot; nothing when absent. */
  readonly leaves?: number;
  readonly eatDelayTicks?: number;
  /** Effects beside the heal. */
  readonly extra?: readonly EffectOp[];
}

function food(name: string, heal: number, { leaves, eatDelayTicks, extra = [] }: FoodOptions = {}): FoodDef {
  return {
    name,
    action: {
      track: 'food',
      delayTicks: eatDelayTicks ?? STANDARD_EAT_DELAY_TICKS,
      consume: leaves === undefined ? { type: 'remove' } : { type: 'replace', withId: leaves },
      effects: [{ op: 'heal', amount: heal }, ...extra],
    },
  };
}

/** Gnome food can be eaten on the tick of another food, like a karambwan, and delays attacks by 2 ticks. */
function gnomeFood(name: string, heal: number): FoodDef {
  return {
    name,
    action: {
      track: 'combo_food',
      delayTicks: STANDARD_EAT_DELAY_TICKS,
      consume: { type: 'remove' },
      effects: [{ op: 'heal', amount: heal }],
    },
  };
}

/** A second heal lands 7 ticks later; another hunter meat replaces one still pending. */
function hunterMeat(name: string, heal: number, delayedHeal: number, delayedRunEnergy?: number): FoodDef {
  return food(name, heal, {
    extra: [
      {
        op: 'delayed_heal',
        amount: delayedHeal,
        delayTicks: 7,
        group: 'hunter_meat',
        ...(delayedRunEnergy === undefined ? {} : { runEnergy: delayedRunEnergy }),
      },
    ],
  });
}

/** Three bites: 2 ticks after each of the first two, 3 after the last. */
function cake(names: readonly [string, string, string], ids: readonly [number, number, number], heal: number) {
  return {
    [ids[0]]: food(names[0], heal, { leaves: ids[1], eatDelayTicks: 2 }),
    [ids[1]]: food(names[1], heal, { leaves: ids[2], eatDelayTicks: 2 }),
    [ids[2]]: food(names[2], heal),
  };
}

/** Two bites: 1 tick after the first, 2 after the second. */
function pizza(name: string, [wholeId, halfId]: readonly [number, number], heal: number): Record<number, FoodDef> {
  return {
    [wholeId]: food(name, heal, { leaves: halfId, eatDelayTicks: 1 }),
    [halfId]: food(`1/2 ${name.toLowerCase()}`, heal, { eatDelayTicks: 2 }),
  };
}

/** Two bites, leaving the dish: 1 tick after the first, `secondBiteDelayTicks` after the second. */
function pie(
  names: readonly [string, string],
  [wholeId, halfId]: readonly [number, number],
  heal: number,
  secondBiteDelayTicks: number,
  extra: readonly EffectOp[] = [],
): Record<number, FoodDef> {
  return {
    [wholeId]: food(names[0], heal, { leaves: halfId, eatDelayTicks: 1, extra }),
    [halfId]: food(names[1], heal, { leaves: PIE_DISH_ITEM_ID, eatDelayTicks: secondBiteDelayTicks, extra }),
  };
}

const FOODS: Readonly<Record<number, FoodDef>> = {
  // Fish
  315: food('Shrimps', 3),
  319: food('Anchovies', 1),
  325: food('Sardine', 4),
  329: food('Salmon', 9),
  333: food('Trout', 7),
  339: food('Cod', 7),
  347: food('Herring', 5),
  351: food('Pike', 8),
  355: food('Mackerel', 6),
  361: food('Tuna', 10),
  365: food('Bass', 13),
  373: food('Swordfish', 14),
  379: food('Lobster', 12),
  385: food('Shark', 20),
  391: food('Manta ray', 22),
  397: food('Sea turtle', 21),
  2149: food('Lava eel', 11),
  7530: food('Cooked fishcake', 11),
  7946: food('Monkfish', 16),
  10136: food('Rainbow fish', 11),
  11936: food('Dark crab', 22),

  // Sailing. Halibut, a combo food, is in `ITEM_ACTIONS`.
  31556: food('Swordtip squid', 15),
  31564: food('Jumbo squid', 17),
  31689: food('Red crab meat', 8),
  31695: food('Blue crab meat', 14),
  31703: food('Rainbow crab meat', 19),
  32312: food('Giant krill', 17),
  // https://oldschool.runescape.wiki/w/Haddock?oldid=15352001: up to min(10, 20% of base) above base.
  32320: {
    name: 'Haddock',
    action: {
      track: 'food',
      delayTicks: STANDARD_EAT_DELAY_TICKS,
      consume: { type: 'remove' },
      effects: [{ op: 'heal_limited_overheal', amount: 18, overhealPercent: 0.2, maxOverheal: 10 }],
    },
  },
  // https://oldschool.runescape.wiki/w/Yellowfin?oldid=15352055: and 20% run energy.
  32328: food('Yellowfin', 19, { extra: [{ op: 'restore_run', amount: 2000 }] }),
  // https://oldschool.runescape.wiki/w/Bluefin?oldid=15351984: and 5 prayer points.
  32344: food('Bluefin', 22, { extra: [{ op: 'restore_prayer_formula', formula: 'bluefin' }] }),
  32352: food('Marlin', 24),

  // Meat
  2140: food('Cooked chicken', 3),
  2142: food('Cooked meat', 3),
  2878: food('Cooked chompy', 10),
  7568: food('Cooked jubbly', 15),
  // https://oldschool.runescape.wiki/w/Cooked_t-bone_steak?oldid=15395678: and +2 Strength.
  33109: food('Cooked t-bone steak', 9, {
    extra: [{ op: 'boost_formula', stat: 'strength', scaleStat: 'strength', percent: 0, flat: 2 }],
  }),
  29128: hunterMeat('Cooked wild kebbit', 4, 4),
  29131: hunterMeat('Cooked barb-tailed kebbit', 7, 5),
  // https://oldschool.runescape.wiki/w/Cooked_dashing_kebbit?oldid=15373819: the second heal also
  // restores 10% run energy.
  29134: hunterMeat('Cooked dashing kebbit', 13, 10, 1000),
  29137: hunterMeat('Cooked pyre fox', 11, 8),
  29140: hunterMeat('Cooked sunlight antelope', 12, 9),
  29146: hunterMeat('Cooked larupia', 6, 5),
  29149: hunterMeat('Cooked graahk', 8, 6),
  29152: hunterMeat('Cooked kyatt', 9, 8),

  // Meals, potatoes, fruit and wine
  1885: food('Ugthanki kebab', 19),
  1993: food('Jug of wine', 11, {
    leaves: JUG_ITEM_ID,
    extra: [{ op: 'drain_formula', stat: 'attack', percent: 0, flat: 2 }],
  }),
  2003: food('Stew', 11, { leaves: BOWL_ITEM_ID }),
  2011: food('Curry', 19, { leaves: BOWL_ITEM_ID }),
  2309: food('Bread', 5),
  6701: food('Baked potato', 4),
  6703: food('Potato with butter', 14),
  6705: food('Potato with cheese', 16),
  7054: food('Chilli potato', 14),
  7056: food('Egg potato', 16),
  7058: food('Mushroom potato', 20),
  7060: food('Tuna potato', 22),
  // https://oldschool.runescape.wiki/w/Papaya_fruit?oldid=15184339: and 5% run energy.
  5972: food('Papaya fruit', 8, { extra: [{ op: 'restore_run', amount: 500 }] }),
  6883: food('Peach', 8),
  22929: food('Dragonfruit', 10),

  // Several bites
  ...cake(['Cake', '2/3 cake', 'Slice of cake'], [1891, 1893, 1895], 4),
  ...cake(['Chocolate cake', '2/3 chocolate cake', 'Chocolate slice'], [1897, 1899, 1901], 5),
  ...pizza('Plain pizza', [2289, 2291], 7),
  ...pizza('Meat pizza', [2293, 2295], 8),
  ...pizza('Anchovy pizza', [2297, 2299], 9),
  ...pizza('Pineapple pizza', [2301, 2303], 11),
  ...pie(['Redberry pie', 'Half a redberry pie'], [2325, 2333], 5, 2),
  ...pie(['Meat pie', 'Half a meat pie'], [2327, 2331], 6, 2),
  ...pie(['Apple pie', 'Half an apple pie'], [2323, 2335], 7, 2),
  ...pie(['Garden pie', 'Half a garden pie'], [7178, 7180], 6, 1),
  ...pie(['Fish pie', 'Half a fish pie'], [7188, 7190], 6, 1),
  ...pie(['Botanical pie', 'Half a botanical pie'], [19662, 19659], 7, 1),
  ...pie(['Mushroom pie', 'Half a mushroom pie'], [21690, 21687], 8, 1),
  ...pie(['Admiral pie', 'Half an admiral pie'], [7198, 7200], 8, 1),
  ...pie(['Dragonfruit pie', 'Half a dragonfruit pie'], [22795, 22792], 10, 1),
  // https://oldschool.runescape.wiki/w/Wild_pie?oldid=15369834: and +4 Ranged.
  ...pie(['Wild pie', 'Half a wild pie'], [7208, 7210], 11, 1, [
    { op: 'boost_formula', stat: 'ranged', scaleStat: 'ranged', percent: 0, flat: 4 },
  ]),
  // https://oldschool.runescape.wiki/w/Summer_pie?oldid=15369837: and 10% run energy and +5 Agility a bite.
  ...pie(['Summer pie', 'Half a summer pie'], [7218, 7220], 11, 1, [
    { op: 'restore_run', amount: 1000 },
    { op: 'boost_formula', stat: 'agility', scaleStat: 'agility', percent: 0, flat: 5 },
  ]),

  // Gnome food, made or bought
  2185: gnomeFood('Chocolate bomb', 15),
  2187: gnomeFood("Tangled toad's legs", 15),
  2191: gnomeFood('Worm hole', 12),
  2195: gnomeFood('Veg ball', 12),
  2205: gnomeFood('Worm crunchies', 8),
  2209: gnomeFood('Chocchip crunchies', 7),
  2213: gnomeFood('Spicy crunchies', 7),
  2217: gnomeFood('Toad crunchies', 8),
  2219: gnomeFood("Premade w'm batta", 11),
  2221: gnomeFood("Premade t'd batta", 11),
  2223: gnomeFood('Premade c+t batta', 11),
  2225: gnomeFood("Premade fr't batta", 11),
  2227: gnomeFood('Premade veg batta', 11),
  2229: gnomeFood('Premade choc bomb', 15),
  2231: gnomeFood('Premade ttl', 15),
  2233: gnomeFood('Premade worm hole', 12),
  2235: gnomeFood('Premade veg ball', 12),
  2253: gnomeFood('Worm batta', 11),
  2255: gnomeFood('Toad batta', 11),
  2259: gnomeFood('Cheese+tom batta', 11),
  2277: gnomeFood('Fruit batta', 11),
  2281: gnomeFood('Vegetable batta', 11),
};

function mapFoods<T>(select: (food: FoodDef) => T): Readonly<Record<number, T>> {
  return Object.fromEntries(Object.entries(FOODS).map(([id, def]) => [id, select(def)]));
}

export const FOOD_ACTIONS: Readonly<Record<number, ItemActionDef>> = mapFoods(({ action }) => action);
export const FOOD_NAMES: Readonly<Record<number, string>> = mapFoods(({ name }) => name);
