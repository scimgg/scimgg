import { controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput } from '../../model';
import { beforeOffset, protect } from '../../tech';
import { added, changed, floor, take } from './lapControls';
import shadow from './shadow.tech';
import { ATTACK_TILES } from './shadowLap';

/**
 * The preparation opens on tick 6 and the first lap on tick 10, when Graardor appears; on this seed
 * the sergeants arrive a tick after him.
 */
const own = exampleTake(shadow);
const lapAt = (offset: number) => 10 + offset;
const [START, , , FOURTH] = ATTACK_TILES;
const SOUTHEAST = 12;
const SOUTHWEST = 13;
const TO_FOURTH = 14;
const NEAR_START = 22;
const BACK = 25;
const without = (inputs: readonly OffsetInput[], ...offsets: number[]) =>
  inputs.filter((each) => !offsets.includes(each.beforeOffset) || each.input.kind !== 'walk');

export default controls(shadow, [
  {
    name: 'idle',
    take: {},
    failsOn: { sectionId: 'prepare', evidence: 'Protect from Missiles', kind: 'checkpoint', tick: 10 },
  },
  {
    name: 'attacks on time but never prays',
    take: { ...own, ...take('prepare', []) },
    failsOn: { sectionId: 'prepare', evidence: 'Protect from Missiles', kind: 'checkpoint', tick: 10 },
  },
  {
    name: 'turns Protect from Missiles on, then off before he appears',
    take: { ...own, ...take('prepare', [...own.prepare, beforeOffset(3, protect(null))]) },
    failsOn: { sectionId: 'prepare', evidence: 'Protect from Missiles', kind: 'checkpoint', tick: 10 },
  },
  {
    name: 'switches to Protect from Melee as he appears',
    take: { ...own, ...take('lap', added(own.lap, 1, protect('melee'))) },
    failsOn: { sectionId: 'lap', evidence: "Grimspike's axe", kind: 'hazard', cycle: 1, tick: lapAt(2) },
  },
  {
    name: 'goes straight from tile 3 to tile 4',
    take: { ...own, ...take('lap', changed(without(own.lap, SOUTHWEST, TO_FOURTH), SOUTHEAST, floor(FOURTH))) },
    failsOn: { sectionId: 'lap', evidence: "Graardor's attack", kind: 'hazard', cycle: 1, tick: lapAt(17) },
  },
  {
    name: 'goes straight back to tile 1 from tile 5',
    take: { ...own, ...take('lap', changed(without(own.lap, BACK), NEAR_START, floor(START))) },
    passes: true,
  },
]);
