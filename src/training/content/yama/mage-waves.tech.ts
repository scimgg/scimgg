import { learnerTech } from './learnerPath';

export default learnerTech({
  id: 'yama-mage-waves',
  title: 'Skip waves while dodging fireballs',
  goalVersion: 3,
  about: 'Skip each shadow wave while you dodge Shadow Crash and pray against each attack.',
  teaching: {
    opening: 'Start on the middle tile, where the two arms of the wave cross.',
    focus: 'When the wave reaches the marks, click one tile south. If fireballs appear too, skip the wave first.',
    ending: 'You stepped through the wave before moving clear of the fireballs.',
  },
  aliases: ['wave skipping', 'shadow waves', 'Shadow Crash'],
  buildsOn: 'yama-mage-crash',
  layers: { fireballs: true, waves: true },
  evidence: [
    'docs/encounters/yama-facts-spec.md#5-phase-3-damage-numbers',
    'docs/encounters/yama-facts-spec.md#wave-timing',
    'src/encounters/yamaP3/waves.ts',
    'src/encounters/yamaP3/fireball.ts',
  ],
});
