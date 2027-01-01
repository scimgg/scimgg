import { tech } from '../../tech';
import { type OlmWall, RESTART_WORDS, yourTurn } from './binding';
import { MAGE_EVIDENCE, WALL_NAMES } from './mageCycle';
import {
  RECOVER_COMPARABILITY,
  RECOVER_GUIDANCE,
  RESTART_TIP,
  recoverExample,
  recoverGoal,
  recoverSituation,
  recoverUntil,
} from './mageRecover';
import { standardPlaces } from './standardTiles';
import { OLM_COUNT } from './turnTiming';

/** Starting the 3:0 lap again: the learner stands on the start after a lap that went wrong, one world a wall. */
const TILES = ['Pinky', 'Mage Mid / Turn', 'Third cast'] as const;
const markers = (wall: OlmWall) => standardPlaces('mage', TILES, wall);

export default tech({
  id: 'olm-mage-recover',
  title: 'Restart the mage cycle',
  // 2: opens on the start with a shorter window, in one world a wall.
  goalVersion: 2,
  purpose: 'drill',
  topic: '3:0 mage hand',
  exerciseGroup: 'Start again after a mistake',
  recovery: true,
  // The packs' names for its tiles, which players know them by.
  aliases: [...TILES, 'Mage Back', ...RESTART_WORDS, 'late cast'],
  buildsOn: 'olm-mage-cycle',
  about: 'Start the mage cycle again after a mistake.',
  evidence: [...MAGE_EVIDENCE, 'src/training/content/great-olm/__tests__/mageRecover.test.ts'],
  teaching: {
    opening: "You missed your second cast. You're back at the start.",
    focus: "Count Olm's turn or attack as 4. Then count 1, 2, 3 and click the mage hand on 3.",
    ending: "In a real fight, Olm may hit you while you wait at the start. That's fine. Count from that attack.",
  },
  count: OLM_COUNT,
  situation: recoverSituation('east'),
  markers: markers('east'),
  tips: [RESTART_TIP],
  comparability: RECOVER_COMPARABILITY,
  guidance: RECOVER_GUIDANCE,
  sections: [
    {
      id: 'back',
      name: 'Restart',
      start: yourTurn,
      until: recoverUntil,
      example: recoverExample('east'),
      goal: recoverGoal(),
    },
  ],
  variations: [
    { name: WALL_NAMES.east, setup: 'east' },
    {
      name: WALL_NAMES.west,
      setup: 'west',
      markers: markers('west'),
      situation: recoverSituation('west'),
      example: { back: recoverExample('west') },
    },
  ],
});
