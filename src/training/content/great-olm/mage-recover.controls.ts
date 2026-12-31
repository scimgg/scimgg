import { type Control, controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, TakeInput, Tile } from '../../model';
import { beforeOffset, techVariation, walkTo } from '../../tech';
import { attackPart, OLM_ACTS_EVERY, type OlmWall } from './binding';
import mageRecover from './mage-recover.tech';
import { FIRST_CAST_ON, RECOVER_CHECKS, RECOVER_WITHIN, TAKEOVER_ON } from './mageRecover';
import { type StandardLabel, standardTile } from './standardTiles';

/** Offsets count from the learner's first tick, a 2 of Olm's count: he acts on the second and every fourth after it. */
const HIT = attackPart('mage');
/** Out from the start along its own row, and past the middle across the room from it. */
const BESIDE: Readonly<Record<OlmWall, Tile>> = { east: [34, 38], west: [31, 50] };
/** Beside the Second cast tile. */
const BY_SECOND: Readonly<Record<OlmWall, Tile>> = { east: [36, 45], west: [29, 43] };

export default controls(
  mageRecover,
  (['east', 'west'] as const).flatMap((wall, index): Control[] => {
    const world = mageRecover.variations![index].name;
    const own = exampleTake(techVariation(mageRecover, index)).back;
    const onto = (tile: StandardLabel) => walkTo(standardTile(wall, tile));
    const later = (by: number, inputs: readonly OffsetInput[] = own) =>
      inputs.map((input) => ({ ...input, beforeOffset: input.beforeOffset + by }));
    const misses = (evidence: string) =>
      ({
        sectionId: 'back',
        evidence,
        kind: 'outcome',
        cycle: 1,
        tick: TAKEOVER_ON + RECOVER_WITHIN,
      }) as const;
    const control = (name: string, rest: object): Control =>
      ({ name: `${name}, ${world}`, variation: world, take: { back: own }, ...rest }) as unknown as Control;
    const answer = (name: string, offset: number, click: TakeInput, expect: 'accepted' | { refused: RegExp }) =>
      control(name, { guidedAnswer: { sectionId: 'back', offset, click, expect } });
    const run = FIRST_CAST_ON + 1;
    return [
      control('idle', { take: {}, failsOn: misses(RECOVER_CHECKS.first) }),
      control('clicks a tick early and goes on from there', {
        take: { back: later(-1) },
        failsOn: misses(RECOVER_CHECKS.first),
      }),
      control('clicks a tick late and goes on from there', {
        take: { back: later(1) },
        failsOn: misses(RECOVER_CHECKS.first),
      }),
      control('casts on time and never leaves', {
        take: { back: own.slice(0, 1) },
        failsOn: misses(RECOVER_CHECKS.lap),
      }),
      control('lets a count go by and clicks on the next', { take: { back: later(OLM_ACTS_EVERY) }, passes: true }),
      control('clicks early, then goes back to the start and counts again', {
        take: { back: [beforeOffset(1, HIT), beforeOffset(3, onto('Pinky')), ...later(2 * OLM_ACTS_EVERY)] },
        passes: true,
        reminds: ['cast off the count'],
      }),
      control('counts beside the start instead', {
        take: { back: [beforeOffset(1, walkTo(BESIDE[wall])), ...later(OLM_ACTS_EVERY)] },
        passes: true,
      }),
      answer('Guided takes the click on 3', FIRST_CAST_ON, HIT, 'accepted'),
      answer('Guided refuses the other hand', FIRST_CAST_ON, attackPart('melee'), { refused: /hand/ }),
      answer('Guided takes a tile beside the Second cast tile', run, walkTo(BY_SECOND[wall]), 'accepted'),
      answer('Guided refuses the start while he looks there', run, onto('Pinky'), { refused: /still see you there/ }),
    ];
  }),
);
