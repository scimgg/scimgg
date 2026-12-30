import type { PartnerCertification } from '../../../core/partners/judge';
import { verzikPlayerStart } from '../VerzikEncounter';
import { verzikPartners } from './index';
import { verzikMelee } from './melee';

/**
 * What finds a player wherever they stand, or was taken on purpose: her bolt, her blood, the ball alone, a divine potion.
 * Her melee still counts against everyone it hits, though only her tank can avoid it: a hit does not say whose it was.
 */
const UNAVOIDABLE: ReadonlySet<string> = new Set([
  'Verzik lightning',
  'Verzik blood spell',
  'Verzik green ball',
  'SelfDamage',
]);

/** Numbered fights and judgment for Verzik's partners, played without a screen. */
export const verzikCertification: PartnerCertification = {
  support: verzikPartners,
  fight: (_, mechanics) => ({ seeds: {}, start: verzikPlayerStart(mechanics) }),
  failures: {
    [verzikMelee.id]: ['hazard hit', 'input without effect'],
  },
  excused: ({ kind, source = '' }) => kind === 'hazard hit' && UNAVOIDABLE.has(source),
};
