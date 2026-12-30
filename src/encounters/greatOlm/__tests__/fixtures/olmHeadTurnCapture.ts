import type { Coordinate } from '../../../../types/simulation';
import { OLM_CYCLE_STEP, type OlmCycleStep, type OlmSide } from '../../constants';

/**
 * Head turns that tell the two claw-hit rules apart, from private encounter recordings cited by fight
 * id and tick (`joiuPy0l` and `QTtwQcqI` are one recorder's, `b23xFqmF` another's, all solo; `gUS5-fHs` is a
 * duo). Read as `olmSpecialsCapture.ts` reads them: tiles are the simulator's, a player's tile is the one at
 * the end of the tick, and an attack is on its launch tick, whatever tick its splat lands on.
 *
 * Each trace starts with the player inside the head's view, facing MIDDLE unless it says otherwise, so the
 * simulator needs none of the history before it. Between them they show:
 * - the head returns from a side to MIDDLE on a free NULL or SPECIAL step anywhere MIDDLE sees the player
 *   (within 5 rows of the centre) unless that side's hand was hit since the last NULL or SPECIAL;
 * - a hit is forgotten on the next NULL or SPECIAL and not before: a turn on AUTO_1 or AUTO_2 keeps it;
 * - a swing that will heal the Melee Hand is no hit, one launched on the Auto-Heal cast tick included.
 */
export interface CapturedHeadTurnTrace {
  readonly source: string;
  readonly shows: string;
  readonly side: OlmSide;
  readonly phase: '1' | '2' | '3' | 'head';
  /** The first head action of the trace, and the cycle step it is on. */
  readonly firstAction: { readonly tick: number; readonly step: OlmCycleStep };
  /** The Left Claw casts Auto-Heal on this tick (a SPECIAL). */
  readonly autoHealAt?: number;
  /**
   * The head already faces LEFT, the Mage Hand having been hit up to the NULL or SPECIAL on the tick before the
   * first row.
   */
  readonly facing?: 'LEFT';
  /** The player's tile at the end of the tick before the first row. */
  readonly start: Coordinate;
  readonly ticks: readonly CapturedHeadTurnTick[];
}

/** A head attack by the way it faces, or a turn as from-to (`RM` is RIGHT to MIDDLE). */
export type CapturedHeadAction = 'L' | 'M' | 'R' | 'LM' | 'LR' | 'ML' | 'MR' | 'RL' | 'RM';

/** `[tick, the player's tile at its end, the head's action, the player's attack launched]`. */
export type CapturedHeadTurnTick = readonly [
  tick: number,
  end: Coordinate,
  head: CapturedHeadAction | null,
  attack?: 'mage hit' | 'mage miss' | 'melee hit' | 'melee miss',
];

const { AUTO_1, NULL, AUTO_2, SPECIAL } = OLM_CYCLE_STEP;

// biome-ignore format: one recorded tick per line keeps the fixture reviewable
export const OLM_HEAD_TURN_TRACES: readonly CapturedHeadTurnTrace[] = [
  {
    source: 'joiuPy0l@3918',
    shows: 'returns RIGHT to MIDDLE from 5 rows out, with hits on the other hand only',
    side: 'west', phase: '2', firstAction: { tick: 3906, step: AUTO_1 }, start: [33, 48],
    ticks: [
      [3903, [33, 48], null, 'mage hit'],
      [3904, [35, 50], null],
      [3905, [35, 50], null],
      [3906, [35, 50], 'MR'],
      [3907, [35, 50], null],
      [3908, [35, 48], null],
      [3909, [33, 46], null, 'mage hit'],
      [3910, [33, 44], 'R'],
      [3911, [34, 43], null],
      [3912, [34, 43], null, 'mage hit'],
      [3913, [34, 45], null],
      [3914, [34, 47], 'R'],
      [3915, [34, 47], null, 'mage miss'],
      [3916, [34, 49], null],
      [3917, [34, 49], null],
      [3918, [34, 49], 'RM', 'mage hit'],
    ],
  },
  {
    // Both swings since the 6374 SPECIAL miss, so the faced hand has no fresh hit.
    source: 'QTtwQcqI@6382',
    shows: 'returns RIGHT to MIDDLE from 3 rows out when both swings at the Melee Hand missed',
    side: 'west', phase: '2', firstAction: { tick: 6374, step: SPECIAL }, start: [28, 47],
    ticks: [
      [6371, [28, 47], null, 'melee hit'],
      [6372, [28, 49], null],
      [6373, [28, 50], null],
      [6374, [28, 50], 'MR'],
      [6375, [28, 50], null, 'melee miss'],
      [6376, [28, 49], null],
      [6377, [28, 47], null],
      [6378, [28, 47], 'R'],
      [6379, [28, 47], null, 'melee miss'],
      [6380, [28, 47], null],
      [6381, [28, 47], null],
      [6382, [29, 47], 'RM'],
    ],
  },
  {
    // The only recorded return from LEFT beyond 2 rows. The player attacks the head throughout, which marks
    // neither side.
    source: 'QTtwQcqI@7156',
    shows: 'returns LEFT to MIDDLE from 4 rows out in the Head Phase',
    side: 'east', phase: 'head', firstAction: { tick: 7144, step: AUTO_1 }, start: [32, 46],
    ticks: [
      [7144, [34, 45], 'M'],
      [7145, [34, 47], null],
      [7146, [33, 49], null],
      [7147, [32, 50], null],
      [7148, [34, 48], 'ML'],
      [7149, [32, 48], null],
      [7150, [31, 47], null],
      [7151, [33, 46], null],
      [7152, [33, 46], 'L'],
      [7153, [33, 48], null],
      [7154, [32, 50], null],
      [7155, [34, 48], null],
      [7156, [34, 48], 'LM'],
    ],
  },
  {
    // The 4657 swing lands during Auto-Heal: its splat is a heal (type 6, 24), not a hit.
    source: 'joiuPy0l@4663',
    shows: 'returns RIGHT to MIDDLE from 3 rows out when the only fresh hit healed the Melee Hand',
    side: 'east', phase: '3', firstAction: { tick: 4651, step: AUTO_2 }, autoHealAt: 4655, start: [34, 44],
    ticks: [
      [4651, [36, 42], 'M'],
      [4652, [37, 41], null, 'melee hit'],
      [4653, [37, 41], null],
      [4654, [37, 43], null],
      [4655, [37, 45], 'MR'],
      [4656, [37, 43], null],
      [4657, [37, 41], null, 'melee hit'],
      [4658, [37, 39], null],
      [4659, [36, 38], 'R'],
      [4660, [36, 40], null],
      [4661, [35, 41], null],
      [4662, [35, 41], null],
      [4663, [33, 42], 'RM'],
    ],
  },
  {
    // The recorder of a duo. The 4917 swing's splats, on 4918, are heals of 27 and 7. The other player, out of
    // the middle's view until 4925, missed the Melee Hand on 4916 and 4917 and attacked neither hand after, so
    // only the recorder's swing could have kept the head RIGHT.
    source: 'gUS5-fHs@4925',
    shows: 'returns RIGHT to MIDDLE from 4 rows out after a swing launched on the Auto-Heal cast tick',
    side: 'east', phase: '3', firstAction: { tick: 4913, step: AUTO_2 }, autoHealAt: 4917, facing: 'LEFT', start: [37, 44],
    ticks: [
      [4910, [37, 44], null],
      [4911, [37, 42], null],
      [4912, [37, 41], null, 'melee hit'],
      [4913, [37, 41], 'LR'],
      [4914, [37, 41], null],
      [4915, [37, 41], null],
      [4916, [37, 41], null],
      [4917, [37, 41], 'R', 'melee hit'],
      [4918, [37, 41], null],
      [4919, [36, 41], null],
      [4920, [36, 42], null],
      [4921, [35, 42], 'R'],
      [4922, [35, 41], null],
      [4923, [36, 40], null],
      [4924, [37, 40], null, 'melee hit'],
      [4925, [36, 42], 'RM'],
    ],
  },
  {
    // 2596 and 2608 are alike but for the step of the turn before them: in the recording both have hits 6, 9
    // and 12 ticks old and a miss 3 ticks old, and the player on the same tile. 2592 is a NULL, so 2590's
    // hit is forgotten there though it lands on 2593; 2604 is an AUTO_1, so 2602's is kept. No expiry by age
    // can give both.
    source: 'b23xFqmF@2596 and 2608',
    shows: 'forgets a hit launched before a NULL, and keeps one through a turn on AUTO_1',
    side: 'east', phase: '1', firstAction: { tick: 2592, step: NULL }, start: [31, 39],
    ticks: [
      [2590, [31, 39], null, 'mage hit'],
      [2591, [31, 38], null],
      [2592, [30, 39], 'MR'],
      [2593, [31, 41], null, 'mage miss'],
      [2594, [31, 43], null],
      [2595, [31, 45], null],
      [2596, [31, 45], 'RM', 'mage hit'],
      [2597, [31, 43], null],
      [2598, [31, 41], null],
      [2599, [31, 41], null, 'mage hit'],
      [2600, [31, 39], 'M'],
      [2601, [31, 39], null],
      [2602, [31, 39], null, 'mage hit'],
      [2603, [31, 38], null],
      [2604, [30, 39], 'MR'],
      [2605, [31, 41], null, 'mage miss'],
      [2606, [31, 43], null],
      [2607, [31, 45], null],
      [2608, [31, 45], 'RL', 'mage hit'],
    ],
  },
  {
    // Six turns in a row: the player is out of the head's view on every step.
    source: 'b23xFqmF@3158',
    shows: 'keeps a hit through a turn on AUTO_2 to the SPECIAL after it',
    side: 'west', phase: '2', firstAction: { tick: 3142, step: SPECIAL }, start: [34, 48],
    ticks: [
      [3139, [34, 48], null, 'mage hit'],
      [3140, [34, 50], null],
      [3141, [34, 50], null],
      [3142, [34, 48], 'MR', 'mage hit'],
      [3143, [34, 46], null],
      [3144, [35, 45], null],
      [3145, [33, 43], null, 'mage miss'],
      [3146, [33, 45], 'RL'],
      [3147, [34, 46], null],
      [3148, [34, 46], null, 'mage hit'],
      [3149, [34, 48], null],
      [3150, [34, 48], 'LM'],
      [3151, [34, 48], null, 'mage hit'],
      [3152, [34, 50], null],
      [3153, [34, 50], null],
      [3154, [34, 48], 'MR'],
      [3155, [34, 46], null],
      [3156, [34, 44], null],
      [3157, [33, 43], null],
      [3158, [31, 44], 'RL'],
    ],
  },
];
