import { RAID_SCALE_KEY } from '../../../encounters/raidScale';
import { VERZIK_PHASE_THREE_POSITION } from '../../../encounters/verzik/constants';
import { ENRAGE_INTERVAL } from '../../../encounters/verzik/hazards';
import { phaseThreeOpeningDelay } from '../../../encounters/verzik/phaseThree';
import { VERZIK_P3_SPECIALS_KEY, VERZIK_START_KEY } from '../../../encounters/verzik/VerzikEncounter';
import type { Tile } from '../../model';
import { beforeOffset, decision, tech, walkTo } from '../../tech';
import { attackApplies } from './binding';
import {
  herAttack,
  KEEPS_HER_STILL,
  meleeRisk,
  NO_MELEE_UNDER,
  openers,
  phaseThree,
  prayer,
  tankMeasures,
  tornado,
} from './phase3';
import { pogtankLoop, RHYTHM_LAP } from './pogtankLoop';

/** She attacks for the first time five ticks after the tornado comes out. */
const FIRST_ATTACK = phaseThreeOpeningDelay('enrage');
const START = FIRST_ATTACK + 1;
/** Where she is from her first attack on: she takes a step toward the player as she makes it. */
const HER: Tile = [VERZIK_PHASE_THREE_POSITION[0] + 1, VERZIK_PHASE_THREE_POSITION[1] + 1];
/** Two swings on each side, from her second attack. */
const loop = pogtankLoop({
  start: START,
  first: FIRST_ATTACK + ENRAGE_INTERVAL,
  count: 8,
  at: HER,
  runsFrom: FIRST_ATTACK,
  says: [
    RHYTHM_LAP,
    { under: NO_MELEE_UNDER },
    { click: KEEPS_HER_STILL },
    { corner: 'Run as you swing: the tornado stays behind.' },
    { under: 'Same three clicks on each side.' },
    { corner: 'It works counterclockwise too.' },
    { corner: "If you're early, wait a tick at the corner." },
  ],
});
const [NORTHEAST] = loop.corners;
/**
 * The west end of her north side, so the first run is the length of a side like the later ones. It is clear of her
 * reach until she steps up to it with her attack, so that attack cannot be a melee.
 */
const START_TILE: Tile = [HER[0], NORTHEAST[1]];
const RUN_TO_NORTHEAST = 'Run to the northeast corner.';
const within = loop.swings.at(-1)! - START;
const worlds = openers({
  sectionId: 'loop',
  route: loop.example,
  attacks: [FIRST_ATTACK, ...loop.swings].map((tick) => tick - START),
  situation: (seed) =>
    phaseThree({
      // The larger raid's hitpoints keep her alive for the whole lesson.
      mechanics: { [VERZIK_START_KEY]: 'enrage', [VERZIK_P3_SPECIALS_KEY]: false, [RAID_SCALE_KEY]: '5' },
      seed,
      start: START_TILE,
      throughTick: 0,
    }),
  range: { seed: 6, shots: 'rmmrrmmm' },
  magic: { seed: 7, shots: 'mmrmmrrm' },
});

export default tech({
  id: 'verzik-p3-pogtank',
  title: 'Pogtank at enrage',
  goalVersion: 1,
  purpose: 'method',
  topic: 'Pogtank',
  buildsOn: 'verzik-p3-tank-under',
  pauseAfterAttempt: true,
  about: 'Swing eight times without letting Verzik melee you or the tornado catch you.',
  teaching: { focus: 'Run to the next corner as she attacks. Go under her there, then swing from the next side.' },
  evidence: [
    'docs/encounters/verzik-facts-spec.md#pogtank-lesson',
    'docs/encounters/verzik-facts-spec.md#phase-3-replay-comparison',
    'src/training/content/verzik/__tests__/pogtank.test.ts',
  ],
  situation: worlds[0].situation,
  variations: worlds,
  count: { starts: herAttack, length: ENRAGE_INTERVAL },
  markers: { places: loop.corners },
  tips: [
    {
      text: 'Click the corner as she attacks.',
      decisions: [RUN_TO_NORTHEAST],
      checks: [],
      follow: ({ tick }) => (tick === FIRST_ATTACK ? [walkTo(NORTHEAST)] : []),
    },
    ...loop.tips,
  ],
  comparability: loop.comparability,
  guidance: { applies: attackApplies, groundClickAim: loop.aim },
  sections: [
    {
      id: 'start',
      name: 'Start',
      start: { name: "Verzik's first attack", within: FIRST_ATTACK, matches: ({ tick }) => tick === FIRST_ATTACK },
      example: [decision(RUN_TO_NORTHEAST, beforeOffset(1, walkTo(NORTHEAST)), 'Run to the corner as she attacks.')],
      goal: {
        expect: [],
        avoid: [meleeRisk, tornado],
        checkpoints: [],
        within: START - FIRST_ATTACK,
        timeout: 'Run to the corner as she attacks.',
      },
    },
    {
      id: 'loop',
      name: 'Eight swings',
      start: { name: 'the count', within: 1, matches: ({ tick }) => tick === START },
      example: worlds[0].example.loop,
      goal: {
        expect: [...loop.checks, prayer(within)],
        avoid: [meleeRisk, tornado, loop.moved],
        checkpoints: [],
        measures: tankMeasures,
        within,
        timeout: 'Swing your Scythe every five ticks.',
      },
    },
  ],
});
