import { controls } from '../../controls';
import type { Take, TakeInput, Tile } from '../../model';
import { beforeOffset, walkTo } from '../../tech';
import { DRILL_START } from './binding';
import crystalBurst from './crystal-burst.tech';
import { BURST_DODGE } from './drills';

/**
 * Written for the pinned seed: the crystals appear under the learner on DRILL_START on tick 1, the
 * cycle's start, and erupt on tick 5 (offset 4), hitting whoever stood on the tile as that tick
 * began. So the last click that gets the learner off is before offset 3.
 */
const [x, y] = DRILL_START;
const hit = { sectionId: 'burst', evidence: BURST_DODGE, kind: 'outcome', cycle: 1, tick: 5 } as const;
const burst = (...inputs: [number, TakeInput][]): Take => ({
  burst: inputs.map(([offset, input]) => beforeOffset(offset, input)),
});
const walkSlowly = (tile: Tile): TakeInput => ({ kind: 'walk', to: tile, ctrl: true });

export default controls(crystalBurst, [
  { name: 'idle', take: {}, failsOn: hit },
  { name: 'steps off as the crystals grow', take: burst([4, walkTo([x + 1, y])]), failsOn: hit },
  { name: 'steps off the tick before they grow', take: burst([3, walkTo([x + 1, y])]), passes: true },
  { name: 'runs two tiles the other way', take: burst([1, walkTo([x - 2, y])]), passes: true },
  { name: 'walks one tile, with Ctrl', take: burst([1, walkSlowly([x, y + 1])]), passes: true },
  {
    name: 'steps off, then walks back onto the crystals',
    take: burst([1, walkTo([x + 1, y])], [2, walkTo([x, y])]),
    failsOn: hit,
  },
  {
    name: 'steps off, then back on after they grow',
    take: burst([1, walkTo([x + 1, y])], [4, walkTo([x, y])]),
    passes: true,
  },
  {
    name: 'Guided takes a step to the southwest',
    take: {},
    guidedAnswer: { sectionId: 'burst', offset: 1, click: walkTo([x - 1, y - 1]), expect: 'accepted' },
  },
  {
    name: 'Guided refuses a click on the crystals',
    take: {},
    guidedAnswer: {
      sectionId: 'burst',
      offset: 1,
      click: walkTo([x, y]),
      expect: { refused: 'That leaves you on the crystals when they grow.' },
    },
  },
  {
    // Run two tiles east, then walk back: on the tell of tick 3 the learner is a tile off the
    // crystals, but their walk would put them back on before the eruption reads them.
    name: 'Guided refuses carrying on back onto the crystals',
    take: burst([1, walkTo([x + 2, y])], [2, walkSlowly([x, y])]),
    guidedAnswer: {
      sectionId: 'burst',
      offset: 3,
      click: walkTo([x, y]),
      expect: { refused: 'That leaves you on the crystals when they grow.' },
    },
  },
  {
    name: 'Guided takes stopping a tile off the crystals',
    take: burst([1, walkTo([x + 2, y])], [2, walkSlowly([x, y])]),
    guidedAnswer: { sectionId: 'burst', offset: 3, click: walkTo([x + 1, y]), expect: 'accepted' },
  },
]);
