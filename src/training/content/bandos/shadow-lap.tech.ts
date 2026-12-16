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
  SHADOW_GUIDANCE,
  SHADOW_RHYTHM_TIP,
  shadowSituation,
} from './shadowLap';

/**
 * One whole lap of the Shadow 5:0 with Graardor alone: five attacks from the five tiles, the floor
 * between them, the Take that runs the player under him, and the first attack of the next lap.
 */
export default tech({
  id: 'bandos-shadow-lap',
  title: 'Shadow 5:0: one full lap',
  goalVersion: 1,
  purpose: 'method',
  topic: 'Shadow 5:0',
  about: 'Attack from all five tiles and return to tile 1.',
  buildsOn: 'bandos-shadow-crossing',
  evidence: [...SHADOW_EVIDENCE],
  situation: shadowSituation({ sergeants: false, ...SHADOW_SEEDS, throughTick: APPEARS_ON - 4 }),
  places: ATTACK_TILES,
  placeLabels: ATTACK_TILE_LABELS,
  tips: [SHADOW_RHYTHM_TIP],
  comparability: SHADOW_COMPARABILITY,
  guidance: SHADOW_GUIDANCE,
  sections: [
    {
      id: 'lap',
      name: 'Lap',
      start: bandos.lapStart({ within: 5 }),
      example: routeExample({ from: 1, to: LAP_TICKS, startsOn: 0, thenAttack: true }),
      summary:
        'Attack as Graardor appears, then every five ticks. Follow the marked route and click the anglerfish to run under him.',
      goal: routeGoal({
        from: 1,
        to: LAP_TICKS,
        startsOn: 0,
        thenAttack: true,
        within: LAP_TICKS + 1,
        practice: { crossing: 'bandos-shadow-crossing' },
      }),
    },
  ],
});
