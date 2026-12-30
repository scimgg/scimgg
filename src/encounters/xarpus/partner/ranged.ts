import { partnerStrategy } from '../../../core/partners/partner';
import { EQUIPMENT_PRESETS } from '../../../data/playerPresets';
import { PrayerType } from '../../../types/simulation';
import { XARPUS_PARAMS, xarpusFighter, xarpusLoadout } from './tactics';
import type { XarpusPartnerView } from './view';

/** Divine ranging potion, 1 dose up to 4. */
const RANGING_POTION: readonly number[] = [23742, 23739, 23736, 23733];

export const xarpusRanged = partnerStrategy<XarpusPartnerView, typeof XARPUS_PARAMS, Record<never, never>>({
  id: 'xarpus-ranged',
  label: 'Ranged',
  about: 'Attacks from the back rows and leaves the tiles beside him free.',
  loadout: xarpusLoadout(EQUIPMENT_PRESETS.xarpus.max_tbow),
  params: XARPUS_PARAMS,
  create: (params) =>
    xarpusFighter(
      { stands: 'back', boost: PrayerType.Rigour, potion: { raises: 'ranged', doses: RANGING_POTION } },
      params,
    ),
});
