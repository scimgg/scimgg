import { controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { Take } from '../../model';
import { beforeOffset, walkTo } from '../../tech';
import { WEST_SIDE, zulrah } from './binding';
import stepsTogether from './steps-together.tech';

/**
 * Written for rotation 2 on the pinned seeds, as "Start the fight and dodge the tail" and "Get past
 * the venom clouds" are: the opening and the stares as there; blue Zulrah surfaces in the middle on
 * tick 49 and makes its four attacks on 52, 55, 58 and 61, each landing three ticks later; green
 * Zulrah surfaces on the west spot on 67, and its clouds reach the north-east tip on 77.
 */
const example = exampleTake(stepsTogether);

function withSection(section: keyof typeof example, inputs: Take[string]): Take {
  return { ...example, [section]: inputs };
}

/** The crossing's window ends on tick 81, the tick after green's last cloud lands (`zulrah.cloudsLandWithin`). */
const ATTACK_DUE = 81;
const cloud = { sectionId: 'crossing', evidence: 'venom cloud while crossing', kind: 'hazard' } as const;

export default controls(stepsTogether, [
  {
    name: 'idle',
    take: {},
    failsOn: { sectionId: 'opening', evidence: 'venom cloud at the start', kind: 'hazard', tick: 15 },
  },
  {
    name: 'never turns on Protect from Magic',
    take: withSection('prayer', []),
    failsOn: { sectionId: 'prayer', evidence: 'blue attack without Protect from Magic', kind: 'hazard', tick: 55 },
  },
  {
    name: 'stays on the north-east tip as green comes up in the west',
    take: withSection('crossing', []),
    failsOn: { ...cloud, tick: 77 },
  },
  {
    name: 'starts running as the first orbs are spat',
    take: withSection('crossing', [beforeOffset(3, walkTo(WEST_SIDE))]),
    failsOn: { ...cloud, tick: 73 },
  },
  {
    name: 'crosses but never attacks Zulrah again',
    take: withSection('crossing', example.crossing.slice(0, 1)),
    failsOn: { sectionId: 'crossing', evidence: 'attack on Zulrah', kind: 'outcome', tick: ATTACK_DUE },
  },
  {
    // An attack made before the run does not count: the loop is to attack again once across.
    name: 'attacks Zulrah from the tip, then crosses',
    take: withSection('crossing', [beforeOffset(1, zulrah.attackZulrah), beforeOffset(2, walkTo(WEST_SIDE))]),
    failsOn: { sectionId: 'crossing', evidence: 'attack on Zulrah', kind: 'outcome', tick: ATTACK_DUE },
  },
  {
    name: 'crosses to another west-side tile and attacks from there',
    take: withSection('crossing', [beforeOffset(1, walkTo([23, 62])), beforeOffset(12, zulrah.attackZulrah)]),
    passes: true,
  },
  {
    name: 'stays put for the second stare',
    take: withSection('second-stare', []),
    failsOn: { sectionId: 'second-stare', evidence: 'tail slam', kind: 'hazard', tick: 43 },
  },
]);
