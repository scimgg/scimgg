import { PrayerType } from '../../../types/simulation';
import { beforeOffset, decision, prayerActive, tech } from '../../tech';
import { bandos } from './binding';
import {
  APPEARS_ON,
  LAP_COMPARABILITY,
  LAP_TICKS,
  lapExample,
  lapGoal,
  lapGuidance,
  MISSILES,
  PREPARE_LEAD,
  RHYTHM_TIP,
  ROW_TILES,
  rowLabels,
} from './doorAltar';
import { DOOR_ALTAR_EVIDENCE } from './evidence';
import { LAP_SEEDS } from './seeds';

/**
 * The door-altar method in the whole room: the lap from Graardor's appearance, lap after lap, with his
 * three sergeants attacking from their spawn. Protect from Missiles stops Grimspike's axes, which are
 * judged as he throws them (policy 5). Practice goes on until Graardor dies; the sergeants then fight
 * on, and this lesson stops there.
 */
const STEPS = [0, 1, 2, 3, 4, 5];

export default tech({
  id: 'bandos-door-altar',
  title: 'Door-altar with the sergeants',
  goalVersion: 1,
  purpose: 'method',
  topic: 'Door-altar',
  about: 'Keep Protect from Missiles on and repeat the lap until Graardor dies.',
  buildsOn: 'bandos-door-altar-lap',
  evidence: [
    ...DOOR_ALTAR_EVIDENCE,
    'docs/encounters/bandos-facts-spec.md#sergeants',
    'docs/encounters/bandos-policy.md#5-sergeant-projectiles',
    'docs/encounters/bandos-policy.md#6-when-the-sergeants-appear-and-act',
  ],
  situation: bandos.situation({ sergeants: true, ...LAP_SEEDS, throughTick: APPEARS_ON - PREPARE_LEAD - 1 }),
  places: ROW_TILES,
  placeLabels: rowLabels(ROW_TILES),
  tips: [RHYTHM_TIP],
  comparability: LAP_COMPARABILITY,
  guidance: lapGuidance('lap'),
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
      example: lapExample({ steps: STEPS, thenShot: false }),
      summary:
        'Shoot every four ticks. Keep Protect from Missiles on for Grimspike. The other sergeants can still hurt you.',
      goal: lapGoal({
        steps: STEPS,
        thenShot: false,
        within: LAP_TICKS,
        practice: { route: 'bandos-door-altar-lap' },
        also: [bandos.grimspikeUnprotected],
      }),
    },
  ],
});
