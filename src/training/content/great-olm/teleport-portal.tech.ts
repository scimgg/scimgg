import type { Variation } from '../../model';
import { tech } from '../../tech';
import { portalOpportunity } from './drills';
import { MELEE_EVIDENCE, meleePlaces, RECOVER_ID } from './meleeCycle';
import { WAY_BACK_TIPS } from './meleeRecover';
import {
  PORTAL_WORLDS,
  type PortalWorld,
  portalExample,
  portalFight,
  portalGoal,
  RETURN_COMPARABILITY,
  RETURN_GUIDANCE,
  untilReturned,
} from './teleportPortal';

/**
 * Olm's Teleport Portal in the middle of the melee hand: stood on until it goes off, then the way back into
 * the lap from wherever it was. The way back alone is `olm-melee-recover`.
 */
const [first, ...others] = PORTAL_WORLDS;
const TILES = ['Pinky', 'Thumb', 'Mage Mid / Turn'] as const;

const details = ({ name, wall }: PortalWorld) => ({ name, setup: wall, markers: meleePlaces(TILES, wall) });

export default tech({
  id: 'olm-teleport-portal',
  title: 'Avoid the teleport and restart the cycle',
  // 2: the lap started again and finished, after the portal alone.
  goalVersion: 2,
  purpose: 'drill',
  topic: 'Teleport Portal',
  exerciseGroup: 'Handle a special',
  // The packs' names for its tiles, which players know them by.
  aliases: [...TILES, 'avoid the teleport', 'solo portal', 'white portal', 'after portal', 'get back in'],
  buildsOn: RECOVER_ID,
  about: 'Stand on the portal to avoid the teleport, then finish a full melee cycle.',
  evidence: [
    ...MELEE_EVIDENCE,
    'src/encounters/greatOlm/__tests__/specialsAndPhases.test.ts',
    'src/training/content/great-olm/__tests__/isolatedDrills.test.ts',
    'src/training/content/great-olm/__tests__/meleeRecover.test.ts',
    'src/training/content/great-olm/__tests__/teleportPortal.test.ts',
  ],
  teaching: {
    focus:
      "Run onto the white portal and stay until it goes off. Then go back to the start and wait for Olm's next claw special.",
    ending: "Standing on the portal stopped the teleport. Olm's next claw special was your cue to run back in.",
  },
  situation: portalFight(first),
  markers: meleePlaces(TILES, first.wall),
  tips: WAY_BACK_TIPS,
  comparability: RETURN_COMPARABILITY,
  guidance: RETURN_GUIDANCE,
  sections: [
    {
      id: 'portal',
      start: portalOpportunity(1),
      until: untilReturned,
      example: portalExample(first),
      goal: portalGoal(),
    },
  ],
  variations: [
    details(first),
    ...others.map(
      (world): Variation => ({
        ...details(world),
        situation: portalFight(world),
        example: { portal: portalExample(world) },
      }),
    ),
  ],
});
