import type { Variation } from '../../model';
import { tech } from '../../tech';
import { OLM_LAP_CHECK } from './lapCheck';
import {
  LAP_TICKS,
  lapExample,
  lapStart,
  MELEE_COMPARABILITY,
  MELEE_EVIDENCE,
  MELEE_HAND_DOWN,
  meleeGuidance,
  meleeHandFalls,
  meleePlaces,
  meleeSituation,
  olmRestsOnMelee,
  repeatedLapGoal,
  SETUP_ID,
  setupExample,
  setupGoal,
  WALL_NAMES,
} from './meleeCycle';

/**
 * 4:1 from Start 4:1 until the melee hand dies: the setup that finds the lap (the first run to Mage Mid /
 * Turn is played for the learner as Olm first acts), then lap after lap on Olm's own clock. A missed lap
 * is counted and the next one is judged all the same; practice ends when the melee hand dies, which the
 * clean route does in its sixth lap.
 */
const THROUGH = 7;
const TILES = ['Pinky', 'Thumb', 'Mage Mid / Turn'] as const;

const variations: Variation[] = [
  { name: WALL_NAMES.east, setup: 'east' },
  {
    name: WALL_NAMES.west,
    setup: 'west',
    markers: meleePlaces(TILES, 'west'),
    situation: meleeSituation('west', { throughTick: THROUGH }),
    example: { setup: setupExample('west'), cycle: lapExample('west') },
  },
];

export default tech({
  id: SETUP_ID,
  title: 'Keep swinging until the hand falls',
  goalVersion: 1,
  purpose: 'method',
  topic: '4:1 melee hand',
  // The packs' names for its tiles, which players know them by.
  aliases: [...TILES, 'Set up the melee lap', 'setup'],
  buildsOn: 'olm-melee-cycle',
  evidence: [...MELEE_EVIDENCE],
  about: 'Start the melee cycle and keep it going until the hand falls.',
  teaching: {
    opening: "You're already running out of Olm's sight. This time, attack before he does.",
    focus:
      "Click the melee hand once. You'll swing before Olm attacks and again after. Run back to the start on your second swing.",
    ending: "You're in the cycle. Keep going until the melee hand falls.",
  },
  situation: meleeSituation('east', { throughTick: THROUGH }),
  markers: meleePlaces(TILES, 'east'),
  check: OLM_LAP_CHECK,
  comparability: MELEE_COMPARABILITY,
  guidance: meleeGuidance({ setup: 'setup', cycle: 'lap' }),
  variations,
  sections: [
    {
      id: 'setup',
      name: 'Setup',
      // Tick 10, as the played run lands: Olm acts on 11.
      start: olmRestsOnMelee(4),
      example: setupExample('east'),
      goal: setupGoal(),
    },
    {
      id: 'cycle',
      name: 'Cycle',
      count: 2,
      endsWhen: { signal: meleeHandFalls, ending: MELEE_HAND_DOWN },
      // Olm's special step, every 16 ticks from tick 19, the setup's last tick.
      start: lapStart(LAP_TICKS),
      example: lapExample('east'),
      goal: repeatedLapGoal(),
    },
  ],
});
