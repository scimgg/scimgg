import { controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput } from '../../model';
import { added, changed, floor, later } from './lapControls';
import crossing from './shadow-crossing.tech';
import { ATTACK_TILES, TAKE } from './shadowLap';

/**
 * Graardor appears on tick 10, and the opening counts from there. The run under him opens on tick 25,
 * on tile 4: its attack is due on 26, the Take on 27, the attack from tile 5 on 31. Each of its
 * controls plays the opening as the example does.
 */
const own = exampleTake(crossing);
const opening = (offset: number) => 10 + offset;
const run = (offset: number) => 25 + offset;
const ATTACK = 1;
const TAKE_ON = 2;
const FIFTH_ATTACK = 6;
const [, , , FOURTH, FIFTH] = ATTACK_TILES;
const fails = (evidence: string, offset: number) =>
  ({ sectionId: 'crossing', evidence, kind: 'outcome', tick: run(offset) }) as const;
/** The whole lesson with the run under him played as `inputs`. */
const withRun = (inputs: readonly OffsetInput[]) => ({ ...own, crossing: inputs });
const without = (inputs: readonly OffsetInput[], ...offsets: number[]) =>
  inputs.filter((each) => !offsets.includes(each.beforeOffset) || each.input.kind !== 'walk');

export default controls(crossing, [
  {
    name: 'idle',
    take: {},
    failsOn: { sectionId: 'lap', evidence: 'attack from tile 1', kind: 'outcome', tick: opening(1) },
  },
  {
    name: 'goes straight from tile 3 to tile 4',
    take: { ...own, lap: changed(without(own.lap, 13, 14), 12, floor(FOURTH)) },
    failsOn: { sectionId: 'lap', evidence: 'detour', kind: 'outcome', tick: opening(13) },
  },
  {
    name: 'clicks the detour tile straight from tile 3',
    take: { ...own, lap: changed(without(own.lap, 13), 12, floor([55, 41])) },
    passes: true,
  },
  {
    name: 'opens, then does not attack from tile 4',
    take: withRun(changed(own.crossing, ATTACK, null, 'shot')),
    failsOn: fails('attack from tile 4', ATTACK),
  },
  {
    // A floor click onto the fish's tile takes the same way and does not hold him.
    name: 'opens, then clicks the floor under the anglerfish instead of taking it',
    take: withRun(changed(own.crossing, TAKE_ON, floor(FIFTH))),
    failsOn: fails('run under Graardor', TAKE_ON),
  },
  {
    name: 'opens, then cancels the Take with a floor click while under him',
    take: withRun(added(own.crossing, TAKE_ON + 1, floor(FIFTH))),
    failsOn: fails('run under Graardor', TAKE_ON + 1),
  },
  {
    name: 'opens, then takes the anglerfish a tick late',
    take: withRun(later(own.crossing, TAKE_ON)),
    failsOn: fails('run under Graardor', TAKE_ON),
  },
  {
    // The Take is still in force as they reach the fish, and picks it up.
    name: 'opens, then attacks from tile 5 a tick late',
    take: withRun(later(own.crossing, FIFTH_ATTACK, 'shot')),
    failsOn: fails('keep the anglerfish on the floor', FIFTH_ATTACK),
  },
  {
    name: 'Guided takes the Take',
    take: own,
    guidedAnswer: { sectionId: 'crossing', offset: TAKE_ON, click: TAKE, expect: 'accepted' },
  },
  {
    name: 'Guided refuses the floor under the anglerfish',
    take: own,
    guidedAnswer: {
      sectionId: 'crossing',
      offset: TAKE_ON,
      click: floor(FIFTH),
      expect: { refused: /You clicked the ground, not the anglerfish\./ },
    },
  },
  {
    name: 'Guided takes a click straight onto the detour tile',
    take: own,
    guidedAnswer: { sectionId: 'lap', offset: 12, click: floor([55, 41]), expect: 'accepted' },
  },
]);
