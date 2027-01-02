import { type BoltEffectKind, enchantedBoltGem } from '../../../data/enchantedBolts';
import { getCanonicalEquipmentItemId } from '../../../data/equipmentCatalog';
import type { ResolvedAttackResources } from '../attackResources';
import type { HitRollProfile } from '../playerAttackProfiles';
import { isAscensionCrossbows } from './ascensionCrossbows';

const ZARYTE_CROSSBOW_ID = 26374;

/**
 * Armadyl Eye (/w/Armadyl_crossbow § Special attack, rev 15403140) doubles "overall accuracy" and
 * "the base chance of an enchanted bolt's special effect". Evoke (/w/Zaryte_crossbow § Special
 * attack, rev 15382611) doubles accuracy and guarantees the bolt's effect "provided that the player
 * lands a successful hit".
 */
export type BoltSpecial = 'armadylEye' | 'evoke';

export type EnchantedBoltInput = {
  readonly weaponId: number | undefined;
  readonly resources?: ResolvedAttackResources | undefined;
  readonly targetAttributes?: readonly string[] | undefined;
  readonly targetCurrentHp?: number | undefined;
  readonly targetRangedLevel?: number | undefined;
  readonly targetImmuneToPoison?: boolean | undefined;
  readonly playerCurrentHp?: number | undefined;
  /** The player's current Ranged level, boosts and drains included. */
  readonly playerRangedLevel?: number | undefined;
  /** `EncounterEngineRules.disabledBoltEffects`. */
  readonly disabledBoltEffects?: readonly BoltEffectKind[] | undefined;
};

/** Poison starting at 5 damage, 75 in all over 25 pulses; the Zaryte crossbow's starts at 6, 87 over 27. */
const EMERALD_POISON_SEVERITY = 25;
const EMERALD_ZARYTE_POISON_SEVERITY = 27;
/** "25% of the damage dealt"; when it heals and that it floors are assumed, as the other launch heals'. */
const ONYX_HEAL_PERCENT = 25;

/**
 * An enchanted bolt's effect on an NPC, from each bolt's wiki page (revisions and open questions in
 * docs/research/enchanted-bolts.md). The first number is the ordinary crossbow's, the second the
 * Zaryte crossbow's (/w/Zaryte_crossbow § Passive effect, rev 15382611); every fraction is floored.
 *
 * Rolled before accuracy:
 * - Ruby 6%: 20% / 22% of the target's hitpoints, up to 100 / 110, landing whatever the accuracy.
 * - Diamond 10%: rolls up to 115% / 126% of the max hit, landing whatever the accuracy.
 * - Opal 5%: adds a 10th / 9th of the player's Ranged level. Pearl 6%: a 20th / 18th, or a 15th /
 *   13th against a fiery target. Neither makes the shot accurate: a miss deals the bonus alone, which
 *   the wiki says of pearl and is assumed of opal.
 *
 * Rolled only once the shot is accurate:
 * - Dragonstone 6%: adds 20% / 22% of the Ranged level; nothing against a dragon or a fiery target. This is the
 *   wiki's DPS calculator's alone and contradicts /w/Monster_attribute, whose dragons are "Immune to dragonfire if also Fiery".
 * - Onyx 11%: rolls up to 120% / 132% of the max hit ("110% x 120%, avoiding rounding down at this
 *   step", Mod Ash) and heals a quarter of the damage; nothing against the undead.
 * - Emerald 55%: poisons, unless the target cannot be poisoned (assumed not to activate then).
 * - Sapphire 25%: restores an eighth of a tenth of the target's Ranged level as prayer. The Zaryte
 *   page contradicts itself on a bonus, so none is applied. The target's own prayer is not simulated.
 *
 * Topaz works on players only, and no source gives jade an effect on monsters, so neither does anything.
 *
 * Armadyl Eye doubles the chance; the ascension crossbows halve it. Evoke forces the effect on an
 * accurate roll and leaves the ordinary chance to roll first where that comes before accuracy, a
 * simulator reading of "guarantees ... provided that the player lands a successful hit".
 */
export function enchantedBoltEffect(
  input: EnchantedBoltInput,
  special?: BoltSpecial,
): Pick<HitRollProfile, 'proc' | 'hitBonus' | 'boltEffect'> {
  if (input.resources?.kind !== 'ammo') return {};
  const gem = enchantedBoltGem(getCanonicalEquipmentItemId(input.resources.ammoId));
  if (gem === undefined || input.disabledBoltEffects?.some((disabled) => disabled === gem)) return {};
  const zaryte = input.weaponId === ZARYTE_CROSSBOW_ID;
  const evoke = special === 'evoke';
  const guaranteed = evoke ? { guaranteedOnAccurateHit: true as const } : {};
  // The ascension crossbows' "chance to trigger the effects of enchanted bolts is reduced by 50%"
  // (/w/Ascension_crossbows, rev 15411492). Emerald's 55% doubled is past certain.
  const chanceMultiplier = (special === 'armadylEye' ? 2 : 1) * (isAscensionCrossbows(input.weaponId) ? 1 / 2 : 1);
  const chancePercent = (base: number) => Math.min(100, base * chanceMultiplier);
  const targetHas = (attribute: string) => input.targetAttributes?.includes(attribute) === true;

  switch (gem) {
    case 'ruby':
      if (input.targetCurrentHp === undefined || input.playerCurrentHp === undefined || input.playerCurrentHp < 10) {
        return {};
      }
      return {
        boltEffect: { kind: 'ruby' },
        proc: {
          kind: 'rubyBolt',
          chancePercent: chancePercent(6),
          targetCurrentHp: input.targetCurrentHp,
          targetHpPercent: zaryte ? 22 : 20,
          damageCap: zaryte ? 110 : 100,
          ...guaranteed,
        },
      };
    case 'diamond':
      return {
        boltEffect: { kind: 'diamond' },
        proc: {
          kind: 'diamondBolt',
          chancePercent: chancePercent(10),
          maxHitPercent: zaryte ? 126 : 115,
          ...guaranteed,
        },
      };
    case 'opal':
    case 'pearl': {
      if (input.playerRangedLevel === undefined) return {};
      const divisor = gem === 'opal' ? (zaryte ? 9 : 10) : targetHas('fiery') ? (zaryte ? 13 : 15) : zaryte ? 18 : 20;
      return {
        boltEffect: { kind: gem },
        hitBonus: {
          chance: chancePercent(gem === 'opal' ? 5 : 6) / 100,
          damage: Math.floor(input.playerRangedLevel / divisor),
          rolledBeforeAccuracy: true,
          ...guaranteed,
        },
      };
    }
    case 'dragonstone':
      if (input.playerRangedLevel === undefined || targetHas('dragon') || targetHas('fiery')) return {};
      return {
        boltEffect: { kind: 'dragonstone' },
        hitBonus: {
          chance: chancePercent(6) / 100,
          damage: Math.floor((input.playerRangedLevel * (zaryte ? 22 : 20)) / 100),
          ...guaranteed,
        },
      };
    case 'onyx':
      if (targetHas('undead')) return {};
      return {
        boltEffect: { kind: 'onyx', healPercent: ONYX_HEAL_PERCENT },
        proc: {
          kind: 'onyxBolt',
          chancePercent: chancePercent(11),
          maxHitPercent: zaryte ? 132 : 120,
          ...guaranteed,
        },
      };
    case 'emerald':
      if (input.targetImmuneToPoison === true) return {};
      return {
        boltEffect: {
          kind: 'emerald',
          poisonSeverity: zaryte ? EMERALD_ZARYTE_POISON_SEVERITY : EMERALD_POISON_SEVERITY,
        },
        hitBonus: { chance: chancePercent(55) / 100, damage: 0, ...guaranteed },
      };
    case 'sapphire':
      if (input.targetRangedLevel === undefined) return {};
      return {
        boltEffect: { kind: 'sapphire', prayerRestore: Math.floor(Math.floor(input.targetRangedLevel / 10) / 8) },
        hitBonus: { chance: chancePercent(25) / 100, damage: 0, ...guaranteed },
      };
    case 'jade':
    case 'topaz':
      return {};
  }
}
