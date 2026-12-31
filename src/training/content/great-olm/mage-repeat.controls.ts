import { type Control, controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { Take, Tile } from '../../model';
import { techVariation, variationName, variationsOf, walkTo } from '../../tech';
import type { OlmWall } from './binding';
import mageRepeat from './mage-repeat.tech';
import { CASTS, CLAWS_RISE_ON, type ReadBranch, replaced, retimed } from './mageCycle';
import { LAP_CHECKS, lapExample, RISE_OPENS } from './mageLap';
import { standardTile } from './standardTiles';

/**
 * The hand rises on tick 7 and the opening ends on the third cast, tick 16, or 20 after a splash: the first
 * repeated lap starts there. A take's lap is played in every lap, so a mistake in it is made in the first.
 */
const ENDS: Readonly<Record<ReadBranch, number>> = { across: 16, middle: 20 };
/** Two tiles out from the start, level with it: out of his sight, and in reach on time. */
const LEVEL_WITH_START: Readonly<Record<OlmWall, Tile>> = { east: [35, 38], west: [30, 50] };

export default controls(mageRepeat, [
  // Out of his sight on the start, so he turns all the same: only the cast is missing.
  {
    name: 'idle',
    take: {},
    failsOn: { sectionId: 'opening', evidence: CASTS.first, kind: 'outcome', cycle: 1, tick: CLAWS_RISE_ON + 1 },
  },
  ...variationsOf(mageRepeat).flatMap((world, index): Control[] => {
    const own: Take = exampleTake(techVariation(mageRepeat, index));
    const wall = world.setup as OlmWall;
    const branch: ReadBranch = index % 2 === 0 ? 'across' : 'middle';
    const name = variationName(world)!;
    const inLap = (evidence: string, at: number) =>
      ({ sectionId: 'lap', evidence, kind: 'outcome', cycle: 1, tick: ENDS[branch] + at }) as const;
    const control = (what: string, take: Take, verdict: object): Control =>
      ({ name: `${what}, ${name}`, variation: name, take, ...verdict }) as unknown as Control;
    const lap = (inputs: Take['lap']): Take => ({ ...own, lap: inputs });
    return [
      control('never runs back to the start', lap(replaced(own.lap, 1, 'move', null)), {
        failsOn: inLap(LAP_CHECKS.melee, 4),
      }),
      control(
        'runs all the way to the start and casts from there in every lap',
        lap(replaced(own.lap, 9, 'move', walkTo(standardTile(wall, 'Pinky')))),
        { passes: true },
      ),
      control('is a tick slow past the middle in every lap', lap(retimed(own.lap, 5, 'move')), {
        failsOn: inLap(LAP_CHECKS.away, 8),
      }),
      control('casts a second time a tick late', lap(retimed(own.lap, 8, 'cast')), { failsOn: inLap(CASTS.second, 8) }),
      control('skips the third cast', lap(replaced(own.lap, 12, 'cast', null)), { failsOn: inLap(CASTS.third, 12) }),
      control(
        'runs to After a miss although the spell hit',
        lap(replaced(own.lap, 9, 'move', walkTo(standardTile(wall, 'Mage Far')))),
        {
          failsOn: inLap(LAP_CHECKS.back, 12),
        },
      ),
      control(
        'plays the opening the way the other first cast asks for',
        { ...own, opening: lapExample(wall, branch === 'across' ? 'middle' : 'across', RISE_OPENS) },
        {
          failsOn: {
            sectionId: 'opening',
            evidence: branch === 'across' ? LAP_CHECKS.back : LAP_CHECKS.stopped,
            kind: 'outcome',
            cycle: 1,
            tick: 16,
          },
        },
      ),
      control(
        'runs back beside the start in every lap',
        lap(replaced(own.lap, 1, 'move', walkTo(LEVEL_WITH_START[wall]))),
        {
          passes: true,
        },
      ),
      control('runs on to the third cast a tick later', lap(retimed(own.lap, 9, 'move')), { passes: true }),
      control('Guided takes the tile the turn asks for', own, {
        guidedAnswer: {
          sectionId: 'opening',
          offset: 6,
          click: walkTo(standardTile(wall, branch === 'across' ? 'Third cast' : 'Mage Far')),
          expect: 'accepted',
        },
      }),
      control('Guided refuses the other way round', own, {
        guidedAnswer: {
          sectionId: 'opening',
          offset: 6,
          click: walkTo(standardTile(wall, branch === 'across' ? 'Mage Far' : 'Third cast')),
          expect: { refused: /still see you there/ },
        },
      }),
    ];
  }),
]);
