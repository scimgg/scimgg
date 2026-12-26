import { COMBAT_PARAMS, combatController } from '../../../core/partners/controller';
import type { ParamSpecs } from '../../../core/partners/params';
import { partnerStrategy } from '../../../core/partners/partner';
import type { PlayableAction } from '../../../core/playerInput';
import { EQUIPMENT_PRESETS } from '../../../data/playerPresets';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { PrayerType } from '../../../types/simulation';
import { FLARE_PARAMS, markOfDarkness, YAMA_OPTIONS, YAMA_SPELL, yamaIn, yamaPlan } from './tactics';
import type { YamaPartnerView } from './view';

const SATURATED_HEART = 27641;
const MAGE_PARAMS = {
  ...COMBAT_PARAMS,
  homeX: { default: 30, min: 27, max: 34, about: 'The tile to stand on when nothing threatens it, east.' },
  homeY: { default: 36, min: 35, max: 40, about: 'The tile to stand on when nothing threatens it, north.' },
  ...FLARE_PARAMS,
} as const satisfies ParamSpecs;

const preset = EQUIPMENT_PRESETS.yama_p3['max-mage'];

export const yamaMage = partnerStrategy<YamaPartnerView, typeof MAGE_PARAMS, typeof YAMA_OPTIONS>({
  id: 'yama-mage',
  label: 'Mage',
  about: 'Casts Dark Demonbane from afar.',
  loadout: {
    equipment: preset.equipment,
    inventory: preset.inventory,
    supplies: { ...(preset.supplies ?? createEmptyCombatSupplies()), selectedSpell: YAMA_SPELL },
  },
  options: YAMA_OPTIONS,
  params: MAGE_PARAMS,
  create: (params, options) =>
    combatController<YamaPartnerView>({ ...yamaPlan(params, options), boost: PrayerType.Augury, prepare }, params),
});

function prepare(view: YamaPartnerView): PlayableAction[] {
  if (yamaIn(view) === null) return [];
  const { timers, inventory } = view.self;
  const heart = inventory.findIndex((item) => item?.id === SATURATED_HEART);
  return [
    ...markOfDarkness(view),
    ...(heart !== -1 && timers.saturatedHeartCooldownTicks === 0
      ? [{ type: 'itemAction', inventoryIndex: heart } as const]
      : []),
  ];
}
