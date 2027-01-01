import type { OffsetInput, Take, Tile, Variation } from '../../model';
import { tech } from '../../tech';
import { phase3 } from './binding';

/**
 * Meleeing Yama in phase 3 the way the OSRS Wiki's Yama/Strategies (§ Melee Yama P3 Methods) gives
 * it: the player "steps out of melee range every time Yama attacks". Autos only, no Shadow Crash,
 * waves or flares: the step against his beat is the skill.
 *
 * Next to him he swings his axe on every beat, every seventh tick, whatever the beat would otherwise
 * have been (`yama.ts` `postTick`). To a learner who has stepped out he casts instead. In the game,
 * and in the simulator by default, the beats he spends on Shadow Crash bring no cast (three in the
 * first cycle, two in each after), and with Shadow Crash off they would bring nothing at all. This
 * drill turns on the practice option that gives those beats a standard attack too
 * (`attackOnShadowCrashBeats`, the maintainer's ruling for this scenario), so every step out is
 * answered by an attack to pray against, seven ticks apart. The cycle's text says the real fight
 * differs.
 *
 * Touching the middle of Yama's north side, and one tile further north, out of his reach. He swings
 * at a player whose tile, after that tick's movement, is within a tile of his footprint
 * (`isPlayerInMeleeRange` in `yama.ts`).
 */
export const INSIDE: Tile = [31, 33];
export const OUTSIDE: Tile = [31, 34];
/** Each section starts three ticks before a beat, so a beat's step and the swing it prevents fall in one cycle. */
const LEAD = 3;

const OPENING_START = phase3.phaseStartTick - LEAD;
const LOOP_START = phase3.firstLoopTick - LEAD;

/** The fights the learner meets: Yama's first cast is either style (facts spec §1). */
const WORLDS = [
  { opener: 'range', name: 'Yama opens with shadow', aliases: ['shadow first'] },
  { opener: 'magic', name: 'Yama opens with fire', aliases: ['fire first'] },
] as const;

const byOffset = (inputs: readonly OffsetInput[]) =>
  inputs
    .map((input, index) => ({ input, index }))
    .sort((a, b) => a.input.beforeOffset - b.input.beforeOffset || a.index - b.index)
    .map(({ input }) => input);

/**
 * His first attack starts as the learner steps in, so that click and the prayer for it are a tick
 * apart: the example's figure says one line for both, as it does for a step out and the step back in.
 */
const OPENING_PAIR_LINE = 'Step in, then pray.';
function openingPair(inputs: readonly OffsetInput[]): OffsetInput[] {
  const first = Math.min(...inputs.map((input) => input.beforeOffset));
  return inputs.map((input) =>
    input.decision !== undefined && input.beforeOffset <= first + 1 ? { ...input, say: OPENING_PAIR_LINE } : input,
  );
}

const opening = phase3.stepOuts({
  section: 'opening',
  startTick: OPENING_START,
  ticks: phase3.openingTicks,
  inside: INSIDE,
  outside: OUTSIDE,
  startsOutside: true,
});
const loop = phase3.stepOuts({
  section: 'loop',
  startTick: LOOP_START,
  ticks: phase3.loopTicks,
  inside: INSIDE,
  outside: OUTSIDE,
});

/**
 * Said once each: why the step out cannot wait, then, on the first attack on a beat that is Shadow Crash
 * in the real fight (the beat on 25), why he attacks on every one here.
 */
const OPENING_LINES = {
  24: 'Out on 7 is too late.',
  26: 'No Shadow Crash here, so he attacks every 7 ticks.',
};

function example(opener: 'range' | 'magic'): Take {
  return {
    opening: phase3.withLines(
      openingPair(
        byOffset([
          ...opening.inputs,
          ...phase3.prayerSwitches({ startTick: OPENING_START, ticks: phase3.openingTicks, opener, everyBeat: true }),
        ]),
      ),
      OPENING_START,
      OPENING_LINES,
    ),
    loop: byOffset([
      ...loop.inputs,
      ...phase3.prayerSwitches({ startTick: LOOP_START, ticks: phase3.loopTicks, opener, everyBeat: true }),
    ]),
  };
}

const situation = (opener: 'range' | 'magic') =>
  // Open-ended practice: Yama on his whole pool, so the loops run on instead of ending on the kill.
  phase3.situation({
    loadout: 'melee',
    layers: {},
    start: OUTSIDE,
    opener,
    fireballSeed: 277,
    bossHp: phase3.fullPoolHp,
    // The owner's practice scenario: an attack on every beat, so every step out is answered.
    attackOnShadowCrashBeats: true,
  });

const shadowFirst = example('range');
const variations: Variation[] = WORLDS.map((world, index) =>
  index === 0
    ? { name: world.name, aliases: world.aliases }
    : { name: world.name, aliases: world.aliases, situation: situation(world.opener), example: example(world.opener) },
);

export default tech({
  id: 'yama-melee-step-out',
  title: "Step out of reach of Yama's axe",
  goalVersion: 4,
  purpose: 'method',
  topic: 'Melee',
  about: 'Attack Yama in melee each cycle. Step out to avoid his axe and pray against every Magic and Ranged attack.',
  aliases: ['melee range', 'step back in'],
  teaching: {
    opening: "Yama's axe hits through prayer. In melee range, he swings every seven ticks.",
    focus: 'Click Yama to step in. Count his attack as 1. Click out on 6 and click Yama again on 7.',
    ending: 'Yama picks his attack before you see it. Stepping out early made him use Magic or Ranged instead.',
  },
  evidence: [
    'src/npcs/yama/yama.ts',
    'src/npcs/yama/timing.ts',
    'docs/encounters/yama-facts-spec.md#1-shared-sigil-baseline',
    'docs/encounters/yama-facts-spec.md#melee-swings',
    'src/data/playerPresets.ts',
  ],
  situation: situation('range'),
  markers: { places: [INSIDE, OUTSIDE] },
  count: phase3.beatCount(),
  tips: [phase3.tips.melee, phase3.tips.prayers],
  guidance: phase3.guidance(WORLDS.map(() => [...opening.steps, ...loop.steps])),
  comparability: phase3.castOrder(
    WORLDS.map((world) => world.opener),
    { everyBeat: true },
  ),
  sections: [
    {
      id: 'opening',
      name: 'Opening',
      start: phase3.phaseStart(LEAD),
      example: shadowFirst.opening,
      goal: phase3.meleeGoal(phase3.openingTicks),
    },
    {
      id: 'loop',
      name: 'Cycle',
      count: 2,
      endsWhen: phase3.practiceEnds(),
      start: phase3.loopStart(LEAD),
      example: shadowFirst.loop,
      goal: phase3.meleeGoal(phase3.loopTicks),
    },
  ],
  variations,
});
