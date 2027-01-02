import type { NpcFormulaStats } from '../../core/actors/types';
import { WARDEN_BASE_HP, WARDEN_BASE_STATS, ZEBAK_ACCURACY_BONUS, ZEBAK_ACCURACY_LEVEL } from './constants';

/**
 * Raid level scaling of the Tombs of Amascut
 * (https://oldschool.runescape.wiki/w/Tombs_of_Amascut/Strategies?oldid=15434007): enemies' Hitpoints,
 * Defence, accuracy and damage grow by 2% of their base per 5 raid levels, and the damage increase
 * stops at +150%. Path levels only raise the phantoms' damage (`scaleRaidDamage`).
 */
function raidLevelScale(raidLevel: number): { readonly numerator: number; readonly denominator: number } {
  return { numerator: 250 + raidLevel, denominator: 250 };
}

const MAX_DAMAGE_INCREASE = 1.5;

/**
 * A path level's damage in percent: 8% more for the first and 5% for each after it
 * (https://oldschool.runescape.wiki/w/Tombs_of_Amascut?oldid=15439241).
 */
function pathDamagePercent(pathLevel: number): number {
  return pathLevel === 0 ? 100 : 103 + 5 * pathLevel;
}

/**
 * `roll` times the raid level's damage multiplier, and for a phantom's hit its path level's, which the +150%
 * cap leaves out. Whole numbers with one rounding down at the end, so no exact hit drops by one.
 */
export function scaleRaidDamage(roll: number, raidLevel: number, pathLevel = 0): number {
  const raidScaled = roll * Math.min(250 + raidLevel, 250 * (1 + MAX_DAMAGE_INCREASE));
  return Math.floor((raidScaled * pathDamagePercent(pathLevel)) / (250 * 100));
}

/** A hit in this fight: a whole roll in `[min, max]`, each as likely as the next, scaled as `scaleRaidDamage` does. */
export function rollRaidDamage(
  [min, max]: readonly [number, number],
  raidLevel: number,
  pathLevel: number,
  random: () => number,
): number {
  const roll = min + Math.floor(random() * (max - min + 1));
  return scaleRaidDamage(roll, raidLevel, pathLevel);
}

/**
 * The Warden's solo Hitpoints, to the nearest 10. That rounding reproduces both recorded solo heals
 * with a known raid level: 426 at 355 and 486 at 440, a fifth of 2130 and 2430.
 */
export function wardenMaxHp(raidLevel: number): number {
  const { numerator, denominator } = raidLevelScale(raidLevel);
  return Math.round((WARDEN_BASE_HP * numerator) / (denominator * 10)) * 10;
}

/** Zebak's phantom's stats at `raidLevel`: only his accuracy is ever read. */
export function zebakFormulaStats(raidLevel: number): NpcFormulaStats {
  const bonus = ZEBAK_ACCURACY_BONUS;
  const level = ZEBAK_ACCURACY_LEVEL;
  return {
    levels: { attack: 1, strength: 1, defence: 1, ranged: level, magic: level },
    offensive: { atk: 0, str: 0, ranged: bonus, rangedStr: 0, magic: bonus, magicStr: 0 },
    defensive: { stab: 0, slash: 0, crush: 0, rangedLight: 0, rangedStandard: 0, rangedHeavy: 0, magic: 0 },
    rollScale: raidLevelScale(raidLevel),
  };
}

/**
 * The Warden's stats at `raidLevel`. Simulator policy: the Wiki says Defence scales but not how. Here the
 * whole defence roll does, so his Defence level and bonuses stay the ones a drain is measured against.
 */
export function wardenFormulaStats(raidLevel: number): NpcFormulaStats {
  return {
    ...WARDEN_BASE_STATS,
    levels: { ...WARDEN_BASE_STATS.levels },
    offensive: { ...WARDEN_BASE_STATS.offensive },
    defensive: { ...WARDEN_BASE_STATS.defensive },
    rollScale: raidLevelScale(raidLevel),
  };
}
