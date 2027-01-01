import { tech } from '../../tech';
import { attackApplies } from './binding';
import { ATTACK, CLICK_VERZIK, swingCheck, web } from './phase3';
import {
  direction,
  hitFrom,
  type RunEnd,
  runExample,
  SPIN,
  SWING_SIDES,
  swings,
  WEB_TILES,
  type WebTile,
  webRunAim,
  webSituation,
} from './webs';

const START = SPIN - 1;
/** Clockwise from the south. */
const NAMES = Object.keys(WEB_TILES) as WebTile[];
const LABELS: Record<WebTile, string> = {
  south: 'South',
  southwest: 'SW',
  west: 'West',
  northwest: 'NW',
  north: 'North',
  northeast: 'NE',
  east: 'East',
  southeast: 'SE',
};
/** The run is five ticks a side, so one who starts it without the wait swings a tick early all the way round. */
const checks = swings.map((tick, index) =>
  hitFrom(
    SWING_SIDES[index],
    index === 0
      ? swingCheck('Scythe swing 1', 'You missed the first Scythe swing as Verzik started spinning.', tick)
      : swingCheck(`Scythe swing ${index + 1}`, 'You missed a Scythe swing on the run.', tick - 1, tick),
  ),
);
const END: RunEnd = {
  hit: swings.at(-1)!,
  side: 'west',
  corner: [
    [28, 19],
    [29, 18],
    [30, 18],
  ],
};

export default tech({
  id: 'verzik-p3-webs',
  title: 'Swing while running webs',
  goalVersion: 1,
  purpose: 'method',
  topic: 'Webs',
  pauseAfterAttempt: true,
  about: 'Run clockwise and swing six times. Start on the south side and finish on your second swing from the west.',
  teaching: { focus: 'Click Verzik as you reach the middle of each side, then run around the next corner.' },
  evidence: [
    'docs/encounters/verzik-facts-spec.md#webs-and-yellow-pools',
    'src/encounters/verzik/partner/webRun.ts',
    'src/training/content/verzik/__tests__/webs.test.ts',
  ],
  situation: webSituation({ seed: 7, hp: '40', throughTick: START - 1 }),
  markers: { places: NAMES.map((name) => WEB_TILES[name]), placeLabels: NAMES.map((name) => LABELS[name]) },
  tips: [
    {
      text: 'Click her as you reach the middle of the side.',
      decisions: [CLICK_VERZIK],
      checks: checks.slice(1).map(({ name }) => name),
      follow: ({ tick }) => (swings.includes(tick + 1) && tick + 1 > SPIN ? [ATTACK] : []),
    },
  ],
  guidance: {
    applies: attackApplies,
    groundClickAim: ({ sample, input }) => {
      if (input.input.kind !== 'walk') return undefined;
      const next = checks[swings.findIndex((tick) => tick > sample.tick + 1)];
      return webRunAim(sample, input.decision!, next.name, END);
    },
  },
  sections: [
    {
      id: 'webs',
      name: 'Six swings',
      start: { name: 'the spin', within: 1, matches: ({ tick }) => tick === START },
      example: runExample(START),
      goal: {
        expect: checks,
        avoid: [direction, web],
        checkpoints: [],
        within: swings.at(-1)! - START,
        timeout: 'Keep running and swing on each side.',
      },
    },
  ],
});
