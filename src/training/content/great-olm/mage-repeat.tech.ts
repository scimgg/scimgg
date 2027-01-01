import type { Variation } from '../../model';
import { tech } from '../../tech';
import type { OlmWall } from './binding';
import { MAGE_EVIDENCE, mageGuidance, type ReadBranch, WALL_NAMES } from './mageCycle';
import {
  LAP_TIP,
  lapExample,
  openingLap,
  RISE_OPENS,
  repeatComparability,
  repeatedLap,
  repeatRouteOf,
  repeatSituation,
} from './mageLap';
import { standardPlaces } from './standardTiles';

/**
 * 3:0 from the start of the phase until the mage hand falls: lap after lap on the learner's own rolls, each
 * first cast's hit or splash read off Olm's head. A missed lap is counted and the next one judged as soon as
 * they are back in it. Two fights on each wall, the first cast a hit in one and a splash in the other, so
 * even the opening has to be read.
 */
const TILES = ['Pinky', 'Mage Mid / Turn', 'Third cast', 'Mage Far'] as const;

interface World {
  readonly name: string;
  readonly wall: OlmWall;
  readonly branch: ReadBranch;
}
const WORLDS: readonly World[] = (['east', 'west'] as const).flatMap((wall) => [
  { name: `${WALL_NAMES[wall]}, first spell hits`, wall, branch: 'across' as const },
  { name: `${WALL_NAMES[wall]}, first spell misses`, wall, branch: 'middle' as const },
]);
const [first, ...others] = WORLDS;

const ENDINGS: Readonly<Record<ReadBranch, string>> = {
  across: "Your first spell hit, so you didn't need to skip a cast.",
  middle: 'Your first spell splashed. You skipped one cast, then went back to the usual cycle.',
};
const details = ({ name, wall, branch }: World) => ({
  name,
  setup: wall,
  // The wall's tiles alone, the same for its hit and its splash: nothing marked gives the way away.
  markers: standardPlaces('mage', TILES, wall),
  teaching: { ending: ENDINGS[branch] },
});

export default tech({
  id: 'olm-mage-repeat',
  title: 'Keep casting until the hand falls',
  goalVersion: 1,
  purpose: 'method',
  topic: '3:0 mage hand',
  // The packs' names for its tiles, which players know them by.
  aliases: [...TILES, 'Mage Back', 'full phase', 'lap after lap', 'whole hand', 'splash'],
  buildsOn: 'olm-mage-splash',
  about: 'Repeat the cycle until the mage hand falls, whether your first spell hits or splashes.',
  evidence: [...MAGE_EVIDENCE, 'src/training/content/great-olm/__tests__/mageLap.test.ts'],
  teaching: {
    focus: 'If Olm turns to the mage hand, run back and cast. If he stops in the middle, run farther and skip a cast.',
  },
  situation: repeatSituation(first.wall, first.branch),
  markers: standardPlaces('mage', TILES, first.wall),
  tips: [LAP_TIP],
  comparability: repeatComparability(WORLDS.map(({ branch }) => branch)),
  guidance: mageGuidance(repeatRouteOf),
  sections: [
    { ...openingLap, example: lapExample(first.wall, first.branch, RISE_OPENS) },
    { ...repeatedLap, example: lapExample(first.wall, 'across') },
  ],
  variations: [
    details(first),
    ...others.map(
      (world): Variation => ({
        ...details(world),
        situation: repeatSituation(world.wall, world.branch),
        example: {
          opening: lapExample(world.wall, world.branch, RISE_OPENS),
          lap: lapExample(world.wall, 'across'),
        },
      }),
    ),
  ],
});
