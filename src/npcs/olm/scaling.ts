/**
 * How Olm grows with the raid scale `s` (`encounters/raidScale.ts`), which nobody's death lowers. In whole
 * numbers throughout, and at 1 every stat is the solo one. Source: the public "CoX Scaling Calculator"
 * (https://docs.google.com/spreadsheets/d/1ERBd9qAciV4FGddae2maT8focB6ytCm9y1hiu4Cm6jU), community research that
 * agrees with every maximum hit and hand's HP in our recordings.
 */
import type { NpcFormulaStats } from '../../core/actors/types';

/** A part's HP: half its solo HP for each step of the scale and one more, less three for every full eight. */
export function olmScaledHp(soloHp: number, s: number): number {
  return Math.floor((soloHp * (s - 3 * Math.floor(s / 8) + 1)) / 2);
}

function olmScaledOffence(level: number, s: number): number {
  return Math.floor((level * (100 + 7 * Math.floor(Math.sqrt(s - 1)) + (s - 1))) / 100);
}

function olmScaledDefence(level: number, s: number): number {
  return Math.floor((level * (100 + Math.floor(Math.sqrt(s - 1)) + Math.floor(((s - 1) * 7) / 10))) / 100);
}

/** Magic counts as offence, though a part also defends against magic with it. */
export function olmScaledLevels(levels: NpcFormulaStats['levels'], s: number): NpcFormulaStats['levels'] {
  return {
    ...levels,
    attack: olmScaledOffence(levels.attack, s),
    ranged: olmScaledOffence(levels.ranged, s),
    magic: olmScaledOffence(levels.magic, s),
    defence: olmScaledDefence(levels.defence, s),
  };
}

/** The head's solo Magic and Ranged level. */
const OLM_HEAD_LEVEL = 250;

/** What an auto of either style can hit for, given the percent of it the fight's stage allows. */
export function olmAutoMaxHit(stagePercent: number, s: number): number {
  const base = Math.floor((olmScaledOffence(OLM_HEAD_LEVEL, s) + 14) / 10);
  return Math.floor((base * (stagePercent + Math.min(6, Math.floor(s / 8)))) / 100);
}
