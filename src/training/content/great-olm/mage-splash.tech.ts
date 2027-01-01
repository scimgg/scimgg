import { tech } from '../../tech';
import {
  facingComparability,
  handRises,
  MAGE_EVIDENCE,
  MAGE_FAR_TIP,
  mageGuidance,
  openingRoutes,
  openingSituation,
  routeExample,
  SPLASH_ROUTE,
  splashGoal,
  WALL_NAMES,
} from './mageCycle';
import { standardPlaces } from './standardTiles';

/**
 * The lap whose first cast splashes, and the way back into it. Olm turns to the mage hand only for a hit on it, so
 * he stops in the middle, and the run goes by Mage Far. One world a wall, both a splash, which the lesson says from
 * the start: telling a hit from a splash is for "Keep casting until the hand falls", which deals both. The learner
 * makes the cast that splashes, so they see it land; the roll is pinned (`MAGE_SEEDS`).
 */
const ROUTES = openingRoutes(SPLASH_ROUTE, 'middle');
const TILES = ['Pinky', 'Mage Mid / Turn', 'Third cast', 'Mage Far'] as const;

export default tech({
  id: 'olm-mage-splash',
  title: 'Recover when a spell misses',
  // 2: always a splash, from the first cast on.
  goalVersion: 2,
  purpose: 'method',
  topic: '3:0 mage hand',
  about: "Your first spell splashes. Run farther to get out of Olm's sight, then get back into the cycle.",
  // The packs' names for its tiles, which players know them by.
  aliases: [...TILES, 'Mage Back', 'splash', 'splashed', 'missed cast'],
  buildsOn: 'olm-mage-cycle',
  evidence: [...MAGE_EVIDENCE],
  teaching: {
    opening:
      'Your first spell will splash and do no damage. Olm stops in the middle instead of turning to the mage hand, so he can still see you.',
    focus: 'When Olm stops in the middle, run farther and skip a cast. Cast again on the way back.',
    ending:
      'Your first spell splashed, but running farther kept you out of sight. Skipping one cast got you back into the cycle.',
  },
  situation: openingSituation('east', { firstCast: 'splashes' }),
  markers: standardPlaces('mage', TILES, 'east'),
  tips: [MAGE_FAR_TIP],
  comparability: facingComparability(ROUTES),
  guidance: mageGuidance(ROUTES.routeOf),
  sections: [
    {
      id: 'splash',
      name: 'Splash',
      start: handRises,
      example: routeExample(SPLASH_ROUTE, 'east'),
      goal: splashGoal(),
    },
  ],
  variations: [
    { name: WALL_NAMES.east, setup: 'east' },
    {
      name: WALL_NAMES.west,
      setup: 'west',
      markers: standardPlaces('mage', TILES, 'west'),
      situation: openingSituation('west', { firstCast: 'splashes' }),
      example: { splash: routeExample(SPLASH_ROUTE, 'west') },
    },
  ],
});
