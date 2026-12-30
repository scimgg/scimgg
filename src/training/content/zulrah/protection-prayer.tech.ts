import type { Variation } from '../../model';
import { tech } from '../../tech';
import { NE_TIP, zulrah } from './binding';

/**
 * Zulrah's second form, green or blue, met on the north-east tip with its protection prayer turned on
 * as it comes up. The opening (the lesson before's run to the tip and attack) is played quietly; the
 * lesson starts as Zulrah surfaces on the east spot. Rotation 3 (Serp) brings green Zulrah there,
 * ranged only; rotation 4 (Tanz) blue, mostly magic with some ranged (facts spec, Measured: blue's
 * style). Zulrah judges a protection prayer when it makes the attack, so the prayer must be on by
 * then, and the damage record keeps it (`zulrah.prayerGoal`). Snakelings are on: they come in both
 * worlds, and the learner meets them as they would.
 *
 * The north-east tip is clear of the opening's clouds through this phase, and Zulrah on the east spot
 * sees it (`__tests__/zulrahArena.test.ts`, on the pinned cache's pillars).
 */

/** Zulrah's next form surfaces on tick 28; the opening's dive, on 25, plays live. */
const THROUGH_TICK = zulrah.seekBeforeDive(28);
/** The longer of the two worlds' windows: blue's, whose six attacks follow its four snakeling orbs. */
const PRAYER_TICKS = Math.max(
  zulrah.prayerWithin({ rotation: 3, index: 1 }),
  zulrah.prayerWithin({ rotation: 4, index: 1 }),
);

/**
 * What Watch's figure says for each prayer: the prompt, then the snakeling advice, where the learner
 * meets the snakelings. Guided's hold keeps the short prompt.
 */
const SAY_GREEN = 'Green: Protect from Missiles. Let your ring handle the little snakes.';
const SAY_BLUE = 'Blue: Protect from Magic. Let your ring handle the little snakes.';

const situation = (rotation: 3 | 4) =>
  zulrah.situation({ rotation, snakelings: true, prefix: zulrah.openingRoute(), throughTick: THROUGH_TICK });

const variations: Variation[] = [
  { name: 'Green Zulrah' },
  {
    name: 'Blue Zulrah',
    situation: situation(4),
    example: { prayer: [zulrah.prayerDecision('blue', SAY_BLUE)] },
  },
];

export default tech({
  id: 'zulrah-protection-prayer',
  title: 'Choose your protection prayer',
  goalVersion: 1,
  purpose: 'learn',
  buildsOn: 'zulrah-start-and-tail',
  // `about` is the one line of this lesson every learner reads (the chooser's row and preview), so it
  // carries the snakeling advice: a section summary is not drawn in play.
  about: 'Pray by color. A ring of recoil kills little snakes when they hurt you.',
  evidence: [
    'docs/encounters/zulrah-facts-spec.md#fight-structure',
    'docs/encounters/zulrah-facts-spec.md#mechanics',
    'docs/encounters/zulrah-facts-spec.md#measured-in-the-captures',
    'src/encounters/zulrah/rotation.ts',
    'src/npcs/zulrah/zulrah.ts',
    'src/core/combat/recoil.ts',
    'src/encounters/zulrah/__tests__/ZulrahEncounter.test.ts',
    'src/data/playerPresets.ts',
    'src/training/content/zulrah/__tests__/zulrahBinding.test.ts',
    'src/training/content/zulrah/__tests__/zulrahArena.test.ts',
    'src/training/content/zulrah/__tests__/zulrahSight.test.ts',
  ],
  situation: situation(3),
  places: [NE_TIP],
  tips: [zulrah.tips.green, zulrah.tips.blue],
  guidance: zulrah.guidance(),
  sections: [zulrah.sections.prayer({ phaseIndex: 1, color: 'green', within: PRAYER_TICKS, say: SAY_GREEN })],
  variations,
});
