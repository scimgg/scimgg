import { type Control, controls, type ExpectedFailure } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, TakeInput } from '../../model';
import { techVariation, walkTo } from '../../tech';
import { CLAW_SPECIAL_CHECK, type OlmWall } from './binding';
import meleeSpecial from './melee-special.tech';
import { ATTACK, CHECKS, WALL_NAMES, WALLS } from './meleeCycle';
import { standardTile } from './standardTiles';

/**
 * It opens on the swing on the way back from the turn, tick 32: the run back lands on Pinky on 34, Olm's
 * special step turns him toward the melee hand on 35, the attack from Pinky swings on 36, the run lands on
 * Thumb on 38, Olm attacks on 39, and the attack there swings on 40, the last tick judged. Each control is
 * written for each wall, from that wall's own example.
 */
const at = (offset: number) => 32 + offset;
const own = (wall: OlmWall) => exampleTake(techVariation(meleeSpecial, WALLS.indexOf(wall))).special;
const RUN_TO_START = 1;
const SPECIAL_STEP = 3;
const START_ATTACK = 4;
const RUN_TO_THUMB = 5;
const THUMB_ATTACK = 8;

/** `inputs` with the input at `offset` replaced by `input`, or dropped for null. */
const changed = (inputs: readonly OffsetInput[], offset: number, input: TakeInput | null) =>
  inputs.flatMap((each) => (each.beforeOffset !== offset ? [each] : input === null ? [] : [{ ...each, input }]));
/** `inputs` with the input at `offset` made `by` ticks later. */
const later = (inputs: readonly OffsetInput[], offset: number, by = 1) =>
  inputs.map((each) => (each.beforeOffset === offset ? { ...each, beforeOffset: offset + by } : each));

const fails = (evidence: string, offset: number) =>
  ({ sectionId: 'special', evidence, kind: 'outcome', cycle: 1, tick: at(offset) }) as const;
/** Olm sees the learner on his special step, and uses it. */
const special = {
  sectionId: 'special',
  evidence: CLAW_SPECIAL_CHECK,
  kind: 'hazard',
  cycle: 1,
  tick: at(SPECIAL_STEP),
} as const;

/** Level with Pinky, two tiles out: out of his sight, and a step from the hand. */
const LEVEL_WITH_START: Readonly<Record<OlmWall, readonly [number, number]>> = { east: [35, 38], west: [30, 50] };
/** Out of his sight too, but too far out to swing on time. */
const TOO_FAR_OUT: Readonly<Record<OlmWall, readonly [number, number]>> = { east: [33, 38], west: [32, 50] };
/** Out from the wall, a step from the hand's middle end. */
const BY_THE_HAND: Readonly<Record<OlmWall, readonly [number, number]>> = { east: [35, 42], west: [30, 46] };

/** One control for each wall, its take built from that wall's example. */
function onEachWall(
  name: string,
  take: (wall: OlmWall) => readonly OffsetInput[],
  verdict: { readonly passes: true } | { readonly failsOn: ExpectedFailure },
): Control[] {
  return WALLS.map((wall) => ({
    name: `${name}, ${WALL_NAMES[wall]}`,
    variation: WALL_NAMES[wall],
    take: { special: take(wall) },
    ...verdict,
  }));
}

function guided(
  name: string,
  offset: number,
  click: (wall: OlmWall) => TakeInput,
  expect: 'accepted' | { readonly refused: string | RegExp },
): Control[] {
  return WALLS.map((wall) => ({
    name: `${name}, ${WALL_NAMES[wall]}`,
    variation: WALL_NAMES[wall],
    take: { special: own(wall) },
    guidedAnswer: { sectionId: 'special', offset, click: click(wall), expect },
  }));
}

export default controls(meleeSpecial, [
  // Left attacking at Thumb, in his sight as he comes to his special step.
  { name: 'idle', take: {}, failsOn: special },
  ...onEachWall('runs to Pinky a tick late', (wall) => later(own(wall), RUN_TO_START), { failsOn: special }),
  ...onEachWall('stops on Thumb', (wall) => changed(own(wall), RUN_TO_START, walkTo(standardTile(wall, 'Thumb'))), {
    failsOn: special,
  }),
  // Olm turns as he should: only the swing is late.
  ...onEachWall(
    'runs back too far out to swing on time',
    (wall) => changed(own(wall), RUN_TO_START, walkTo(TOO_FAR_OUT[wall])),
    { failsOn: fails(CHECKS.swingAsHeTurnsBack, START_ATTACK) },
  ),
  ...onEachWall('does not attack from Pinky', (wall) => changed(own(wall), START_ATTACK, null), {
    failsOn: fails(CHECKS.swingAsHeTurnsBack, START_ATTACK),
  }),
  // Olm still sees them on the way and attacks, but they are out of reach for the swing.
  ...onEachWall(
    'runs past the hand before he attacks',
    (wall) => changed(own(wall), RUN_TO_THUMB, walkTo(standardTile(wall, 'Mage Mid / Turn'))),
    { failsOn: fails(CHECKS.atHand, THUMB_ATTACK) },
  ),
  ...onEachWall('does not attack at Thumb', (wall) => changed(own(wall), THUMB_ATTACK, null), {
    failsOn: fails(CHECKS.thumbAttack, THUMB_ATTACK),
  }),
  // The lance swings on by itself from the start: every swing lands, but the next turn is out of reach.
  ...onEachWall('stays at the start', (wall) => changed(own(wall), RUN_TO_THUMB, null), {
    failsOn: fails(CHECKS.inPlace, THUMB_ATTACK),
  }),
  // On Pinky before Olm turns: he still turns, and the lance swings when it is ready.
  ...onEachWall('attacks from Pinky a tick early', (wall) => later(own(wall), START_ATTACK, -1), { passes: true }),
  // Clicked as the run lands, the lance swings when it is ready, after Olm's attack.
  ...onEachWall('clicks the melee hand early on Thumb', (wall) => later(own(wall), THUMB_ATTACK, -1), {
    passes: true,
  }),
  ...onEachWall(
    'plays it from other tiles',
    (wall) =>
      changed(
        changed(own(wall), RUN_TO_START, walkTo(LEVEL_WITH_START[wall])),
        RUN_TO_THUMB,
        walkTo(BY_THE_HAND[wall]),
      ),
    { passes: true },
  ),
  ...guided('Guided takes a click on Pinky', RUN_TO_START, (wall) => walkTo(standardTile(wall, 'Pinky')), 'accepted'),
  ...guided(
    'Guided takes a tile too far out to swing on time',
    RUN_TO_START,
    (wall) => walkTo(TOO_FAR_OUT[wall]),
    'accepted',
  ),
  ...guided('Guided refuses Thumb for Pinky', RUN_TO_START, (wall) => walkTo(standardTile(wall, 'Thumb')), {
    refused: /still see you there/,
  }),
  ...guided(
    'Guided takes the swing from the start clicked with Ctrl held',
    START_ATTACK,
    () => ({ ...ATTACK, ctrl: true }),
    'accepted',
  ),
  ...guided('Guided takes another tile by the hand', RUN_TO_THUMB, (wall) => walkTo(BY_THE_HAND[wall]), 'accepted'),
  ...guided(
    'Guided refuses a run too far from the hand to swing',
    RUN_TO_THUMB,
    (wall) => walkTo(standardTile(wall, 'Mage Mid / Turn')),
    { refused: /too far from the melee hand/ },
  ),
]);
