import { type Control, controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, TakeInput, Tile } from '../../model';
import { beforeOffset, techVariation, walkTo } from '../../tech';
import { PORTAL_REACHED, PORTAL_SHOWN_FOR } from './drills';
import { ATTACK, LAP, LAP_TICKS } from './meleeCycle';
import { RECOVER_CHECKS } from './meleeRecover';
import { type StandardLabel, standardTile } from './standardTiles';
import teleportPortal from './teleport-portal.tech';
import { PORTAL_SHOWS_ON, PORTAL_WORLDS, RETURN_WITHIN } from './teleportPortal';

/** Offsets count from the tick the portal shows. It goes off on the sixth, reading where the learner stood a tick before. */
const GONE = PORTAL_SHOWN_FOR;

export default controls(
  teleportPortal,
  PORTAL_WORLDS.flatMap((world, index): Control[] => {
    const { wall, portal, cueOn } = world;
    const own = exampleTake(techVariation(teleportPortal, index)).portal;
    const [onto, back, ...lap] = own;
    const to = (tile: StandardLabel) => walkTo(standardTile(wall, tile));
    const control = (name: string, inputs: readonly OffsetInput[], rest: object): Control =>
      ({
        name: `${name}, ${world.name}`,
        variation: world.name,
        take: { portal: inputs },
        ...rest,
      }) as unknown as Control;
    const answer = (name: string, offset: number, click: TakeInput, expect: 'accepted' | { refused: RegExp }) =>
      control(name, own, { guidedAnswer: { sectionId: 'portal', offset, click, expect } });
    const misses = (evidence: string, offset: number) => ({
      failsOn: { sectionId: 'portal', evidence, kind: 'outcome', cycle: 1, tick: PORTAL_SHOWS_ON + offset },
    });
    const later = (inputs: readonly OffsetInput[], by: number) =>
      inputs.map((input) => ({ ...input, beforeOffset: input.beforeOffset + by }));
    // A run of two tiles a tick has to end on it on the tick before it goes off.
    const [x, y] = standardTile(wall, 'Pinky');
    const last = GONE - Math.ceil(Math.max(Math.abs(portal[0] - x), Math.abs(portal[1] - y)) / 2);
    const [px, py] = portal;
    const beside: Tile = [px + Math.sign(x - px), py + Math.sign(y - py)];
    const near = cueOn + 2 * LAP_TICKS <= RETURN_WITHIN;
    return [
      control('idle', [], misses(PORTAL_REACHED, GONE)),
      control('stops a tile short of the portal', [{ ...onto, input: walkTo(beside) }], misses(PORTAL_REACHED, GONE)),
      control('runs to the portal at the last moment', [{ ...onto, beforeOffset: last }, back, ...lap], {
        passes: true,
      }),
      control(
        'runs to the portal a tick too late',
        [{ ...onto, beforeOffset: last + 1 }, back, ...lap],
        misses(PORTAL_REACHED, GONE),
      ),
      control(
        'leaves the portal before it goes off',
        [onto, { ...back, beforeOffset: GONE - 1 }, ...lap],
        misses(PORTAL_REACHED, GONE),
      ),
      control('stays by the portal once it has gone', [onto], misses(RECOVER_CHECKS.first, RETURN_WITHIN)),
      control('goes back and never leaves the start', [onto, back], misses(RECOVER_CHECKS.first, RETURN_WITHIN)),
      control('starts back as the portal goes off', [onto, { ...back, beforeOffset: GONE }, ...lap], { passes: true }),
      control('leaves the start a tick late', [onto, back, ...later(lap.slice(0, 1), 1), ...lap.slice(1)], {
        passes: true,
      }),
      control(
        'waits past the hand for his attack instead',
        [onto, back, { ...lap[0], input: to('Mage Back') }, ...lap.slice(1)],
        { passes: true },
      ),
      ...(near
        ? [
            control('misses the first claw special and goes on the next', [onto, back, ...later(lap, LAP_TICKS)], {
              passes: true,
            }),
            control(
              'swings two ticks late, and goes on the next claw special',
              [
                onto,
                back,
                lap[0],
                beforeOffset(cueOn + LAP.thumbAttack + 2, ATTACK),
                beforeOffset(cueOn + LAP.turnAttack + 1, to('Pinky')),
                ...later(lap, LAP_TICKS),
              ],
              { passes: true, reminds: ['broken cycle'] },
            ),
          ]
        : []),
      answer('Guided takes the portal', 1, walkTo(portal), 'accepted'),
      answer('Guided refuses a tile short of the portal', 1, walkTo(beside), { refused: /on the portal/ }),
      answer('Guided refuses the start while it is open', 1, to('Pinky'), { refused: /on the portal/ }),
      answer('Guided takes the start once it has gone', GONE + 1, to('Pinky'), 'accepted'),
      answer('Guided takes the run to the hand', cueOn + 1, to('Thumb'), 'accepted'),
    ];
  }),
);
