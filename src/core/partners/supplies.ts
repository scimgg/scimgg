import { type EffectOp, getItemAction, type ItemActionDef, isHealingEffect } from '../../data/itemEffects';
import { canUseAction } from '../itemActions';
import type { PartnerSelf } from './view';

/** What a partner carries a supply for. */
export type SupplyUse = 'heal' | 'prayer';

const restoresPrayer = (effect: EffectOp): boolean => effect.op === 'restore_prayer_formula';
/** A brew's drains and a divine potion's cost make them more than plain food; a role that wants one asks for it itself. */
const costs = (effect: EffectOp): boolean => effect.op === 'drain_formula' || effect.op === 'self_damage';

function serves(def: ItemActionDef, use: SupplyUse): boolean {
  if (def.effects.some(costs)) return false;
  return use === 'prayer' ? def.effects.some(restoresPrayer) : def.effects.some(isHealingEffect);
}

/** The first carried item for `use` that would work on `tick`, by its inventory slot; null for none. */
export function supplySlot(self: PartnerSelf, use: SupplyUse, tick: number): number | null {
  const slot = self.inventory.findIndex((item) => {
    const def = item === null ? undefined : getItemAction(item.id);
    if (def === undefined || !serves(def, use)) return false;
    return def.track === undefined || canUseAction(self.itemCooldowns, def.track, tick);
  });
  return slot === -1 ? null : slot;
}
