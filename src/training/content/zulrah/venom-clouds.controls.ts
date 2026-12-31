import { controls } from '../../controls';
import type { Take, TakeInput, Tile } from '../../model';
import { beforeOffset, walkTo } from '../../tech';
import { WEST_SIDE } from './binding';
import venomClouds from './venom-clouds.tech';

/**
 * Written for rotation 2's fourth phase on the pinned seeds: green Zulrah surfaces on the west spot
 * on tick 67, the cycle's start, and spits on 70, 73 and 76; its clouds land on 73 and 74 (the east
 * arm's foot and the base's east end), 76 and 77 (the rest of the east arm, its tip included), and 79
 * and 80 (the base's middle and west end). A cloud hit on a tick reads the tile the player stood on
 * the tick before.
 */
const crossing = (inputs: Take[string]): Take => ({ crossing: inputs });
const ctrlWalk = (tile: Tile): TakeInput => ({ kind: 'walk', to: tile, ctrl: true });
const hit = { sectionId: 'crossing', evidence: 'venom cloud while crossing', kind: 'hazard' } as const;

export default controls(venomClouds, [
  { name: 'idle', take: {}, failsOn: { ...hit, tick: 77 } },
  {
    name: 'starts running a tick later',
    take: crossing([beforeOffset(2, walkTo(WEST_SIDE))]),
    passes: true,
  },
  {
    name: 'starts running as the first orbs are spat',
    take: crossing([beforeOffset(3, walkTo(WEST_SIDE))]),
    failsOn: { ...hit, tick: 73 },
  },
  {
    name: 'runs to the far corner of the west side',
    take: crossing([beforeOffset(1, walkTo([22, 62]))]),
    passes: true,
  },
  {
    name: 'walks, with run off',
    take: crossing([beforeOffset(1, ctrlWalk(WEST_SIDE))]),
    failsOn: hit,
  },
  {
    name: 'stops in the middle of the base',
    take: crossing([beforeOffset(1, walkTo([28, 62]))]),
    failsOn: { ...hit, tick: 79 },
  },
  {
    name: 'Guided takes a run to the far corner',
    take: { crossing: [] },
    guidedAnswer: { sectionId: 'crossing', offset: 1, click: walkTo([22, 62]), expect: 'accepted' },
  },
  {
    name: 'Guided refuses a stop in the middle of the base',
    take: { crossing: [] },
    guidedAnswer: {
      sectionId: 'crossing',
      offset: 1,
      click: walkTo([28, 62]),
      expect: { refused: 'Clouds will land on that tile.' },
    },
  },
  {
    name: 'Guided refuses a run down the east side',
    take: { crossing: [] },
    guidedAnswer: {
      sectionId: 'crossing',
      offset: 1,
      click: walkTo([33, 64]),
      expect: { refused: 'Clouds will land on that tile.' },
    },
  },
]);
