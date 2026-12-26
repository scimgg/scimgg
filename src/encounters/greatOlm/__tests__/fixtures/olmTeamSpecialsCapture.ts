import type { Coordinate } from '../../../../types/simulation';
import type { OlmSide } from '../../constants';
import type { OlmFacing, OlmTeamPhase, OlmTeamPlayer, OlmTeamTiles } from './olmTeamHeadCapture';

/**
 * The Great Olm's attacks and specials against two to four players, extracted from private group recordings. Read as
 * `olmTeamHeadCapture.ts`; selected cases, those that disagree included, with the size of each sample in
 * `docs/encounters/great-olm-facts-spec.md`. A raid's `scale` is not its number of players: it follows the party the
 * raid was set to.
 */
interface CapturedTeamCast {
  readonly fight: string;
  readonly phase: OlmTeamPhase;
  readonly tick: number;
  readonly side: OlmSide;
  readonly facing: OlmFacing;
  /** Everyone on the floor as the tick starts. */
  readonly tiles: OlmTeamTiles;
}

/** A basic attack: one shot, of one style, at everyone in view and at nobody else. */
export interface CapturedTeamAuto extends CapturedTeamCast {
  readonly style: 'magic' | 'ranged';
  readonly at: readonly OlmTeamPlayer[];
  /** Who had died, and how many ticks before. */
  readonly died?: readonly [OlmTeamPlayer, number];
}

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_TEAM_AUTOS: readonly CapturedTeamAuto[] = [
  { fight: 'ByLHHnoS', phase: 'P1', tick: 15, side: 'east', facing: 'L', tiles: { A: [35, 45], B: [37, 38] }, style: 'ranged', at: ['A'] },
  { fight: '08vmH471', phase: 'P1', tick: 23, side: 'east', facing: 'L', tiles: { A: [36, 45], B: [35, 46], C: [37, 37] }, style: 'magic', at: ['A', 'B'] },
  { fight: '0ImMZv2P', phase: 'P1', tick: 99, side: 'west', facing: 'R', tiles: { A: [28, 46], B: [28, 49], C: [28, 51] }, style: 'ranged', at: ['A', 'B', 'C'] },
  { fight: 'GyeFCvdb', phase: 'P1', tick: 39, side: 'west', facing: 'R', tiles: { A: [29, 43], B: [30, 48], C: [28, 36], D: [31, 43] }, style: 'magic', at: ['B'] },
  { fight: 'grXcuVYT', phase: 'P1', tick: 15, side: 'east', facing: 'R', tiles: { A: [37, 41], B: [37, 38], C: [37, 43], D: [35, 50] }, style: 'magic', at: ['A', 'B', 'C'] },
  { fight: 'grXcuVYT', phase: 'P1', tick: 135, side: 'east', facing: 'R', tiles: { A: [37, 39], B: [36, 37], C: [37, 41], D: [33, 38] }, style: 'magic', at: ['A', 'B', 'C', 'D'] },
  { fight: 'GyeFCvdb', phase: 'P3', tick: 250, side: 'west', facing: 'M', tiles: { A: [30, 35], C: [28, 51], D: [30, 43] }, style: 'magic', at: ['D'], died: ['D', 2] },
  { fight: 'DmNE3_ZY', phase: 'head', tick: 490, side: 'west', facing: 'L', tiles: { A: [32, 45], B: [29, 52], C: [32, 37] }, style: 'ranged', at: ['C'], died: ['C', 4] },
];

/** Prayer Spheres: one to three in a cast, each at a different player in view and of a different style. */
export interface CapturedTeamSpheres extends CapturedTeamCast {
  readonly scale: number;
  /** In the order sent, with the ticks each flies. */
  readonly spheres: readonly (readonly [style: 'magic' | 'ranged' | 'melee', at: OlmTeamPlayer, flight: number])[];
}

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_TEAM_SPHERES: readonly CapturedTeamSpheres[] = [
  { fight: '08vmH471', phase: 'P1', tick: 63, scale: 3, side: 'east', facing: 'L', tiles: { A: [37, 44], B: [34, 43], C: [36, 38] }, spheres: [['melee', 'A', 6]] },
  { fight: 'jIIXyBbg', phase: 'P3', tick: 362, scale: 7, side: 'west', facing: 'M', tiles: { A: [29, 40], B: [33, 43], C: [28, 50] }, spheres: [['magic', 'B', 6]] },
  { fight: '08vmH471', phase: 'P2', tick: 26, scale: 3, side: 'west', facing: 'L', tiles: { A: [28, 41], B: [31, 43], C: [32, 50] }, spheres: [['melee', 'A', 6], ['ranged', 'B', 4]] },
  { fight: '0ImMZv2P', phase: 'P3', tick: 178, scale: 3, side: 'west', facing: 'R', tiles: { A: [29, 42], B: [28, 49], C: [28, 50] }, spheres: [['magic', 'B', 6], ['ranged', 'C', 4]] },
  { fight: '0cnnUfM1', phase: 'P3', tick: 18, scale: 7, side: 'east', facing: 'R', tiles: { A: [37, 41], B: [37, 37], C: [37, 39] }, spheres: [['ranged', 'C', 6]] },
  { fight: 'YphWaZ9K', phase: 'P3', tick: 50, scale: 3, side: 'east', facing: 'R', tiles: { A: [37, 41], B: [31, 37], C: [37, 39] }, spheres: [['magic', 'C', 6], ['ranged', 'A', 4]] },
  { fight: 'grXcuVYT', phase: 'P3', tick: 18, scale: 5, side: 'east', facing: 'R', tiles: { A: [37, 41], B: [37, 37], C: [37, 46], D: [37, 39] }, spheres: [['melee', 'B', 6], ['magic', 'A', 4]] },
  { fight: '0cnnUfM1', phase: 'P2', tick: 250, scale: 7, side: 'west', facing: 'R', tiles: { A: [28, 45], B: [28, 51], C: [28, 50] }, spheres: [['melee', 'B', 6], ['magic', 'A', 4], ['ranged', 'C', 4]] },
  { fight: '9dFJU_M2', phase: 'P3', tick: 42, scale: 7, side: 'west', facing: 'R', tiles: { A: [28, 47], B: [28, 51], C: [28, 49] }, spheres: [['ranged', 'B', 6], ['melee', 'C', 4], ['magic', 'A', 4]] },
  { fight: 'GyeFCvdb', phase: 'P3', tick: 130, scale: 5, side: 'west', facing: 'M', tiles: { A: [28, 43], B: [28, 47], C: [28, 49], D: [28, 43] }, spheres: [['magic', 'B', 6]] },
  { fight: 'LN8ExE-X', phase: 'P1', tick: 111, scale: 5, side: 'east', facing: 'M', tiles: { A: [37, 41], B: [37, 41], C: [37, 41], D: [37, 41] }, spheres: [['ranged', 'B', 6], ['magic', 'C', 4]] },
];

/** Crystal Burst: a small crystal under everyone on the floor, in view or not; one where players share a tile. */
export interface CapturedTeamBurst extends CapturedTeamCast {
  readonly crystals: readonly Coordinate[];
  /** Who got no crystal: `pool` with an acid pool on their tile (7 of 8 recorded), `unexplained` without one. */
  readonly without?: Readonly<Partial<Record<OlmTeamPlayer, 'pool' | 'unexplained'>>>;
}

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_TEAM_BURSTS: readonly CapturedTeamBurst[] = [
  { fight: 'ByLHHnoS', phase: 'P3', tick: 22, side: 'east', facing: 'R', tiles: { A: [37, 45], B: [37, 38] }, crystals: [[37, 38], [37, 45]] },
  { fight: 'KTDPcgC9', phase: 'P2', tick: 262, side: 'west', facing: 'R', tiles: { A: [28, 47], B: [28, 47] }, crystals: [[28, 47]] },
  { fight: '08vmH471', phase: 'P1', tick: 19, side: 'east', facing: 'R', tiles: { A: [37, 45], B: [34, 45], C: [37, 38] }, crystals: [[34, 45], [37, 38], [37, 45]] },
  { fight: 'jIIXyBbg', phase: 'P1', tick: 355, side: 'west', facing: 'R', tiles: { A: [28, 51], B: [29, 50], C: [28, 51] }, crystals: [[28, 51], [29, 50]] },
  { fight: 'jIIXyBbg', phase: 'P1', tick: 307, side: 'west', facing: 'R', tiles: { A: [28, 47], B: [28, 47], C: [28, 47] }, crystals: [[28, 47]] },
  { fight: 'GyeFCvdb', phase: 'P1', tick: 19, side: 'west', facing: 'R', tiles: { A: [28, 43], B: [30, 50], C: [28, 37], D: [28, 42] }, crystals: [[28, 37], [28, 42], [28, 43], [30, 50]] },
  { fight: 'grXcuVYT', phase: 'P1', tick: 19, side: 'east', facing: 'R', tiles: { A: [37, 45], B: [37, 38], C: [37, 45], D: [35, 50] }, crystals: [[35, 50], [37, 38], [37, 45]] },
  { fight: 'grXcuVYT', phase: 'P1', tick: 163, side: 'east', facing: 'R', tiles: { A: [37, 37], B: [37, 37], C: [37, 41], D: [37, 39] }, crystals: [[37, 37], [37, 39], [37, 41]] },
  { fight: 'LN8ExE-X', phase: 'P2', tick: 246, side: 'west', facing: 'R', tiles: { A: [28, 47], B: [28, 49], C: [28, 47], D: [28, 47] }, crystals: [[28, 47], [28, 49]] },
  { fight: 'KTDPcgC9', phase: 'P2', tick: 214, side: 'west', facing: 'R', tiles: { A: [28, 50], B: [29, 46] }, crystals: [[28, 50]], without: { B: 'pool' } },
  { fight: '0cnnUfM1', phase: 'P1', tick: 259, side: 'east', facing: 'R', tiles: { A: [37, 41], B: [32, 37], C: [33, 40] }, crystals: [[32, 37], [37, 41]], without: { C: 'unexplained' } },
];

/** Teleport Portals: everyone on the floor is paired at random, in view or not; with three, one is left out. */
export interface CapturedTeamPortals extends CapturedTeamCast {
  readonly pairs: readonly (readonly [OlmTeamPlayer, OlmTeamPlayer])[];
  /** Whether each recording player got the "You have been paired with" line. The one left out gets none. */
  readonly told: Readonly<Partial<Record<OlmTeamPlayer, boolean>>>;
  /** A pair still apart as the portals go off: their tiles as cast + `at` starts, and what each took a tick later. */
  readonly swap?: {
    readonly pair: readonly [OlmTeamPlayer, OlmTeamPlayer];
    readonly at: number;
    readonly from: readonly [Coordinate, Coordinate];
    readonly damage: readonly [number, number];
  };
}

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_TEAM_PORTALS: readonly CapturedTeamPortals[] = [
  { fight: '08vmH471', phase: 'P1', tick: 147, side: 'east', facing: 'R', tiles: { A: [37, 41], B: [37, 39], C: [37, 37] }, pairs: [['A', 'B']], told: { A: true, C: false } },
  { fight: '0ImMZv2P', phase: 'P1', tick: 99, side: 'west', facing: 'R', tiles: { A: [28, 46], B: [28, 49], C: [28, 51] }, pairs: [['B', 'C']], told: { A: false, B: true } },
  { fight: 'YphWaZ9K', phase: 'P3', tick: 118, side: 'east', facing: 'R', tiles: { A: [36, 45], B: [37, 38], C: [34, 45] }, pairs: [['A', 'B']], told: { A: true, B: true } },
  { fight: 'EoxO6hOl', phase: 'P3', tick: 342, side: 'east', facing: 'L', tiles: { A: [35, 52], B: [37, 37], C: [30, 45] }, pairs: [['A', 'C']], told: { B: false } },
  { fight: '0cnnUfM1', phase: 'P1', tick: 291, side: 'east', facing: 'R', tiles: { A: [37, 41], B: [37, 37], C: [37, 39] }, pairs: [['A', 'C']], told: { B: false }, swap: { pair: ['A', 'C'], at: 10, from: [[33, 47], [37, 43]], damage: [20, 20] } },
  { fight: 'ZpQ0QqP5', phase: 'P3', tick: 54, side: 'west', facing: 'R', tiles: { A: [28, 51], B: [28, 47], C: [35, 46] }, pairs: [['A', 'C']], told: { A: true }, swap: { pair: ['A', 'C'], at: 10, from: [[28, 49], [28, 45]], damage: [21, 21] } },
  { fight: 'NGECvgVC', phase: 'P2', tick: 198, side: 'east', facing: 'R', tiles: { A: [37, 38], B: [37, 43] }, pairs: [['A', 'B']], told: { B: true }, swap: { pair: ['A', 'B'], at: 9, from: [[34, 43], [37, 41]], damage: [15, 15] } },
  { fight: 'GyeFCvdb', phase: 'P1', tick: 51, side: 'west', facing: 'L', tiles: { A: [29, 45], B: [29, 50], C: [31, 36], D: [31, 45] }, pairs: [['B', 'D'], ['A', 'C']], told: { A: true, B: true, D: true } },
  { fight: 'GyeFCvdb', phase: 'P1', tick: 147, side: 'west', facing: 'R', tiles: { A: [28, 47], B: [28, 50], C: [30, 47], D: [28, 47] }, pairs: [['A', 'C'], ['B', 'D']], told: { A: true, B: true, D: true } },
  { fight: 'GyeFCvdb', phase: 'P2', tick: 198, side: 'east', facing: 'R', tiles: { A: [37, 41], B: [37, 38], C: [37, 39], D: [37, 38] }, pairs: [['C', 'D'], ['A', 'B']], told: { A: true, B: true, D: true } },
  { fight: 'TD_ZTlJc', phase: 'P2', tick: 182, side: 'west', facing: 'R', tiles: { A: [28, 47], B: [28, 49], C: [28, 45], D: [28, 51] }, pairs: [['A', 'B'], ['C', 'D']], told: { C: true }, swap: { pair: ['C', 'D'], at: 10, from: [[34, 48], [33, 51]], damage: [15, 15] } },
];

/**
 * Damage the Melee Hand took between two of his free steps, as `[ticks before the second, damage]`, and whether it
 * clenched on the second. The threshold goes by the raid's scale, not by how many hit it.
 */
export interface CapturedClenchWindow {
  readonly fight: string;
  readonly scale: number;
  readonly players: number;
  readonly damage: readonly (readonly [ago: number, damage: number])[];
  readonly clenched: boolean;
}

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_TEAM_CLENCH_WINDOWS: readonly CapturedClenchWindow[] = [
  { fight: 'NGECvgVC', scale: 2, players: 2, damage: [[0, 43]], clenched: false },
  { fight: 'kyaBh0bd', scale: 2, players: 1, damage: [[6, 28], [4, 2], [1, 14], [0, 2]], clenched: true },
  { fight: 'd3mGPAE2', scale: 3, players: 2, damage: [[6, 33], [1, 20]], clenched: false },
  { fight: '08vmH471', scale: 3, players: 3, damage: [[7, 1], [6, 1], [5, 45], [2, 2], [1, 13]], clenched: true },
  { fight: 'kYBovoE4', scale: 3, players: 3, damage: [[6, 4], [4, 39], [0, 24]], clenched: true },
  { fight: 'gVKmEa8e', scale: 4, players: 3, damage: [[7, 27], [2, 37]], clenched: false },
  { fight: 'LN8ExE-X', scale: 5, players: 4, damage: [[7, 27], [2, 54]], clenched: false },
  { fight: 'grXcuVYT', scale: 5, players: 4, damage: [[7, 37], [5, 1], [1, 1], [0, 56]], clenched: true },
  { fight: 'TD_ZTlJc', scale: 6, players: 4, damage: [[4, 43], [1, 19], [0, 45]], clenched: true },
  { fight: 'f-Q3pySF', scale: 7, players: 3, damage: [[5, 62], [0, 54]], clenched: false },
  { fight: '0cnnUfM1', scale: 7, players: 3, damage: [[7, 30], [6, 59], [2, 27]], clenched: false },
  { fight: 'mMv5E4-0', scale: 9, players: 4, damage: [[7, 51], [2, 40]], clenched: false },
];

/** All the damage a claw took from its phase's start to its death: its hitpoints, plus the few it regenerated. */
export const OLM_CLAW_DAMAGE_BY_SCALE: readonly {
  readonly fight: string;
  readonly scale: number;
  /** Players on the floor in that phase. */
  readonly players: number;
  readonly mageHand: number;
  /** Phases with claws. */
  readonly phases: number;
}[] = [
  { fight: 'joiuPy0l', scale: 1, players: 1, mageHand: 602, phases: 3 },
  { fight: 'gUS5-fHs', scale: 2, players: 2, mageHand: 901, phases: 3 },
  { fight: 'KTDPcgC9', scale: 3, players: 2, mageHand: 1201, phases: 3 },
  { fight: 'KbCnaaIv', scale: 4, players: 3, mageHand: 1501, phases: 3 },
  { fight: 'LN8ExE-X', scale: 5, players: 4, mageHand: 1801, phases: 3 },
  { fight: 'TD_ZTlJc', scale: 6, players: 4, mageHand: 2101, phases: 3 },
  { fight: 'f-Q3pySF', scale: 7, players: 3, mageHand: 2402, phases: 3 },
  { fight: 'mMv5E4-0', scale: 9, players: 4, mageHand: 2101, phases: 4 },
  { fight: 'EoxO6hOl', scale: 15, players: 3, mageHand: 3906, phases: 4 },
  { fight: 'wrMmy1fb', scale: 23, players: 3, mageHand: 5406, phases: 5 },
];

/**
 * Life Siphon: everyone off both pools is sapped 8 ticks after the cast, in view or not, and the head heals five times
 * what they took together, or all it is missing.
 */
export interface CapturedTeamSiphon extends CapturedTeamCast {
  readonly pools: readonly [Coordinate, Coordinate];
  /** The tiles as the pools go off. */
  readonly standing: OlmTeamTiles;
  readonly damage: Readonly<Partial<Record<OlmTeamPlayer, number>>>;
  readonly healed: number;
  /** What the head was missing, where that is less. */
  readonly missing?: number;
}

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_TEAM_SIPHONS: readonly CapturedTeamSiphon[] = [
  { fight: 'gUS5-fHs', phase: 'head', tick: 738, side: 'east', facing: 'M', tiles: { A: [35, 43], B: [33, 37] }, pools: [[36, 40], [30, 45]], standing: { A: [35, 45], B: [37, 38] }, damage: { A: 10, B: 10 }, healed: 100 },
  { fight: '9dFJU_M2', phase: 'head', tick: 626, side: 'west', facing: 'L', tiles: { A: [28, 45], B: [28, 50], C: [32, 36] }, pools: [[36, 37], [31, 41]], standing: { A: [31, 41], B: [30, 52], C: [35, 37] }, damage: { B: 20, C: 20 }, healed: 200 },
  { fight: 'jIIXyBbg', phase: 'head', tick: 498, side: 'west', facing: 'R', tiles: { A: [28, 43], B: [30, 37], C: [31, 52] }, pools: [[28, 45], [29, 50]], standing: { A: [28, 45], B: [30, 36], C: [29, 50] }, damage: { B: 16 }, healed: 80 },
  { fight: 'f-Q3pySF', phase: 'head', tick: 434, side: 'east', facing: 'R', tiles: { A: [37, 45], B: [30, 52], C: [34, 38] }, pools: [[28, 36], [30, 42]], standing: { A: [32, 43], B: [30, 51], C: [37, 36] }, damage: { A: 20, B: 15, C: 17 }, healed: 260 },
  { fight: 'TD_ZTlJc', phase: 'head', tick: 386, side: 'east', facing: 'R', tiles: { A: [36, 52], B: [29, 45], C: [37, 45], D: [34, 35] }, pools: [[32, 37], [30, 43]], standing: { A: [36, 52], B: [30, 43], C: [32, 43], D: [37, 36] }, damage: { A: 21, C: 21, D: 20 }, healed: 310 },
  { fight: 'KTDPcgC9', phase: 'head', tick: 514, side: 'east', facing: 'R', tiles: { A: [37, 38], B: [37, 45] }, pools: [[32, 38], [31, 44]], standing: { A: [32, 38], B: [31, 44] }, damage: {}, healed: 0 },
  { fight: 'Hk6dQthj', phase: 'head', tick: 290, side: 'west', facing: 'M', tiles: { A: [30, 45], B: [29, 51] }, pools: [[35, 42], [32, 47]], standing: { A: [35, 42], B: [28, 50] }, damage: { B: 13 }, healed: 50, missing: 50 },
  { fight: 'mMv5E4-0', phase: 'head', tick: 258, side: 'east', facing: 'R', tiles: { A: [36, 43], B: [36, 43], C: [35, 45], D: [36, 45] }, pools: [[33, 36], [36, 40]], standing: { A: [35, 45], B: [31, 51], C: [33, 36], D: [33, 46] }, damage: { A: 15, B: 12, D: 16 }, healed: 0, missing: 0 },
  { fight: 'DmNE3_ZY', phase: 'head', tick: 562, side: 'west', facing: 'L', tiles: { A: [30, 45], B: [31, 52], C: [28, 37] }, pools: [[30, 35], [32, 44]], standing: { A: [31, 43], B: [29, 52], C: [30, 35] }, damage: { A: 21, B: 16 }, healed: 185 },
];

/**
 * Deep Burn passing on: on a burning player's pulse, whoever is within a tile of them and not burning catches it. The
 * burner counts from before their step that tick, the other from before or after theirs, as the server came to them.
 */
export interface CapturedBurnContact {
  readonly fight: string;
  readonly phase: OlmTeamPhase;
  readonly tick: number;
  /** Which of the burner's six pulses, where the recording shows it: the first is the landing. */
  readonly pulse: number | null;
  readonly burner: Coordinate;
  readonly other: { readonly before: Coordinate; readonly after: Coordinate };
  readonly caught: boolean;
  readonly odd?: true;
}

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const OLM_TEAM_BURN_CONTACTS: readonly CapturedBurnContact[] = [
  { fight: '9dFJU_M2', phase: 'P1', tick: 305, pulse: 1, burner: [28, 47], other: { before: [28, 47], after: [28, 47] }, caught: true },
  { fight: 'ZpQ0QqP5', phase: 'P2', tick: 109, pulse: 5, burner: [35, 39], other: { before: [35, 39], after: [35, 39] }, caught: true },
  { fight: 'GyeFCvdb', phase: 'P1', tick: 153, pulse: 6, burner: [28, 47], other: { before: [28, 47], after: [28, 47] }, caught: true },
  { fight: 'KHYPY5sZ', phase: 'head', tick: 268, pulse: 2, burner: [36, 45], other: { before: [37, 45], after: [37, 45] }, caught: true },
  { fight: '0cnnUfM1', phase: 'P2', tick: 253, pulse: null, burner: [28, 50], other: { before: [28, 51], after: [28, 51] }, caught: true },
  { fight: 'TD_ZTlJc', phase: 'P3', tick: 125, pulse: 1, burner: [37, 41], other: { before: [34, 43], after: [36, 42] }, caught: true },
  { fight: '0ImMZv2P', phase: 'P2', tick: 108, pulse: 6, burner: [37, 41], other: { before: [37, 39], after: [37, 41] }, caught: true },
  { fight: '08vmH471', phase: 'P3', tick: 60, pulse: 4, burner: [37, 39], other: { before: [37, 39], after: [37, 41] }, caught: true },
  { fight: 'd3mGPAE2', phase: 'P1', tick: 329, pulse: null, burner: [33, 45], other: { before: [34, 46], after: [33, 48] }, caught: false },
  { fight: 'KbCnaaIv', phase: 'P3', tick: 147, pulse: 3, burner: [31, 50], other: { before: [30, 50], after: [30, 48] }, caught: false },
  { fight: 'ZpQ0QqP5', phase: 'P3', tick: 131, pulse: 1, burner: [28, 45], other: { before: [28, 51], after: [28, 51] }, caught: false },
  { fight: 'LkQFdwRQ', phase: 'P1', tick: 85, pulse: 3, burner: [37, 43], other: { before: [37, 40], after: [37, 40] }, caught: false },
  { fight: 'mMv5E4-0', phase: 'P3', tick: 100, pulse: 2, burner: [36, 44], other: { before: [37, 43], after: [35, 43] }, caught: false, odd: true },
];

/**
 * A burner whose burn ends on this tick, beside another who pulses on it: their burn dissipates and they catch the
 * other's, "I will burn with you." with the dissipate line. The only time it could have happened.
 */
export const OLM_TEAM_LAST_PULSE_CATCH = {
  fight: 'LN8ExE-X',
  phase: 'P1',
  tick: 191,
  ending: [37, 41],
  other: [36, 42],
} as const;

/**
 * A caught burn, in ticks from the pulse that passed it on, the same whichever pulse that was (`GyeFCvdb`, a sixth;
 * `KTDPcgC9`; `aubQPjl1`, a fifth): nothing on that tick but the shout, then five pulses.
 */
export const OLM_CAUGHT_BURN = {
  shout: { at: 0, text: 'I will burn with you.' },
  pulses: [8, 16, 24, 32, 40],
  damage: { at: [9, 17, 25, 33, 41], each: 5 },
  dissipates: 40,
} as const;
