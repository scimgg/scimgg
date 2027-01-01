import { tech } from '../../tech';
import { NE_TIP, TAIL_DODGE, WEST_SIDE, zulrah } from './binding';

/**
 * The beginner method from the fight's first tick, in rotation 2 (Crimson B), about 48 seconds: the
 * opening and red Zulrah's two stares as "Start the fight and dodge the tail" plays them, blue Zulrah
 * in the middle met with Protect from Magic as "Choose your protection prayer" does, then the run to
 * the west side as green Zulrah comes up on the west spot, as "Get past the venom clouds" plays it,
 * and a click on Zulrah again once there: the fight's loop of moving and attacking. Every section is
 * the shared one (`zulrah.sections`). Zulrah's attacks and snakelings are on, as in
 * the fight; neither a snakeling's hits nor the gear is judged.
 *
 * The green Zulrah in the west here is rotation 2's fourth phase, which spits clouds and makes no
 * attack, not the Jad phase, which comes late in the rotation (`jad-phase.tech.ts`).
 */

/** Rotation 2's third phase, blue Zulrah in the middle, surfaces on tick 49; its fourth, green in the west, on 67. */
const BLUE = { rotation: 2, index: 2 } as const;
const GREEN_WEST = { rotation: 2, index: 3 } as const;
const GREEN_WEST_SURFACES = 67;
/** The example's click on Zulrah again: the run to the west side ends on tick 75, and the learner stands. */
const ATTACK_AGAIN = 10;

/**
 * The crossing, after blue: green comes up only once blue has made its attacks, which a learner out of
 * its sight puts off (`after`), and the prayer section hands over to it as it comes up (`handsOverTo`).
 */
const crossing = zulrah.sections.crossing({
  position: GREEN_WEST,
  surfaces: GREEN_WEST_SURFACES,
  name: 'Crossing',
  attackAgain: ATTACK_AGAIN,
  after: BLUE,
});

export default tech({
  id: 'zulrah-steps-together',
  title: 'Change sides and attack again',
  goalVersion: 1,
  purpose: 'learn',
  buildsOn: 'zulrah-protection-prayer',
  // It starts on the fight's first tick, as the first lesson does: nothing has happened yet.
  about: 'Dodge the tail, choose your prayer, then cross before the clouds arrive.',
  teaching: {
    opening: 'Run to the northeast tip and dodge the tail. Use Protect from Magic when blue Zulrah surfaces.',
    focus: 'Watch where green Zulrah surfaces next. If it comes up in the west, run west and attack again.',
    ending: 'You crossed before the clouds blocked your path.',
  },
  aliases: ['opening', 'full start', 'change sides'],
  evidence: [
    'docs/encounters/zulrah-facts-spec.md#fight-structure',
    'docs/encounters/zulrah-facts-spec.md#mechanics',
    'docs/encounters/zulrah-facts-spec.md#measured-in-the-captures',
    'src/encounters/zulrah/clouds.ts',
    'src/encounters/zulrah/rotation.ts',
    'src/npcs/zulrah/zulrah.ts',
    'src/data/playerPresets.ts',
    'src/training/content/zulrah/__tests__/zulrahBinding.test.ts',
    'src/training/content/zulrah/__tests__/zulrahSight.test.ts',
  ],
  situation: zulrah.situation({ rotation: 2, snakelings: true }),
  markers: { places: [NE_TIP, TAIL_DODGE, WEST_SIDE] },
  tips: [zulrah.tips.clouds, zulrah.tips.tail, zulrah.tips.blue, zulrah.tips.crossing],
  guidance: zulrah.guidance(),
  // The example's stares, as its own run locks them, the same as the first lesson's, and blue's attacks
  // on its schedule, which a learner out of its sight puts off.
  comparability: zulrah.comparable(
    zulrah.tailComparability({ 31: NE_TIP, 38: TAIL_DODGE }),
    zulrah.attackComparability(),
  ),
  sections: [
    zulrah.sections.opening(),
    ...zulrah.sections.stares(),
    zulrah.sections.prayer({
      phaseIndex: 2,
      color: 'blue',
      within: zulrah.prayerWithin(BLUE),
      name: 'Prayer',
      handsOverTo: crossing.start,
    }),
    crossing,
  ],
});
