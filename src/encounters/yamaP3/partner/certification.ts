import { attackTargetIds, isCoreEvent } from '../../../core/events/types';
import type { PartnerCertification } from '../../../core/partners/judge';
import { fmix32 } from '../../../core/rng';
import { YAMA_ACTOR_ID } from '../../../npcs/yama/yama';
import { PLAYER_LANDING_MAX, PLAYER_LANDING_MIN } from '../constants';
import { yamaPartners } from './index';

const FLARE_EXPLODED = 'void flare exploded';

/** Numbered fights and judgment for Yama's partners, played without a screen. */
export const yamaCertification: PartnerCertification = {
  support: yamaPartners,
  fight: (seed) => {
    const [minX, minY] = PLAYER_LANDING_MIN;
    const [maxX, maxY] = PLAYER_LANDING_MAX;
    const width = maxX - minX + 1;
    const landing = fmix32(seed ^ 0x4c414e44) % (width * (maxY - minY + 1));
    // The encounter derives its other seeds from this one (`createYamaSimulationState`).
    return { seeds: { encounterSeed: seed }, start: [minX + (landing % width), minY + Math.floor(landing / width)] };
  },
  failures: {
    // Everything Yama does can be prayed against or dodged without missing an attack.
    'yama-mage': ['hazard hit', 'wrong prayer', 'missing prayer', 'ready attack unused', 'input without effect'],
    'yama-melee': ['hazard hit', 'wrong prayer', 'missing prayer', 'input without effect'],
  },
  excused: ({ kind, source }, { clearsFlares }) =>
    // Only his axe poisons, and the swing itself is judged below.
    (kind === 'hazard hit' && source === 'Poison') ||
    // Told to leave the flares alone, a partner takes what they do.
    (!clearsFlares && (kind === FLARE_EXPLODED || (kind === 'hazard hit' && source === 'VoidFlare'))),
  mistakes: ({ events }, actorId) =>
    events.flatMap((event) => {
      // Clearing them is the job of whoever was asked to, whomever they came for.
      if (event.type === 'voidflare_exploded') {
        return [{ kind: FLARE_EXPLODED, detail: `healed ${event.heal}` }];
      }
      // Whoever he swung at, only someone beside him is struck, so it is always their own doing.
      const struck =
        isCoreEvent(event, 'attack_started') &&
        event.sourceId === YAMA_ACTOR_ID &&
        event.style === 'melee' &&
        attackTargetIds(event).includes(actorId);
      return struck ? [{ kind: 'stood in melee range', detail: 'Yama swung his axe' }] : [];
    }),
};
