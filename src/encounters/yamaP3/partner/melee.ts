import { canUseAction } from '../../../core/itemActions';
import { COMBAT_PARAMS, combatController, type GearSet } from '../../../core/partners/controller';
import type { ParamSpecs } from '../../../core/partners/params';
import { partnerStrategy } from '../../../core/partners/partner';
import type { PlayableAction } from '../../../core/playerInput';
import { EQUIPMENT_PRESETS } from '../../../data/playerPresets';
import { DEFAULT_SPELL_ATTACK_RANGE, SPELL_CAST_SPEED } from '../../../data/spellCatalog';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { PrayerType } from '../../../types/simulation';
import { FLARE_PARAMS, markOfDarkness, YAMA_OPTIONS, YAMA_SPELL, yamaIn, yamaPlan } from './tactics';
import type { YamaPartnerView } from './view';

/** Divine super combat potion, 4 doses down to 1. */
const COMBAT_POTION: readonly number[] = [23685, 23688, 23691, 23694];

const MELEE_PARAMS = {
  ...COMBAT_PARAMS,
  homeX: { default: 31, min: 29, max: 33, about: 'The tile to stand on when nothing threatens it, east.' },
  homeY: { default: 33, min: 33, max: 35, about: 'The tile to stand on when nothing threatens it, north.' },
  ...FLARE_PARAMS,
} as const satisfies ParamSpecs;

const preset = EQUIPMENT_PRESETS.yama_p3.melee;

/**
 * The set's own magic switch, for flares only: it kills each with one cast from wherever this role stands.
 * Emberlight takes two or more hits, several ticks' walk away.
 */
const MAGIC_SWITCH: GearSet = {
  worn: { weapon: 29594, amulet: 12002, hands: 31106 }, // Purging staff, occult necklace, confliction gauntlets
  attack: { attackRange: DEFAULT_SPELL_ATTACK_RANGE, attackSpeed: SPELL_CAST_SPEED, meleeReach: 'cardinal' },
};

/** What the magic switch takes off, as this run opened with it: a recording keeps its own loadout. */
function openingGear({ equipment, attackRange, attackSpeed, meleeReach }: YamaPartnerView['self']): GearSet {
  const { weapon, amulet, hands } = equipment;
  return { worn: { weapon, amulet, hands }, attack: { attackRange, attackSpeed, meleeReach } };
}

export const yamaMelee = partnerStrategy<YamaPartnerView, typeof MELEE_PARAMS, typeof YAMA_OPTIONS>({
  id: 'yama-melee',
  label: 'Melee',
  about: 'Steps in to hit, then out before the axe.',
  loadout: {
    equipment: preset.equipment,
    inventory: preset.inventory,
    supplies: { ...(preset.supplies ?? createEmptyCombatSupplies()), selectedSpell: YAMA_SPELL },
  },
  options: YAMA_OPTIONS,
  params: MELEE_PARAMS,
  switchesTo: ({ clearsFlares }) => (clearsFlares ? [MAGIC_SWITCH] : []),
  create: (params, options) => {
    let opening: GearSet | null = null;
    return combatController<YamaPartnerView>(
      {
        ...yamaPlan(params, options),
        gear: (view, targetId) => {
          opening ??= openingGear(view.self);
          return view.flares.some(({ id }) => id === targetId) ? MAGIC_SWITCH : opening;
        },
        boost: PrayerType.Piety,
        prepare: (view) => (yamaIn(view) === null ? [] : [...markOfDarkness(view), ...boost(view)]),
      },
      params,
    );
  },
});

function boost({ self, tick }: YamaPartnerView): PlayableAction[] {
  if (self.stats.strength.current > self.stats.strength.max || self.hp <= 50 || self.prayerPoints <= 20) return [];
  const slot = self.inventory.findIndex((item) => item !== null && COMBAT_POTION.includes(item.id));
  if (slot === -1 || !canUseAction(self.itemCooldowns, 'potion', tick + 1)) return [];
  return [{ type: 'itemAction', inventoryIndex: slot }];
}
