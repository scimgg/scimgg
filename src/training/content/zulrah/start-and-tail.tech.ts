import { tech } from '../../tech';
import { NE_TIP, TAIL_DODGE, zulrah } from './binding';

/**
 * The fight's start, as the community's beginner method plays it: run to the north-east tip before
 * the opening's venom clouds close the east arm, attack Zulrah from there, then dodge red Zulrah's two
 * tail slams by moving two tiles away as each stare begins.
 *
 * Rotation 2 (Crimson B), whose second phase is red Zulrah at the middle spot; rotation 1 shares it.
 * From the north-east tip both stares whip from the right, landing five ticks after the stare starts
 * (`ZULRAH_TAIL.stareTicks`); a learner west of Zulrah's middle gets the left one, a tick slower, which
 * the goal and guidance read from the fight rather than assume. Every attempt, the same opening: the
 * clouds are the captured fill (`ZULRAH_CLOUD_FILL`), which ignores where the player stands.
 */
export default tech({
  id: 'zulrah-start-and-tail',
  title: 'Start the fight and dodge the tail',
  goalVersion: 1,
  purpose: 'learn',
  about: 'Find a clear spot, attack Zulrah, and dodge two tail slams.',
  evidence: [
    'docs/encounters/zulrah-facts-spec.md#mechanics',
    'docs/encounters/zulrah-facts-spec.md#measured-in-the-captures',
    'src/encounters/zulrah/clouds.ts',
    'src/encounters/zulrah/rotation.ts',
    'src/npcs/zulrah/zulrah.ts',
    'src/npcs/zulrah/constants.ts',
    'src/data/playerPresets.ts',
    'src/training/content/zulrah/__tests__/zulrahBinding.test.ts',
  ],
  situation: zulrah.situation({ rotation: 2, snakelings: false }),
  places: [NE_TIP, TAIL_DODGE],
  tips: [zulrah.tips.clouds, zulrah.tips.tail],
  guidance: zulrah.guidance(),
  // The example's stares, as its own run locks them (checked in `__tests__/zulrahBinding.test.ts`).
  comparability: zulrah.tailComparability({ 31: NE_TIP, 38: TAIL_DODGE }),
  sections: [zulrah.sections.opening(), ...zulrah.sections.stares()],
});
