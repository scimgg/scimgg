import { partnerStrategy } from '../../../core/partners/partner';
import { EQUIPMENT_PRESETS } from '../../../data/playerPresets';
import { DAGGER, SCYTHE, VERZIK_PARAMS, verzikFighter, verzikLoadout } from './tactics';
import type { VerzikPartnerView } from './view';

/** Verzik's only role: hardly anyone attacks her with anything but a scythe from Phase 2 on. */
export const verzikMelee = partnerStrategy<VerzikPartnerView, typeof VERZIK_PARAMS, Record<never, never>>({
  id: 'verzik-melee',
  label: 'Melee',
  about: 'Attacks up close. In P3, only the one Verzik is on steps away from her.',
  loadout: verzikLoadout(EQUIPMENT_PRESETS.verzik.max_scythe),
  params: VERZIK_PARAMS,
  switchesTo: () => [SCYTHE, DAGGER],
  create: verzikFighter,
});
