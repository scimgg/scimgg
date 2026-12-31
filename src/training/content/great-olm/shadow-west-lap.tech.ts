import { tech } from '../../tech';
import { shadowLesson, wholeLap } from './shadowCycle';

/** One whole 12:0 lap, from its Longrange cast to the next. */
export default tech({
  id: 'olm-shadow-west-lap',
  title: 'Run the full cycle',
  goalVersion: 1,
  topic: '12:0 mage hand',
  aliases: ['full cycle', 'twelve casts', 'Mage Mid / Turn', 'PULL', '3', '1'],
  buildsOn: 'olm-shadow-west-start',
  about: 'Cast twelve times without letting Olm attack.',
  teaching: {
    opening: 'PULL drags you two tiles closer. That gives you time to run past the middle.',
    focus: 'Cast every 5 ticks. PULL and the casts from tiles 2, 3 and 1 drag you in. Make the other casts as you run.',
    ending: 'Twelve casts and no attacks from Olm. Switch to Longrange and start again.',
  },
  ...shadowLesson(wholeLap('west')),
});
