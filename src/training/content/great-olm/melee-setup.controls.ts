import { type Control, controls, type ExpectedFailure } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, Take, TakeInput } from '../../model';
import { techVariation, walkTo } from '../../tech';
import { CLAW_SPECIAL_CHECK, HEAD_ATTACK_CHECK, type OlmWall } from './binding';
import meleeSetup from './melee-setup.tech';
import { CHECKS, LAP, SETUP, WALL_NAMES, WALLS } from './meleeCycle';
import { standardTile } from './standardTiles';

/**
 * The setup opens as Olm comes to rest facing the melee hand, tick 10 (the played run lands then), and the laps on Olm's special steps,
 * ticks 19 and 35. A take's lap is played in every lap, so a mistake in it is made in the first. Each
 * control is written for each wall, from that wall's own example. What practice does after a missed lap,
 * and with the lap the melee hand dies in, is proved in `__tests__/meleeCycle.test.ts`.
 */
const setupAt = (offset: number) => 10 + offset;
const lapAt = (offset: number) => 19 + offset;
const own = (wall: OlmWall) => exampleTake(techVariation(meleeSetup, WALLS.indexOf(wall)));

const changed = (inputs: readonly OffsetInput[], offset: number, input: TakeInput | null) =>
  inputs.flatMap((each) => (each.beforeOffset !== offset ? [each] : input === null ? [] : [{ ...each, input }]));
const later = (inputs: readonly OffsetInput[], offset: number, by = 1) =>
  inputs.map((each) => (each.beforeOffset === offset ? { ...each, beforeOffset: offset + by } : each));

const inSetup = (evidence: string, offset: number) =>
  ({ sectionId: 'setup', evidence, kind: 'outcome', cycle: 1, tick: setupAt(offset) }) as const;
/** Olm sees the learner as he acts: his claw special in the setup, a second attack in the lap. */
const seenInSetup = {
  sectionId: 'setup',
  evidence: CLAW_SPECIAL_CHECK,
  kind: 'hazard',
  cycle: 1,
  tick: setupAt(SETUP.firstLap),
} as const;
const seenInLap = {
  sectionId: 'cycle',
  evidence: HEAD_ATTACK_CHECK,
  kind: 'hazard',
  cycle: 1,
  tick: lapAt(LAP.turnAttack),
} as const;
/** Level with Pinky, two tiles out: out of his sight, and a step from the hand. */
const LEVEL_WITH_START: Readonly<Record<OlmWall, readonly [number, number]>> = { east: [35, 38], west: [30, 50] };

function onEachWall(
  name: string,
  take: (wall: OlmWall) => Take,
  verdict: { readonly passes: true } | { readonly failsOn: ExpectedFailure },
): Control[] {
  return WALLS.map((wall) => ({
    name: `${name}, ${WALL_NAMES[wall]}`,
    variation: WALL_NAMES[wall],
    take: take(wall),
    ...verdict,
  }));
}

export default controls(meleeSetup, [
  // Olm turns to the middle all the same (the player is out of his sight), but nothing walks them to Thumb.
  { name: 'idle', take: {}, failsOn: inSetup(CHECKS.dragAttack, SETUP.dragAttack) },
  ...onEachWall(
    'runs to Pinky before the second attack',
    (wall) => ({ ...own(wall), setup: later(own(wall).setup, SETUP.toPinky, -2) }),
    { failsOn: inSetup(CHECKS.setupAttack, SETUP.secondThumbAttack) },
  ),
  ...onEachWall(
    'runs to Pinky a tick late in the setup',
    (wall) => ({ ...own(wall), setup: later(own(wall).setup, SETUP.toPinky) }),
    { failsOn: seenInSetup },
  ),
  ...onEachWall(
    'stops on Mage Back instead in every lap',
    (wall) => ({ ...own(wall), cycle: changed(own(wall).cycle, LAP.toTurn, walkTo(standardTile(wall, 'Mage Back'))) }),
    { failsOn: seenInLap },
  ),
  ...onEachWall(
    'runs back to another tile in the setup and in every lap',
    (wall) => ({
      setup: changed(own(wall).setup, SETUP.toPinky, walkTo(LEVEL_WITH_START[wall])),
      cycle: changed(own(wall).cycle, LAP.toPinky, walkTo(LEVEL_WITH_START[wall])),
    }),
    { passes: true },
  ),
  ...onEachWall(
    'clicks the melee hand early on Thumb in every lap',
    (wall) => ({ ...own(wall), cycle: later(own(wall).cycle, LAP.thumbAttack, -1) }),
    { passes: true },
  ),
  ...WALLS.map(
    (wall): Control => ({
      name: `Guided takes a click on Pinky in the setup, ${WALL_NAMES[wall]}`,
      variation: WALL_NAMES[wall],
      take: own(wall),
      guidedAnswer: {
        sectionId: 'setup',
        offset: SETUP.toPinky,
        click: walkTo(standardTile(wall, 'Pinky')),
        expect: 'accepted',
      },
    }),
  ),
]);
