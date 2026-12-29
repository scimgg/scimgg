import type { PartnerCertification } from '../../../core/partners/judge';
import { XARPUS_PLAYER_START } from '../constants';
import { xarpusPartners } from './index';
import { xarpusMelee } from './melee';
import { xarpusRanged } from './ranged';

const RETALIATION = 'Xarpus retaliation';

/** Numbered fights and judgment for Xarpus's partners, played without a screen. */
export const xarpusCertification: PartnerCertification = {
  support: xarpusPartners,
  fight: (seed) => ({ seeds: { encounterSeed: seed }, start: XARPUS_PLAYER_START }),
  failures: {
    [xarpusMelee.id]: ['hazard hit', 'input without effect'],
    [xarpusRanged.id]: ['hazard hit', 'input without effect'],
  },
  // The acid's poison goes on for minutes after one splash, and a divine potion takes its 10 on purpose.
  excused: ({ kind, source }) => kind === 'hazard hit' && (source === 'Poison' || source === 'SelfDamage'),
  mistakes: ({ state }, actorId) =>
    state.damageHistory
      .filter(
        ({ tick, targetId, source }) => tick === state.currentTick && targetId === actorId && source === RETALIATION,
      )
      .map(({ effectiveDamage }) => ({ kind: 'attacked from his stare', detail: `struck for ${effectiveDamage}` })),
};
