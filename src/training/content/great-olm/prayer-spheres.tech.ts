import type { PrayerSphereType } from '../../../encounters/greatOlm/constants';
import type { OffsetInput, Variation } from '../../model';
import { beforeOffset, decision, protect, tech } from '../../tech';
import { olm } from './binding';
import {
  SPHERE_LANDS_AFTER,
  SPHERES,
  sphereBlocked,
  sphereFiredOpportunity,
  sphereGuidance,
  spherePrompt,
} from './drills';

/**
 * A Prayer Sphere and nothing else: Phase 2, Olm's attacks and specials off, the sphere fired by the
 * encounter's own trigger, which launches it through the path a natural cast takes (the sap, the
 * flight and the impact check; not the head's cast animation). It is fired on tick 1 and lands on
 * tick 7; its damage, if any, comes on tick 8. Each world fires one of the three spheres. The lesson
 * teaches the cue the game gives, the words of Olm's chat line as he fires it, and the prayer each
 * calls for. The learner turns on the matching protection prayer a tick after it is fired; any tick
 * up to the one it lands on blocks it (`__tests__/isolatedDrills.test.ts`, which also pins that a natural sphere
 * lands and is answered on the same ticks after it is fired).
 */

const SEED = 42;

const situation = (sphere: PrayerSphereType) =>
  olm.drillSituation({
    openingCommands: [{ encounter: 'great_olm', type: 'trigger-prayer-sphere', sphere }],
    seed: SEED,
  });

const example = (sphere: PrayerSphereType): OffsetInput[] => [
  decision(spherePrompt(sphere), beforeOffset(2, protect(sphere))),
];

/** What a world showed, said once the sphere has landed: which words called for which prayer. */
const ending = (sphere: PrayerSphereType) => {
  const { cue, prayerName } = SPHERES[sphere];
  return { ending: `"${cue}" meant ${prayerName}. Keeping it on until the sphere landed blocked all the damage.` };
};

const variations: Variation[] = [
  { name: 'Magic sphere', teaching: ending('magic') },
  {
    name: 'Ranged sphere',
    situation: situation('range'),
    example: { sphere: example('range') },
    teaching: ending('range'),
  },
  {
    name: 'Melee sphere',
    situation: situation('melee'),
    example: { sphere: example('melee') },
    teaching: ending('melee'),
  },
];

export default tech({
  id: 'olm-prayer-spheres',
  title: "Block Olm's Prayer Spheres",
  goalVersion: 1,
  purpose: 'drill',
  topic: 'Prayer Spheres',
  exerciseGroup: 'Handle a special',
  aliases: ['chat message', 'protection prayer'],
  evidence: [
    'docs/encounters/great-olm-facts-spec.md#combat-specials--phases',
    'src/encounters/greatOlm/__tests__/specialsAndPhases.test.ts',
    'src/training/content/great-olm/__tests__/isolatedDrills.test.ts',
  ],
  // Said before the sphere is known, so nothing here names one: practice draws any of the three.
  about: 'Block every Prayer Sphere with the matching prayer.',
  teaching: {
    opening: 'Olm turns off your protection prayer when he fires a sphere.',
    focus: 'Read the chat message. Turn on the matching prayer and keep it on until the sphere lands.',
  },
  situation: situation('magic'),
  markers: { places: [] },
  guidance: sphereGuidance,
  sections: [
    {
      id: 'sphere',
      start: sphereFiredOpportunity(3),
      example: example('magic'),
      goal: {
        expect: [sphereBlocked],
        avoid: [],
        checkpoints: [],
        within: SPHERE_LANDS_AFTER + 1,
        timeout: 'The sphere did not land.',
      },
    },
  ],
  variations,
});
