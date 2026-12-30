import { controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, Take } from '../../model';
import { beforeOffset, protect, variationsOf } from '../../tech';
import jadPhase from './jad-phase.tech';

/**
 * Written for the pinned seeds, the learner on the lesson's tile: green Zulrah surfaces in the Jad
 * phase on tick 214 in the west world (rotation 2, opening on ranged) and on 244 in the east world
 * (rotation 3, opening on magic), the cycle's start. It makes its ten attacks on offsets 3, 6, ... 30,
 * each landing three ticks later, and judges the prayer as it makes each. The example switches the
 * tick after each attack (`zulrah.jadExample`).
 */
const WEST = 'Green in the west';
const EAST = 'Green in the east';
const [west, east] = variationsOf(jadPhase);
const SHOTS = 10;

/** The example's opener, then a switch for each later attack `delay` ticks after the attack before it is made. */
function switchesAt(opener: 'range' | 'magic', delay: number): Take {
  const other = opener === 'range' ? 'magic' : 'range';
  const inputs: OffsetInput[] = [beforeOffset(1, protect(opener))];
  for (let shot = 1; shot < SHOTS; shot++) {
    inputs.push(beforeOffset(3 * shot + delay, protect(shot % 2 === 0 ? opener : other)));
  }
  return { jad: inputs };
}

/** The example with the switch after the `shot`th attack left out. */
function without(world: typeof west, shot: number): Take {
  const take = exampleTake(world);
  return { jad: take.jad.filter((_input, index) => index !== shot) };
}

const opening = { sectionId: 'jad', evidence: 'opening prayer', kind: 'hazard' } as const;
const switched = { sectionId: 'jad', evidence: 'prayer switch', kind: 'hazard' } as const;

export default controls(jadPhase, [
  { name: 'idle', take: {}, failsOn: opening },
  {
    name: 'opens on Protect from Magic in the west',
    variation: WEST,
    take: { jad: [beforeOffset(1, protect('magic'))] },
    failsOn: { ...opening, tick: 220 },
  },
  {
    name: 'opens on Protect from Missiles in the east',
    variation: EAST,
    take: { jad: [beforeOffset(1, protect('range'))] },
    failsOn: { ...opening, tick: 250 },
  },
  {
    name: 'turns the opener on the tick before the first attack',
    variation: WEST,
    take: { jad: [beforeOffset(3, protect('range')), ...exampleTake(west).jad.slice(1)] },
    passes: true,
  },
  {
    name: 'switches as each attack is made',
    variation: WEST,
    take: switchesAt('range', 1),
    passes: true,
  },
  {
    name: 'switches on the tick of the next attack',
    variation: EAST,
    take: switchesAt('magic', 3),
    passes: true,
  },
  {
    name: 'switches once each attack lands, in the west',
    variation: WEST,
    take: switchesAt('range', 4),
    failsOn: { ...switched, tick: 223 },
  },
  {
    name: 'switches once each attack lands, in the east',
    variation: EAST,
    take: switchesAt('magic', 4),
    failsOn: { ...switched, tick: 253 },
  },
  { name: 'misses the fifth switch', variation: WEST, take: without(west, 5), failsOn: { ...switched, tick: 235 } },
  { name: 'misses the last switch', variation: EAST, take: without(east, 9), failsOn: { ...switched, tick: 277 } },
]);
