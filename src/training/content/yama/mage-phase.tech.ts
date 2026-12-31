import { learnerTech } from './learnerPath';

export default learnerTech({
  id: 'yama-mage-phase',
  title: 'Defeat Yama in phase 3',
  goalVersion: 3,
  about: 'Fight through phase 3 until Yama dies. Switch prayers, dodge fireballs, skip waves and kill the flares.',
  teaching: {
    opening: 'Cast Mark of Darkness, then attack Yama. This time the fight continues until he dies.',
    focus: 'Click Yama again after each dodge or pair of flares. Watch for his next attack as you cast.',
  },
  aliases: ['Spellbook', 'whole phase', 'full phase'],
  buildsOn: 'yama-mage-flares',
  layers: { fireballs: true, waves: true, voidFlares: true },
  untilKill: true,
  evidence: [
    'docs/encounters/yama-facts-spec.md#5-phase-3-damage-numbers',
    'docs/encounters/yama-facts-spec.md#wave-timing',
    'src/encounters/yamaP3/waves.ts',
    'src/encounters/yamaP3/fireball.ts',
    'src/encounters/yamaP3/contractConfig.ts',
    'src/encounters/yamaP3/voidFlareCoordinator.ts',
    'src/npcs/yama/voidFlare.ts',
    'src/core/combat/player/ordinaryAttackModifiers.ts',
    'src/core/timers.ts',
  ],
});
