import { type Control, controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput } from '../../model';
import { techVariation, walkTo } from '../../tech';
import { HEAD_ATTACK_CHECK } from './binding';
import mageSplash from './mage-splash.tech';
import { CASTS, CLAWS_RISE_ON, replaced, retimed } from './mageCycle';
import { type StandardLabel, standardTile } from './standardTiles';

/**
 * Offsets count from the mage hand rising on tick 7. The first cast leaves on 1 and splashes on 5, with the second
 * cast, as Olm stops in the middle. He acts on 9, 13 and 17: Mage Far is due by 8, the way back past the middle by
 * 12, and Pinky by 16.
 */
const at = (offset: number) => CLAWS_RISE_ON + offset;
const fails = (evidence: string, offset: number) =>
  ({ sectionId: 'splash', evidence, kind: 'outcome', tick: at(offset) }) as const;
/** Olm sees the learner as he acts on `offset`. */
const seen = (offset: number) =>
  ({ sectionId: 'splash', evidence: HEAD_ATTACK_CHECK, kind: 'hazard', tick: at(offset) }) as const;

export default controls(mageSplash, [
  { name: 'idle', take: {}, failsOn: fails(CASTS.first, 1) },
  ...(['east', 'west'] as const).flatMap((wall, index): Control[] => {
    const world = mageSplash.variations![index].name;
    const own = exampleTake(techVariation(mageSplash, index)).splash;
    const onto = (tile: StandardLabel) => walkTo(standardTile(wall, tile));
    const control = (name: string, inputs: readonly OffsetInput[], verdict: object): Control =>
      ({ name: `${name}, ${wall}`, variation: world, take: { splash: inputs }, ...verdict }) as unknown as Control;
    const answer = (name: string, offset: number, tile: StandardLabel, expect: 'accepted' | { refused: RegExp }) =>
      control(name, own, { guidedAnswer: { sectionId: 'splash', offset, click: onto(tile), expect } });
    return [
      control('skips the second cast', replaced(own, 5, 'cast', null), { failsOn: fails(CASTS.second, 5) }),
      // The way back while he faces the middle is in his sight on his next action.
      control('runs the usual way back after the splash', replaced(own, 6, 'move', onto('Third cast')), {
        failsOn: seen(9),
      }),
      control('leaves for Mage Far a tick late', retimed(own, 6, 'move'), { failsOn: seen(9) }),
      // Reaches Mage Far and stays: Olm faces the mage hand there on his next action.
      control('stays on Mage Far', replaced(own, 9, 'move', null), { failsOn: seen(13) }),
      control('leaves Mage Far a tick late', retimed(own, 9, 'move'), { failsOn: seen(13) }),
      control('skips the cast on the way back', replaced(own, 13, 'cast', null), { failsOn: fails(CASTS.third, 13) }),
      control('never leaves for Pinky', replaced(own, 14, 'move', null), { failsOn: seen(17) }),
      // Pinky is two ticks from where the cast left them, and he acts on the fourth.
      control('leaves for Pinky a tick late', retimed(own, 14, 'move'), { passes: true }),
      control('stops on Mage Back for the third cast', replaced(own, 9, 'move', onto('Mage Back')), { passes: true }),
      control('runs all the way to the start and casts on the way', replaced(own, 9, 'move', onto('Pinky')), {
        passes: true,
      }),
      answer('Guided takes Mage Far', 6, 'Mage Far', 'accepted'),
      answer('Guided refuses the way back', 6, 'Third cast', { refused: /still see you there/ }),
      ...(['Mage Back', 'Third cast', 'Pinky'] as const).map((tile) =>
        answer(`Guided takes ${tile} for the third cast`, 9, tile, 'accepted'),
      ),
    ];
  }),
]);
