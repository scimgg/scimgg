import { type Control, controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, TakeInput } from '../../model';
import { beforeOffset, techVariation, walkTo } from '../../tech';
import { HEAD_ATTACK_CHECK, type OlmWall } from './binding';
import meleeTurn from './melee-turn.tech';
import { ATTACK, CHECKS, WALL_NAMES, WALLS } from './meleeCycle';
import { standardTile } from './standardTiles';

/**
 * The turn opens on Olm's attack at Thumb, tick 23: the attacks at Thumb swing on 24 and 28, the run to
 * Mage Mid / Turn lands on 30, and Olm turns to the middle on 31 as the attack from there walks the player
 * back to Thumb for the swing on 32, the last tick judged. Each control is written for each wall, from that
 * wall's own example.
 */
const at = (offset: number) => 23 + offset;
const own = (wall: OlmWall) => exampleTake(techVariation(meleeTurn, WALLS.indexOf(wall))).turn;
const THUMB_ATTACK = 1;
const SECOND_THUMB_ATTACK = 5;
const RUN_TO_TURN = 6;
const TURN_ATTACK = 8;

/** `inputs` with the input at `offset` replaced by `input`, or dropped for null. */
const changed = (inputs: readonly OffsetInput[], offset: number, input: TakeInput | null) =>
  inputs.flatMap((each) => (each.beforeOffset !== offset ? [each] : input === null ? [] : [{ ...each, input }]));
/** `inputs` with the input at `offset` made `by` ticks later. */
const later = (inputs: readonly OffsetInput[], offset: number, by = 1) =>
  inputs.map((each) => (each.beforeOffset === offset ? { ...each, beforeOffset: offset + by } : each));
/** `inputs` with `extra` added at their offsets. */
const added = (inputs: readonly OffsetInput[], ...extra: OffsetInput[]) =>
  [...inputs, ...extra].sort((a, b) => a.beforeOffset - b.beforeOffset);

const fails = (evidence: string, offset: number) =>
  ({ sectionId: 'turn', evidence, kind: 'outcome', cycle: 1, tick: at(offset) }) as const;
/** Olm sees the learner as he acts on `offset`: a second attack. */
const seen = (offset: number) =>
  ({ sectionId: 'turn', evidence: HEAD_ATTACK_CHECK, kind: 'hazard', cycle: 1, tick: at(offset) }) as const;
/** Past Olm's center row like Mage Mid / Turn, two tiles out from the wall: he turns for it all the same. */
const PAST_MIDDLE: Readonly<Record<OlmWall, readonly [number, number]>> = { east: [35, 45], west: [30, 43] };
/** One control for each wall, its take built from that wall's example. */
function onEachWall(
  name: string,
  take: (wall: OlmWall) => readonly OffsetInput[],
  verdict: { readonly passes: true } | { readonly failsOn: ReturnType<typeof fails> | ReturnType<typeof seen> },
): Control[] {
  return WALLS.map((wall) => ({
    name: `${name}, ${WALL_NAMES[wall]}`,
    variation: WALL_NAMES[wall],
    take: { turn: take(wall) },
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
    take: { turn: own(wall) },
    guidedAnswer: { sectionId: 'turn', offset, click: click(wall), expect },
  }));
}

export default controls(meleeTurn, [
  { name: 'idle', take: {}, failsOn: fails(CHECKS.thumbAttack, THUMB_ATTACK) },
  // Still attacking on Thumb, he sees the player and attacks on 31.
  ...onEachWall('stays on Thumb attacking', (wall) => own(wall).filter((input) => input.beforeOffset <= THUMB_ATTACK), {
    failsOn: seen(TURN_ATTACK),
  }),
  ...onEachWall('runs before the second attack', (wall) => later(own(wall), RUN_TO_TURN, -1), {
    failsOn: fails(CHECKS.secondThumbAttack, SECOND_THUMB_ATTACK),
  }),
  ...onEachWall(
    'stops on Mage Back instead',
    (wall) => changed(own(wall), RUN_TO_TURN, walkTo(standardTile(wall, 'Mage Back'))),
    {
      failsOn: seen(TURN_ATTACK),
    },
  ),
  ...onEachWall('leaves Thumb a tick late', (wall) => later(own(wall), RUN_TO_TURN), {
    failsOn: seen(TURN_ATTACK),
  }),
  // The attack replaces the run: the player walks back to the hand short of the turn tile.
  ...onEachWall('attacks before reaching Mage Mid / Turn', (wall) => later(own(wall), TURN_ATTACK, -1), {
    failsOn: seen(TURN_ATTACK),
  }),
  // Olm turns all the same, but the walk back to Thumb starts a tick late and so does the swing.
  ...onEachWall('attacks from Mage Mid / Turn a tick late', (wall) => later(own(wall), TURN_ATTACK), {
    failsOn: fails(CHECKS.dragAttack, TURN_ATTACK + 1),
  }),
  ...onEachWall(
    'clicks the melee hand again on the way back to Thumb',
    (wall) => added(own(wall), beforeOffset(TURN_ATTACK + 1, ATTACK)),
    { passes: true },
  ),
  ...onEachWall(
    'keeps clicking the melee hand at Thumb',
    (wall) => added(own(wall), ...[2, 3, 4].map((offset) => beforeOffset(offset, ATTACK))),
    { passes: true },
  ),
  ...onEachWall('turns him from another tile', (wall) => changed(own(wall), RUN_TO_TURN, walkTo(PAST_MIDDLE[wall])), {
    passes: true,
  }),
  ...guided('Guided takes another tile past the middle', RUN_TO_TURN, (wall) => walkTo(PAST_MIDDLE[wall]), 'accepted'),
  ...guided('Guided refuses an attack where a run is due', RUN_TO_TURN, () => ATTACK, {
    refused: /still see you there/,
  }),
  ...guided('Guided refuses walking back to the hand', TURN_ATTACK, () => ({ ...ATTACK, ctrl: true }), {
    refused: /With Ctrl held/,
  }),
  ...guided(
    'Guided takes a click on Mage Mid / Turn',
    RUN_TO_TURN,
    (wall) => walkTo(standardTile(wall, 'Mage Mid / Turn')),
    'accepted',
  ),
  ...guided('Guided refuses Mage Back', RUN_TO_TURN, (wall) => walkTo(standardTile(wall, 'Mage Back')), {
    refused: /still see you there/,
  }),
]);
