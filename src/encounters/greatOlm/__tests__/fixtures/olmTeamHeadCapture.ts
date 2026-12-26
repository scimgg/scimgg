import type { Coordinate } from '../../../../types/simulation';
import { OLM_CYCLE_STEP, type OlmCycleStep, type OlmSide } from '../../constants';

/**
 * Where the Great Olm's head turned with two to four players, extracted from private group recordings and cited
 * by fight id. Players are A to D, a letter meaning one player within one fight only. Selected cases, those
 * that disagree included; `docs/encounters/great-olm-facts-spec.md` has the size of each sample.
 *
 * `tick` counts from the tick the phase's parts appeared (the Head Phase from P3's). Tiles are the simulator's, as the
 * tick starts. A hit is on its launch tick, whatever tick it lands on.
 */
export type OlmTeamPlayer = 'A' | 'B' | 'C' | 'D';
export type OlmTeamTiles = Readonly<Partial<Record<OlmTeamPlayer, Coordinate>>>;
/** `P3` is the last phase with hands, whichever its number: raids of scale 8 and more have further ones. */
export type OlmTeamPhase = 'P1' | 'P2' | 'P3' | 'head';
export type OlmFacing = 'L' | 'M' | 'R';

/**
 * An attack launched at a hand since his last free step (NULL or SPECIAL), `ago` ticks before this one. `dealt`
 * is all its hits: 0 a miss, `null` a hit whose amount cannot be told from another's landing with it.
 */
export type CapturedTeamHit = readonly [
  by: OlmTeamPlayer,
  hand: 'mage' | 'melee',
  ago: number,
  dealt: number | null | 'healed',
];

export interface CapturedTeamBeat {
  readonly fight: string;
  readonly phase: OlmTeamPhase;
  readonly tick: number;
  readonly side: OlmSide;
  readonly step: OlmCycleStep;
  /** A free step that makes up for an auto lost to a turn. */
  readonly shifted?: true;
  readonly facing: OlmFacing;
  readonly tiles: OlmTeamTiles;
  readonly hits: readonly CapturedTeamHit[];
  readonly thralls?: readonly (readonly [hand: 'mage' | 'melee', ago: number, dealt: number])[];
  /** Who had died, and how many ticks before. */
  readonly died?: readonly [OlmTeamPlayer, number];
  /** What he did, a turn as from-to: `RM` is RIGHT to MIDDLE. */
  readonly did: 'attacks' | 'stays' | 'LM' | 'LR' | 'ML' | 'MR' | 'RL' | 'RM';
}

const { AUTO_1, NULL, AUTO_2, SPECIAL } = OLM_CYCLE_STEP;

/** The direction that sees the most players, whatever hand was hit. The last two have the middle seeing most. */
// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_TEAM_MAJORITY: readonly CapturedTeamBeat[] = [
  { fight: '08vmH471', phase: 'P1', tick: 67, side: 'east', step: SPECIAL, facing: 'L', tiles: { A: [37, 43], B: [34, 43], C: [36, 38] }, hits: [['B', 'mage', 8, 25], ['A', 'mage', 7, 11], ['B', 'mage', 3, 1], ['C', 'mage', 2, 23], ['A', 'mage', 1, 0]], did: 'LR' },
  { fight: '0ImMZv2P', phase: 'P1', tick: 51, side: 'west', step: SPECIAL, facing: 'L', tiles: { A: [28, 45], B: [33, 45], C: [30, 52] }, hits: [['C', 'mage', 8, 9], ['A', 'mage', 6, 0], ['B', 'mage', 4, 31], ['C', 'mage', 3, 0]], did: 'LR' },
  { fight: 'jIIXyBbg', phase: 'P3', tick: 70, side: 'west', step: SPECIAL, facing: 'R', tiles: { A: [31, 39], B: [30, 38], C: [28, 38] }, hits: [['C', 'melee', 8, 31]], did: 'RL' },
  { fight: 'ByLHHnoS', phase: 'P1', tick: 51, side: 'east', step: SPECIAL, facing: 'L', tiles: { A: [37, 43], B: [37, 38] }, hits: [['B', 'mage', 5, 15], ['A', 'mage', 4, 25], ['B', 'mage', 1, 0]], did: 'LR' },
  { fight: 'GyeFCvdb', phase: 'P2', tick: 62, side: 'east', step: NULL, facing: 'L', tiles: { A: [37, 43], B: [37, 38], C: [37, 50], D: [35, 43] }, hits: [['A', 'mage', 8, 0], ['C', 'mage', 5, null], ['D', 'mage', 4, null], ['B', 'mage', 3, null], ['A', 'mage', 2, 0], ['D', 'mage', 1, null]], did: 'LR' },
  { fight: 'GyeFCvdb', phase: 'P1', tick: 115, side: 'west', step: SPECIAL, facing: 'M', tiles: { A: [28, 38], B: [28, 50], C: [30, 37], D: [33, 43] }, hits: [['B', 'melee', 5, null], ['A', 'mage', 4, 0], ['D', 'mage', 4, 0], ['B', 'melee', 1, null]], did: 'ML' },
  { fight: 'ByLHHnoS', phase: 'P3', tick: 126, side: 'east', step: NULL, facing: 'R', tiles: { A: [37, 41], B: [37, 45] }, hits: [['A', 'melee', 7, 36], ['B', 'melee', 7, 6], ['A', 'melee', 1, 33]], did: 'RM' },
  { fight: 'GyeFCvdb', phase: 'P3', tick: 78, side: 'west', step: NULL, facing: 'R', tiles: { A: [28, 43], B: [31, 50], C: [30, 49], D: [30, 42] }, hits: [['A', 'melee', 7, 0], ['C', 'melee', 7, 'healed'], ['A', 'mage', 2, 12]], did: 'RM' },
];

/** Tied directions with one hand hit: its side if that side is among the tied, else the middle. */
// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_TEAM_TIES_ONE_HAND: readonly CapturedTeamBeat[] = [
  { fight: 'ByLHHnoS', phase: 'P1', tick: 59, side: 'east', step: NULL, facing: 'R', tiles: { A: [37, 45], B: [37, 38] }, hits: [['A', 'mage', 8, 12], ['B', 'mage', 5, 15], ['A', 'mage', 4, 24], ['B', 'mage', 1, 25]], did: 'RL' },
  { fight: 'ByLHHnoS', phase: 'P3', tick: 230, side: 'east', step: SPECIAL, facing: 'R', tiles: { A: [37, 45], B: [37, 38] }, hits: [['A', 'melee', 8, 48], ['B', 'melee', 4, 19], ['A', 'melee', 3, 2]], did: 'stays' },
  { fight: 'GyeFCvdb', phase: 'P3', tick: 86, side: 'west', step: SPECIAL, facing: 'M', tiles: { A: [28, 38], B: [28, 51], C: [30, 49], D: [35, 43] }, hits: [['D', 'mage', 8, 15], ['B', 'mage', 5, null], ['C', 'mage', 4, 32], ['A', 'mage', 3, null]], did: 'ML' },
  { fight: '0cnnUfM1', phase: 'P1', tick: 19, side: 'east', step: SPECIAL, facing: 'R', tiles: { A: [37, 46], B: [37, 37], C: [31, 45] }, hits: [['A', 'melee', 6, 30], ['B', 'melee', 5, 65]], did: 'RM' },
  { fight: '9dFJU_M2', phase: 'P3', tick: 406, side: 'west', step: SPECIAL, facing: 'L', tiles: { A: [30, 46], B: [29, 50], C: [33, 43] }, hits: [['B', 'mage', 6, null], ['B', 'mage', 1, null]], did: 'LM' },
  { fight: 'bjNXGuNO', phase: 'P3', tick: 366, side: 'west', step: NULL, facing: 'R', tiles: { A: [31, 38], B: [30, 52] }, hits: [['A', 'mage', 7, 14], ['A', 'mage', 3, 11]], did: 'RL' },
  { fight: 'NGECvgVC', phase: 'P3', tick: 46, side: 'west', step: NULL, facing: 'R', tiles: { A: [28, 50], B: [32, 38] }, hits: [['A', 'melee', 8, 48], ['A', 'melee', 3, 19]], did: 'stays' },
];

/** Tied with no hand hit: the middle. Left and right tied above the middle went 22 to 17 (four of them, last). */
// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_TEAM_TIES_NO_HAND: readonly CapturedTeamBeat[] = [
  { fight: 'ByLHHnoS', phase: 'head', tick: 254, side: 'east', step: NULL, facing: 'R', tiles: { A: [37, 47], B: [34, 36] }, hits: [], did: 'RM' },
  { fight: '9dFJU_M2', phase: 'P3', tick: 142, side: 'west', step: NULL, facing: 'L', tiles: { A: [29, 43], B: [33, 44], C: [34, 39] }, hits: [], did: 'LM' },
  { fight: 'YphWaZ9K', phase: 'P1', tick: 123, side: 'east', step: NULL, facing: 'R', tiles: { A: [37, 45], B: [37, 35], C: [37, 39] }, hits: [], did: 'RM' },
  { fight: 'grXcuVYT', phase: 'head', tick: 238, side: 'east', step: NULL, facing: 'L', tiles: { A: [29, 43], B: [33, 35], C: [32, 52], D: [34, 45] }, hits: [], did: 'LM' },
  { fight: 'DmNE3_ZY', phase: 'head', tick: 510, side: 'west', step: NULL, facing: 'M', tiles: { A: [32, 38], B: [28, 50] }, hits: [], did: 'MR' },
  { fight: 'DmNE3_ZY', phase: 'head', tick: 526, side: 'west', step: NULL, facing: 'M', tiles: { A: [28, 38], B: [28, 52] }, hits: [], did: 'ML' },
  { fight: '08vmH471', phase: 'head', tick: 270, side: 'east', step: NULL, facing: 'L', tiles: { A: [34, 52], B: [37, 36], C: [33, 44] }, hits: [], did: 'stays' },
  { fight: 'LN8ExE-X', phase: 'head', tick: 326, side: 'east', step: SPECIAL, facing: 'M', tiles: { A: [37, 43], B: [32, 51], C: [35, 36], D: [28, 51] }, hits: [], did: 'ML' },
];

/**
 * Both hands hit. With one side tied with the middle, that side, though the other hand took more in all of the first
 * four. With both sides tied, the hand that took more damage in all (45 of the 46 recorded with both amounts known).
 */
// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_TEAM_TIES_BOTH_HANDS: readonly CapturedTeamBeat[] = [
  { fight: '08vmH471', phase: 'P3', tick: 142, side: 'east', step: NULL, facing: 'R', tiles: { A: [37, 45], B: [34, 45], C: [37, 38] }, hits: [['C', 'melee', 6, 31], ['B', 'mage', 5, 33], ['A', 'mage', 4, 2], ['C', 'melee', 2, 46]], did: 'RL' },
  { fight: 'LN8ExE-X', phase: 'P2', tick: 62, side: 'west', step: NULL, facing: 'R', tiles: { A: [28, 43], B: [35, 43], C: [28, 51], D: [31, 42] }, hits: [['A', 'mage', 6, 9], ['C', 'melee', 6, 52], ['D', 'mage', 4, 22], ['A', 'mage', 2, 0]], did: 'RL' },
  { fight: 'LkQFdwRQ', phase: 'P3', tick: 222, side: 'east', step: NULL, facing: 'R', tiles: { A: [37, 49], B: [37, 38], C: [33, 43] }, hits: [['C', 'mage', 6, 4], ['A', 'mage', 3, 11], ['C', 'mage', 1, 11], ['B', 'melee', 1, 5]], did: 'stays' },
  { fight: 'grXcuVYT', phase: 'P3', tick: 118, side: 'east', step: SPECIAL, facing: 'L', tiles: { A: [37, 43], B: [37, 39], C: [34, 51], D: [34, 43] }, hits: [['A', 'mage', 8, 17], ['B', 'melee', 8, 29], ['B', 'melee', 7, 2], ['A', 'mage', 5, 38], ['C', 'mage', 4, 4], ['D', 'mage', 3, 0], ['A', 'mage', 2, 26], ['B', 'melee', 1, 9]], did: 'LR' },
  { fight: '0cnnUfM1', phase: 'P3', tick: 110, side: 'east', step: NULL, facing: 'R', tiles: { A: [35, 45], B: [37, 37], C: [34, 44] }, hits: [['B', 'melee', 6, 33], ['C', 'melee', 5, 34], ['A', 'mage', 1, 36], ['B', 'melee', 1, 36]], did: 'stays' },
  { fight: 'ByLHHnoS', phase: 'P1', tick: 11, side: 'east', step: NULL, facing: 'M', tiles: { A: [35, 45], B: [37, 38] }, hits: [['B', 'melee', 3, 3], ['A', 'mage', 1, 41]], did: 'ML' },
  { fight: 'grXcuVYT', phase: 'P3', tick: 38, side: 'east', step: SPECIAL, facing: 'R', tiles: { A: [37, 43], B: [35, 38], C: [35, 50], D: [35, 46] }, hits: [['C', 'mage', 8, 13], ['B', 'melee', 7, 53], ['A', 'melee', 5, 8], ['B', 'melee', 3, 30], ['C', 'mage', 2, 0]], did: 'stays' },
  { fight: 'NGECvgVC', phase: 'P1', tick: 19, side: 'west', step: SPECIAL, facing: 'R', tiles: { A: [28, 50], B: [29, 43] }, hits: [['B', 'melee', 7, 18], ['A', 'melee', 6, 7], ['B', 'mage', 1, 21], ['A', 'melee', 1, 0]], did: 'stays' },
  { fight: 'bjNXGuNO', phase: 'P1', tick: 27, side: 'west', step: NULL, facing: 'R', tiles: { A: [30, 43], B: [28, 50] }, hits: [['A', 'mage', 7, 42], ['B', 'melee', 6, 50], ['A', 'mage', 2, 49], ['B', 'melee', 2, 42]], did: 'stays' },
  { fight: 'bjNXGuNO', phase: 'P1', tick: 171, side: 'west', step: NULL, facing: 'R', tiles: { A: [29, 42], B: [28, 50] }, hits: [['A', 'mage', 6, 16], ['B', 'melee', 4, 24], ['A', 'mage', 2, 10]], did: 'RL' },
  { fight: 'd3mGPAE2', phase: 'P3', tick: 158, side: 'east', step: NULL, facing: 'R', tiles: { A: [37, 38], B: [37, 45] }, hits: [['B', 'melee', 8, 51], ['A', 'mage', 6, 15], ['B', 'mage', 3, 24], ['A', 'mage', 2, 15]], did: 'RL' },
];

/**
 * An attack due (an auto, or one a turn put off to a free step): he attacks while he sees anyone, even when most are
 * elsewhere or a hand was hit.
 */
// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_TEAM_ATTACK_DUE: readonly CapturedTeamBeat[] = [
  { fight: 'ByLHHnoS', phase: 'P1', tick: 15, side: 'east', step: AUTO_2, facing: 'L', tiles: { A: [35, 45], B: [37, 38] }, hits: [['A', 'mage', 2, 38], ['B', 'mage', 1, 16]], did: 'attacks' },
  { fight: '08vmH471', phase: 'P1', tick: 31, side: 'east', step: AUTO_2, facing: 'L', tiles: { A: [36, 45], B: [34, 43], C: [36, 38] }, hits: [['B', 'mage', 3, 10], ['C', 'melee', 3, 13], ['A', 'mage', 1, 0]], did: 'attacks' },
  { fight: 'GyeFCvdb', phase: 'P1', tick: 23, side: 'west', step: AUTO_1, facing: 'L', tiles: { A: [29, 43], B: [32, 50], C: [30, 37], D: [30, 40] }, hits: [['C', 'mage', 1, 58], ['A', 'mage', 1, 0]], did: 'attacks' },
  { fight: 'Hk6dQthj', phase: 'P3', tick: 70, side: 'west', step: SPECIAL, shifted: true, facing: 'M', tiles: { A: [34, 38], B: [28, 39] }, hits: [['A', 'melee', 8, 2], ['B', 'melee', 7, 16]], did: 'attacks' },
  { fight: 'jIIXyBbg', phase: 'P1', tick: 243, side: 'west', step: SPECIAL, shifted: true, facing: 'M', tiles: { A: [28, 47], B: [32, 48], C: [28, 52] }, hits: [['A', 'melee', 1, 39]], did: 'attacks' },
  { fight: 'EoxO6hOl', phase: 'P3', tick: 566, side: 'west', step: SPECIAL, shifted: true, facing: 'R', tiles: { A: [28, 47], B: [28, 50], C: [33, 43] }, hits: [['C', 'mage', 7, 0], ['B', 'melee', 6, 15], ['A', 'melee', 4, 45], ['C', 'mage', 2, null], ['B', 'melee', 1, 10]], did: 'attacks' },
  { fight: 'mMv5E4-0', phase: 'P3', tick: 246, side: 'east', step: SPECIAL, shifted: true, facing: 'R', tiles: { A: [37, 41], B: [32, 45], C: [37, 37], D: [34, 45] }, hits: [['B', 'mage', 7, null], ['C', 'melee', 7, 43], ['D', 'mage', 6, null], ['A', 'melee', 5, 11], ['D', 'mage', 3, 1], ['C', 'melee', 2, 10], ['B', 'mage', 1, null]], did: 'attacks' },
];

/** Nobody in his view: he turns, attack due or not. */
// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_TEAM_NOBODY_IN_VIEW: readonly CapturedTeamBeat[] = [
  { fight: 'Hk6dQthj', phase: 'P3', tick: 66, side: 'west', step: AUTO_2, facing: 'R', tiles: { A: [28, 41], B: [28, 43] }, hits: [['A', 'melee', 4, 2], ['B', 'melee', 3, 16]], did: 'RM' },
  { fight: 'KTDPcgC9', phase: 'P3', tick: 198, side: 'east', step: SPECIAL, shifted: true, facing: 'M', tiles: { A: [35, 50], B: [37, 50] }, hits: [['B', 'melee', 8, 50], ['A', 'melee', 7, 0]], did: 'ML' },
  { fight: '08vmH471', phase: 'P2', tick: 130, side: 'west', step: AUTO_2, facing: 'L', tiles: { A: [28, 47], B: [28, 49], C: [28, 50] }, hits: [['A', 'melee', 3, 47], ['B', 'melee', 1, 48]], did: 'LR' },
  { fight: '0cnnUfM1', phase: 'P3', tick: 66, side: 'east', step: AUTO_2, facing: 'R', tiles: { A: [37, 45], B: [37, 45], C: [37, 45] }, hits: [['C', 'melee', 3, 59]], did: 'RM' },
  { fight: 'TD_ZTlJc', phase: 'P3', tick: 242, side: 'east', step: AUTO_2, facing: 'L', tiles: { A: [35, 43], B: [37, 41], C: [37, 43], D: [37, 37] }, hits: [['A', 'mage', 3, 31], ['C', 'melee', 2, 7], ['D', 'melee', 1, null], ['B', 'melee', 1, null]], did: 'LR' },
  { fight: '08vmH471', phase: 'P1', tick: 35, side: 'east', step: SPECIAL, facing: 'L', tiles: { A: [37, 43], B: [34, 43], C: [37, 38] }, hits: [['B', 'mage', 7, 10], ['C', 'melee', 7, 13], ['A', 'mage', 5, 0], ['C', 'melee', 3, 0], ['B', 'mage', 2, 59]], did: 'LR' },
  { fight: '9dFJU_M2', phase: 'P3', tick: 134, side: 'west', step: SPECIAL, facing: 'R', tiles: { A: [32, 37], B: [28, 38], C: [28, 38] }, hits: [['B', 'melee', 7, 0]], did: 'RL' },
  { fight: 'WyrlE3Pn', phase: 'P3', tick: 70, side: 'west', step: SPECIAL, facing: 'R', tiles: { A: [30, 38], B: [29, 38] }, hits: [], did: 'RL' },
  { fight: 'LN8ExE-X', phase: 'P1', tick: 91, side: 'east', step: NULL, facing: 'L', tiles: { A: [34, 40], B: [32, 43], C: [37, 38], D: [32, 42] }, hits: [['C', 'melee', 8, 0], ['C', 'melee', 3, 0]], did: 'LR' },
];

/**
 * A player who has died counts until they leave the floor, at the end of the 8th tick after the lethal hit, so on
 * that tick's action too (the first two). Without them each of these would differ.
 */
// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_TEAM_DEAD_COUNTED: readonly CapturedTeamBeat[] = [
  { fight: 'GyeFCvdb', phase: 'P3', tick: 246, side: 'west', step: SPECIAL, facing: 'R', tiles: { A: [32, 35], B: [31, 47], C: [30, 51], D: [31, 42] }, hits: [], died: ['B', 8], did: 'RM' },
  { fight: 'neH18xp2', phase: 'P3', tick: 34, side: 'west', step: AUTO_2, facing: 'L', tiles: { A: [28, 50], B: [32, 45], C: [31, 43] }, hits: [['B', 'mage', 3, 31], ['A', 'melee', 2, 0]], died: ['C', 8], did: 'attacks' },
  { fight: 'TD_ZTlJc', phase: 'head', tick: 334, side: 'east', step: NULL, facing: 'L', tiles: { A: [34, 52], B: [31, 43], C: [36, 43], D: [37, 36] }, hits: [], died: ['D', 2], did: 'LR' },
  { fight: 'kyaBh0bd', phase: 'P3', tick: 1838, side: 'west', step: NULL, facing: 'R', tiles: { A: [28, 51], B: [28, 43] }, hits: [['A', 'melee', 7, 0], ['B', 'melee', 4, 0], ['A', 'melee', 2, 0]], died: ['B', 2], did: 'RM' },
  { fight: 'wrMmy1fb', phase: 'head', tick: 1366, side: 'east', step: SPECIAL, facing: 'L', tiles: { A: [35, 52], B: [37, 43], C: [30, 37] }, hits: [], died: ['C', 2], did: 'LR' },
  { fight: 'wrMmy1fb', phase: 'head', tick: 1370, side: 'east', step: AUTO_1, facing: 'R', tiles: { A: [33, 51], B: [37, 45], C: [30, 37] }, hits: [], died: ['C', 6], did: 'attacks' },
  { fight: 'DmNE3_ZY', phase: 'head', tick: 490, side: 'west', step: AUTO_1, facing: 'L', tiles: { A: [32, 45], B: [29, 52], C: [32, 37] }, hits: [], died: ['C', 4], did: 'attacks' },
];

/**
 * Hits that heal the Melee Hand (Auto-Heal) do not count, one launched on the cast tick itself included (the first
 * three).
 */
// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_TEAM_HEALING_HITS: readonly CapturedTeamBeat[] = [
  { fight: 'YphWaZ9K', phase: 'P3', tick: 78, side: 'east', step: NULL, facing: 'R', tiles: { A: [37, 49], B: [35, 38], C: [36, 40] }, hits: [['B', 'melee', 8, 'healed'], ['A', 'mage', 7, 8], ['B', 'mage', 2, 33], ['A', 'mage', 1, 3]], did: 'RM' },
  { fight: 'DmNE3_ZY', phase: 'P3', tick: 270, side: 'west', step: NULL, facing: 'R', tiles: { A: [28, 49], B: [30, 42], C: [31, 51] }, hits: [['A', 'melee', 8, 0], ['C', 'melee', 8, 'healed']], did: 'RM' },
  { fight: 'gUS5-fHs', phase: 'P3', tick: 334, side: 'east', step: NULL, facing: 'R', tiles: { A: [37, 40], B: [36, 39] }, hits: [['A', 'melee', 8, 0], ['B', 'melee', 8, 'healed'], ['A', 'melee', 1, 0]], did: 'RM' },
  { fight: 'f-Q3pySF', phase: 'P3', tick: 78, side: 'east', step: NULL, facing: 'R', tiles: { A: [37, 45], B: [36, 42], C: [32, 37] }, hits: [['A', 'melee', 6, 'healed'], ['B', 'melee', 6, 'healed']], did: 'RM' },
  { fight: 'NGECvgVC', phase: 'P3', tick: 78, side: 'west', step: NULL, facing: 'R', tiles: { A: [28, 50], B: [33, 40] }, hits: [['A', 'melee', 1, 'healed']], did: 'RM' },
];

/** Thralls: hits that dealt damage count from launch, a 0 does not. Whose thrall it was is not known. */
// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_TEAM_THRALLS: readonly CapturedTeamBeat[] = [
  { fight: 'Hk6dQthj', phase: 'P3', tick: 134, side: 'west', step: SPECIAL, facing: 'R', tiles: { A: [29, 43], B: [28, 50] }, hits: [], thralls: [['melee', 7, 1], ['melee', 3, 1]], did: 'stays' },
  { fight: 'kyaBh0bd', phase: 'P3', tick: 1642, side: 'west', step: AUTO_1, facing: 'R', tiles: { B: [28, 42] }, hits: [], thralls: [['mage', 2, 1]], did: 'RL' },
  { fight: 'gUS5-fHs', phase: 'P3', tick: 526, side: 'east', step: NULL, facing: 'R', tiles: { A: [37, 45], B: [37, 38] }, hits: [['B', 'melee', 8, 0], ['A', 'melee', 7, 0]], thralls: [['melee', 5, 0]], did: 'RM' },
  { fight: 'kyaBh0bd', phase: 'P3', tick: 1654, side: 'west', step: SPECIAL, facing: 'L', tiles: { A: [28, 47], B: [28, 48] }, hits: [['B', 'melee', 5, 0], ['A', 'melee', 3, 0]], thralls: [['melee', 6, 0], ['melee', 2, 0]], did: 'LM' },
];

/** Three of the 24 team beats, in 9,669, that the rule does not give. */
// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_TEAM_UNEXPLAINED: readonly CapturedTeamBeat[] = [
  { fight: 'KTDPcgC9', phase: 'P2', tick: 22, side: 'west', step: SPECIAL, facing: 'R', tiles: { A: [28, 50], B: [28, 43] }, hits: [['B', 'melee', 8, 18], ['A', 'mage', 7, 2], ['B', 'mage', 2, 0], ['A', 'mage', 1, 7]], did: 'RL' },
  { fight: '9dFJU_M2', phase: 'P1', tick: 379, side: 'west', step: NULL, facing: 'R', tiles: { A: [28, 42], B: [31, 45], C: [32, 46] }, hits: [['B', 'melee', 7, 42], ['C', 'melee', 5, 22]], did: 'stays' },
  { fight: 'LkQFdwRQ', phase: 'P1', tick: 51, side: 'east', step: SPECIAL, facing: 'L', tiles: { A: [37, 43], B: [36, 39], C: [33, 43] }, hits: [['C', 'mage', 8, 57], ['A', 'mage', 6, 13], ['C', 'mage', 2, 70], ['B', 'mage', 1, 12]], did: 'LR' },
];
