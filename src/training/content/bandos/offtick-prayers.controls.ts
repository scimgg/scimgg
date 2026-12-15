import { controls } from '../../controls';
import { beforeOffset, protect, walkTo } from '../../tech';
import { protectAgainst } from './binding';
import offtick from './offtick-prayers.tech';

/**
 * In every world the first cycle starts on Grimspike's throw on tick 101; Strongstack swings the world's
 * gap after it, and Grimspike throws again on offset 5, which starts the next. Offsets count from each
 * throw. A take repeats every cycle, and a click on the prayer already lit turns it off, as in the game:
 * no control here makes one (`__tests__/offtickPrayers.test.ts`), so each does what its name says in
 * every cycle. What a take cannot hold is played by absolute tick in that test: a prayer changed before
 * the first throw (a take's first input lands after it), and a late switch that crosses into the next
 * cycle.
 */
const FIRST_THROW = 101;
const MELEE = protectAgainst('strongstack');
const MISSILES = protectAgainst('grimspike');
const [twoAfter, twoBefore, oneAfter, oneBefore] = (offtick.variations ?? []).map((world) => world.name);

export default controls(offtick, [
  {
    // Missiles kept on: Strongstack's first swing is launched into it. In this world it rolls a zero,
    // and is still a miss.
    name: 'idle: Protect from Missiles kept on',
    variation: twoAfter,
    take: {},
    failsOn: { sectionId: 'switch', evidence: "Strongstack's swing", kind: 'outcome', cycle: 1, tick: FIRST_THROW + 2 },
  },
  {
    name: 'idle, in every world',
    take: {},
    failsOn: { sectionId: 'switch', evidence: "Strongstack's swing", kind: 'outcome', cycle: 1 },
  },
  {
    // After the swing in every world: on the next throw's own tick.
    name: 'switches to Protect from Magic instead of Missiles for the next axe',
    take: { switch: [beforeOffset(1, MELEE), beforeOffset(5, protect('magic'))] },
    failsOn: { sectionId: 'switch', evidence: "Grimspike's axe", kind: 'outcome', cycle: 1, tick: FIRST_THROW + 5 },
  },
  {
    name: 'switches to Protect from Melee only after the swing',
    variation: twoBefore,
    take: { switch: [beforeOffset(4, MELEE), beforeOffset(5, MISSILES)] },
    failsOn: { sectionId: 'switch', evidence: "Strongstack's swing", kind: 'outcome', cycle: 1, tick: FIRST_THROW + 3 },
  },
  {
    name: 'each switch a tick late, Strongstack one tick after the throw',
    variation: oneAfter,
    take: { switch: [beforeOffset(2, MELEE), beforeOffset(3, MISSILES)] },
    failsOn: { sectionId: 'switch', evidence: "Strongstack's swing", kind: 'outcome', cycle: 1, tick: FIRST_THROW + 1 },
  },
  {
    // The example's switches, but running north as the axe is thrown: Strongstack chases, and is not
    // beside the player again before the next throw.
    name: 'runs away from Strongstack',
    variation: twoAfter,
    take: { switch: [beforeOffset(1, MELEE), beforeOffset(1, walkTo([54, 57])), beforeOffset(3, MISSILES)] },
    failsOn: { sectionId: 'switch', evidence: "Strongstack's swing", kind: 'outcome', cycle: 1, tick: FIRST_THROW + 5 },
  },
  {
    name: 'switches a tick later, on the attacks themselves',
    variation: twoBefore,
    take: { switch: [beforeOffset(3, MELEE), beforeOffset(5, MISSILES)] },
    passes: true,
  },
  {
    // Three ticks before his swing is still in time.
    name: 'Protect from Melee a tick late, Strongstack one tick before the throw',
    variation: oneBefore,
    take: { switch: [beforeOffset(2, MELEE), beforeOffset(5, MISSILES)] },
    passes: true,
  },
  {
    // From seven tiles the axe lands two ticks after it is thrown, with Protect from Melee up by then.
    name: 'Protect from Melee goes up before the axe lands',
    variation: oneAfter,
    take: { switch: [beforeOffset(1, MELEE), beforeOffset(5, MISSILES)] },
    passes: true,
  },
]);
