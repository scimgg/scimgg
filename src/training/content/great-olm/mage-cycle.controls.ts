import { type Control, controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput } from '../../model';
import { variationName, variationsOf, walkTo } from '../../tech';
import { HEAD_ATTACK_CHECK, type OlmWall } from './binding';
import mageCycle from './mage-cycle.tech';
import { CASTS, CLAWS_RISE_ON, replaced, retimed } from './mageCycle';
import { standardTile } from './standardTiles';

/**
 * The mage hand rises on tick 7. Casts land on 8, 12, 16 and 20; Mage Mid / Turn is due by 11, the way back
 * past the middle by 15 and Pinky by 19.
 */
const at = (offset: number) => CLAWS_RISE_ON + offset;
const fails = (evidence: string, offset: number) =>
  ({ sectionId: 'cycle', evidence, kind: 'outcome', tick: at(offset) }) as const;

/** Olm sees the learner as he acts on `offset`. */
const seen = (offset: number) =>
  ({ sectionId: 'cycle', evidence: HEAD_ATTACK_CHECK, kind: 'hazard', tick: at(offset) }) as const;

/** One tile short of Pinky, toward the room: inside Olm's sight when he faces the middle. */
const SHORT_OF_PINKY: Readonly<Record<OlmWall, readonly [number, number]>> = { east: [37, 39], west: [28, 49] };

/** One tile past Pinky, out of Olm's sight and out of the staff's reach. */
const PAST_START: Readonly<Record<OlmWall, readonly [number, number]>> = { east: [37, 37], west: [28, 51] };
/** Between the center row and Pinky, away from the wall. */
const ELSEWHERE: Readonly<Record<OlmWall, readonly [number, number]>> = { east: [35, 41], west: [30, 47] };

/** Each control written for one wall's world, since every run clicks that wall's tiles. */
function onEachWall(make: (wall: OlmWall, own: readonly OffsetInput[]) => Control[]): Control[] {
  return variationsOf(mageCycle).flatMap((world, index): Control[] => {
    const wall: OlmWall = index === 0 ? 'east' : 'west';
    const name = variationName(world)!;
    return make(wall, exampleTake(world).cycle).map((control) => ({
      ...control,
      name: `${control.name}, ${wall}`,
      variation: name,
    }));
  });
}

/** `own` with the run after the second cast stopped on the tile pack's third cast tile. */
const fromMageBack = (wall: OlmWall, own: readonly OffsetInput[]) =>
  replaced(own, 6, 'move', walkTo(standardTile(wall, 'Mage Back')));
const dropCasts = (inputs: readonly OffsetInput[]) => inputs.filter((input) => input.input.kind === 'walk');

export default controls(mageCycle, [
  { name: 'idle', take: {}, failsOn: fails(CASTS.first, 1) },
  ...onEachWall((wall, own) => [
    {
      name: 'runs the route without casting',
      take: { cycle: dropCasts(own) },
      failsOn: fails(CASTS.first, 1),
    },
    {
      name: 'leaves for Mage Mid / Turn a tick late',
      take: { cycle: retimed(own, 2, 'move') },
      failsOn: seen(5),
    },
    {
      name: 'skips the third cast',
      take: { cycle: replaced(own, 9, 'cast', null) },
      failsOn: fails(CASTS.third, 9),
    },
    {
      // One tick's run away: a tick or two late still gets there before he acts.
      name: 'leaves for Pinky two ticks late',
      take: { cycle: retimed(own, 10, 'move', 2) },
      passes: true,
    },
    {
      name: 'never leaves for Pinky',
      take: { cycle: replaced(own, 10, 'move', null) },
      failsOn: seen(13),
    },
    {
      // The tiles' own third cast, from the first tile out of his sight: the last run is then due at once.
      name: 'makes the third cast from Mage Back',
      take: { cycle: fromMageBack(wall, own) },
      passes: true,
    },
    {
      name: 'makes the third cast from Mage Back and leaves for Pinky a tick late',
      take: { cycle: retimed(fromMageBack(wall, own), 10, 'move') },
      failsOn: seen(13),
    },
    {
      // The cast drags them back into reach, as the first one does.
      name: 'runs all the way to the start and casts from there',
      take: { cycle: replaced(own, 6, 'move', walkTo(standardTile(wall, 'Pinky'))) },
      passes: true,
    },
    {
      name: 'stops one tile short of Pinky',
      take: { cycle: replaced(own, 10, 'move', walkTo(SHORT_OF_PINKY[wall])) },
      failsOn: seen(13),
    },
    {
      // The first tick of the run is already out of his sight.
      name: 'runs back a tick later',
      take: { cycle: retimed(own, 6, 'move') },
      passes: true,
    },
    {
      name: 'Guided takes Pinky',
      take: { cycle: own },
      guidedAnswer: { sectionId: 'cycle', offset: 10, click: walkTo(standardTile(wall, 'Pinky')), expect: 'accepted' },
    },
    {
      name: 'Guided refuses the tile short of Pinky',
      take: { cycle: own },
      guidedAnswer: {
        sectionId: 'cycle',
        offset: 10,
        click: walkTo(SHORT_OF_PINKY[wall]),
        expect: { refused: /still see you there/ },
      },
    },
    {
      // Three rows back past the center and two tiles out: he turns to the middle all the same.
      name: 'makes the third cast from another tile',
      take: { cycle: replaced(own, 6, 'move', walkTo(ELSEWHERE[wall])) },
      passes: true,
    },
    {
      // Olm turns as he should: only the cast is late.
      name: 'runs back past the start, too far to cast on time',
      take: { cycle: replaced(own, 10, 'move', walkTo(PAST_START[wall])) },
      failsOn: fails(CASTS.nextFirst, 13),
    },
    {
      name: 'Guided takes a tile past the start, too far to cast on time',
      take: { cycle: own },
      guidedAnswer: { sectionId: 'cycle', offset: 10, click: walkTo(PAST_START[wall]), expect: 'accepted' },
    },
    ...[
      { what: 'another tile', to: ELSEWHERE[wall] },
      { what: 'Mage Back', to: standardTile(wall, 'Mage Back') },
      { what: 'the start', to: standardTile(wall, 'Pinky') },
    ].map(
      ({ what, to }): Control => ({
        name: `Guided takes ${what} for the third cast`,
        take: { cycle: own },
        guidedAnswer: { sectionId: 'cycle', offset: 6, click: walkTo(to), expect: 'accepted' },
      }),
    ),
  ]),
]);
