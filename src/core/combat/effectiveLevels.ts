import type { PlayerFormulaActor, PrayerMultipliers } from './formulaTypes';

/**
 * `floor(level × prayer)` in whole percents, which every prayer boost is. The floating product can
 * land just under a whole number and floor a level short: `100 * 1.15` is 114.99999999999999, not
 * the 115 of floor(100 × 1.15) (https://oldschool.runescape.wiki/w/Damage_per_second/Melee).
 */
function prayedLevel(level: number, multiplier: number): number {
  return Math.floor((level * Math.round(multiplier * 100)) / 100);
}

/** Burst of Strength's boost and Sharp Eye's, which no other prayer shares. */
const FIRST_TIER_PERCENT = 105;

/**
 * The level a damage prayer gives. The first tier's 5% adds at least 1: it "will now boost Strength levels by 1 if it is
 * under 20" (/w/Burst_of_Strength, rev 14872661; /w/Sharp_Eye, rev 14872663, for Ranged). That neither accuracy nor a
 * higher tier has the minimum is the wiki's DPS calculator's alone (compared as a black box, 1 January 2027).
 */
function prayedDamageLevel(level: number, multiplier: number): number {
  const prayed = prayedLevel(level, multiplier);
  return Math.round(multiplier * 100) === FIRST_TIER_PERCENT ? Math.max(level + 1, prayed) : prayed;
}

export function meleeAttackEffectiveLevel(actor: PlayerFormulaActor, prayers: PrayerMultipliers): number {
  const prayed = prayedLevel(actor.levels.attack, prayers.attack);
  const styleBonus = actor.stance === 'Accurate' ? 3 : actor.stance === 'Controlled' ? 1 : 0;
  const voidMultiplier = actor.voidSet === 'melee' ? 1.1 : 1;
  return Math.floor((prayed + styleBonus + 8) * voidMultiplier);
}

export function meleeStrengthEffectiveLevel(actor: PlayerFormulaActor, prayers: PrayerMultipliers): number {
  const { strength } = actor.levels;
  // Soul stacks add to the prayer's boost rather than multiplying it (/w/Soulreaper_axe). That each of the two floors
  // is the wiki's DPS calculator's alone.
  const stacks = Math.floor((strength * (actor.meleeStrengthBonusPercent ?? 0)) / 100);
  const prayed = prayedDamageLevel(strength, prayers.strength) + stacks;
  const styleBonus = actor.stance === 'Aggressive' ? 3 : actor.stance === 'Controlled' ? 1 : 0;
  const voidMultiplier = actor.voidSet === 'melee' ? 1.1 : 1;
  return Math.floor((prayed + styleBonus + 8) * voidMultiplier);
}

export function rangedAttackEffectiveLevel(actor: PlayerFormulaActor, prayers: PrayerMultipliers): number {
  const prayed = prayedLevel(actor.levels.ranged, prayers.ranged);
  const styleBonus = actor.stance === 'Accurate' ? 3 : 0;
  const voidMultiplier = actor.voidSet === 'ranged' || actor.voidSet === 'elite_ranged' ? 1.1 : 1;
  return Math.floor((prayed + styleBonus + 8) * voidMultiplier);
}

export function rangedStrengthEffectiveLevel(actor: PlayerFormulaActor, prayers: PrayerMultipliers): number {
  const prayed = prayedDamageLevel(actor.rangedStrengthLevel ?? actor.levels.ranged, prayers.rangedStrength);
  const styleBonus = actor.stance === 'Accurate' ? 3 : 0;
  const voidMultiplier = actor.voidSet === 'elite_ranged' ? 1.125 : actor.voidSet === 'ranged' ? 1.1 : 1;
  return Math.floor((prayed + styleBonus + 8) * voidMultiplier);
}

/**
 * "+2 if using Accurate on powered staves / +9 / Round down" (/w/Damage_per_second/Magic, rev 15395468): every cast
 * gets the 9, autocast or manual, and no spellbook cast is Accurate.
 *
 * Void's 1.45 multiplies those constants too, as it does in the other styles. This is the wiki's DPS calculator's alone and contradicts
 * that article, which puts "Multiply by 1.45 if using Void Magic" before them.
 */
export function magicAttackEffectiveLevel(actor: PlayerFormulaActor, prayers: PrayerMultipliers): number {
  const prayed = prayedLevel(actor.levels.magic, prayers.magic);
  const styleBonus = actor.stance === 'Accurate' ? 2 : 0;
  const voidMultiplier = actor.voidSet === 'magic' || actor.voidSet === 'elite_magic' ? 1.45 : 1;
  return Math.floor((prayed + styleBonus + 9) * voidMultiplier);
}

export function playerDefenceEffectiveLevel(actor: PlayerFormulaActor, prayers: PrayerMultipliers): number {
  return prayedLevel(actor.levels.defence, prayers.defence) + defenceStyleBonus(actor) + 8;
}

export function playerMagicDefenceEffectiveLevel(actor: PlayerFormulaActor, prayers: PrayerMultipliers): number {
  const prayedMagic = prayedLevel(actor.levels.magic, prayers.magic);
  const prayedDefence = prayedLevel(actor.levels.defence, prayers.defence);
  return Math.floor((prayedMagic * 7) / 10) + Math.floor((prayedDefence * 3) / 10) + defenceStyleBonus(actor) + 8;
}

function defenceStyleBonus(actor: PlayerFormulaActor): number {
  if (actor.stance === 'Defensive' || actor.stance === 'Longrange') return 3;
  return actor.stance === 'Controlled' ? 1 : 0;
}
