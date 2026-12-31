import { type Control, controls, type ExpectedFailure } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, TakeInput } from '../../model';
import { beforeOffset, techVariation, walkTo } from '../../tech';
import { CLAW_SPECIAL_CHECK, HEAD_ATTACK_CHECK, type OlmWall } from './binding';
import meleeCycle from './melee-cycle.tech';
import { ATTACK, CHECKS, LAP, WALL_NAMES, WALLS } from './meleeCycle';
import { standardTile } from './standardTiles';

/**
 * The lap opens on Olm's special step, tick 19, with the learner on Pinky: the route's beats are `LAP`'s
 * offsets from there. Each control is written for each wall, from that wall's own example.
 */
const at = (offset: number) => 19 + offset;
const own = (wall: OlmWall) => exampleTake(techVariation(meleeCycle, WALLS.indexOf(wall))).cycle;
const isAttack = (input: OffsetInput) => input.input.kind === 'action';

const changed = (inputs: readonly OffsetInput[], offset: number, input: TakeInput | null) =>
  inputs.flatMap((each) => (each.beforeOffset !== offset ? [each] : input === null ? [] : [{ ...each, input }]));
const later = (inputs: readonly OffsetInput[], offset: number, by = 1) =>
  inputs.map((each) => (each.beforeOffset === offset ? { ...each, beforeOffset: offset + by } : each));
const added = (inputs: readonly OffsetInput[], ...extra: OffsetInput[]) =>
  [...inputs, ...extra].sort((a, b) => a.beforeOffset - b.beforeOffset);

const fails = (evidence: string, offset: number) =>
  ({ sectionId: 'cycle', evidence, kind: 'outcome', cycle: 1, tick: at(offset) }) as const;
/** Olm sees the learner as he acts on `offset`: a second attack. */
const seen = (offset: number) =>
  ({ sectionId: 'cycle', evidence: HEAD_ATTACK_CHECK, kind: 'hazard', cycle: 1, tick: at(offset) }) as const;
/** On his special step he uses it, too. */
const special = {
  sectionId: 'cycle',
  evidence: CLAW_SPECIAL_CHECK,
  kind: 'hazard',
  cycle: 1,
  tick: at(LAP.nextLap),
} as const;
/** Out from the wall, a step from the hand's middle end. */
const BY_THE_HAND: Readonly<Record<OlmWall, readonly [number, number]>> = { east: [35, 42], west: [30, 46] };
/** Past Olm's center row like Mage Mid / Turn, two tiles out from the wall: he turns for it all the same. */
const PAST_MIDDLE: Readonly<Record<OlmWall, readonly [number, number]>> = { east: [35, 45], west: [30, 43] };

function onEachWall(
  name: string,
  take: (wall: OlmWall) => readonly OffsetInput[],
  verdict: { readonly passes: true } | { readonly failsOn: ExpectedFailure },
): Control[] {
  return WALLS.map((wall) => ({
    name: `${name}, ${WALL_NAMES[wall]}`,
    variation: WALL_NAMES[wall],
    take: { cycle: take(wall) },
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
    take: { cycle: own(wall) },
    guidedAnswer: { sectionId: 'cycle', offset, click: click(wall), expect },
  }));
}

export default controls(meleeCycle, [
  { name: 'idle', take: {}, failsOn: fails(CHECKS.pinkyAttack, LAP.pinkyAttack) },
  // Every run on time, so Olm turns as he should, but not one attack.
  ...onEachWall('runs the route without attacking', (wall) => own(wall).filter((input) => !isAttack(input)), {
    failsOn: fails(CHECKS.pinkyAttack, LAP.pinkyAttack),
  }),
  // The attack replaces the run on the way: both swings land from there, but the next run starts too far back.
  ...onEachWall('attacks before reaching Thumb', (wall) => later(own(wall), LAP.thumbAttack, -2), {
    failsOn: fails(CHECKS.inPlace, LAP.secondThumbAttack),
  }),
  ...onEachWall('does not attack at Thumb', (wall) => changed(own(wall), LAP.thumbAttack, null), {
    failsOn: fails(CHECKS.thumbAttack, LAP.thumbAttack),
  }),
  ...onEachWall('leaves Thumb before the second attack', (wall) => later(own(wall), LAP.toTurn, -1), {
    failsOn: fails(CHECKS.secondThumbAttack, LAP.secondThumbAttack),
  }),
  ...onEachWall('leaves Thumb a tick late', (wall) => later(own(wall), LAP.toTurn), {
    failsOn: seen(LAP.turnAttack),
  }),
  ...onEachWall(
    'stops on Mage Back instead',
    (wall) => changed(own(wall), LAP.toTurn, walkTo(standardTile(wall, 'Mage Back'))),
    { failsOn: seen(LAP.turnAttack) },
  ),
  ...onEachWall('runs to Pinky a tick late', (wall) => later(own(wall), LAP.toPinky), {
    failsOn: special,
  }),
  // Clicked as the run lands on Thumb, the lance swings when it is ready, after Olm's attack.
  ...onEachWall('clicks the melee hand early on Thumb', (wall) => later(own(wall), LAP.thumbAttack, -1), {
    passes: true,
  }),
  ...onEachWall(
    'keeps clicking the melee hand at Thumb',
    (wall) => added(own(wall), ...[6, 7, 8].map((offset) => beforeOffset(offset, ATTACK))),
    { passes: true },
  ),
  // The lance goes on swinging by itself from the start: only the run after it cannot be made.
  ...onEachWall('stays at the start for both swings', (wall) => changed(own(wall), LAP.toThumb, null), {
    failsOn: fails(CHECKS.inPlace, LAP.secondThumbAttack),
  }),
  ...onEachWall('runs past the hand before he attacks', (wall) => later(own(wall), LAP.toTurn, -8), {
    failsOn: fails(CHECKS.atHand, LAP.thumbAttack),
  }),
  ...onEachWall(
    'plays the lap from other tiles',
    (wall) =>
      changed(changed(own(wall), LAP.toThumb, walkTo(BY_THE_HAND[wall])), LAP.toTurn, walkTo(PAST_MIDDLE[wall])),
    { passes: true },
  ),
  ...guided('Guided takes another tile by the hand', LAP.toThumb, (wall) => walkTo(BY_THE_HAND[wall]), 'accepted'),
  ...guided('Guided takes staying at the hand to swing', LAP.toThumb, () => ATTACK, 'accepted'),
  ...guided('Guided refuses a run too far from the hand to swing', LAP.toThumb, (wall) => walkTo(PAST_MIDDLE[wall]), {
    refused: /too far from the melee hand/,
  }),
  ...guided('Guided takes a click on Thumb', LAP.toThumb, (wall) => walkTo(standardTile(wall, 'Thumb')), 'accepted'),
  ...guided(
    'Guided takes a click on Mage Mid / Turn',
    LAP.toTurn,
    (wall) => walkTo(standardTile(wall, 'Mage Mid / Turn')),
    'accepted',
  ),
  ...guided('Guided refuses Mage Back', LAP.toTurn, (wall) => walkTo(standardTile(wall, 'Mage Back')), {
    refused: /still see you there/,
  }),
  ...guided('Guided takes a click on Pinky', LAP.toPinky, (wall) => walkTo(standardTile(wall, 'Pinky')), 'accepted'),
]);
