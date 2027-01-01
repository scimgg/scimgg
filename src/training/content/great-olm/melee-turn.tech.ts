import type { Variation } from '../../model';
import { tech } from '../../tech';
import {
  MELEE_COMPARABILITY,
  MELEE_EVIDENCE,
  meleeGuidance,
  meleePlaces,
  meleeSituation,
  olmAttacks,
  TURN_STUDY,
  turnExample,
  turnGoal,
  WALL_NAMES,
} from './meleeCycle';

/**
 * The first half of every 4:1 lap: from Olm's attack at Thumb, attack twice there on one click, run to Mage
 * Mid / Turn on the second attack, and attack from there, so Olm turns to the middle while the attack walks
 * the player back for the next swing, where it ends. The fight up to the run to Thumb is played for the
 * learner.
 */
const THROUGH = 22;
const TILES = ['Thumb', 'Mage Mid / Turn'] as const;

const variations: Variation[] = [
  { name: WALL_NAMES.east, setup: 'east' },
  {
    name: WALL_NAMES.west,
    setup: 'west',
    markers: meleePlaces(TILES, 'west'),
    situation: meleeSituation('west', { throughTick: THROUGH, fov: true }),
    example: { turn: turnExample('west') },
  },
];

export default tech({
  id: 'olm-melee-turn',
  title: 'Run on your second swing',
  goalVersion: 2,
  topic: '4:1 melee hand',
  practiceFor: 'olm-melee-cycle',
  // The packs' names for its tiles, which players know them by.
  aliases: [...TILES, 'two swings'],
  evidence: [...MELEE_EVIDENCE],
  about: 'Make Olm turn without missing your next swing.',
  teaching: {
    opening: 'The shaded floor shows where Olm can see you.',
    focus:
      'When Olm attacks, click the melee hand once. Let your lance swing twice. Run out of his sight on the second swing.',
    ending: 'Olm turned instead of attacking. Clicking the hand got you back in time for your next swing.',
  },
  study: TURN_STUDY,
  situation: meleeSituation('east', { throughTick: THROUGH, fov: true }),
  markers: meleePlaces(TILES, 'east'),
  comparability: MELEE_COMPARABILITY,
  guidance: meleeGuidance({ turn: 'turn' }),
  variations,
  sections: [
    {
      id: 'turn',
      name: 'Turn',
      // The run lands on Thumb on tick 22, as the seek ends; Olm attacks on 23.
      start: olmAttacks(2),
      example: turnExample('east'),
      goal: turnGoal(),
    },
  ],
});
