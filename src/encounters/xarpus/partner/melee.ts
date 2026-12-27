import { partnerStrategy } from '../../../core/partners/partner';
import { EQUIPMENT_PRESETS } from '../../../data/playerPresets';
import { PrayerType } from '../../../types/simulation';
import { XARPUS_PARAMS, xarpusFighter, xarpusLoadout } from './tactics';
import type { XarpusPartnerView } from './view';

/** Divine super combat potion, 1 dose up to 4. */
const COMBAT_POTION: readonly number[] = [23694, 23691, 23688, 23685];

export const xarpusMelee = partnerStrategy<XarpusPartnerView, typeof XARPUS_PARAMS, Record<never, never>>({
  id: 'xarpus-melee',
  label: 'Melee',
  about: 'Attacks up close and steps back when he spits.',
  loadout: xarpusLoadout(EQUIPMENT_PRESETS.xarpus.max_scythe),
  params: XARPUS_PARAMS,
  create: (params) =>
    xarpusFighter(
      { stands: 'close', boost: PrayerType.Piety, potion: { raises: 'strength', doses: COMBAT_POTION } },
      params,
    ),
});
