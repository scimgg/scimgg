import { tech } from '../../tech';
import { bandos } from './binding';
import {
  APPEARS_ON,
  LAP,
  LAP_COMPARABILITY,
  lapExample,
  lapGoal,
  lapGuidance,
  RHYTHM_TIP,
  rowLabels,
  STOPS,
} from './doorAltar';
import { DOOR_ALTAR_EVIDENCE } from './evidence';
import { LAP_SEEDS } from './seeds';

/**
 * The opening of every lap alone: the shot from Shoot-Altar as Graardor appears, the altar click that
 * runs the player north under him while he is held, and the next shot from the first A tile. Graardor
 * alone, so nothing but him and the route is in the room.
 */
const STEPS = [0];
/** Shoot-Altar and the first A tile. */
const PLACES = [STOPS[0].tile, LAP[0].to.tile];

export default tech({
  id: 'bandos-run-under',
  title: 'Shoot and run under Graardor',
  goalVersion: 2,
  purpose: 'method',
  topic: 'Door-altar',
  about: 'When Graardor spawns on his usual tile, get two shots off without letting him attack.',
  teaching: {
    focus: 'Shoot as Graardor appears. Click the altar, not the floor, to run under him.',
    ending: 'Clicking the altar held Graardor still while you ran past him.',
  },
  evidence: [...DOOR_ALTAR_EVIDENCE],
  situation: bandos.situation({ sergeants: false, ...LAP_SEEDS, throughTick: APPEARS_ON - 4 }),
  markers: { places: PLACES, placeLabels: rowLabels(PLACES) },
  tips: [RHYTHM_TIP],
  comparability: LAP_COMPARABILITY,
  guidance: lapGuidance('crossing'),
  sections: [
    {
      id: 'crossing',
      start: bandos.lapStart({ within: 5 }),
      // A ground click there lets him step away, and looks the same in the example.
      example: lapExample({
        steps: STEPS,
        thenShot: true,
        firstLine: 'Shoot, then click the altar, not the floor.',
      }),
      goal: lapGoal({ steps: STEPS, thenShot: true, within: LAP[1].shotOffset }),
    },
  ],
});
