import { tech } from '../../tech';
import {
  CAST_RHYTHM_TIP,
  CYCLE_ROUTE,
  CYCLE_STUDY,
  facingComparability,
  handRises,
  MAGE_EVIDENCE,
  mageGuidance,
  openingRoutes,
  openingSituation,
  routeExample,
  routeGoal,
  WALL_NAMES,
} from './mageCycle';
import { standardPlaces } from './standardTiles';

const ROUTES = openingRoutes(CYCLE_ROUTE);

const TILES = ['Pinky', 'Mage Mid / Turn', 'Third cast'] as const;
/**
 * One whole 3:0 cycle from the mage hand rising: casts from Pinky, from Mage Mid / Turn and on the way back, on
 * Olm's actions, the run back to Pinky, and the next cycle's first cast. Bounded: it plays once.
 */
export default tech({
  id: 'olm-mage-cycle',
  title: 'Run the full mage cycle',
  goalVersion: 1,
  purpose: 'method',
  topic: '3:0 mage hand',
  // The packs' names for its tiles, which players know them by.
  aliases: [...TILES, 'Mage Back', 'full cycle', 'three casts', 'Keep Olm turning as you cast'],
  buildsOn: 'olm-mage-drag',
  evidence: [...MAGE_EVIDENCE],
  about: 'Cast three times a cycle on the mage hand without letting Olm attack.',
  teaching: {
    opening:
      'Cast a third time anywhere on the way back to the start. The closer you get, the less you have to run afterward.',
    focus: 'Cast every 4 ticks. Run as each spell leaves your staff so Olm turns instead of attacking.',
    ending: 'Three casts and no attacks from Olm. Repeat from the start.',
  },
  study: CYCLE_STUDY,
  situation: openingSituation('east'),
  markers: standardPlaces('mage', TILES, 'east'),
  tips: [CAST_RHYTHM_TIP],
  comparability: facingComparability(ROUTES),
  guidance: mageGuidance(ROUTES.routeOf),
  sections: [
    {
      id: 'cycle',
      name: 'Cycle',
      start: handRises,
      example: routeExample(CYCLE_ROUTE, 'east'),
      goal: routeGoal(CYCLE_ROUTE, { within: 13, timeout: 'The cycle did not finish.' }),
    },
  ],
  variations: [
    { name: WALL_NAMES.east, setup: 'east' },
    {
      name: WALL_NAMES.west,
      setup: 'west',
      markers: standardPlaces('mage', TILES, 'west'),
      situation: openingSituation('west'),
      example: { cycle: routeExample(CYCLE_ROUTE, 'west') },
    },
  ],
});
