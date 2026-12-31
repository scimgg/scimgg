import { TECHS } from '../../../catalog';
import type { Tech } from '../../../model';
import { variationsOf } from '../../../tech';
import type { OlmWall } from '../binding';
import { LONGRANGE_ON, type ShadowSpan } from '../shadowCycle';

/** Every 5-tick mage hand lesson, as the one world it has, each wall's two steps, then the separate practice for its lap. */
export const SHADOW_LESSONS: readonly Tech[] = [
  'west-start',
  'west-lap',
  'west-pull',
  'west-three-one',
  'east-start',
  'east-lap',
  'east-one',
].map((name) => variationsOf(TECHS.find((lesson) => lesson.id === `olm-shadow-${name}`)!)[0]);

/** The part of its wall's lap a lesson plays, read off its fight and its window. */
export function spanOf(world: Tech): ShadowSpan {
  const from = world.situation.throughTick + 1 - LONGRANGE_ON;
  return { wall: world.setup as OlmWall, from, until: from + world.sections[0].goal.within };
}
