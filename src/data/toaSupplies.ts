import type { PulsingEffectType } from '../types/playerState';
import type { EffectOp, ItemActionDef } from './itemEffects';

/**
 * The Tombs of Amascut supplies. Ids are each page's infobox, matching RuneLite (BSD-2-Clause) gameval
 * `ItemID.TOA_SUPPLY_*` and `TOA_HONEY_LOCUST` at c6ab3b17068ea931c6ff9291618228db26c5b963. Sources,
 * conflicts and simulator policies: docs/research/toa-supplies.md.
 *
 * They exist only inside the raid, so each does nothing in an encounter that does not declare it
 * (`ItemActionDef.raid`).
 */
const TOA = 'tombs_of_amascut';

/** The potion cooldown for every supply but the locust, and the last use leaving nothing, are policies. */
const SUPPLY_DELAY_TICKS = 3;

/** One entry per use, fullest first. */
function supplyChain(ids: readonly number[], effects: readonly EffectOp[]): Record<number, ItemActionDef> {
  return Object.fromEntries(
    ids.map((id, index): [number, ItemActionDef] => [
      id,
      {
        track: 'potion',
        delayTicks: SUPPLY_DELAY_TICKS,
        consume: index === ids.length - 1 ? { type: 'remove' } : { type: 'replace', withId: ids[index + 1] },
        effects: [...effects],
        raid: TOA,
      },
    ]),
  );
}

const COMBAT_STATS = ['attack', 'strength', 'defence', 'ranged', 'magic'] as const;

/** /w/Smelling_salts?oldid=15191036: floor(16% of base) + 11 to each combat stat, and 25% run energy. */
const SMELLING_SALTS_PULSE: readonly EffectOp[] = [
  ...COMBAT_STATS.map((stat): EffectOp => ({ op: 'boost_formula', stat, scaleStat: stat, percent: 0.16, flat: 11 })),
  { op: 'restore_run', amount: 2500 },
];

export interface PulsingEffect {
  readonly durationTicks: number;
  readonly intervalTicks: number;
  /** Pulses after the use itself, the first `intervalTicks` after it. */
  readonly pulses: number;
  readonly effects: readonly EffectOp[];
}

/** What a supply goes on doing after it is used; `SimulationEngine.processActiveEffects` applies the pulses. */
export const PULSING_EFFECTS: Readonly<Record<PulsingEffectType, PulsingEffect>> = {
  // "every 15 seconds over the course of 8 minutes": the use, then 31 more before it runs out.
  smelling_salts: { durationTicks: 800, intervalTicks: 25, pulses: 31, effects: SMELLING_SALTS_PULSE },
  // /w/Silk_dressing?oldid=15191035: 5 Hitpoints every 5 ticks, 20 times, to at most 5 above maximum.
  silk_dressing: {
    durationTicks: 100,
    intervalTicks: 5,
    pulses: 20,
    effects: [{ op: 'heal_limited_overheal', amount: 5, overhealPercent: 1, maxOverheal: 5 }],
  },
  // /w/Blessed_crystal_scarab?oldid=15191032: 8 points every 4 ticks, 9 times, "over the course of 40
  // ticks". Nine intervals are 36 ticks; the restores on ticks 4 to 36 and a timer to 40 are a policy.
  blessed_crystal_scarab: {
    durationTicks: 40,
    intervalTicks: 4,
    pulses: 9,
    effects: [{ op: 'restore_prayer_formula', formula: 'blessed_crystal_scarab' }],
  },
};

export function getPulsingEffect(effectType: string): PulsingEffect | undefined {
  return Object.hasOwn(PULSING_EFFECTS, effectType) ? PULSING_EFFECTS[effectType as PulsingEffectType] : undefined;
}

function pulsing(effectType: PulsingEffectType): EffectOp {
  return { op: 'apply_timed_effect', effectType, durationTicks: PULSING_EFFECTS[effectType].durationTicks };
}

export const TOA_SUPPLY_ACTIONS: Readonly<Record<number, ItemActionDef>> = {
  // Nectar, /w/Nectar?oldid=15191034: heals and overheals floor(15% of base) + 3; drains
  // floor(current / 20 + 5) from each combat stat.
  ...supplyChain(
    [27315, 27317, 27319, 27321],
    [
      { op: 'overheal_formula', scaleStat: 'hitpoints', percent: 0.15, flat: 3 },
      ...COMBAT_STATS.map((stat): EffectOp => ({ op: 'drain_formula', stat, percent: 0.05, flat: 5 })),
    ],
  ),

  ...supplyChain([27323, 27325], [pulsing('silk_dressing')]),

  // Tears of Elidinis, /w/Tears_of_Elidinis?oldid=15307994: the solo drinker's restores.
  ...supplyChain(
    [27327, 27329, 27331, 27333],
    [
      { op: 'restore_all_stats', formula: 'tears_of_elidinis' },
      { op: 'restore_prayer_formula', formula: 'tears_of_elidinis' },
    ],
  ),

  ...supplyChain([27335, 27337], [pulsing('blessed_crystal_scarab')]),

  // Liquid adrenaline, /w/Liquid_adrenaline?oldid=15355208: special attacks cost half for 150 seconds.
  ...supplyChain([27339, 27341], [{ op: 'apply_timed_effect', effectType: 'liquid_adrenaline', durationTicks: 250 }]),

  ...supplyChain([27343, 27345], [...SMELLING_SALTS_PULSE, pulsing('smelling_salts')]),

  // Ambrosia, /w/Ambrosia?oldid=15342920: Hitpoints and Prayer to full plus floor(level / 4) + 2 and
  // floor(level / 5) + 5, full run energy, and an antidote++'s immunity (12 minutes to poison, 18-36
  // seconds to venom: 40 steps), but it cures venom outright.
  ...supplyChain(
    [27347, 27349],
    [
      { op: 'heal_full', overhealPercent: 0.25, overhealFlat: 2 },
      { op: 'restore_prayer_full', boostPercent: 0.2, boostFlat: 5 },
      { op: 'restore_run', amount: 10000 },
      { op: 'cure_venom', immunitySteps: 40 },
    ],
  ),

  // Honey locust, /w/Honey_locust?oldid=15352003: 20 Hitpoints with overheal, a prayer potion's prayer
  // and a super restore's stats. It is eaten, so it takes the food cooldown and attack delay.
  27351: {
    track: 'food',
    delayTicks: 3,
    consume: { type: 'decrement' },
    effects: [
      { op: 'overheal', amount: 20 },
      { op: 'restore_prayer_formula', formula: 'honey_locust' },
      { op: 'restore_all_stats', formula: 'super_restore' },
    ],
    raid: TOA,
  },
};
