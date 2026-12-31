import { type Control, controls, type ExpectedFailure } from '../../controls';
import { exampleTake } from '../../driver';
import type { AuthoredInput, OffsetInput, TakeInput, Tile } from '../../model';
import { beforeOffset, clickSpawned, techVariation, walkTo } from '../../tech';
import type { OlmWall } from './binding';
import flameWall from './flame-wall.tech';
import { DOUSE_ON, FLAME_CHECKS, FLAME_WITHIN, FLAME_WORLDS, type FlameWorld, opensOn, WAY_BACK } from './flameWall';
import { ATTACK, CHECKS, LAP, LAP_TICKS } from './meleeCycle';
import { RECOVER_CHECKS } from './meleeRecover';
import { type StandardLabel, specialTile, standardTile } from './standardTiles';

/** Along the same row, two tiles out: no wall fits there either, and the hand is still in reach on time. */
const ALONG: Readonly<Record<OlmWall, Tile>> = { east: [35, 35], west: [30, 51] };
/** A row nearer the middle, where one still fits; the 4:1 pack's own Flame Skip marker on the East wall. */
const STILL_FITS: Readonly<Record<OlmWall, Tile>> = { east: [36, 36], west: [29, 50] };
/** Between the walls, along the row. */
const BETWEEN: Readonly<Record<OlmWall, Tile>> = { east: [33, 41], west: [32, 47] };

const fire = (index: number) => clickSpawned('fire', index, { type: 'npcInteraction' });
const moved = (inputs: readonly OffsetInput[], offset: number, by: number) =>
  inputs.map((each) => (each.beforeOffset === offset ? { ...each, beforeOffset: offset + by } : each));
const without = (inputs: readonly OffsetInput[], ...offsets: readonly number[]) =>
  inputs.filter((each) => !offsets.includes(each.beforeOffset));
const made = (inputs: readonly OffsetInput[], offset: number, input: AuthoredInput) =>
  inputs.map((each) => (each.beforeOffset === offset ? { ...each, input } : each));

function controlsOf(world: FlameWorld, index: number): Control[] {
  const { wall, way } = world;
  const own = exampleTake(techVariation(flameWall, index)).flames;
  const to = (tile: StandardLabel) => walkTo(standardTile(wall, tile));
  const noWall = specialTile(wall, 'noWall');
  const control = (name: string, inputs: readonly OffsetInput[], rest: object): Control =>
    ({
      name: `${name}, ${world.name}`,
      variation: world.name,
      take: { flames: inputs },
      ...rest,
    }) as unknown as Control;
  const fails = (name: string, inputs: readonly OffsetInput[], evidence: string, offset: number) =>
    control(name, inputs, {
      failsOn: {
        sectionId: 'flames',
        evidence,
        kind: 'outcome',
        cycle: 1,
        tick: opensOn(way) + offset,
      } satisfies ExpectedFailure,
    });
  const answer = (name: string, offset: number, click: TakeInput, expect: 'accepted' | { refused: RegExp }) =>
    control(name, own, { guidedAnswer: { sectionId: 'flames', offset, click, expect } });

  if (way === 'skip') {
    // The start is three tiles from that row on the East wall, and one on the West.
    const late = wall === 'east' ? 1 : 2;
    return [
      fails('idle', [], CHECKS.pinkyAttack, LAP.pinkyAttack),
      fails('runs to the Swing here tile as in any lap', made(own, LAP.toThumb, to('Thumb')), FLAME_CHECKS.skip, 4),
      fails('stops a row short', made(own, LAP.toThumb, walkTo(STILL_FITS[wall])), FLAME_CHECKS.skip, LAP.olmAttack),
      fails('leaves the start too late', moved(own, LAP.toThumb, late), FLAME_CHECKS.skip, LAP.olmAttack),
      fails(
        'runs back before he attacks',
        [...without(own, LAP.thumbAttack + 1), beforeOffset(LAP.olmAttack - 1, to('Thumb'))],
        FLAME_CHECKS.skip,
        LAP.olmAttack,
      ),
      fails('skips the opening swing', without(own, LAP.pinkyAttack), CHECKS.pinkyAttack, LAP.pinkyAttack),
      fails(
        'runs back without swinging',
        without(own, LAP.thumbAttack),
        // Beside the hand there on the West wall, and out of its reach on the East.
        wall === 'east' ? CHECKS.atHand : CHECKS.thumbAttack,
        LAP.thumbAttack,
      ),
      fails(
        'stays by the start for the second swing',
        without(own, LAP.thumbAttack + 1),
        CHECKS.inPlace,
        LAP.secondThumbAttack,
      ),
      control('takes the attack elsewhere on that row', made(own, LAP.toThumb, walkTo(ALONG[wall])), { passes: true }),
      control('clicks the hand a tick later for the second swing', moved(own, LAP.secondThumbAttack - 1, 1), {
        passes: true,
      }),
      answer('Guided takes the No wall here tile', LAP.toThumb, walkTo(noWall), 'accepted'),
      answer('Guided takes another tile on that row', LAP.toThumb, walkTo(ALONG[wall]), 'accepted'),
      answer('Guided refuses the row a wall still fits on', LAP.toThumb, walkTo(STILL_FITS[wall]), {
        refused: /still fits/,
      }),
      answer('Guided refuses the Swing here tile', LAP.toThumb, to('Thumb'), { refused: /still fits/ }),
      answer('Guided takes the run back to the hand', LAP.thumbAttack + 1, to('Thumb'), 'accepted'),
    ];
  }

  // The walls end nine ticks in, burning whoever stood between them a tick before.
  const ENDS = 9;
  const { cueOn } = WAY_BACK;
  const backOn = WAY_BACK.backOn as number;
  const lap = own.filter((each) => each.beforeOffset > cueOn);
  const later = (by: number) => lap.map((each) => ({ ...each, beforeOffset: each.beforeOffset + by }));
  const [douse, run] = own;
  return [
    fails('idle', [], FLAME_CHECKS.escape, ENDS),
    fails('puts out a fire and stays', [douse], FLAME_CHECKS.escape, ENDS),
    fails('runs for the start with every fire burning', [run, ...lap], FLAME_CHECKS.escape, ENDS),
    fails(
      'runs before the fire can be put out, and not again',
      [{ ...run, beforeOffset: DOUSE_ON - 1 }, douse, ...lap],
      FLAME_CHECKS.escape,
      ENDS,
    ),
    fails(
      'puts the fire out too late',
      [{ ...douse, beforeOffset: ENDS - 1 }, { ...run, beforeOffset: ENDS }, ...lap],
      FLAME_CHECKS.escape,
      ENDS,
    ),
    control(
      'swings once more, and gets out at the last moment',
      [{ ...douse, beforeOffset: ENDS - 2 }, { ...run, beforeOffset: ENDS - 1 }, ...lap],
      { passes: true },
    ),
    control(
      'puts out a fire farther along',
      [{ ...douse, input: fire(5) }, { ...run, beforeOffset: backOn + 1 }, ...lap],
      { passes: true },
    ),
    fails('gets out and never leaves the start', [douse, run], RECOVER_CHECKS.first, FLAME_WITHIN),
    control('leaves the start a tick late', [douse, run, ...moved(lap, cueOn + 1, 1)], { passes: true }),
    control('misses the first claw special and goes on the next', [douse, run, ...later(LAP_TICKS)], { passes: true }),
    answer('Guided refuses the hand while the walls stand', DOUSE_ON, ATTACK, { refused: /not a fire/ }),
    answer('Guided takes the start once there is a gap', backOn, to('Pinky'), 'accepted'),
    answer('Guided refuses staying between the walls', backOn, walkTo(BETWEEN[wall]), { refused: /burn you/ }),
    answer('Guided takes the run to the hand', cueOn + 1, to('Thumb'), 'accepted'),
  ];
}

export default controls(flameWall, FLAME_WORLDS.flatMap(controlsOf));
