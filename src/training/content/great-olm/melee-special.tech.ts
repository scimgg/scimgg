import type { Variation } from '../../model';
import { tech } from '../../tech';
import {
  MELEE_COMPARABILITY,
  MELEE_EVIDENCE,
  meleeGuidance,
  meleePlaces,
  meleeSituation,
  SPECIAL_STUDY,
  specialExample,
  specialGoal,
  swingAfterTurn,
  WALL_NAMES,
} from './meleeCycle';

/**
 * The second half of every 4:1 lap, from the swing the first ends on: back to Pinky so Olm's special step
 * turns him toward the melee hand, attack there, and get back to Thumb for his one attack and the swing
 * after it, where the first half starts again. The fight up to the walk back from the turn is played for
 * the learner.
 */
const THROUGH = 31;
/** The Turn Olm tile is where the learner comes from, and goes to next. */
const TILES = ['Pinky', 'Thumb', 'Mage Mid / Turn'] as const;

const variations: Variation[] = [
  { name: WALL_NAMES.east, setup: 'east' },
  {
    name: WALL_NAMES.west,
    setup: 'west',
    markers: meleePlaces(TILES, 'west'),
    situation: meleeSituation('west', { throughTick: THROUGH, fov: true }),
    example: { special: specialExample('west') },
  },
];

export default tech({
  id: 'olm-melee-special',
  title: 'Skip the claw special',
  goalVersion: 1,
  topic: '4:1 melee hand',
  practiceFor: 'olm-melee-cycle',
  // The packs' names for its tiles, which players know them by.
  aliases: ['Pinky', 'Thumb', 'hand special'],
  evidence: [...MELEE_EVIDENCE],
  about: 'Make Olm turn instead of using his claw special, then get back to the melee hand in time.',
  teaching: {
    opening: "Olm just turned to the middle. You're running back to the melee hand.",
    focus:
      "After this swing, run back to the start. Olm can't see you there, so he turns instead of using his claw special.",
    ending: 'You skipped the claw special without losing a swing.',
  },
  study: SPECIAL_STUDY,
  situation: meleeSituation('east', { throughTick: THROUGH, fov: true }),
  markers: meleePlaces(TILES, 'east'),
  comparability: MELEE_COMPARABILITY,
  guidance: meleeGuidance({ special: 'special' }),
  variations,
  sections: [
    {
      id: 'special',
      name: 'Claw special',
      // Olm turned on tick 31, as the seek ends; the swing on the way back comes on 32.
      start: swingAfterTurn(2),
      example: specialExample('east'),
      goal: specialGoal(),
    },
  ],
});
