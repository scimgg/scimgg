import { burstTech } from './burstDrill';

export default burstTech({
  id: 'yama-perfect-dodge',
  title: 'Land a perfect dodge',
  goalVersion: 3,
  // What it gets them is said here: nothing in the example shows it.
  about:
    'Dodge three Shadow Crashes perfectly. With Mark of Darkness, a perfect dodge can let you attack one tick sooner, once per attack.',
  firstLine: 'Step one tile off the center fireball.',
  buildsOn: 'yama-crash-read',
  teaching: {
    opening: 'Mark of Darkness is already active.',
    focus: 'Step exactly one tile to the side of the center fireball. A perfect dodge lets you attack sooner.',
    ending: 'With Mark of Darkness active, each perfect dodge let you attack one tick sooner.',
  },
  aliases: ['dodging'],
  perfect: true,
  evidence: ['src/__tests__/perfectDodge.integration.test.ts'],
});
