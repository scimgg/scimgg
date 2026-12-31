import { learnerTech } from './learnerPath';

export default learnerTech({
  id: 'yama-mage-crash',
  title: 'Dodge fireballs while switching prayers',
  goalVersion: 3,
  aliases: ['Shadow Crash'],
  about: 'Dodge all three Shadow Crashes and pray against each attack.',
  teaching: {
    opening: 'Shadow Crash can come at the same time as an attack.',
    focus: 'Step to the side of the fireballs and click Yama again. Keep watching for fire or shadow.',
    ending: 'You kept the right prayer on even when Yama attacked during Shadow Crash.',
  },
  buildsOn: 'yama-mage-prayers',
  layers: { fireballs: true },
  evidence: [
    'docs/encounters/yama-facts-spec.md#5-phase-3-damage-numbers',
    'src/encounters/yamaP3/fireball.ts',
    'src/encounters/yamaP3/fireballHazards.ts',
    'src/encounters/yamaP3/constants.ts',
  ],
  // The first attack once the second burst is over, with nothing else to read.
  openingLines: { 40: 'Switch prayers on attacks, not Shadow Crash.' },
});
