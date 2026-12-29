import type { ActorId } from '../../../core/actors/types';
import { canUseAction } from '../../../core/itemActions';
import {
  COMBAT_PARAMS,
  combatController,
  type GearSet,
  type PartnerController,
} from '../../../core/partners/controller';
import type { ParamSpecs, ParamsOf } from '../../../core/partners/params';
import { supplySlot } from '../../../core/partners/supplies';
import type { PartnerSelf } from '../../../core/partners/view';
import type { PlayableAction } from '../../../core/playerInput';
import { PLAYER_ACTOR_ID } from '../../../core/players/playerIds';
import { matomenosHp, verzikMaxHp } from '../../../npcs/verzik/scaling';
import { createEmptyCombatSupplies, type EncounterLoadout } from '../../../types/encounterLoadout';
import type { EncounterPreset } from '../../../types/player';
import { PrayerType } from '../../../types/simulation';
import { VERZIK_ACTOR_ID, VERZIK_PHASE_THREE_ID } from '../constants';
import { greenBallDamage } from '../hazards';
import { verzikGround } from './ground';
import type { VerzikPartnerView } from './view';
import { swingsOnRun, webRunFrom, webToBreak } from './webRun';

/** Whom to attack, what with, its prayers, its supplies and when to take them. */

export const VERZIK_PARAMS = {
  ...COMBAT_PARAMS,
  // Beside her, a tank who slips costs everyone up to 63 (`MELEE_MAX_HIT`), after a basic of up to 17 through prayer.
  // It takes no more food than waiting longer: each fish heals the same, on a tick it delays no attack.
  eatAtHp: { ...COMBAT_PARAMS.eatAtHp, default: 80 },
  restUpTo: {
    default: 77,
    min: 50,
    max: 99,
    about: 'With nothing to attack, or the green ball on its way to it, eat at or below this HP.',
  },
} as const satisfies ParamSpecs;
type VerzikParams = ParamsOf<typeof VERZIK_PARAMS>;

const ANGLERFISH = 13441;
const STAMINA: readonly number[] = [12631, 12629, 12627, 12625];
/** Dragon claws, brews, the locator orb and what a thrall takes: it uses none of them, so food goes in their place. */
const LEFT_OUT: ReadonlySet<number> = new Set([13652, 6685, 22081, 25818, 27281]);

export function verzikLoadout({ equipment, inventory, supplies }: EncounterPreset): EncounterLoadout {
  return {
    equipment,
    inventory: inventory.map((item) => (item !== null && LEFT_OUT.has(item.id) ? { id: ANGLERFISH } : item)),
    supplies: supplies ?? createEmptyCombatSupplies(),
  };
}

export const SCYTHE: GearSet = {
  worn: { weapon: 22325 },
  attack: { attackRange: 1, attackSpeed: 5, meleeReach: 'cardinal' },
};
/** Dragon dagger(p++), for the Athanatos. */
export const DAGGER: GearSet = {
  worn: { weapon: 5698 },
  attack: { attackRange: 1, attackSpeed: 4, meleeReach: 'cardinal' },
};
/** Divine super combat potion, 1 dose up to 4. */
const COMBAT_POTION: readonly number[] = [23694, 23691, 23688, 23685];

export function verzikFighter(params: VerzikParams): PartnerController<VerzikPartnerView> {
  return combatController<VerzikPartnerView>(
    {
      target: targetOf,
      protect,
      gear: ({ purple }, targetId) => (purple !== null && targetId === purple.id ? DAGGER : SCYTHE),
      boost: PrayerType.Piety,
      prepare: (view) => prepare(view, params),
      movement: verzikGround,
    },
    params,
  );
}

/**
 * Someone stuck in a web, then a Nylocas that is after this partner, then the Athanatos if it is this partner's to
 * poison, then the Red it has to see to, then her. Null while nothing it could hit would be harmed.
 */
function targetOf(view: VerzikPartnerView): ActorId | null {
  const { npcs, purple, self, openFrom, tick } = view;
  const run = webRunFrom(view);
  const clickable = (id: ActorId | undefined): ActorId | null =>
    npcs.find((npc) => npc.id === id && npc.clickable)?.id ?? null;
  if (run !== null)
    return webToBreak(view, run)?.id ?? (swingsOnRun(view, run) ? clickable(VERZIK_PHASE_THREE_ID) : null);
  return (
    webToBreak(view, null)?.id ??
    clickable(nylocasToKill(view)) ??
    (purple?.by === self.id ? clickable(purple.id) : null) ??
    clickable(redFor(view)) ??
    (openFrom <= tick + 1 ? (clickable(VERZIK_ACTOR_ID) ?? clickable(VERZIK_PHASE_THREE_ID)) : null)
  );
}

/** The one that is after this partner and nobody else, if an attack can still land before it explodes: dead, it hurts no one. */
const nylocasToKill = ({ nylocas, self, tick, flying }: VerzikPartnerView): ActorId | undefined =>
  nylocas.find(
    ({ id, after, explodesOn }) =>
      after.every((player) => player === self.id) &&
      (explodesOn === null || explodesOn > tick + 2) &&
      !flying.some(({ targetId }) => targetId === id),
  )?.id;

/** What a Scythe swing takes off a Red with health to spare, and off her: means over duos' and solos' swings (facts spec). */
const SWING = { atRed: 36, atHer: 28 } as const;
/**
 * A Red heals her by what it has left, so a swing on one is worth what it takes off it: with this much left, as much as
 * a swing at her takes off her, the rest of it being wasted.
 */
const WORTH_A_SWING = 35;

/**
 * The Red this partner has to see to before it goes back to her: its own, until it is dead or not worth another swing.
 * Somebody else's only while she cannot be hurt: after that the way across costs more than a swing on it is ahead by, even
 * if nobody is on it. Those who share one leave the last of it to the first of them.
 */
function redFor({
  reds,
  raidScale,
  flying,
  self,
  tick,
  openFrom,
  herHealth,
  party,
}: VerzikPartnerView): ActorId | undefined {
  const open = openFrom <= tick + 1;
  // They heal nobody if she dies first, which one swing from everybody sees to.
  const players = [self, ...party].filter(({ alive }) => alive).length;
  if (open && herHealth * verzikMaxHp(raidScale) <= players * SWING.atHer) return undefined;
  // One that is over before she can be hurt costs nothing.
  const worth = tick + 1 + SCYTHE.attack.attackSpeed <= openFrom ? 0 : WORTH_A_SWING;
  const [mine, others] = [
    reds.filter(({ owners }) => owners.includes(self.id)),
    reds.filter(({ owners }) => !owners.includes(self.id)),
  ];
  const wanted = ({ id, health, owners, attackedBy }: (typeof reds)[number]): boolean => {
    const swung = flying.filter(({ targetId }) => targetId === id).map(({ sourceId }) => sourceId);
    // The user only counts once they are at it.
    const first = owners
      .slice(0, Math.max(0, owners.indexOf(self.id)))
      .filter((owner) => !swung.includes(owner) && (owner !== PLAYER_ACTOR_ID || attackedBy.includes(owner)));
    return health * matomenosHp(raidScale) - (swung.length + first.length) * SWING.atRed > worth;
  };
  return (mine.find(wanted) ?? (open ? undefined : others.find(wanted)))?.id;
}

/** Whatever is in the air for it, and otherwise what is likeliest next: her urns, or her blood spells from the Reds on. */
function protect({ form, shot, redsBegun, self }: VerzikPartnerView): PrayerType | null {
  if (shot !== null) return shot.style === 'magic' ? PrayerType.ProtectMagic : PrayerType.ProtectRange;
  if (form === 2 && !redsBegun) return PrayerType.ProtectRange;
  if (form === 2) return PrayerType.ProtectMagic;
  return self.protection ?? PrayerType.ProtectMagic;
}

/** Its legs, its boost, and food while it costs nothing: one dose at a time, and none on a tick a restore is drunk on. */
function prepare(view: VerzikPartnerView, params: VerzikParams): PlayableAction[] {
  const { self, tick, ball } = view;
  const next = tick + 1;
  const clicks: PlayableAction[] = !self.running && self.runEnergy > 0 ? [{ type: 'runToggle' }] : [];
  const eats = self.hp <= params.eatNowHp || (self.hp <= params.eatAtHp && self.nextAttackTick <= next);
  const restores = self.prayerPoints <= params.restoreAtPrayer && supplySlot(self, 'prayer', next) !== null;
  if (eats || restores) return clicks;
  const holdsBall = ball?.to === self.id && self.hp <= greenBallDamage(self.stats.hitpoints.max) + 10;
  // Food delays an attack still to come, and on the web run nobody can be late for one.
  const rests = webRunFrom(view) === null && self.hp <= params.restUpTo && targetOf(view) === null;
  if (holdsBall || rests) {
    const food = supplySlot(self, 'heal', next);
    if (food !== null) return [...clicks, { type: 'itemAction', inventoryIndex: food }];
  }
  if (!canUseAction(self.itemCooldowns, 'potion', next)) return clicks;
  const { strength } = self.stats;
  const slot =
    self.runEnergy <= 25 && self.timers.staminaTicks === 0
      ? doseSlot(self, STAMINA)
      : // A divine potion takes 10 hitpoints.
        view.form !== null && ball === null && strength.current <= strength.max && self.hp > params.eatAtHp + 10
        ? doseSlot(self, COMBAT_POTION)
        : -1;
  return slot === -1 ? clicks : [...clicks, { type: 'itemAction', inventoryIndex: slot }];
}

const doseSlot = ({ inventory }: PartnerSelf, doses: readonly number[]): number =>
  inventory.findIndex((item) => item !== null && doses.includes(item.id));
