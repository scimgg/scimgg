import { tech } from '../../tech';
import {
  CAST_RHYTHM_TIP,
  DRAG_ROUTE,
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

const ROUTES = openingRoutes(DRAG_ROUTE);

const TILES = ['Pinky', 'Mage Mid / Turn'] as const;
/**
 * The 3:0 opening alone: the first cast as the mage hand rises, pulled in from Pinky, the run to Mage
 * Mid / Turn and the second cast there, with Olm's head turning on both. The field of view is drawn,
 * so the learner sees why each tile is out of his sight.
 */
export default tech({
  id: 'olm-mage-drag',
  title: 'Make Olm turn',
  goalVersion: 1,
  purpose: 'method',
  topic: '3:0 mage hand',
  // The packs' names for its tiles, which players know them by, and what the lesson is of the cycle.
  aliases: [...TILES, 'opening', 'drag', 'two casts', 'staff range', 'accurate', 'longrange', 'attack style'],
  evidence: [...MAGE_EVIDENCE],
  about: 'Cast twice and make Olm turn both times.',
  teaching: {
    opening: 'The shaded floor shows where Olm can see you.',
    // 7 tiles on Accurate, 9 on Longrange (`STAFF_RANGE_SOURCE`), and the hand is 9 from the start.
    focus: "Use Accurate so your first cast drags you closer. As you cast, run out of Olm's sight and cast again.",
    ending: 'Olm turned both times instead of attacking.',
  },
  situation: openingSituation('east', { fov: true }),
  markers: standardPlaces('mage', TILES, 'east'),
  tips: [CAST_RHYTHM_TIP],
  comparability: facingComparability(ROUTES),
  guidance: mageGuidance(ROUTES.routeOf),
  sections: [
    {
      id: 'opening',
      name: 'Opening',
      start: handRises,
      example: routeExample(DRAG_ROUTE, 'east'),
      goal: routeGoal(DRAG_ROUTE, { within: 5, timeout: 'The opening did not finish.' }),
    },
  ],
  variations: [
    { name: WALL_NAMES.east, setup: 'east' },
    {
      name: WALL_NAMES.west,
      setup: 'west',
      markers: standardPlaces('mage', TILES, 'west'),
      situation: openingSituation('west', { fov: true }),
      example: { opening: routeExample(DRAG_ROUTE, 'west') },
    },
  ],
});
