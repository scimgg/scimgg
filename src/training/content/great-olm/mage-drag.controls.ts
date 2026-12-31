import { type Control, controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, TakeInput } from '../../model';
import { beforeOffset, variationName, variationsOf, walkTo } from '../../tech';
import { attackPart, HEAD_ATTACK_CHECK, type OlmWall } from './binding';
import mageDrag from './mage-drag.tech';
import { added, CASTS, CLAWS_RISE_ON, replaced, retimed } from './mageCycle';
import { standardTile } from './standardTiles';

/** The mage hand rises on tick 7: the first cast lands on 8, Mage Mid / Turn is due by 11, the second cast on 12. */
const at = (offset: number) => CLAWS_RISE_ON + offset;
const fails = (evidence: string, offset: number) =>
  ({ sectionId: 'opening', evidence, kind: 'outcome', tick: at(offset) }) as const;

/** Olm sees the learner as he acts on the second cast. */
const seen = { sectionId: 'opening', evidence: HEAD_ATTACK_CHECK, kind: 'hazard', tick: at(5) } as const;

const LONGRANGE: TakeInput = { kind: 'action', action: { type: 'attackStyleChange', index: 1 } };
/** The tile on Olm's center row beside the wall: in his sight whichever side he faces. */
const CENTER: Readonly<Record<OlmWall, readonly [number, number]>> = { east: [37, 44], west: [28, 44] };
/** Past the center row like Mage Mid / Turn, two tiles out from the wall: he turns for it all the same. */
const ELSEWHERE: Readonly<Record<OlmWall, readonly [number, number]>> = { east: [35, 45], west: [30, 43] };

/** Each control written for one wall's world, since every run clicks that wall's tiles. */
function onEachWall(make: (wall: OlmWall, own: readonly OffsetInput[]) => Control[]): Control[] {
  return variationsOf(mageDrag).flatMap((world, index): Control[] => {
    const wall: OlmWall = index === 0 ? 'east' : 'west';
    const name = variationName(world)!;
    return make(wall, exampleTake(world).opening).map((control) => ({
      ...control,
      name: `${control.name}, ${wall}`,
      variation: name,
    }));
  });
}

export default controls(mageDrag, [
  { name: 'idle', take: {}, failsOn: fails(CASTS.first, 1) },
  ...onEachWall((wall, own) => [
    {
      name: 'attacks the melee hand first',
      take: { opening: replaced(own, 1, 'cast', attackPart('melee')) },
      failsOn: fails(CASTS.first, 1),
    },
    {
      // Longrange reaches the hand from Pinky, so nothing pulls the player in, and the run falls a tile short.
      name: 'casts on Longrange',
      take: { opening: [beforeOffset(1, LONGRANGE), ...own] },
      failsOn: seen,
    },
    {
      name: 'leaves for Mage Mid / Turn a tick late',
      take: { opening: retimed(own, 2, 'move') },
      failsOn: seen,
    },
    {
      name: 'stops on the center row',
      take: { opening: replaced(own, 2, 'move', walkTo(CENTER[wall])) },
      failsOn: seen,
    },
    {
      name: 'casts again a tick late',
      take: { opening: retimed(own, 5, 'cast') },
      failsOn: fails(CASTS.second, 5),
    },
    {
      name: 'clicks Mage Mid / Turn again on the way',
      take: { opening: added(own, 3, walkTo(standardTile(wall, 'Mage Mid / Turn'))) },
      passes: true,
    },
    {
      name: 'Guided takes Mage Mid / Turn',
      take: { opening: own },
      guidedAnswer: {
        sectionId: 'opening',
        offset: 2,
        click: walkTo(standardTile(wall, 'Mage Mid / Turn')),
        expect: 'accepted',
      },
    },
    {
      name: 'Guided refuses Mage Back',
      take: { opening: own },
      guidedAnswer: {
        sectionId: 'opening',
        offset: 2,
        click: walkTo(standardTile(wall, 'Mage Back')),
        expect: { refused: /still see you there/ },
      },
    },
    {
      name: 'casts from another tile past the middle',
      take: { opening: replaced(own, 2, 'move', walkTo(ELSEWHERE[wall])) },
      passes: true,
    },
    {
      name: 'Guided takes another tile past the middle',
      take: { opening: own },
      guidedAnswer: { sectionId: 'opening', offset: 2, click: walkTo(ELSEWHERE[wall]), expect: 'accepted' },
    },
  ]),
]);
