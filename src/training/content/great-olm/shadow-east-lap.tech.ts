import { tech } from '../../tech';
import { shadowLesson, wholeLap } from './shadowCycle';

/** One whole 8:1 lap, from its Longrange cast to the next. */
export default tech({
  id: 'olm-shadow-east-lap',
  title: 'Run the full cycle',
  goalVersion: 1,
  topic: '8:1 mage hand',
  aliases: ['full cycle', 'eight casts', 'Mage Mid / Turn', '1', 'drag'],
  buildsOn: 'olm-shadow-east-start',
  about: 'Cast eight times and give Olm only one attack.',
  teaching: {
    opening: 'After TANK, keep casting as you run back to tile 1.',
    focus: 'Cast every 5 ticks. Only TANK and the cast from tile 1 drag you in. Make the other casts as you run.',
    ending: 'Eight casts, one attack from Olm. Switch to Longrange and start again.',
  },
  ...shadowLesson(wholeLap('east')),
});
