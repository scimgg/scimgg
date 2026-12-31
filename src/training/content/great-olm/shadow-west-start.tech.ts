import { tech } from '../../tech';
import { SETUP_FROM, shadowLesson } from './shadowCycle';

/** The first two parts of the 12:0 lap, played through: LR, whose cast leaves the learner still, then 2, whose cast drags them in. The rest are made on the way. */
export default tech({
  id: 'olm-shadow-west-start',
  title: 'Start the cycle',
  goalVersion: 1,
  topic: '12:0 mage hand',
  aliases: ['LR', '2', 'Mage Mid / Turn', 'order', 'thrall', 'drag'],
  about: 'Start the cycle without missing a cast or giving Olm an attack.',
  teaching: {
    opening:
      'Your Shadow casts every 5 ticks. Olm turns or attacks every 4, so the timing changes. Anywhere past the middle works, not just the marked tile.',
    focus: 'After LR, switch back to Accurate. Keep casting as you run. The cast from tile 2 drags you in.',
    ending:
      'Keep your mage thrall out. After LR, Olm turns before you cast again. On every other cycle, only your thrall can make him turn.',
  },
  ...shadowLesson({ wall: 'west', from: SETUP_FROM, until: 21 }, { fov: true }),
});
