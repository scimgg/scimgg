import { controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, Tile } from '../../model';
import { added, changed, floor, later, take } from './lapControls';
import shadowLap from './shadow-lap.tech';
import { ATTACK_TILES, LAP_TICKS, STOPS, TAKE } from './shadowLap';

/** Graardor appears on tick 10; offsets are ticks since he appeared. */
const own = exampleTake(shadowLap).lap;
const at = (offset: number) => 10 + offset;
const lap = (inputs: readonly OffsetInput[]) => take('lap', inputs);
const fails = (evidence: string, offset: number) =>
  ({ sectionId: 'lap', evidence, kind: 'outcome', tick: at(offset) }) as const;
const [START, , , FOURTH, FIFTH] = ATTACK_TILES;
/** The floor clicks of the detour after the third attack, and the walk back to tile 1. */
const SOUTHEAST = 12;
const SOUTHWEST = 13;
const TO_FOURTH = 14;
const TAKE_ON = 17;
const FOURTH_ATTACK = 16;
const TO_THIRD = 7;
/** Three tiles off the third attack's own. */
const BESIDE_THIRD: Tile = [57, 41];
const FIFTH_ATTACK = 21;
const NEAR_START = 22;
const BACK = 25;
const without = (inputs: readonly OffsetInput[], ...offsets: number[]) =>
  inputs.filter((each) => !offsets.includes(each.beforeOffset) || each.input.kind !== 'walk');
const COLUMN_SOUTH: Tile = [55, 40];
const COLUMN_NORTH: Tile = [55, 42];

export default controls(shadowLap, [
  { name: 'idle', take: {}, failsOn: fails(STOPS[0].attack, 1) },
  {
    name: 'goes straight from tile 3 to tile 4',
    take: lap(changed(without(own, SOUTHWEST, TO_FOURTH), SOUTHEAST, floor(FOURTH))),
    // Without the detour he follows them west and swings as the run under him starts.
    failsOn: { sectionId: 'lap', evidence: "Graardor's attack", kind: 'hazard', tick: at(TAKE_ON) },
  },
  {
    name: 'clicks the floor under the anglerfish instead of taking it',
    take: lap(changed(own, TAKE_ON, floor(FIFTH))),
    failsOn: fails('run under Graardor', TAKE_ON),
  },
  {
    name: 'cancels the Take with a floor click while under him',
    take: lap(added(own, TAKE_ON + 1, floor(FIFTH))),
    failsOn: fails('run under Graardor', TAKE_ON + 1),
  },
  {
    name: 'attacks from tile 5 a tick late',
    take: lap(later(own, FIFTH_ATTACK, 'shot')),
    failsOn: fails('keep the anglerfish on the floor', FIFTH_ATTACK),
  },
  {
    // The walk back clicked a tick late with the next attack: the attack replaces it, from (57,53).
    name: 'attacks from the marked tile next to tile 1 instead of returning',
    take: lap(later(own, BACK)),
    // On time, and he cannot swing before the next run: but from there he does on it (fiveZeroProof.test.ts, T27).
    failsOn: fails('ready for another lap', LAP_TICKS + 1),
  },
  {
    // The walk back alone, a tick late: the next lap's attack is left out.
    name: 'returns to tile 1 a tick late',
    take: lap(changed(later(own, BACK), LAP_TICKS + 1, null, 'shot')),
    failsOn: fails("next lap's first attack", LAP_TICKS + 1),
  },
  {
    name: 'does not attack the next lap',
    take: lap(changed(own, LAP_TICKS + 1, null, 'shot')),
    failsOn: fails("next lap's first attack", LAP_TICKS + 1),
  },
  // The proven alternatives (fiveZeroProof.test.ts).
  {
    name: 'clicks the detour tile straight from tile 3',
    take: lap(changed(without(own, SOUTHWEST), SOUTHEAST, floor([55, 41]))),
    passes: true,
  },
  {
    name: 'steps onto the south tile of the column',
    take: lap(changed(own, SOUTHWEST, floor(COLUMN_SOUTH))),
    passes: true,
  },
  {
    name: 'steps onto the north tile of the column, then to the fourth',
    take: lap(changed(without(own, SOUTHWEST), SOUTHEAST, floor(COLUMN_NORTH))),
    passes: true,
  },
  {
    name: 'goes straight back to tile 1 from tile 5',
    take: lap(changed(without(own, BACK), NEAR_START, floor(START))),
    passes: true,
  },
  {
    name: 'Guided takes the Take',
    take: exampleTake(shadowLap),
    guidedAnswer: { sectionId: 'lap', offset: TAKE_ON, click: TAKE, expect: 'accepted' },
  },
  {
    name: 'Guided refuses the floor under the anglerfish',
    take: exampleTake(shadowLap),
    guidedAnswer: {
      sectionId: 'lap',
      offset: TAKE_ON,
      click: floor(FIFTH),
      expect: { refused: /You clicked the ground, not the anglerfish\./ },
    },
  },
  {
    // He catches them unless the third cast splashed, which nothing shows yet: taken, and said so.
    name: 'Guided takes tile 4 instead of the detour',
    take: exampleTake(shadowLap),
    guidedAnswer: { sectionId: 'lap', offset: SOUTHEAST, click: floor(FOURTH), expect: 'accepted' },
  },
  {
    // Lands beside the column on T12 and on it on T13 by itself (fiveZeroProof.test.ts).
    name: 'Guided takes a click straight onto the detour tile',
    take: exampleTake(shadowLap),
    guidedAnswer: { sectionId: 'lap', offset: SOUTHEAST, click: floor([55, 41]), expect: 'accepted' },
  },
  {
    // Where the straight click passes on T12: a run off the column, which the next click reaches in time.
    name: 'Guided takes stopping beside the column, with the step onto it still to come',
    take: exampleTake(shadowLap),
    guidedAnswer: { sectionId: 'lap', offset: SOUTHEAST, click: floor([54, 42]), expect: 'accepted' },
  },
  {
    name: 'Guided takes the south tile of the column',
    take: exampleTake(shadowLap),
    guidedAnswer: { sectionId: 'lap', offset: SOUTHWEST, click: floor(COLUMN_SOUTH), expect: 'accepted' },
  },
  {
    name: 'Guided takes tile 1 straight from tile 5',
    take: exampleTake(shadowLap),
    guidedAnswer: { sectionId: 'lap', offset: NEAR_START, click: floor(START), expect: 'accepted' },
  },
  // The run under him, from the opening lesson this lap took in.
  {
    name: 'does not attack from tile 4',
    take: lap(changed(own, FOURTH_ATTACK, null, 'shot')),
    failsOn: fails(STOPS[3].attack, FOURTH_ATTACK),
  },
  {
    name: 'takes the anglerfish a tick late',
    take: lap(later(own, TAKE_ON)),
    failsOn: fails('run under Graardor', TAKE_ON),
  },
  {
    name: 'attacks from beside the third tile',
    take: lap(changed(own, TO_THIRD, floor(BESIDE_THIRD))),
    passes: true,
  },
  {
    name: 'Guided takes a tile beside the third',
    take: exampleTake(shadowLap),
    guidedAnswer: { sectionId: 'lap', offset: TO_THIRD, click: floor(BESIDE_THIRD), expect: 'accepted' },
  },
]);
