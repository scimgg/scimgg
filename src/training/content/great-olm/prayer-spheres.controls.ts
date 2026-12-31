import type { PrayerSphereType } from '../../../encounters/greatOlm/constants';
import { type Control, controls } from '../../controls';
import type { Take, TakeInput } from '../../model';
import { beforeOffset, protect } from '../../tech';
import { SPHERE_BLOCK } from './drills';
import prayerSpheres from './prayer-spheres.tech';

/**
 * Written for the pinned seed: the sphere is fired on tick 1, the cycle's start, lands on tick 7
 * (offset 6) and, unblocked, hits on tick 8. A prayer clicked before a tick is on for that tick's
 * impact check, so the last click that blocks it is before offset 6.
 */
const hit = { sectionId: 'sphere', evidence: SPHERE_BLOCK, kind: 'outcome', cycle: 1, tick: 8 } as const;
const sphere = (...inputs: [number, TakeInput][]): Take => ({
  sphere: inputs.map(([offset, input]) => beforeOffset(offset, input)),
});

const WORLDS: readonly (readonly [PrayerSphereType, string, PrayerSphereType])[] = [
  // The world, its name, and a wrong prayer for it.
  ['magic', 'Magic sphere', 'range'],
  ['range', 'Ranged sphere', 'magic'],
  ['melee', 'Melee sphere', 'range'],
];

const perWorld = WORLDS.flatMap(([right, variation, wrong]): Control[] => [
  { name: `${variation}: the wrong prayer`, variation, take: sphere([2, protect(wrong)]), failsOn: hit },
  { name: `${variation}: the right prayer as it lands`, variation, take: sphere([7, protect(right)]), failsOn: hit },
  {
    name: `${variation}: the right prayer, off the tick it lands`,
    variation,
    take: sphere([2, protect(right)], [6, protect(null)]),
    failsOn: hit,
  },
  {
    name: `${variation}: the right prayer on the tick it lands`,
    variation,
    take: sphere([6, protect(right)]),
    passes: true,
  },
  {
    name: `${variation}: the right prayer the tick it is fired`,
    variation,
    take: sphere([1, protect(right)]),
    passes: true,
  },
]);

export default controls(prayerSpheres, [
  { name: 'idle', take: {}, failsOn: hit },
  ...perWorld,
  {
    name: 'turns the prayer off once the sphere has landed',
    variation: 'Magic sphere',
    take: sphere([2, protect('magic')], [7, protect(null)]),
    passes: true,
  },
  {
    name: 'switches from the wrong prayer to the right one in time',
    variation: 'Ranged sphere',
    take: sphere([2, protect('magic')], [4, protect('range')]),
    passes: true,
  },
]);
