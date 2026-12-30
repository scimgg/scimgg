import { tech } from '../../tech';
import { bandos } from './binding';
import {
  APPEARS_ON,
  LAP_COMPARABILITY,
  LAP_TICKS,
  lapExample,
  lapGoal,
  lapGuidance,
  RHYTHM_TIP,
  ROW_TILES,
  rowLabels,
} from './doorAltar';
import { DOOR_ALTAR_EVIDENCE } from './evidence';
import { LAP_SEEDS } from './seeds';

/**
 * One whole lap of the door-altar method with Graardor alone: six shots from the six marked tiles, the
 * altar and the door at the ends, the floor between, and the first shot of the next lap.
 */
const STEPS = [0, 1, 2, 3, 4, 5];

export default tech({
  id: 'bandos-door-altar-lap',
  title: 'Run a full door-altar lap',
  goalVersion: 1,
  purpose: 'method',
  topic: 'Door-altar',
  about: 'Shoot every four ticks. Use the A tiles on the way to the altar and the D tiles on the way back.',
  buildsOn: 'bandos-run-under',
  evidence: [...DOOR_ALTAR_EVIDENCE],
  situation: bandos.situation({ sergeants: false, ...LAP_SEEDS, throughTick: APPEARS_ON - 4 }),
  places: ROW_TILES,
  placeLabels: rowLabels(ROW_TILES),
  tips: [RHYTHM_TIP],
  comparability: LAP_COMPARABILITY,
  guidance: lapGuidance('lap'),
  sections: [
    {
      id: 'lap',
      name: 'Lap',
      start: bandos.lapStart({ within: 5 }),
      example: lapExample({ steps: STEPS, thenShot: true }),
      summary:
        'Shoot every four ticks. At each end, shoot first, then click the altar or door. Use the A tiles on the way out and the D tiles on the way back.',
      goal: lapGoal({ steps: STEPS, thenShot: true, within: LAP_TICKS + 1, practice: { opening: 'bandos-run-under' } }),
    },
  ],
});
