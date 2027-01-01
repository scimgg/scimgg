import type { Section } from '../../model';
import { beforeOffset, decision, tech } from '../../tech';
import {
  attackSergeant,
  bandos,
  CLEANUP_ORDER,
  cleanupApplies,
  cleanupComparability,
  otherClick,
  protectAgainst,
  SERGEANTS,
  type Sergeant,
} from './binding';
import { lapsThrough } from './doorAltar';
import { CLEANUP_SEEDS, GRAARDOR_DIES_ON } from './seeds';

/**
 * The clean-up after Graardor dies, in the order the Wiki gives (facts spec, Killing the sergeants):
 * Steelwill under Protect from Magic, then Grimspike under Protect from Missiles, then Strongstack under
 * Protect from Melee. The fight before it is the door-altar lap played up to his death, quietly, so the
 * lesson opens on the tick he dies with all three sergeants alive. Each part ends on a real death, and a
 * sergeant's attacks are judged by the prayer on the tick he starts them (policy 5).
 *
 * Other orders work too (capture P kills them in another); this lesson teaches the Wiki's.
 */

/** How long a part waits for its sergeant to die: several times what the example takes. */
const KILL_WITHIN = 90;

const PROMPTS: Readonly<Record<Sergeant, { readonly prayer: string; readonly say: string }>> = {
  steelwill: { prayer: 'Turn on Protect from Magic.', say: 'Protect from Magic, then attack Steelwill.' },
  grimspike: { prayer: 'Switch to Protect from Missiles.', say: 'Protect from Missiles, then attack Grimspike.' },
  strongstack: { prayer: 'Switch to Protect from Melee.', say: 'Protect from Melee, then attack Strongstack.' },
};

/**
 * A part is the next kill, by its place: after a kill out of order it judges the sergeant then first
 * (`partTarget` in the binding), not the one its example kills, so its name and its timeouts name the
 * place, never a sergeant. Its prompts teach the order's own sergeant.
 */
const PART_NAMES = ['First kill', 'Second kill', 'Last kill'] as const;

function part(sergeant: Sergeant, index: number): Section {
  const { name } = SERGEANTS[sergeant];
  const left = CLEANUP_ORDER.length - index - 1;
  const last = left === 0;
  return {
    id: sergeant,
    name: PART_NAMES[index],
    start: index === 0 ? bandos.graardorDies(2) : { ...bandos.sergeantDied(left + 1), within: 1 },
    until: {
      signal: bandos.sergeantDied(left),
      within: KILL_WITHIN,
      onTimeout: { passed: false, reason: 'The sergeant you had to kill next was still alive.' },
      ...(last ? { ending: 'All three sergeants are dead.' } : {}),
    },
    example: [
      decision(PROMPTS[sergeant].prayer, beforeOffset(1, protectAgainst(sergeant)), PROMPTS[sergeant].say),
      decision(`Attack ${name}.`, beforeOffset(1, attackSergeant(sergeant)), null),
    ],
    goal: {
      expect: [bandos.killOrder, bandos.protectedFrom],
      avoid: [],
      checkpoints: [],
      within: KILL_WITHIN,
      timeout: 'You did not kill the next sergeant in time.',
    },
  };
}

export default tech({
  id: 'bandos-sergeants',
  title: 'Kill the sergeants after Graardor falls',
  goalVersion: 1,
  purpose: 'method',
  topic: 'Sergeants',
  about: 'Kill Steelwill, then Grimspike, then Strongstack. Switch prayers for each one.',
  teaching: {
    opening: 'Most setups are weakest against Magic, so kill Steelwill first.',
    focus:
      'Turn on Protect from Magic and attack Steelwill. Switch prayers as you move on to Grimspike, then Strongstack.',
    ending: 'You blocked spells from Steelwill, axes from Grimspike and melee hits from Strongstack.',
  },
  evidence: [
    'docs/encounters/bandos-facts-spec.md#killing-the-sergeants',
    'docs/encounters/bandos-facts-spec.md#sergeants',
    'docs/encounters/bandos-policy.md#5-sergeant-projectiles',
    'docs/encounters/bandos-policy.md#6-when-the-sergeants-appear-and-act',
    'docs/encounters/bandos-policy.md#11-victory',
    'src/npcs/bandos/sergeants.ts',
    'src/data/playerPresets.ts',
    'src/training/content/bandos/__tests__/sergeants.test.ts',
  ],
  situation: bandos.situation({
    sergeants: true,
    ...CLEANUP_SEEDS,
    prefix: lapsThrough(GRAARDOR_DIES_ON - 1),
    throughTick: GRAARDOR_DIES_ON - 1,
  }),
  // The prayer and the attack of a kill are read as the tick resolves: either click can come first.
  markers: { places: [] },
  guidance: { applies: cleanupApplies, otherAnswer: (beat) => otherClick(beat, null, true), anyOrder: true },
  comparability: cleanupComparability(GRAARDOR_DIES_ON),
  sections: CLEANUP_ORDER.map(part),
});
