import { learnerTech } from './learnerPath';

export default learnerTech({
  id: 'yama-mage-prayers',
  title: 'Match your prayer to each attack',
  goalVersion: 3,
  about:
    'Switch prayer each time Yama starts an attack. In the real fight, his first attack matches the glyphs nearest the throne.',
  teaching: {
    opening: 'Yama can start with either attack here.',
    focus: 'Watch as Yama attacks. For fire, use Protect from Magic. For shadow, use Protect from Missiles.',
  },
  aliases: ['protection prayer', 'prayer switching'],
  openerTeaching: {
    range: {
      ending: 'Shadow came first, so you needed Protect from Missiles. Yama switched styles with each attack.',
    },
    magic: {
      ending: 'Fire came first, so you needed Protect from Magic. Yama switched styles with each attack.',
    },
  },
  layers: {},
  evidence: ['docs/encounters/yama-facts-spec.md#5-phase-3-damage-numbers'],
  // The first attack after a beat that brings none (his Shadow Crash beat): counting would switch early.
  openingLines: { 33: "Switch when he attacks. Don't count ticks." },
});
