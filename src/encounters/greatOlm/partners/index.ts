import { definePartnerSupport } from '../../../core/partners/partner';
import { GREAT_OLM_KIND } from '../constants';
import { OLM_MAX_PARTNERS } from '../players';
import { olmHeadRunner } from './headRunner';
import { olmMeleeHand } from './meleeHand';
import { createOlmObserver, olmFacts } from './view';

/** The simulated partners for the Great Olm, a team of four at most. */
export const olmPartners = definePartnerSupport({
  kind: GREAT_OLM_KIND,
  maxPartners: OLM_MAX_PARTNERS,
  facts: olmFacts,
  createObserver: createOlmObserver,
  roles: [olmHeadRunner, olmMeleeHand],
});
