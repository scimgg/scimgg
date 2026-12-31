import { learnerTech } from './learnerPath';

export default learnerTech({
  id: 'yama-mage-flares',
  title: 'Switch from Yama to the flares',
  goalVersion: 3,
  about: 'Kill each void flare in one cast while switching prayers, dodging fireballs and skipping waves.',
  teaching: {
    opening: 'Cast Mark of Darkness before you attack Yama.',
    focus: 'Watch for void flares while you dodge. Cast once at each flare, then click Yama again.',
    ending: 'You killed both flares before they could explode and heal Yama.',
  },
  aliases: ['Spellbook'],
  buildsOn: 'yama-mage-waves',
  layers: { fireballs: true, waves: true, voidFlares: true },
  oneCastPerFlare: true,
  evidence: [
    'docs/encounters/yama-facts-spec.md#5-phase-3-damage-numbers',
    'docs/encounters/yama-facts-spec.md#wave-timing',
    'src/encounters/yamaP3/waves.ts',
    'src/encounters/yamaP3/fireball.ts',
    'src/encounters/yamaP3/voidFlareCoordinator.ts',
    'src/npcs/yama/voidFlare.ts',
    'src/core/combat/player/ordinaryAttackModifiers.ts',
    'src/core/timers.ts',
  ],
});
