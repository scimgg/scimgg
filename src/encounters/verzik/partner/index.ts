import { definePartnerSupport } from '../../../core/partners/partner';
import { VERZIK_MAX_PARTNERS } from '../players';
import { verzikMelee } from './melee';
import { createVerzikObserver, verzikFacts } from './view';

/** The simulated partners for Verzik Vitur, a raid party of five at most. */
export const verzikPartners = definePartnerSupport({
  kind: 'verzik',
  maxPartners: VERZIK_MAX_PARTNERS,
  facts: verzikFacts,
  createObserver: createVerzikObserver,
  roles: [verzikMelee],
});
