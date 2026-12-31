import { burstTech } from './burstDrill';

export default burstTech({
  id: 'yama-crash-read',
  title: 'Dodge the fireballs',
  goalVersion: 3,
  about: 'Dodge three Shadow Crashes in a row.',
  teaching: {
    opening: 'Shadow Crash drops a line of fireballs on your tile.',
    focus: 'Look along the line. Step one tile to the side, then click Yama again.',
    ending: 'The fireballs missed because you moved across the line, not along it.',
  },
  buildsOn: 'yama-mage-crash',
  perfect: false,
  evidence: [],
});
