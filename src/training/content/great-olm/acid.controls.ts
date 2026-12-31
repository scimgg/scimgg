import { type Control, controls, type ExpectedFailure } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, TakeInput, Tile } from '../../model';
import { beforeOffset, techVariation, walkTo } from '../../tech';
import { ACID_CHECK, SPECIAL_LAP, STEP_BACK, STEP_OUT } from './acid';
import acid from './acid.tech';
import { HEAD_ATTACK_CHECK, type OlmWall } from './binding';
import { ATTACK, CHECKS, LAP, TURN_SPAN, WALL_NAMES, WALLS } from './meleeCycle';
import { specialTile, standardTile } from './standardTiles';

/**
 * Written by the lap's own ticks. It opens on Olm's attack (4): the first swing leaves on 5, the run out lands on 7,
 * the hand is clicked for 8, the second swing leaves on 9, he turns on 12 and the last swing leaves on 13. The hit on
 * 6 and the one on 10 come whatever is done.
 */
const on = (lap: number) => lap - TURN_SPAN.from;
const own = (wall: OlmWall) => exampleTake(techVariation(acid, WALLS.indexOf(wall))).acid;

const without = (inputs: readonly OffsetInput[], ...laps: readonly number[]) =>
  inputs.filter((each) => !laps.map(on).includes(each.beforeOffset));
const moved = (inputs: readonly OffsetInput[], lap: number, by: number) =>
  inputs.map((each) => (each.beforeOffset === on(lap) ? { ...each, beforeOffset: each.beforeOffset + by } : each));
const onto = (inputs: readonly OffsetInput[], lap: number, tile: Tile) =>
  inputs.map((each) => (each.beforeOffset === on(lap) ? { ...each, input: walkTo(tile) } : each));

/** Another tile two ticks out, three tiles off. */
const NEARER: Readonly<Record<OlmWall, Tile>> = { east: [35, 44], west: [30, 44] };
/** One tile out: there in a tick, and then standing still again. */
const BESIDE: Readonly<Record<OlmWall, Tile>> = { east: [36, 41], west: [29, 47] };
/** Straight out from the hand: the way back is the way out. */
const STRAIGHT: Readonly<Record<OlmWall, Tile>> = { east: [33, 41], west: [32, 47] };
/** On the way back from the Step out tile, off the way out. */
const HALFWAY: Readonly<Record<OlmWall, Tile>> = { east: [35, 43], west: [30, 45] };

const misses = (evidence: string, lap: number): ExpectedFailure => ({
  sectionId: 'acid',
  evidence,
  kind: 'outcome',
  cycle: 1,
  tick: SPECIAL_LAP + lap,
});

export default controls(
  acid,
  WALLS.flatMap((wall): Control[] => {
    const example = own(wall);
    const control = (name: string, inputs: readonly OffsetInput[], rest: object): Control =>
      ({
        name: `${name}, ${WALL_NAMES[wall]}`,
        variation: WALL_NAMES[wall],
        take: { acid: inputs },
        ...rest,
      }) as unknown as Control;
    const fails = (name: string, inputs: readonly OffsetInput[], evidence: string, lap: number) =>
      control(name, inputs, { failsOn: misses(evidence, lap) });
    const answer = (name: string, lap: number, click: TakeInput, expect: 'accepted' | { refused: RegExp }) =>
      control(name, example, { guidedAnswer: { sectionId: 'acid', offset: on(lap), click, expect } });
    return [
      fails('idle', [], CHECKS.thumbAttack, LAP.thumbAttack),
      fails('stands still between the swings', without(example, STEP_OUT, STEP_BACK), ACID_CHECK, STEP_OUT + 1),
      fails(
        'runs out before the first swing',
        without(moved(example, STEP_OUT, -1), LAP.thumbAttack),
        CHECKS.thumbAttack,
        5,
      ),
      fails('runs out a tick late', moved(example, STEP_OUT, 1), ACID_CHECK, STEP_OUT + 1),
      fails('steps one tile out and stands there', onto(example, STEP_OUT, BESIDE[wall]), ACID_CHECK, STEP_BACK),
      fails('goes back a tick early', moved(example, STEP_BACK, -1), ACID_CHECK, STEP_BACK),
      fails('goes back the way it came', onto(example, STEP_OUT, STRAIGHT[wall]), ACID_CHECK, STEP_BACK + 1),
      fails('goes back a tick late', moved(example, STEP_BACK, 1), CHECKS.secondThumbAttack, LAP.secondThumbAttack),
      fails('stays out', without(example, STEP_BACK), CHECKS.secondThumbAttack, LAP.secondThumbAttack),
      control('runs to make Olm turn a tick late', moved(example, LAP.toTurn, 1), {
        failsOn: { ...misses(HEAD_ATTACK_CHECK, LAP.turnAttack), kind: 'hazard' },
      }),
      control('steps out to another tile', onto(example, STEP_OUT, NEARER[wall]), { passes: true }),
      control(
        'comes back over the floor, and clicks the hand beside it',
        [
          ...without(example, STEP_BACK),
          beforeOffset(on(STEP_BACK), walkTo(HALFWAY[wall])),
          beforeOffset(on(LAP.secondThumbAttack), ATTACK),
        ],
        { passes: true },
      ),
      answer('Guided takes the Step out tile', STEP_OUT, walkTo(specialTile(wall, 'stepOut')), 'accepted'),
      answer('Guided takes another tile that works', STEP_OUT, walkTo(NEARER[wall]), 'accepted'),
      answer('Guided refuses one tile out', STEP_OUT, walkTo(BESIDE[wall]), { refused: /still be on your own acid/ }),
      answer('Guided refuses straight out', STEP_OUT, walkTo(STRAIGHT[wall]), { refused: /come back over/ }),
      answer('Guided refuses staying at the hand', STEP_OUT, ATTACK, { refused: /still be on your own acid/ }),
      answer('Guided refuses the run past the middle', STEP_OUT, walkTo(standardTile(wall, 'Mage Mid / Turn')), {
        refused: /lose sight/,
      }),
    ];
  }),
);
