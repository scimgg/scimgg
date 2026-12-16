import { PrayerType } from '../../../types/simulation';
import { beforeOffset, decision, prayerActive, tech } from '../../tech';
import { bandos } from './binding';
import { MISSILES, PREPARE_LEAD } from './doorAltar';
import { SHADOW_EVIDENCE } from './evidence';
import { SHADOW_SERGEANT_SEEDS } from './seeds';
import {
  APPEARS_ON,
  ATTACK_TILE_LABELS,
  ATTACK_TILES,
  LAP_TICKS,
  routeExample,
  routeGoal,
  SHADOW_COMPARABILITY,
  SHADOW_GUIDANCE,
  SHADOW_RHYTHM_TIP,
  shadowSituation,
} from './shadowLap';

/**
 * The Shadow 5:0 in the whole room: the lap from Graardor's appearance, lap after lap, with his three
 * sergeants attacking from their spawn. Protect from Missiles stops Grimspike's axes, which are judged
 * as he throws them (policy 5). Practice goes on until Graardor dies; the sergeants then fight on, and
 * this lesson stops there.
 */
export default tech({
  id: 'bandos-shadow',
  title: 'Shadow 5:0 with the sergeants',
  goalVersion: 1,
  purpose: 'method',
  topic: 'Shadow 5:0',
  about: 'Keep Protect from Missiles on and repeat the lap until Graardor dies.',
  buildsOn: 'bandos-shadow-lap',
  evidence: [
    ...SHADOW_EVIDENCE,
    'docs/encounters/bandos-facts-spec.md#sergeants',
    'docs/encounters/bandos-policy.md#5-sergeant-projectiles',
    'docs/encounters/bandos-policy.md#6-when-the-sergeants-appear-and-act',
  ],
  situation: shadowSituation({ sergeants: true, ...SHADOW_SERGEANT_SEEDS, throughTick: APPEARS_ON - PREPARE_LEAD - 1 }),
  places: ATTACK_TILES,
  placeLabels: ATTACK_TILE_LABELS,
  tips: [SHADOW_RHYTHM_TIP],
  comparability: SHADOW_COMPARABILITY,
  guidance: SHADOW_GUIDANCE,
  sections: [
    {
      id: 'prepare',
      name: 'Prayer',
      start: bandos.beforeAppearing(PREPARE_LEAD),
      example: [decision('Turn on Protect from Missiles.', beforeOffset(1, MISSILES))],
      summary: 'Turn on Protect from Missiles before Graardor appears.',
      goal: {
        expect: [],
        avoid: [],
        checkpoints: [
          {
            // On as he appears: the sample of the tick he does, not any earlier one.
            ...prayerActive(
              PrayerType.ProtectRange,
              [PREPARE_LEAD, PREPARE_LEAD],
              'Protect from Missiles was off when Graardor appeared.',
            ),
            name: 'Protect from Missiles',
          },
        ],
        within: PREPARE_LEAD,
        timeout: 'Protect from Missiles was off when Graardor appeared.',
      },
    },
    {
      id: 'lap',
      name: 'Lap',
      count: 2,
      // The sergeants fight on after him (policy 11): the fight stays the learner's to finish.
      endsWhen: {
        signal: bandos.graardorDied(),
        ending: 'Graardor is dead. The sergeants are still fighting.',
        fightGoesOn: true,
      },
      start: bandos.lapStart({ every: LAP_TICKS, within: LAP_TICKS }),
      // Through the walk back to tile 1: the attack from it is the next lap's first.
      example: routeExample({ from: 1, to: LAP_TICKS, startsOn: 0 }),
      summary:
        'Attack every five ticks. Keep Protect from Missiles on for Grimspike. The other sergeants can still hurt you.',
      goal: routeGoal({
        from: 1,
        to: LAP_TICKS,
        startsOn: 0,
        within: LAP_TICKS,
        practice: { crossing: 'bandos-shadow-crossing', route: 'bandos-shadow-lap' },
        also: [bandos.grimspikeUnprotected],
      }),
    },
  ],
});
