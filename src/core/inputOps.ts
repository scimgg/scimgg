import type { ActorId, QueuedDropAction, QueuedEquipmentAction, QueuedItemAction } from './actors/types';
import type { QueuedPrayerAction } from './prayerInput';
import type { SwappableSpellbook } from './spellbookSwap';

/**
 * One client operation, as the server receives it.
 *
 * The engine holds these in a single FIFO because that is the only ordering a
 * real server has. rsmod decodes a tick's packets in arrival order and runs each
 * op inline as it is read (`PlayerInputProcess.readClientInput`). Nothing is
 * grouped by op type.
 *
 * That ordering is load-bearing, not incidental: at zero prayer points a
 * restore dose followed by a prayer click activates the prayer, because the
 * activation guard (kept, as in rsmod) reads the points the dose just
 * wrote. Splitting these into per-type phases silently decides that race by
 * phase order instead, which is the defect this union exists to prevent.
 */
export type PendingInputOp =
  | QueuedPrayerAction
  | QueuedEquipmentAction
  | QueuedItemAction
  | QueuedDropAction
  | { readonly type: 'special_attack_toggle' }
  | { readonly type: 'run_toggle' }
  | { readonly type: 'attack_target'; readonly targetId: ActorId | null; readonly manualCastSpell: string | null }
  | { readonly type: 'npc_interaction'; readonly targetId: ActorId }
  | { readonly type: 'loc_interaction'; readonly key: string }
  | { readonly type: 'pickup_ground_item'; readonly groundItemId: string }
  | { readonly type: 'cast_thrall'; readonly spellName: string }
  | { readonly type: 'cast_vengeance' }
  | { readonly type: 'cast_cure_me' }
  | { readonly type: 'cast_spellbook_swap'; readonly book: SwappableSpellbook };

export function isPrayerOp(op: PendingInputOp): op is QueuedPrayerAction {
  return op.type === 'protection' || op.type === 'boost' || op.type === 'independent' || op.type === 'quickPrayers';
}

/** A click on a tile, or on something in the world to attack, talk to, use or take. A spell aimed at an NPC is not one. */
export function isWorldClickOp(op: PendingInputOp): boolean {
  return (
    (op.type === 'attack_target' && op.manualCastSpell === null) ||
    op.type === 'npc_interaction' ||
    op.type === 'loc_interaction' ||
    op.type === 'pickup_ground_item'
  );
}
