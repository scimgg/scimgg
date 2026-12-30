import type { PlayerEquipment } from '../../rs/model/PlayerModelLoader';
import type { PrayerType } from '../../types/simulation';
import type { ActorId } from '../actors/types';
import type { PlayableAction, PlayerInput } from '../playerInput';
import { interruptsAttack, walkTo } from './inputs';
import { MovementChooser, type MovementPlan } from './movement';
import type { ParamSpecs, ParamsOf } from './params';
import { supplySlot } from './supplies';
import type { PartnerSelf, PartnerView } from './view';

/**
 * Plays one character: after each committed tick it is shown the view and answers with the inputs a
 * player would make before the next one. It holds no engine and changes nothing itself.
 */
export interface PartnerController<View extends PartnerView> {
  readonly decide: (view: View) => readonly PlayerInput[];
}

/** The numbers every fighting partner has; a role adds its own beside them. */
export const COMBAT_PARAMS = {
  eatAtHp: {
    default: 50,
    min: 10,
    max: 90,
    about: 'Eat at or below this HP on a tick the attack is ready, when food costs no attack delay.',
  },
  eatNowHp: {
    default: 30,
    min: 5,
    max: 80,
    about: 'Eat at or below this HP on any tick, whatever it costs.',
  },
  restoreAtPrayer: {
    default: 20,
    min: 1,
    max: 70,
    about: 'Drink a prayer restore at or below this many prayer points.',
  },
} as const satisfies ParamSpecs;

/** Gear a role switches to, and how it attacks in it: the view shows only what is worn now. */
export interface GearSet {
  /** The pieces to wear, by slot; a slot left out, or undefined, keeps what is on. */
  readonly worn: PlayerEquipment;
  readonly attack: Pick<PartnerSelf, 'attackRange' | 'attackSpeed' | 'meleeReach'>;
}

/**
 * What an encounter decides for a fighting partner. Only `target` is required; the shared controller
 * does the rest: clicking the target again after a step, food or a potion, prayers, food and restores.
 */
export interface CombatPlan<View extends PartnerView> {
  /** The NPC to be attacking, or null for none, which calls off an attack in progress. */
  readonly target: (view: View) => ActorId | null;
  /** The protection prayer to have up as the next tick begins its hits, or null for none. */
  readonly protect?: (view: View) => PrayerType | null;
  /**
   * What to be wearing for the next attack, at the {@link target} just chosen; absent, the role never
   * switches. Movement is planned for that gear. What it starts out carrying goes in the role's `switchesTo`.
   */
  readonly gear?: (view: View, targetId: ActorId | null) => GearSet;
  /** The offensive prayer kept up while there is a target; a function where that depends on which. */
  readonly boost?: PrayerType | ((view: View, targetId: ActorId) => PrayerType);
  /** Clicks of the role's own made before moving or attacking: a spell, a boost. */
  readonly prepare?: (view: View) => readonly PlayableAction[];
  /** The ground as the encounter knows it; absent, the partner never steps of its own accord. */
  readonly movement?: (view: View) => MovementPlan;
}

export function combatController<View extends PartnerView>(
  plan: CombatPlan<View>,
  params: ParamsOf<typeof COMBAT_PARAMS>,
): PartnerController<View> {
  if (params.eatNowHp > params.eatAtHp) {
    throw new RangeError(`'eatNowHp' (${params.eatNowHp}) must not be above 'eatAtHp' (${params.eatAtHp})`);
  }
  const chooser = new MovementChooser();
  return {
    decide(view) {
      const { self } = view;
      // Dead, or locked out of every control: whatever is clicked now is dropped.
      if (!self.alive || !self.next.inputs) return [];
      const targetId = plan.target(view);
      const gear = plan.gear?.(view, targetId);
      const supplies = supplyClicks(view, params);
      const actions: PlayableAction[] = [
        ...supplies.clicks,
        // After the restore: a dose drunk earlier in the same tick is what lets a prayer light at 0 points.
        ...(self.prayerPoints > 0 || supplies.restored
          ? prayerClicks(self, {
              protection: plan.protect ? plan.protect(view) : self.protection,
              boost:
                targetId === null
                  ? undefined
                  : typeof plan.boost === 'function'
                    ? plan.boost(view, targetId)
                    : plan.boost,
            })
          : []),
        ...(gear === undefined ? [] : gearClicks(self, gear.worn)),
        ...(plan.prepare?.(view) ?? []),
      ];
      const inputs: PlayerInput[] = actions.map((action) => ({ kind: 'action', action }));

      const target = view.npcs.find((npc) => npc.id === targetId) ?? null;
      const step = plan.movement
        ? chooser.choose(
            gear === undefined ? view : { ...view, self: { ...self, ...gear.attack } },
            target,
            plan.movement(view),
          )
        : ({ kind: 'hold' } as const);
      if (step.kind === 'walk') {
        inputs.push(...walkTo(step.to, self));
      } else if (targetId === null) {
        // Standing still is a choice too: it ends the attack or the walk in force.
        inputs.push(...walkTo(self.tile, self));
      } else if (self.next.attack) {
        const attacking = self.attackTarget === targetId && self.attacking && !actions.some(interruptsAttack);
        if (!attacking) inputs.push({ kind: 'action', action: { type: 'attackTarget', targetId } });
      }
      return inputs;
    },
  };
}

function supplyClicks(
  { self, tick }: PartnerView,
  params: ParamsOf<typeof COMBAT_PARAMS>,
): { readonly clicks: PlayableAction[]; readonly restored: boolean } {
  const next = tick + 1;
  // Food adds to an attack delay still running and adds none to a ready attack.
  const eat = self.hp <= params.eatNowHp || (self.hp <= params.eatAtHp && self.nextAttackTick <= next);
  const food = eat ? supplySlot(self, 'heal', next) : null;
  const restore = self.prayerPoints <= params.restoreAtPrayer ? supplySlot(self, 'prayer', next) : null;
  // Food first: a potion drunk before it would block it for the tick.
  const slots = [food, restore].filter((slot) => slot !== null);
  return {
    clicks: slots.map((inventoryIndex) => ({ type: 'itemAction', inventoryIndex })),
    restored: restore !== null,
  };
}

/** A click for each piece not yet worn. Throws for one it does not carry: every plan made in that gear would be wrong. */
function gearClicks(self: PartnerSelf, worn: PlayerEquipment): PlayableAction[] {
  return Object.entries(worn).flatMap(([slot, itemId]): PlayableAction[] => {
    const inventoryIndex = self.inventory.findIndex((item) => item?.id === itemId);
    if (itemId === undefined || self.equipment[slot as keyof PlayerEquipment] === itemId) return [];
    if (inventoryIndex === -1) throw new Error(`'${self.id}' has no item ${itemId} to put on (${slot})`);
    return [{ type: 'equipFromInventory', inventoryIndex, itemId, slot: slot as keyof PlayerEquipment }];
  });
}

/** The clicks from the prayers lit now to the ones wanted. A prayer button is a toggle: a lit one is clicked to turn it off. */
function prayerClicks(
  self: PartnerSelf,
  wanted: { readonly protection: PrayerType | null; readonly boost: PrayerType | undefined },
): PlayableAction[] {
  const clicks: PlayableAction[] = [];
  if (wanted.protection !== self.protection) {
    clicks.push({ type: 'protectionPrayer', prayer: wanted.protection ?? self.protection });
  }
  if (wanted.boost !== undefined && !self.boosts.includes(wanted.boost)) {
    clicks.push({ type: 'offensivePrayer', prayer: wanted.boost });
  }
  return clicks;
}
