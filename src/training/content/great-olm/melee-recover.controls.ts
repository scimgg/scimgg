import { type Control, controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, TakeInput } from '../../model';
import { beforeOffset, techVariation, walkTo } from '../../tech';
import type { OlmWall } from './binding';
import meleeRecover from './melee-recover.tech';
import { BACK_CHECKS, BACK_WITHIN, BACK_WORLDS, type BackCase, opensOn } from './meleeBack';
import { ATTACK } from './meleeCycle';
import { specialTile, standardTile } from './standardTiles';

/**
 * Offsets count from Olm's first attack at the hand, the learner's first tick. He acts every four ticks from there:
 * hit twice, his special step is on 8, 24 and 40; with his claw special, on 4, 20 and 36.
 */
const CLICKS = {
  hand: () => ATTACK,
  start: (wall: OlmWall) => walkTo(standardTile(wall, 'Pinky')),
  swing: (wall: OlmWall) => walkTo(standardTile(wall, 'Thumb')),
  turn: (wall: OlmWall) => walkTo(standardTile(wall, 'Mage Mid / Turn')),
  off: (wall: OlmWall) => walkTo(specialTile(wall, 'stepOff')),
} as const;
type Click = readonly [offset: number, click: keyof typeof CLICKS];

/** From a turn of his toward the start on `from`: the swing there, the run in, and the first swing at the hand. */
const lapFrom = (from: number): Click[] => [
  [from + 1, 'hand'],
  [from + 2, 'swing'],
  [from + 5, 'hand'],
];
/** Past the middle after the swing of `after`, the hand clicked as he acts, and back to the start. */
const turnAfter = (after: number): Click[] => [
  [after + 1, 'turn'],
  [after + 3, 'hand'],
  [after + 5, 'start'],
];

interface Take {
  readonly name: string;
  readonly clicks: readonly Click[];
  readonly misses?: string;
}
const TAKES: Readonly<Record<BackCase, readonly Take[]>> = {
  twice: [
    {
      name: 'goes on with full cycles',
      clicks: [
        [1, 'hand'],
        ...turnAfter(5),
        ...lapFrom(12),
        ...turnAfter(21),
        ...lapFrom(28),
        ...turnAfter(37),
        ...lapFrom(44),
      ],
      misses: BACK_CHECKS.back,
    },
    {
      name: 'plays the short lap a second time, already back in step',
      clicks: [
        [1, 'hand'],
        ...turnAfter(5),
        ...lapFrom(12),
        ...turnAfter(17),
        ...lapFrom(24),
        ...turnAfter(29),
        ...lapFrom(36),
        ...turnAfter(45),
      ],
      misses: BACK_CHECKS.lap,
    },
    {
      name: 'leaves the hand a tick late after the one swing',
      clicks: [[1, 'hand'], ...turnAfter(5), ...lapFrom(12), ...turnAfter(18), ...lapFrom(25)],
      misses: BACK_CHECKS.back,
    },
    {
      name: 'reads it a lap late',
      clicks: [
        [1, 'hand'],
        ...turnAfter(5),
        ...lapFrom(12),
        ...turnAfter(21),
        ...lapFrom(28),
        ...turnAfter(33),
        ...lapFrom(40),
      ],
    },
    {
      name: 'stays at the hand until he rests',
      clicks: [[1, 'hand'], [10, 'off'], [13, 'hand'], ...turnAfter(17), ...lapFrom(24)],
    },
    {
      name: 'goes back to the start for his claw special',
      clicks: [[1, 'hand'], [6, 'start'], [9, 'swing'], [13, 'hand'], ...turnAfter(17), ...lapFrom(24)],
    },
    {
      name: 'stays at the hand for one lap in place of the run back',
      clicks: [[1, 'hand'], [6, 'turn'], [8, 'hand'], ...turnAfter(17), ...lapFrom(24)],
    },
  ],
  special: [
    {
      name: 'goes on with full cycles',
      clicks: [[1, 'hand'], ...turnAfter(5), ...lapFrom(12), ...turnAfter(21), ...lapFrom(28), ...turnAfter(37)],
      misses: BACK_CHECKS.back,
    },
    {
      name: 'plays one short lap, and full ones after it',
      clicks: [[1, 'hand'], ...turnAfter(5), ...lapFrom(12), ...turnAfter(17), ...lapFrom(24), ...turnAfter(33)],
      misses: BACK_CHECKS.back,
    },
    {
      name: 'stays on the crystals',
      clicks: [[1, 'hand']],
      misses: BACK_CHECKS.back,
    },
    {
      name: 'plays two short laps',
      clicks: [
        [1, 'hand'],
        ...turnAfter(5),
        ...lapFrom(12),
        ...turnAfter(17),
        ...lapFrom(24),
        ...turnAfter(29),
        ...lapFrom(36),
      ],
    },
    {
      name: 'steps off by way of the start',
      clicks: [[1, 'hand'], [6, 'start'], [9, 'hand'], [10, 'swing'], [13, 'hand'], ...turnAfter(13), ...lapFrom(20)],
    },
    {
      name: 'goes back to the start for his next claw special',
      clicks: [[1, 'hand'], [6, 'start'], [21, 'swing'], [25, 'hand'], ...turnAfter(29), ...lapFrom(36)],
    },
    {
      name: 'steps off a tick late',
      clicks: [[1, 'hand'], [7, 'off'], [9, 'hand'], ...turnAfter(13), ...lapFrom(20)],
    },
  ],
};

export default controls(
  meleeRecover,
  BACK_WORLDS.flatMap(({ name: world, wall, case: each }, index): Control[] => {
    const own = exampleTake(techVariation(meleeRecover, index)).back;
    const misses = (evidence: string) =>
      ({ sectionId: 'back', evidence, kind: 'outcome', cycle: 1, tick: opensOn(each) + BACK_WITHIN }) as const;
    const control = (name: string, inputs: readonly OffsetInput[], rest: object): Control =>
      ({ name: `${name}, ${world}`, variation: world, take: { back: inputs }, ...rest }) as unknown as Control;
    const answer = (name: string, offset: number, click: TakeInput, expect: 'accepted' | { refused: RegExp }) =>
      control(name, own, { guidedAnswer: { sectionId: 'back', offset, click, expect } });
    const click = (what: keyof typeof CLICKS) => CLICKS[what](wall);
    return [
      control('idle', [], { failsOn: misses(BACK_CHECKS.back) }),
      ...TAKES[each].map(({ name, clicks, misses: missed }) =>
        control(
          name,
          clicks.map(([offset, what]) => beforeOffset(offset, click(what))),
          missed === undefined ? { passes: true } : { failsOn: misses(missed) },
        ),
      ),
      ...(each === 'twice'
        ? [
            answer('Guided takes the run past the middle after one swing', 18, click('turn'), 'accepted'),
            answer('Guided refuses staying for the second swing', 18, ATTACK, { refused: /still see you/ }),
          ]
        : [
            answer('Guided takes the Step off tile', 6, click('off'), 'accepted'),
            answer('Guided refuses staying on the crystals', 6, ATTACK, { refused: /crystals/ }),
            answer('Guided refuses the run past the middle', 6, click('turn'), { refused: /can't see you/ }),
          ]),
    ];
  }),
);
