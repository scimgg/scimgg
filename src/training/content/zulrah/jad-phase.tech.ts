import type { Variation } from '../../model';
import { tech, walkTo } from '../../tech';
import { JAD_TILE, zulrah } from './binding';

/**
 * The Jad phase: late in each rotation green Zulrah alternates ranged and magic attacks, ten of them
 * here, and the learner switches protection prayer for each. Its tell is where it comes up after blue:
 * in rotations 1 and 2 blue on the south spot dives and green comes up in the west, opening on ranged;
 * in rotations 3 and 4 blue in the middle dives and green comes up in the east, opening on magic
 * (`ZULRAH_ROTATIONS`). One world of each, rotations 2 and 3.
 *
 * The fight before is played quietly with the learner on `JAD_TILE`, which Zulrah sees from both
 * Jad spots on the pinned cache (`__tests__/zulrahArena.test.ts`), and the seek ends five ticks before
 * blue dives, so the learner watches blue sit on its spot and dive there. Clouds and snakelings are
 * off: neither changes when Zulrah attacks (`__tests__/zulrahBinding.test.ts`), and the lesson is the
 * prayers alone.
 */

/** Green Zulrah surfaces in the Jad phase on these ticks, from the fight's start (`__tests__/zulrahBinding.test.ts`). */
const WEST = { rotation: 2, index: 8, surfaces: 214 } as const;
const EAST = { rotation: 3, index: 9, surfaces: 244 } as const;
/** Ticks of blue on its spot before it dives. */
const BLUE_SHOWN = 5;

const situation = (jad: typeof WEST | typeof EAST) =>
  zulrah.situation({
    rotation: jad.rotation,
    snakelings: false,
    clouds: false,
    prefix: [{ beforeTick: 2, input: walkTo(JAD_TILE) }],
    throughTick: zulrah.seekBeforeDive(jad.surfaces, BLUE_SHOWN),
  });

const variations: Variation[] = [
  { name: 'Green in the west' },
  {
    name: 'Green in the east',
    situation: situation(EAST),
    example: { jad: zulrah.jadExample(EAST) },
  },
];

export default tech({
  id: 'zulrah-jad-phase',
  title: 'Switch prayers in the Jad phase',
  goalVersion: 1,
  purpose: 'learn',
  buildsOn: 'zulrah-steps-together',
  about: 'In the Jad phase, green Zulrah alternates Ranged and Magic. Watch where blue dives.',
  evidence: [
    'docs/encounters/zulrah-facts-spec.md#fight-structure',
    'docs/encounters/zulrah-facts-spec.md#mechanics',
    'src/encounters/zulrah/rotation.ts',
    'src/npcs/zulrah/zulrah.ts',
    'src/npcs/zulrah/constants.ts',
    'src/core/combat/CombatSystem.ts',
    'src/training/content/zulrah/__tests__/zulrahBinding.test.ts',
    'src/training/content/zulrah/__tests__/zulrahArena.test.ts',
    'src/training/content/zulrah/__tests__/zulrahSight.test.ts',
  ],
  situation: situation(WEST),
  places: [JAD_TILE],
  tips: [zulrah.tips.jadOpening, zulrah.tips.jadSwitch],
  guidance: zulrah.guidance(),
  // The example's attacks come on schedule; a learner out of Zulrah's sight puts them off.
  comparability: zulrah.attackComparability(),
  sections: [zulrah.sections.jad(WEST)],
  variations,
});
