import { tech } from '../../tech';
import {
  actionBefore,
  OLM_COUNT,
  TIMING_COMPARABILITY,
  TIMING_EVIDENCE,
  TIMING_GUIDANCE,
  TIMING_WORLDS,
  timingExample,
  timingGoal,
  timingPlaces,
  timingSituation,
} from './turnTiming';

/**
 * The timing of one click, on Olm's count of four: a run out of his sight, then the hand clicked the tick
 * before he acts, so he turns and the learner moves on the same tick. Four worlds: each wall, each hand.
 * The hand is the learner's to pick, by the example; the wall is the course's filter.
 */
const [first, ...others] = TIMING_WORLDS;

export default tech({
  id: 'olm-turn-timing',
  title: 'Move as Olm turns',
  goalVersion: 1,
  purpose: 'drill',
  topic: 'Turn timing',
  aliases: ['4 tick cycle', 'tick', 'timing', 'count', 'head turn', 'drag', 'get back on rhythm'],
  evidence: [...TIMING_EVIDENCE],
  about: 'Click the hand on count 3 so you move as Olm turns.',
  teaching: {
    opening: 'Olm checks where you are every 4 ticks.',
    focus: "Click the hand on 3. You'll move on 4, just as Olm turns.",
    ending: "Olm checked your tile before you moved. He couldn't see you, so he turned instead of attacking.",
  },
  count: OLM_COUNT,
  situation: timingSituation(first),
  markers: timingPlaces(first),
  comparability: TIMING_COMPARABILITY,
  guidance: TIMING_GUIDANCE,
  sections: [
    {
      id: 'turn',
      name: 'Turn',
      start: actionBefore,
      example: timingExample(first),
      goal: timingGoal(),
    },
  ],
  variations: [
    { name: first.name, setup: first.wall, arrangement: first.hand, aliases: ['mage hand timing'] },
    ...others.map((world) => ({
      name: world.name,
      setup: world.wall,
      arrangement: world.hand,
      aliases: [`${world.hand} hand timing`],
      markers: timingPlaces(world),
      situation: timingSituation(world),
      example: { turn: timingExample(world) },
    })),
  ],
});
