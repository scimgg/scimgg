import { type Control, controls, type TechControls } from '../../controls';
import type { OffsetInput, TakeInput, Tech, Tile } from '../../model';
import { walkTo } from '../../tech';
import type { OlmWall } from './binding';
import { attacksCheck, castsCheck, LONGRANGE_ON, partAt } from './shadowCycle';

/** The named controls of the 5-tick mage hand's lessons, with every offset counted from the lap's Longrange cast. */

type Edit = (example: readonly OffsetInput[], at: (offset: number) => number) => OffsetInput[];

/** The click on attack style `index` of the Shadow: 0 Accurate, 1 Longrange. */
export const styleTo = (index: number): TakeInput => ({ kind: 'action', action: { type: 'attackStyleChange', index } });
/** The example without the inputs on `offsets`. */
export const without =
  (...offsets: number[]): Edit =>
  (example, at) =>
    example.filter((each) => !offsets.some((offset) => at(offset) === each.beforeOffset));
/** The run on `offset` made to `to` instead. */
export const rerun =
  (offset: number, to: Tile): Edit =>
  (example, at) =>
    example.map((each) => (each.beforeOffset === at(offset) ? { ...each, input: walkTo(to) } : each));
/** The input on `offset` made a tick later. */
export const late =
  (offset: number): Edit =>
  (example, at) =>
    example.map((each) => (each.beforeOffset === at(offset) ? { ...each, beforeOffset: at(offset) + 1 } : each));

type ShadowControl = { readonly name: string } & (
  | { readonly take: Edit; readonly passes: true }
  /** Olm attacks, or uses his claw special, on `attacked`; or the cast due on `missed` never leaves. */
  | { readonly take: Edit; readonly attacked: number }
  | { readonly take: Edit; readonly missed: number }
  | { readonly clickOn: number; readonly click: TakeInput; readonly expect: 'accepted' | RegExp }
);

export function shadowControls(
  lesson: Tech,
  idle: { readonly missed: number },
  list: readonly ShadowControl[],
): TechControls {
  const [{ id: sectionId, example }] = lesson.sections;
  const from = lesson.situation.throughTick + 1 - LONGRANGE_ON;
  const at = (offset: number) => offset - from;
  const wall = lesson.variations![0].setup as OlmWall;
  const misses = (offset: number) =>
    ({ sectionId, evidence: castsCheck(partAt(wall, offset)), kind: 'outcome', tick: LONGRANGE_ON + offset }) as const;
  return controls(lesson, [
    { name: 'idle', take: {}, failsOn: misses(idle.missed) },
    ...list.map((each): Control => {
      const { name } = each;
      if ('click' in each) {
        const expect = each.expect === 'accepted' ? each.expect : { refused: each.expect };
        const guidedAnswer = { sectionId, offset: at(each.clickOn), click: each.click, expect };
        return { name, take: { [sectionId]: example }, guidedAnswer };
      }
      const take = { [sectionId]: each.take(example, at) };
      if ('passes' in each) return { name, take, passes: true };
      if ('missed' in each) return { name, take, failsOn: misses(each.missed) };
      // He sees where the cast before left them: the miss is that cast's part's.
      const evidence = attacksCheck(partAt(wall, each.attacked - 1));
      return { name, take, failsOn: { sectionId, evidence, kind: 'hazard', tick: LONGRANGE_ON + each.attacked } };
    }),
  ]);
}
