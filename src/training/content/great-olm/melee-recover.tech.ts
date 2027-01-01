import type { Variation } from '../../model';
import { tech } from '../../tech';
import { RESTART_WORDS, yourTurn } from './binding';
import { OLM_LAP_CHECK } from './lapCheck';
import {
  BACK_COMPARABILITY,
  BACK_GUIDANCE,
  BACK_WORLDS,
  type BackCase,
  type BackWorld,
  backExample,
  backGoal,
  backSituation,
  untilInStep,
} from './meleeBack';
import { MELEE_EVIDENCE, meleePlaces, RECOVER_ID, SETUP_ID } from './meleeCycle';

/**
 * Getting a 4:1 lap that has fallen behind Olm back in step with him, by what he does at the hand: attacked twice,
 * a lap with one swing there; his claw special, a new lap on his next attack. Which it is, the learner has to see.
 */
const [first, ...others] = BACK_WORLDS;
const TILES = ['Pinky', 'Thumb', 'Mage Mid / Turn'] as const;

/** What Watch says of each: practice never shows it, as it names the case. */
const CASE_TEACHING: Readonly<Record<BackCase, Variation['teaching']>> = {
  twice: {
    focus: 'If he hits you twice instead of once, you need to skip a hit to get back into the cycle.',
    ending:
      "That's a 3:1. Skipping a hit got you back into the cycle. A hit you take on the Turn Olm tile doesn't count.",
  },
  special: {
    focus: 'If he uses his claw special, step off the crystals. His next attack starts a new cycle.',
    ending: "Olm only hit you once this time, so you're back in the cycle.",
  },
};
const details = ({ name, wall, case: each }: BackWorld) => ({
  name,
  setup: wall,
  markers: meleePlaces(TILES, wall, 'stepOff'),
  teaching: CASE_TEACHING[each],
});

export default tech({
  id: RECOVER_ID,
  title: 'Get back into the cycle',
  // 3: back in step with Olm from a lap gone wrong, not a restart on his claw special.
  goalVersion: 3,
  purpose: 'method',
  topic: '4:1 melee hand',
  recovery: true,
  replaces: ['olm-melee-late'],
  aliases: [
    // The packs' names for its tiles, which players know them by, but the one that would answer to the mage hand.
    'Pinky',
    'Thumb',
    ...RESTART_WORDS,
    '3:1',
    'hit twice',
    'double hit',
    'resync',
    'hand special',
    'Restart the melee lap',
    'Fix a late swing',
  ],
  buildsOn: SETUP_ID,
  about: 'Fix your cycle when Olm hits you twice or uses his claw special.',
  evidence: [
    ...MELEE_EVIDENCE,
    'src/training/content/great-olm/__tests__/meleeBack.test.ts',
    'src/training/content/great-olm/__tests__/lapCheck.test.ts',
  ],
  teaching: {
    opening: 'In a good cycle, Olm hits you once.',
    focus:
      'If he hits you twice, skip a hit to get back in. If he uses his claw special, start a new cycle on his next attack.',
    ending: "Run a normal cycle to check. If he only hits you once, you're back.",
  },
  situation: backSituation(first),
  markers: meleePlaces(TILES, first.wall, 'stepOff'),
  check: OLM_LAP_CHECK,
  comparability: BACK_COMPARABILITY,
  guidance: BACK_GUIDANCE,
  sections: [
    {
      id: 'back',
      name: 'Back in the cycle',
      start: yourTurn,
      until: untilInStep,
      example: backExample(first),
      goal: backGoal(),
    },
  ],
  variations: [
    details(first),
    ...others.map(
      (world): Variation => ({
        ...details(world),
        situation: backSituation(world),
        example: { back: backExample(world) },
      }),
    ),
  ],
});
