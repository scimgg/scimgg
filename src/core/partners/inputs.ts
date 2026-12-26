import { getItemAction } from '../../data/itemEffects';
import { isWalkableTile } from '../constants';
import { isValidArenaCoordinate } from '../coordinates';
import { isPartnerControl, NPC_CLICK_ACTION_TYPES, type PlayableAction, type PlayerInput } from '../playerInput';
import { type PartnerSelf, type PartnerView, sameTile, type Tile } from './view';

const NPC_CLICKS: ReadonlySet<string> = new Set(NPC_CLICK_ACTION_TYPES);

/** Whether the click calls off the attack in progress, so that the target must be clicked again after it. */
export function interruptsAttack(action: PlayableAction): boolean {
  return (
    action.type === 'itemAction' || action.type === 'equipFromInventory' || action.type === 'equipAmmoFromInventory'
  );
}

/**
 * The click that takes the character to `to`, its own tile to stand still. None when it is going there or
 * standing there already: a repeated click does nothing. A ground click also ends the attack in force.
 */
export function walkTo(to: Tile, { tile, walkTarget, attackTarget }: PartnerSelf): PlayerInput[] {
  return attackTarget === null && sameTile(to, walkTarget ?? tile) ? [] : [{ kind: 'walk', to }];
}

/**
 * Whether a partner could make this click on what `view` shows: one of its controls (`isPartnerControl`,
 * the engine's own rule, which throws on any other), on something that is there. A legal click may still
 * do nothing: {@link hadEffect} reads that from what the tick did.
 */
export function isLegalInput(input: PlayerInput, { self, npcs, objects }: PartnerView): boolean {
  if (input.kind === 'walk') {
    const [x, y] = input.to;
    return Number.isInteger(x) && Number.isInteger(y) && isValidArenaCoordinate([x, y]) && isWalkableTile(x, y);
  }
  const { action } = input;
  if (!isPartnerControl(action) || (input.ctrl === true && !NPC_CLICKS.has(action.type))) return false;
  switch (action.type) {
    case 'attackTarget':
    case 'manualCast':
      return npcs.some((npc) => npc.id === action.targetId && npc.clickable);
    case 'npcInteraction':
      return npcs.some((npc) => npc.id === action.targetId);
    case 'locInteraction':
      return objects.includes(action.key);
    case 'pickupGroundItem':
      // The view shows no piles, so a partner cannot have seen one to click.
      return false;
    case 'protectionPrayer':
    case 'offensivePrayer':
    case 'independentPrayer':
      // Null is the recorded "all off", not a button.
      return action.prayer !== null;
    case 'itemAction': {
      const item = self.inventory[action.inventoryIndex];
      return item != null && getItemAction(item.id, action.option) !== undefined;
    }
    case 'equipFromInventory':
    case 'equipAmmoFromInventory':
      return self.inventory[action.inventoryIndex]?.id === action.itemId;
    default:
      return true;
  }
}

/**
 * Whether click `index` of a tick's `inputs` did anything, judged from the character before the tick and
 * the view after it. A prayer clicked twice, a click the game refused and a repeat of the click already in
 * force all did nothing. A control whose result the view does not show gets the benefit of the doubt.
 */
export function hadEffect(
  inputs: readonly PlayerInput[],
  index: number,
  before: PartnerSelf,
  after: PartnerView,
): boolean {
  const input = inputs[index];
  const { self } = after;
  if (isWorldClick(input) && inputs.slice(index + 1).some(isWorldClick)) return false;
  if (input.kind === 'walk') {
    if (before.attackTarget !== null) return true;
    const inForce = before.walkTarget ?? before.tile;
    return !sameTile(input.to, inForce) && self.walkTarget !== null && sameTile(input.to, self.walkTarget);
  }
  const { action } = input;
  switch (action.type) {
    case 'attackTarget': {
      const called = inputs.slice(0, index).some((other) => other.kind === 'action' && interruptsAttack(other.action));
      if (before.attackTarget === action.targetId && before.attacking && !called) return false;
      // A target that died or left on this tick took the click with it.
      return (
        self.attackTarget === action.targetId || !after.npcs.some((npc) => npc.id === action.targetId && npc.clickable)
      );
    }
    case 'protectionPrayer':
      return self.protection !== before.protection;
    case 'offensivePrayer':
      return action.prayer !== null && self.boosts.includes(action.prayer) !== before.boosts.includes(action.prayer);
    case 'itemAction':
      return (
        self.inventory[action.inventoryIndex]?.id !== before.inventory[action.inventoryIndex]?.id ||
        self.inventory[action.inventoryIndex]?.quantity !== before.inventory[action.inventoryIndex]?.quantity ||
        self.timers.saturatedHeartCooldownTicks > before.timers.saturatedHeartCooldownTicks
      );
    case 'equipFromInventory':
      return (
        Object.values(self.equipment).includes(action.itemId) &&
        !Object.values(before.equipment).includes(action.itemId)
      );
    case 'castMarkOfDarkness':
      return self.timers.markOfDarknessCooldownTicks > before.timers.markOfDarknessCooldownTicks;
    default:
      return true;
  }
}

const isWorldClick = (input: PlayerInput): boolean => input.kind === 'walk' || NPC_CLICKS.has(input.action.type);
