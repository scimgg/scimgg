import type { Variation } from '../../model';
import { tech } from '../../tech';
import { OLM_LAP_CHECK } from './lapCheck';
import {
  LAP_STUDY,
  lapExample,
  lapGoal,
  lapStart,
  MELEE_COMPARABILITY,
  MELEE_EVIDENCE,
  meleeGuidance,
  meleePlaces,
  meleeSituation,
  WALL_NAMES,
} from './meleeCycle';

/**
 * One whole 4:1 lap, from Olm's special step on Pinky to the next: four lance attacks, Olm's one attack
 * on Thumb, the turn from Mage Mid / Turn and the run back to Pinky. The setup is played for the learner,
 * who comes in on Pinky as Olm turns toward the melee hand.
 */
/** The tick they reach the start: his attack in the setup hits them on the one before it. */
const THROUGH = 18;
const TILES = ['Pinky', 'Thumb', 'Mage Mid / Turn'] as const;

const variations: Variation[] = [
  { name: WALL_NAMES.east, setup: 'east' },
  {
    name: WALL_NAMES.west,
    setup: 'west',
    markers: meleePlaces(TILES, 'west'),
    situation: meleeSituation('west', { throughTick: THROUGH }),
    example: { cycle: lapExample('west') },
  },
];

export default tech({
  id: 'olm-melee-cycle',
  title: 'Run the full melee cycle',
  goalVersion: 1,
  purpose: 'method',
  topic: '4:1 melee hand',
  // The packs' names for its tiles, which players know them by.
  aliases: [...TILES, 'full cycle', 'four swings', 'mid skip', 'right side'],
  evidence: [...MELEE_EVIDENCE],
  about: 'Hit the melee hand four times a cycle and give Olm only one attack.',
  teaching: {
    opening:
      "In a good cycle, Olm hits you once. When he can't see you, he turns instead of attacking or using his claw special.",
    focus:
      'Hit the melee hand, then run along it toward the middle. When Olm attacks, click once and run on your second swing.',
    ending: 'You got four swings in. Olm attacked once and skipped his claw special.',
  },
  study: LAP_STUDY,
  check: OLM_LAP_CHECK,
  situation: meleeSituation('east', { throughTick: THROUGH }),
  markers: meleePlaces(TILES, 'east'),
  comparability: MELEE_COMPARABILITY,
  guidance: meleeGuidance({ cycle: 'lap' }),
  variations,
  sections: [
    {
      id: 'cycle',
      name: 'Cycle',
      // Olm's special step on tick 19.
      start: lapStart(3),
      example: lapExample('east'),
      goal: lapGoal(),
    },
  ],
});
