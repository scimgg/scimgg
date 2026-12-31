import { type Control, controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, TakeInput } from '../../model';
import { beforeOffset, techVariation, walkTo } from '../../tech';
import { attackPart, HEAD_ATTACK_CHECK } from './binding';
import { standardTile } from './standardTiles';
import turnTiming from './turn-timing.tech';
import { ATTACK_CHECK, HAND_TIMING, TIMING_WORLDS, type TimingWorld, TURN_ON, TURN_TICK } from './turnTiming';

/** Offsets count from the action before the turn: he turns on 4, and a click made on 3 lands on it. */
const isRun = (input: OffsetInput) => input.input.kind === 'walk';
const shifted = (inputs: readonly OffsetInput[], which: (input: OffsetInput) => boolean, by: number) =>
  inputs.map((each) => (which(each) ? { ...each, beforeOffset: each.beforeOffset + by } : each));

/** Two tiles out from the wall, level with the example's tile: out of his sight and in reach on time. */
const beside = ({ wall, hand }: TimingWorld) => {
  const [x, y] = standardTile(wall, HAND_TIMING[hand].tile);
  return walkTo([wall === 'east' ? x - 2 : x + 2, y]);
};
/** One tile short of it, still in his sight. */
const short = ({ wall, hand }: TimingWorld) => {
  const [x, y] = standardTile(wall, HAND_TIMING[hand].tile);
  return walkTo([x, (wall === 'east') === (hand === 'mage') ? y + 1 : y - 1]);
};
/** One tile past the mage's start: he turns, but the staff does not reach in time. */
const past = ({ wall }: TimingWorld) => {
  const [x, y] = standardTile(wall, 'Pinky');
  return walkTo([x, wall === 'east' ? y - 1 : y + 1]);
};
const LONGRANGE: TakeInput = { kind: 'action', action: { type: 'attackStyleChange', index: 1 } };

export default controls(
  turnTiming,
  TIMING_WORLDS.flatMap((world, index): Control[] => {
    const own = exampleTake(techVariation(turnTiming, index)).turn;
    const turnsOn = TURN_TICK[world.hand];
    /** Olm sees the learner as he acts. */
    const seen = { sectionId: 'turn', evidence: HEAD_ATTACK_CHECK, kind: 'hazard', cycle: 1, tick: turnsOn } as const;
    const misses = (evidence: string, tick: number) =>
      ({ sectionId: 'turn', evidence, kind: 'outcome', cycle: 1, tick }) as const;
    const run = own.find(isRun)!;
    const click = own.find((input) => !isRun(input))!;
    const control = (name: string, rest: object): Control =>
      ({ name: `${name}, ${world.name}`, variation: world.name, take: { turn: own }, ...rest }) as unknown as Control;
    const withRun = (input: TakeInput) => own.map((each) => (isRun(each) ? { ...each, input } : each));
    return [
      control('idle', { take: {}, failsOn: seen }),
      control('clicks a tick early', { take: { turn: shifted(own, (each) => !isRun(each), -1) }, failsOn: seen }),
      control('clicks a tick late', {
        take: { turn: shifted(own, (each) => !isRun(each), 1) },
        failsOn: misses(ATTACK_CHECK, turnsOn),
      }),
      control('never clicks', { take: { turn: [run] }, failsOn: misses(ATTACK_CHECK, turnsOn) }),
      control('runs a tick late', { take: { turn: shifted(own, isRun, 1) }, failsOn: seen }),
      control('stops a tile short', { take: { turn: withRun(short(world)) }, failsOn: seen }),
      control('runs beside the marked tile', { take: { turn: withRun(beside(world)) }, passes: true }),
      control('Guided takes a tile beside the marked one', {
        guidedAnswer: { sectionId: 'turn', offset: run.beforeOffset, click: beside(world), expect: 'accepted' },
      }),
      control('Guided refuses a tile short', {
        guidedAnswer: {
          sectionId: 'turn',
          offset: run.beforeOffset,
          click: short(world),
          expect: { refused: /still see you there/ },
        },
      }),
      control('Guided takes the click on 3', {
        guidedAnswer: { sectionId: 'turn', offset: TURN_ON, click: click.input as TakeInput, expect: 'accepted' },
      }),
      control('Guided refuses the other hand', {
        guidedAnswer: {
          sectionId: 'turn',
          offset: TURN_ON,
          click: attackPart(world.hand === 'mage' ? 'melee' : 'mage'),
          expect: { refused: /hand/ },
        },
      }),
      ...(world.hand === 'melee'
        ? // The lap's own swing on 1 is not needed for the turn: a run that leaves it out is as good.
          [control('runs a tick early', { take: { turn: shifted(own, isRun, -1) }, passes: true })]
        : [
            control('runs past the start, too far to cast on time', {
              take: { turn: withRun(past(world)) },
              failsOn: misses(ATTACK_CHECK, turnsOn),
            }),
            control('casts on Longrange', {
              take: { turn: [beforeOffset(1, LONGRANGE), ...own] },
              failsOn: misses(ATTACK_CHECK, turnsOn),
            }),
          ]),
    ];
  }),
);
