import { tech } from '../../tech';
import { bandos } from './binding';
import { SHADOW_EVIDENCE } from './evidence';
import { SHADOW_SEEDS } from './seeds';
import {
  APPEARS_ON,
  ATTACK_TILE_LABELS,
  ATTACK_TILES,
  LAP_TICKS,
  routeExample,
  routeGoal,
  SHADOW_COMPARABILITY,
  SHADOW_DETOUR_TIP,
  SHADOW_GUIDANCE,
  SHADOW_RHYTHM_TIP,
  shadowSituation,
} from './shadowLap';

/**
 * The first Shadow lesson: one whole lap of the 5:0 with Graardor alone, from the anglerfish already
 * dropped for the fifth attack. Five attacks, the floor between them, the Take that runs the player under
 * him while he is held, the attack that leaves the fish on the floor, and the next lap's first attack.
 */
export default tech({
  id: 'bandos-shadow-lap',
  title: 'Run a full lap with the anglerfish',
  goalVersion: 2,
  purpose: 'method',
  topic: 'Shadow 5:0',
  // The route's opening and the run under him, a lesson of their own before.
  replaces: ['bandos-shadow-crossing'],
  aliases: ['full shadow lap', 'dropped item', 'run under Graardor'],
  about: 'Cast from all five tiles, then cast again from the start.',
  teaching: {
    opening: 'Normally, drop an item on the fifth tile before Graardor appears. The anglerfish is already there.',
    focus:
      'Cast every five ticks. After your fourth cast, click the anglerfish to run under Graardor. Cast again before you pick it up.',
    ending: 'The anglerfish stayed on the floor, ready for another lap.',
  },
  evidence: [...SHADOW_EVIDENCE],
  situation: shadowSituation({ sergeants: false, ...SHADOW_SEEDS, throughTick: APPEARS_ON - 4 }),
  markers: { places: ATTACK_TILES, placeLabels: ATTACK_TILE_LABELS },
  tips: [SHADOW_RHYTHM_TIP, SHADOW_DETOUR_TIP],
  comparability: SHADOW_COMPARABILITY,
  guidance: SHADOW_GUIDANCE,
  sections: [
    {
      id: 'lap',
      name: 'Lap',
      start: bandos.lapStart({ within: 5 }),
      // What the example cannot show: a floor click runs the same way, and a late cast picks the fish up.
      example: routeExample({
        from: 1,
        to: LAP_TICKS,
        startsOn: 0,
        thenAttack: true,
        lines: { 16: 'Cast, then click the anglerfish, not the floor.', 21: 'Cast now to leave the fish down.' },
      }),
      goal: routeGoal({
        from: 1,
        to: LAP_TICKS,
        startsOn: 0,
        thenAttack: true,
        within: LAP_TICKS + 1,
      }),
    },
  ],
});
