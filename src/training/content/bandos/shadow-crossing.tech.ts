import { tech } from '../../tech';
import { bandos } from './binding';
import { SHADOW_EVIDENCE } from './evidence';
import { SHADOW_SEEDS } from './seeds';
import {
  APPEARS_ON,
  ATTACK_TILE_LABELS,
  ATTACK_TILES,
  routeExample,
  routeGoal,
  SHADOW_COMPARABILITY,
  SHADOW_GUIDANCE,
  SHADOW_RHYTHM_TIP,
  shadowSituation,
  sinceAppearing,
} from './shadowLap';

/**
 * The first part of the lap with Graardor alone, from tile 1 as he appears: the attacks from tiles 1
 * to 3 and the walks to tile 4 (the opening), then the attack from tile 4, the Take on the anglerfish
 * that runs the player under him while he is held, and the attack from tile 5 as they reach the fish,
 * which leaves it there (the run under him). The run opens on the sample the opening closes on.
 */
const OPENING_TO = 14;
const CROSSING_FROM = 15;
const CROSSING_TO = 21;

export default tech({
  id: 'bandos-shadow-crossing',
  title: 'Start the 5:0 and run under Graardor',
  goalVersion: 1,
  purpose: 'method',
  topic: 'Shadow 5:0',
  about: 'Attack from the first five tiles. Click the anglerfish to run under Graardor.',
  evidence: [...SHADOW_EVIDENCE],
  situation: shadowSituation({ sergeants: false, ...SHADOW_SEEDS, throughTick: APPEARS_ON - 4 }),
  places: ATTACK_TILES,
  placeLabels: ATTACK_TILE_LABELS,
  tips: [SHADOW_RHYTHM_TIP],
  comparability: SHADOW_COMPARABILITY,
  guidance: SHADOW_GUIDANCE,
  sections: [
    {
      // The id the floor clicks' aims answer on (`SHADOW_GUIDANCE`): it starts as a lap does.
      id: 'lap',
      name: 'Opening',
      start: bandos.lapStart({ within: 5 }),
      example: routeExample({ from: 1, to: OPENING_TO, startsOn: 0 }),
      summary:
        'Before Graardor respawns, drop an item on tile 5. Start on tile 1. Attack as Graardor appears, then every five ticks. Follow the arrows to tile 4.',
      goal: routeGoal({ from: 1, to: OPENING_TO, startsOn: 0, within: OPENING_TO + 1 }),
    },
    {
      id: 'crossing',
      name: 'Run under Graardor',
      start: sinceAppearing(CROSSING_FROM, 2),
      example: routeExample({ from: CROSSING_FROM + 1, to: CROSSING_TO, startsOn: CROSSING_FROM }),
      summary:
        "We've dropped an anglerfish on tile 5 for you. Click it after attacking from tile 4. Attack again as soon as you reach it.",
      goal: routeGoal({
        from: CROSSING_FROM + 1,
        to: CROSSING_TO,
        startsOn: CROSSING_FROM,
        within: CROSSING_TO - CROSSING_FROM,
      }),
    },
  ],
});
