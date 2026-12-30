import { definePartnerSupport } from '../../../core/partners/partner';
import { YAMA_MAX_PARTNERS } from '../players';
import { yamaMage } from './mage';
import { yamaMelee } from './melee';
import { createYamaObserver, yamaFacts } from './view';

/** The simulated partners for Yama's base fight, a duo at most. */
export const yamaPartners = definePartnerSupport({
  kind: 'yama_p3',
  maxPartners: YAMA_MAX_PARTNERS,
  facts: yamaFacts,
  createObserver: createYamaObserver,
  roles: [yamaMage, yamaMelee],
});
