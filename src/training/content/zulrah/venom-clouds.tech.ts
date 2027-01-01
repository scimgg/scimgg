import { tech, walkTo } from '../../tech';
import { NE_TIP, WEST_SIDE, zulrah } from './binding';

/**
 * Venom clouds and nothing else: rotation 2's fourth phase, green Zulrah on the west spot, whose three
 * barrages cover the east arm and the base (its captured sequence, `ZULRAH_CLOUD_SEQUENCES`). The
 * learner stands on the north-east tip, as the lessons before leave them, and runs around the base to
 * the west arm as Zulrah comes up, before the first orbs are even spat. The phases before are played
 * quietly; Zulrah's attacks and its snakelings are off, which changes nothing of when or where its
 * clouds land (`__tests__/zulrahBinding.test.ts`). The crossing is the one "Change sides and attack again"
 * plays (`zulrah.sections.crossing`).
 */

/** Green Zulrah surfaces on the west spot on tick 67; rotation 2's blue middle phase dives on 64, live. */
const SURFACES = 67;
const THROUGH_TICK = zulrah.seekBeforeDive(SURFACES);

export default tech({
  id: 'zulrah-venom-clouds',
  title: 'Get past the venom clouds',
  goalVersion: 1,
  purpose: 'drill',
  topic: 'Venom clouds',
  // "Ghost" and "Visual aids" are the strip's own labels (`HELP_LABELS`, `TrainingStrip`).
  about: 'Get to the west side without touching a cloud. Try the Ghost under Visual aids.',
  // The seek ends a tick before rotation 2's blue middle phase dives; Zulrah's attacks are off, so
  // nothing is said of what blue or red did before it.
  teaching: {
    opening: 'Venom clouds will cover the northeast tip.',
    focus:
      'Watch blue Zulrah dive in the middle. When green surfaces in the west, run around the bottom of the island.',
    ending: 'Leaving as green surfaced let you cross before the clouds landed.',
  },
  aliases: ['venom', 'clouds', 'crossing'],
  evidence: [
    'docs/encounters/zulrah-facts-spec.md#mechanics',
    'docs/encounters/zulrah-facts-spec.md#measured-in-the-captures',
    'src/encounters/zulrah/clouds.ts',
    'src/encounters/zulrah/rotation.ts',
    'src/training/content/zulrah/__tests__/zulrahBinding.test.ts',
  ],
  situation: zulrah.situation({
    rotation: 2,
    snakelings: false,
    attacks: false,
    prefix: [{ beforeTick: 2, input: walkTo(NE_TIP) }],
    throughTick: THROUGH_TICK,
  }),
  markers: { places: [WEST_SIDE] },
  tips: [zulrah.tips.crossing],
  guidance: zulrah.guidance(),
  sections: [
    zulrah.sections.crossing({
      position: { rotation: 2, index: 3 },
      surfaces: SURFACES,
    }),
  ],
});
