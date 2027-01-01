import type { LessonTeaching, Variation } from '../../model';
import { tech } from '../../tech';
import { yourTurn } from './binding';
import {
  FLAME_COMPARABILITY,
  FLAME_GUIDANCE,
  FLAME_TIPS,
  FLAME_WORLDS,
  type FlameWay,
  type FlameWorld,
  flameExample,
  flameGoal,
  flameSituation,
  startFires,
  untilDealtWith,
} from './flameWall';
import { MELEE_EVIDENCE, meleePlaces, RECOVER_ID } from './meleeCycle';
import { WAY_BACK_TIPS } from './meleeRecover';

/**
 * Olm's Flame Wall in the melee lap: where to stand so it doesn't come, and how to get out once it has. The learner
 * picks which by its example, as they pick a hand in `olm-turn-timing`, and practice keeps to it.
 */
const [first, ...others] = FLAME_WORLDS;

const TEACHING: Readonly<Record<FlameWay, Partial<LessonTeaching>>> = {
  skip: {
    opening: "In the flame phase, Olm's attack can be a Flame Wall.",
    focus:
      "After your first swing, run to the No wall here tile. If Olm's next attack is a Flame Wall, it can't spawn there.",
    ending: 'You can skip the wall every cycle without losing a swing.',
  },
  escape: {
    opening: "You're trapped between two walls of fire. Use a watering can, water spell or ice spell to open a gap.",
    focus:
      "Click a fire between you and the start. Run through the gap, then wait at the start for Olm's claw special.",
    ending: "You got out before the flames burned you. Olm's claw special was your cue to run back in.",
  },
};
const markers = ({ wall, way }: FlameWorld) =>
  way === 'skip'
    ? meleePlaces(['Pinky', 'Thumb'], wall, 'noWall')
    : meleePlaces(['Pinky', 'Thumb', 'Mage Mid / Turn'], wall);
const details = (world: FlameWorld) => ({
  name: world.name,
  setup: world.wall,
  arrangement: world.way,
  teaching: TEACHING[world.way],
  markers: markers(world),
});

export default tech({
  id: 'olm-flame-wall',
  title: 'Skip or escape a Flame Wall',
  goalVersion: 1,
  purpose: 'drill',
  topic: 'Flame Wall',
  exerciseGroup: 'Handle a special',
  aliases: ['flame skip', 'fire wall', 'flame phase', 'fire phase', 'douse', 'put out fire', 'trapped', 'watering can'],
  buildsOn: RECOVER_ID,
  about: 'Stop a Flame Wall from spawning, or escape through a gap and restart the melee cycle.',
  evidence: [
    ...MELEE_EVIDENCE,
    'src/encounters/greatOlm/__tests__/flamePhase.test.ts',
    'src/encounters/greatOlm/__tests__/douse.test.ts',
    'src/training/content/great-olm/__tests__/meleeRecover.test.ts',
    'src/training/content/great-olm/__tests__/flameWall.test.ts',
  ],
  teaching: {
    opening: 'You have a watering can to put out a fire. A water or ice spell works too.',
    focus:
      "Before the wall spawns, run where it won't fit. Already trapped? Put out a fire between you and the start, then run through.",
  },
  situation: flameSituation(first),
  markers: markers(first),
  spawns: { fire: startFires },
  tips: [...FLAME_TIPS, ...WAY_BACK_TIPS],
  comparability: FLAME_COMPARABILITY,
  guidance: FLAME_GUIDANCE,
  sections: [
    {
      id: 'flames',
      name: 'Flame Wall',
      start: yourTurn,
      until: untilDealtWith,
      example: flameExample(first),
      goal: flameGoal(),
    },
  ],
  variations: [
    details(first),
    ...others.map(
      (world): Variation => ({
        ...details(world),
        situation: flameSituation(world),
        example: { flames: flameExample(world) },
      }),
    ),
  ],
});
