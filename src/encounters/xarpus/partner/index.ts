import { definePartnerSupport } from '../../../core/partners/partner';
import { XARPUS_KIND } from '../constants';
import { XARPUS_MAX_PARTNERS } from '../players';
import { xarpusMelee } from './melee';
import { xarpusRanged } from './ranged';
import { createXarpusObserver, xarpusFacts } from './view';

/** The simulated partners for Xarpus, a raid party of five at most. */
export const xarpusPartners = definePartnerSupport({
  kind: XARPUS_KIND,
  maxPartners: XARPUS_MAX_PARTNERS,
  facts: xarpusFacts,
  createObserver: createXarpusObserver,
  roles: [xarpusMelee, xarpusRanged],
});
