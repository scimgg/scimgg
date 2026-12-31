import { tech } from '../../tech';
import { SETUP_FROM, shadowLesson } from './shadowCycle';

/** The first two parts of the 8:1 lap, played through: LR, then TANK, where no run gets past the middle before Olm acts. */
export default tech({
  id: 'olm-shadow-east-start',
  title: 'Start the cycle',
  goalVersion: 2,
  topic: '8:1 mage hand',
  aliases: ['LR', 'TANK', 'Mage Mid / Turn', 'one attack', 'order', 'thrall'],
  about: 'Cast LR and TANK without missing a cast. Olm attacks once, after TANK.',
  teaching: {
    opening:
      'Your Shadow casts every 5 ticks. Olm turns or attacks every 4, so the timing changes. Anywhere past the middle works, not just the marked tile.',
    focus:
      "After LR, switch back to Accurate. Cast as you run. When you're back on the LR tile, your TANK cast drags you in.",
    ending: 'Keep your mage thrall out, so Olm still turns when a cast splashes.',
  },
  ...shadowLesson({ wall: 'east', from: SETUP_FROM, until: 29 }, { fov: true }),
});
