import { controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { Take, TakeInput, Tile } from '../../model';
import { beforeOffset, walkTo } from '../../tech';
import { NE_TIP, TAIL_DODGE, zulrah } from './binding';
import startAndTail from './start-and-tail.tech';

/**
 * Written for rotation 2's opening on the pinned seeds: Zulrah rises on tick 1 and the opening's
 * clouds land from tick 15 (the base), 21 and 22 (the east arm below its top rows); red Zulrah's first
 * stare starts on tick 31 and, from the north-east tip, its slam lands on 36; the second stare starts
 * on 38 and lands on 43. A stare locks the tile the player stood on before its tick's movement, and
 * the slam reads them on the tick before it lands.
 */
const example = exampleTake(startAndTail);
const NW_TIP: Tile = [24, 70];
const ctrlWalk = (tile: Tile): TakeInput => ({ kind: 'walk', to: tile, ctrl: true });

/** The example with one section's inputs replaced. */
function withSection(section: 'opening' | 'first-stare' | 'second-stare', inputs: Take[string]): Take {
  return { ...example, [section]: inputs };
}

const opening = { sectionId: 'opening' } as const;
const first = { sectionId: 'first-stare', cycle: 1 } as const;
const second = { sectionId: 'second-stare', cycle: 1 } as const;

export default controls(startAndTail, [
  {
    name: 'idle',
    take: {},
    failsOn: { ...opening, evidence: 'venom cloud at the start', kind: 'hazard', tick: 15 },
  },
  {
    name: 'starts running as the first clouds are about to land',
    take: withSection('opening', [beforeOffset(13, walkTo(NE_TIP)), beforeOffset(20, zulrah.attackZulrah)]),
    failsOn: { ...opening, evidence: 'venom cloud at the start', kind: 'hazard', tick: 15 },
  },
  {
    name: 'runs to the tip but never attacks',
    take: withSection('opening', [beforeOffset(1, walkTo(NE_TIP))]),
    failsOn: { ...opening, evidence: 'attack on Zulrah', kind: 'outcome', tick: 31 },
  },
  {
    name: 'walks to the tip, with run off',
    take: withSection('opening', [beforeOffset(1, ctrlWalk(NE_TIP)), beforeOffset(12, zulrah.attackZulrah)]),
    passes: true,
  },
  {
    name: 'stands one tile down from the tip and dodges from there',
    take: {
      opening: [beforeOffset(1, walkTo([32, 69])), beforeOffset(8, zulrah.attackZulrah)],
      'first-stare': [beforeOffset(1, walkTo(TAIL_DODGE))],
      'second-stare': [beforeOffset(1, walkTo([32, 69]))],
    },
    passes: true,
  },
  {
    // The route the other way round: the stares met on the tip's east tile, dodged to the tip and back.
    // (A run straight there is taken too; its attack from there is in range on the game's item stats
    // only, so it is played in `__tests__/zulrahArena.test.ts`.)
    name: 'meets the stares on the east tile of the tip, and dodges to the tip and back',
    take: {
      opening: [
        beforeOffset(1, walkTo(NE_TIP)),
        beforeOffset(8, zulrah.attackZulrah),
        beforeOffset(12, walkTo(TAIL_DODGE)),
      ],
      'first-stare': [beforeOffset(1, walkTo(NE_TIP))],
      'second-stare': [beforeOffset(1, walkTo(TAIL_DODGE))],
    },
    passes: true,
  },
  {
    // The tiles two away from it are the cloud-covered arm below or off the island: no dodge exists.
    name: 'stands between the tip and the dodge tile',
    take: { opening: [beforeOffset(1, walkTo([33, 69])), beforeOffset(8, zulrah.attackZulrah)] },
    failsOn: { ...first, evidence: 'tail slam', kind: 'hazard', tick: 36 },
  },
  {
    // West of Zulrah's middle the tail whips from the left and lands a tick later; the opening's last
    // clouds cover the west arm, so there is no clear tile two away to dodge onto.
    name: 'runs to the northwest tip and stays',
    take: { opening: [beforeOffset(1, walkTo(NW_TIP)), beforeOffset(8, zulrah.attackZulrah)] },
    failsOn: { ...first, evidence: 'tail slam', kind: 'hazard', tick: 37 },
  },
  {
    name: 'does not move for the first stare',
    take: withSection('first-stare', []),
    failsOn: { ...first, evidence: 'tail slam', kind: 'hazard', tick: 36 },
  },
  {
    name: 'moves as the tail lands',
    take: withSection('first-stare', [beforeOffset(5, walkTo(TAIL_DODGE))]),
    failsOn: { ...first, evidence: 'tail slam', kind: 'hazard', tick: 36 },
  },
  {
    name: 'moves a tick before the tail lands',
    take: withSection('first-stare', [beforeOffset(4, walkTo(TAIL_DODGE))]),
    passes: true,
  },
  {
    name: 'moves only one tile',
    take: withSection('first-stare', [beforeOffset(1, walkTo([33, 69]))]),
    failsOn: { ...first, evidence: 'tail slam', kind: 'hazard', tick: 36 },
  },
  {
    name: 'dodges into a venom cloud',
    take: withSection('first-stare', [beforeOffset(1, walkTo([32, 68]))]),
    failsOn: { ...first, evidence: 'venom cloud while dodging', kind: 'hazard' },
  },
  {
    name: 'dodges the second stare to another clear tile',
    take: withSection('second-stare', [beforeOffset(1, walkTo([32, 69]))]),
    passes: true,
  },
  {
    name: 'does not move for the second stare',
    take: withSection('second-stare', []),
    failsOn: { ...second, evidence: 'tail slam', kind: 'hazard', tick: 43 },
  },
  {
    // The clouds miss it: Guided takes the run, and says the learner has to move on for the tail.
    name: 'Guided takes a run to the tile beside the tip',
    take: example,
    guidedAnswer: { sectionId: 'opening', offset: 1, click: walkTo([33, 69]), expect: 'accepted' },
  },
  {
    name: 'Guided takes a run to the northwest tip',
    take: example,
    guidedAnswer: { sectionId: 'opening', offset: 1, click: walkTo(NW_TIP), expect: 'accepted' },
  },
  {
    name: 'Guided refuses a run the clouds catch',
    take: example,
    guidedAnswer: {
      sectionId: 'opening',
      offset: 1,
      click: walkTo([33, 67]),
      expect: { refused: 'Clouds will land on that tile.' },
    },
  },
  {
    // Moving on straight away gets round before the clouds close the bottom of the island.
    name: 'runs to the northwest tip, then straight back to the northeast one',
    take: withSection('opening', [
      beforeOffset(1, walkTo(NW_TIP)),
      beforeOffset(7, walkTo(NE_TIP)),
      beforeOffset(19, zulrah.attackZulrah),
    ]),
    passes: true,
  },
  {
    name: 'leaves the northwest tip a tick too late',
    take: withSection('opening', [beforeOffset(1, walkTo(NW_TIP)), beforeOffset(8, walkTo(NE_TIP))]),
    failsOn: { ...opening, evidence: 'venom cloud at the start', kind: 'hazard', tick: 15 },
  },
  {
    name: 'stands beside the tip, then moves onto it before the stare',
    take: withSection('opening', [
      beforeOffset(1, walkTo([33, 69])),
      beforeOffset(8, zulrah.attackZulrah),
      beforeOffset(25, walkTo(NE_TIP)),
    ]),
    passes: true,
  },
  {
    name: 'Guided refuses a dodge of one tile',
    take: example,
    guidedAnswer: {
      sectionId: 'first-stare',
      offset: 1,
      click: walkTo([33, 69]),
      expect: { refused: 'The tail would still hit you there' },
    },
  },
  {
    name: 'Guided refuses a dodge into a cloud',
    take: example,
    guidedAnswer: {
      sectionId: 'first-stare',
      offset: 1,
      click: walkTo([32, 68]),
      expect: { refused: 'A venom cloud is there' },
    },
  },
  {
    name: 'Guided takes the second dodge to another clear tile',
    take: example,
    guidedAnswer: { sectionId: 'second-stare', offset: 1, click: walkTo([32, 69]), expect: 'accepted' },
  },
]);
