import { controls } from '../../controls';
import type { Take, TakeInput } from '../../model';
import { beforeOffset, protect, walkTo } from '../../tech';
import { NE_TIP } from './binding';
import protectionPrayer from './protection-prayer.tech';

/**
 * Written for the pinned seeds: Zulrah surfaces on the east spot on tick 28, the cycle's start.
 * Green makes its first attack on tick 31 (offset 3), and each lands three ticks after it is made;
 * blue spits its four snakeling orbs first and makes its first attack on tick 43 (offset 15). A
 * prayer clicked before a tick is on for the attack made on it. In the green world the first
 * snakeling lands on tick 50 (offset 22).
 */
const GREEN = 'Green Zulrah';
const BLUE = 'Blue Zulrah';

const prayer = (inputs: Take[string]): Take => ({ prayer: inputs });
const clickSnakeling: TakeInput = { kind: 'action', action: { type: 'attackTarget', targetId: 'zulrah-snakeling-0' } };
const green = { sectionId: 'prayer', evidence: 'green attack without Protect from Missiles', kind: 'hazard' } as const;
const blue = { sectionId: 'prayer', evidence: 'blue attack without Protect from Magic', kind: 'hazard' } as const;

export default controls(protectionPrayer, [
  { name: 'idle, green', variation: GREEN, take: {}, failsOn: { ...green, tick: 34 } },
  { name: 'idle, blue', variation: BLUE, take: {}, failsOn: { ...blue, tick: 46 } },
  {
    name: 'Protect from Magic against green',
    variation: GREEN,
    take: prayer([beforeOffset(1, protect('magic'))]),
    failsOn: { ...green, tick: 34 },
  },
  {
    name: 'Protect from Missiles against blue',
    variation: BLUE,
    take: prayer([beforeOffset(1, protect('range'))]),
    failsOn: { ...blue, tick: 46 },
  },
  {
    name: 'switches as green makes its first attack',
    variation: GREEN,
    take: prayer([beforeOffset(4, protect('range'))]),
    failsOn: { ...green, tick: 34 },
  },
  {
    name: 'switches the tick before green attacks',
    variation: GREEN,
    take: prayer([beforeOffset(3, protect('range'))]),
    passes: true,
  },
  {
    name: 'switches as blue makes its first attack',
    variation: BLUE,
    take: prayer([beforeOffset(16, protect('magic'))]),
    failsOn: { ...blue, tick: 46 },
  },
  {
    name: 'switches the tick before blue attacks',
    variation: BLUE,
    take: prayer([beforeOffset(15, protect('magic'))]),
    passes: true,
  },
  {
    name: 'turns the prayer off after three attacks',
    variation: GREEN,
    take: prayer([beforeOffset(1, protect('range')), beforeOffset(10, protect(null))]),
    failsOn: { ...green, tick: 43 },
  },
  {
    name: 'clicks a snakeling',
    variation: GREEN,
    take: prayer([beforeOffset(1, protect('range')), beforeOffset(23, clickSnakeling)]),
    passes: true,
    reminds: ['attacked a snakeling'],
  },
  {
    name: 'stands a tile down the arm',
    variation: GREEN,
    take: prayer([beforeOffset(1, protect('range')), beforeOffset(2, walkTo([NE_TIP[0], NE_TIP[1] - 1]))]),
    passes: true,
  },
]);
