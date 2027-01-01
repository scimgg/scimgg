import { chebyshevDistance } from '../../../core/coordinates';
import { playerMoveToNpc } from '../../../core/movement';
import { RAID_SCALE_KEY } from '../../../encounters/raidScale';
import { VERZIK_ROOM } from '../../../encounters/verzik/arena';
import { VERZIK_PHASE_THREE_SIZE, VERZIK_TORNADO_NPC_ID } from '../../../encounters/verzik/constants';
import { ENRAGE_INTERVAL } from '../../../encounters/verzik/hazards';
import { distanceToHer, tornadoStep, verzikStep } from '../../../encounters/verzik/partner/steps';
import { phaseThreeOpeningDelay } from '../../../encounters/verzik/phaseThree';
import { VERZIK_P3_SPECIALS_KEY, VERZIK_START_KEY } from '../../../encounters/verzik/VerzikEncounter';
import type { GroundClickAim, Sample, Tile } from '../../model';
import { beforeOffset, decision, tech, walkTo } from '../../tech';
import { attackApplies, sameTile } from './binding';
import {
  ATTACK,
  avoidedFrom,
  boss,
  CLICK_VERZIK,
  herAttack,
  meleeRisk,
  openers,
  phaseThree,
  prayer,
  swingCheck,
  tankMeasures,
  tornado,
} from './phase3';

/** She attacks for the first time five ticks after the tornado comes out. That one cannot be a melee. */
const FIRST_ATTACK = phaseThreeOpeningDelay('enrage');
/** The attacks the learner runs out of reach of, by when they come after the first. */
const ATTACKS = Array.from({ length: 6 }, (_, index) => (index + 1) * ENRAGE_INTERVAL);
/** The swing lands two ticks after each attack and the run starts on the next. */
const SWING = 2;
const RUN = SWING + 1;
/** North of her, where the tornado comes last, and near enough that she has walked up by the first swing. */
const START_TILE: Tile = [36, 32];
/** Three ticks of running: with a shorter run the tornado catches up while the learner waits to swing. */
const RUN_TILES = 6;

const RUN_OUT = 'Run out of melee range.';
const CAUGHT = 'The tornado would catch you.';
/** One per swing: the click on her, the run after it and what Watch says on each. */
const CYCLES: readonly { readonly to: Tile; readonly click?: string; readonly run?: string }[] = [
  { to: [42, 26], click: 'Verzik on tick 2, run on tick 3.' },
  { to: [35, 20], run: "She can't melee you from there." },
  { to: [29, 24], run: 'Run away from the tornado.' },
  { to: [36, 18], click: 'She follows, so you can swing again.' },
  { to: [30, 25], run: "Don't keep running straight." },
  { to: [25, 22] },
];
/** The last run ends like the others, back beside her for a swing. */
const within = ATTACKS.at(-1)! + SWING;
const example = [
  ...CYCLES.flatMap(({ to, click, run }, index) => [
    decision(CLICK_VERZIK, beforeOffset(index * ENRAGE_INTERVAL + SWING, ATTACK), click ?? null),
    decision(RUN_OUT, beforeOffset(index * ENRAGE_INTERVAL + RUN, walkTo(to)), run ?? null),
  ]),
  decision(CLICK_VERZIK, beforeOffset(within, ATTACK), null),
];

const worlds = openers({
  sectionId: 'tank',
  route: example,
  attacks: [0, ...ATTACKS],
  // The click on her comes on the tick after.
  switchesAfter: 1,
  situation: (seed) =>
    phaseThree({
      // The larger raid's hitpoints keep her alive for the whole lesson.
      mechanics: { [VERZIK_START_KEY]: 'enrage', [VERZIK_P3_SPECIALS_KEY]: false, [RAID_SCALE_KEY]: '5' },
      seed,
      start: START_TILE,
      throughTick: 0,
    }),
  range: { seed: 13, shots: 'rrmmmm' },
  magic: { seed: 15, shots: 'mmrmmm' },
});

/** The three of them as a run starts, on the tick the learner swings. */
interface Chase {
  readonly me: Tile;
  readonly her: Tile;
  readonly tornado: Tile | null;
}
/** The ticks from one swing to the next, and how many of them are over as she attacks. */
const CYCLE = ENRAGE_INTERVAL;
const ATTACKED = CYCLE - SWING - 1;

/**
 * A run that has the learner on `at(tick)`, `tick` ticks after the swing, until the click on her takes effect on the
 * last: what is wrong with it, or how things stand as they swing again. It has to be clear of her as she attacks, ahead
 * of the tornado all the way and back beside her in time.
 */
function run({ me, her, tornado: from }: Chase, at: (tick: number) => Tile): Chase | string {
  let [here, verzik, chaser] = [me, her, from];
  for (let tick = 1; tick <= CYCLE; tick++) {
    if (chaser && sameTile(chaser, here)) return CAUGHT;
    chaser = chaser && tornadoStep(chaser, here);
    verzik = verzikStep(verzik, here);
    here =
      tick < CYCLE ? at(tick) : playerMoveToNpc([...here], [verzik[0], verzik[1]], VERZIK_PHASE_THREE_SIZE).position;
    const away = distanceToHer(here, verzik);
    // Off someone who runs under her she steps to any side.
    if (away === 0) return 'Run around Verzik, not under her.';
    if (tick === ATTACKED && away < 2) return 'That click leaves you in melee range.';
  }
  if (distanceToHer(here, verzik) > 1) return "You'd be too far from Verzik to swing next.";
  return chaser && sameTile(chaser, here) ? CAUGHT : { me: here, her: verzik, tornado: chaser };
}

const roomAround = ([x, y]: Tile) =>
  Math.min(x - VERZIK_ROOM.minX, VERZIK_ROOM.maxX - x, y - VERZIK_ROOM.minY, VERZIK_ROOM.maxY - y);
const HALF = RUN_TILES / 2;
const REACH = [-RUN_TILES, -HALF, 0, HALF, RUN_TILES];
/** The runs the lesson weighs: straight to the edge of a square around the learner, over open floor. */
const RUNS = REACH.flatMap((dx) =>
  REACH.flatMap((dy): Tile[] => (Math.max(Math.abs(dx), Math.abs(dy)) === RUN_TILES ? [[dx, dy]] : [])),
);
function waysFrom(chase: Chase): { readonly to: Tile; readonly then: Chase }[] {
  const [x, y] = chase.me;
  return RUNS.flatMap(([dx, dy]) => {
    const to: Tile = [x + dx, y + dy];
    if (roomAround(to) < 0) return [];
    // The game's path goes straight first and takes its diagonal steps last.
    const along = (by: number, tick: number) =>
      Math.sign(by) * Math.max(0, Math.min(2 * tick, RUN_TILES) - (RUN_TILES - Math.abs(by)));
    const then = run(chase, (tick) => [x + along(dx, tick), y + along(dy, tick)]);
    return typeof then === 'string' ? [] : [{ to, then }];
  });
}
/** Whether the learner can make `runs` more from here. */
const goesOn = (chase: Chase, runs: number): boolean =>
  runs === 0 || waysFrom(chase).some(({ then }) => goesOn(then, runs - 1));
/** How many runs after this one a learner has to be able to make: what the lesson has left, two at most. */
const runsAhead = ({ tick }: Sample) =>
  Math.min(Math.max(ATTACKS.filter((attack) => FIRST_ATTACK + attack > tick).length - 1, 0), 2);
/** How good a run is: the tiles it leaves to the tornado and to the nearest wall. */
const worth = ({ to, then: { me, tornado: chaser } }: { readonly to: Tile; readonly then: Chase }) =>
  roomAround(to) + (chaser ? chebyshevDistance([...me], [...chaser]) : 0);

const chaseOf = (sample: Sample): Chase | null => {
  const { state } = sample;
  const her = boss(sample)?.position;
  const on = state.npcs.find(({ npcTypeId }) => npcTypeId === VERZIK_TORNADO_NPC_ID)?.position ?? null;
  return her ? { me: state.playerPosition, her, tornado: on } : null;
};

/** The runs the lesson teaches from here, best first: those the learner can go on from, by how good they and the next are. */
export function taughtRuns(sample: Sample): Tile[] {
  const chase = chaseOf(sample);
  if (!chase) return [];
  return waysFrom(chase)
    .filter(({ then }) => goesOn(then, runsAhead(sample)))
    .map((way) => ({ to: way.to, room: worth(way) + Math.max(0, ...waysFrom(way.then).map(worth)) }))
    .sort((a, b) => b.room - a.room)
    .map(({ to }) => to);
}
/** What the tips say to do, on the learner's own tick. */
const runNow = (sample: Sample) =>
  beat(sample) === RUN - 1
    ? taughtRuns(sample)
        .slice(0, 1)
        .map((to) => walkTo(to))
    : [];

const runAim = (sample: Sample, instruction: string): GroundClickAim | undefined => {
  const chase = chaseOf(sample);
  if (!chase) return undefined;
  return {
    instruction,
    // The click on her takes effect on the tick after.
    readsThrough: sample.tick + CYCLE - 1,
    marksAt: sample.tick + RUN_TILES / 2,
    checks: [meleeRisk.name, avoided.name, tornado.name],
    marks: taughtRuns(sample),
    answeredBy: (move) => {
      const then = run(chase, (tick) => move.at(sample.tick + tick));
      if (typeof then === 'string') return { accepted: false, reason: then };
      return goesOn(then, runsAhead(sample))
        ? { accepted: true }
        : { accepted: false, reason: "From there, you'd have nowhere to run next." };
    },
  };
};
const avoided = avoidedFrom('away');
const beat = ({ tick }: Sample) =>
  tick < FIRST_ATTACK || tick >= FIRST_ATTACK + within ? null : (tick - FIRST_ATTACK) % ENRAGE_INTERVAL;

export default tech({
  id: 'verzik-p3-tank-enrage',
  title: 'Tank at enrage',
  goalVersion: 1,
  purpose: 'method',
  topic: 'Tanking',
  pauseAfterAttempt: true,
  about: 'Swing between every attack and stay ahead of the tornado.',
  teaching: { focus: 'Click Verzik a tick after she attacks. Run out a tick later, away from the tornado.' },
  evidence: [
    'docs/encounters/verzik-facts-spec.md#tank-at-enrage-lesson',
    'docs/encounters/verzik-facts-spec.md#tornadoes',
    'src/training/content/verzik/__tests__/tankEnrage.test.ts',
  ],
  situation: worlds[0].situation,
  variations: worlds,
  count: { starts: herAttack, length: ENRAGE_INTERVAL },
  markers: { places: [] },
  tips: [
    {
      text: 'Her attack is 1. Click Verzik on 2, run on 3.',
      decisions: [CLICK_VERZIK],
      checks: [meleeRisk.name, avoided.name],
      follow: (sample) => (beat(sample) === SWING - 1 ? [ATTACK] : runNow(sample)),
    },
    {
      text: 'Run about six tiles, away from the tornado.',
      decisions: [RUN_OUT],
      checks: [tornado.name],
      follow: runNow,
    },
  ],
  guidance: {
    applies: attackApplies,
    groundClickAim: ({ sample }) => runAim(sample, RUN_OUT),
  },
  sections: [
    {
      id: 'tank',
      name: 'Five-tick cycle',
      start: { name: "Verzik's first attack", within: FIRST_ATTACK, matches: ({ tick }) => tick === FIRST_ATTACK },
      example: worlds[0].example.tank,
      goal: {
        expect: [
          ...ATTACKS.map((attack, index) =>
            swingCheck(
              `Swing before attack ${index + 2}`,
              "You didn't swing your Scythe between Verzik's attacks.",
              FIRST_ATTACK + attack - ENRAGE_INTERVAL,
              FIRST_ATTACK + attack - 1,
            ),
          ),
          swingCheck(
            'Last swing',
            "You weren't back beside Verzik in time to swing again.",
            FIRST_ATTACK + within - SWING,
            FIRST_ATTACK + within,
          ),
          prayer(within),
        ],
        avoid: [meleeRisk, avoided, tornado],
        checkpoints: [],
        measures: tankMeasures,
        within,
        timeout: 'Keep swinging between her attacks.',
      },
    },
  ],
});
