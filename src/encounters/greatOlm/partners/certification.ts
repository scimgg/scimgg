import type { PartnerCertification } from '../../../core/partners/judge';
import { olmPlayerStart } from '../controls';
import { olmHeadRunner } from './headRunner';
import { olmPartners } from './index';
import { olmMeleeHand } from './meleeHand';

/** Numbered fights and judgment for the Great Olm's partners, played without a screen. */
export const olmCertification: PartnerCertification = {
  support: olmPartners,
  fight: (seed, mechanics) => ({ seeds: { encounterSeed: seed }, start: olmPlayerStart(mechanics) }),
  failures: {
    // An auto in a style he had just switched to is nobody's mistake, nor is a runner judged on its attacks.
    [olmHeadRunner.id]: ['hazard hit', 'input without effect'],
    [olmMeleeHand.id]: ['hazard hit', 'input without effect'],
  },
  // Aimed at a player and past avoiding, or paid for on purpose: a burn that lands, an overload's five shocks.
  excused: ({ kind, source }) =>
    kind === 'hazard hit' && (source === 'OlmDeepBurn' || source === 'Poison' || source === 'SelfDamage'),
};
