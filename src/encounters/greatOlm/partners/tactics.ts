import type { ActorId } from '../../../core/actors/types';
import { canUseAction } from '../../../core/itemActions';
import {
  COMBAT_PARAMS,
  combatController,
  type GearSet,
  type PartnerController,
} from '../../../core/partners/controller';
import { walkTo } from '../../../core/partners/inputs';
import type { ParamSpecs, ParamsOf } from '../../../core/partners/params';
import { supplySlot } from '../../../core/partners/supplies';
import type { PartnerSelf, Tile } from '../../../core/partners/view';
import type { PlayableAction, PlayerInput } from '../../../core/playerInput';
import { PLAYER_ACTOR_ID } from '../../../core/players/playerIds';
import { WATER_FILLED_GOURD_VIAL_ITEM_ID } from '../../../data/itemIds';
import {
  OLM_FIRE_WALL_ACTOR_PREFIX,
  OLM_HEAD_ACTOR_ID,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
} from '../../../npcs/olm/constants';
import type { PlayerEquipment } from '../../../rs/model/PlayerModelLoader';
import { createEmptyCombatSupplies, type EncounterLoadout } from '../../../types/encounterLoadout';
import type { EncounterPreset } from '../../../types/player';
import { PrayerType } from '../../../types/simulation';
import {
  OLM_ARENA_RECT,
  OLM_BARRIER_APPROACH_Y,
  OLM_BARRIER_KEY,
  OLM_ENTRANCE_MAX_X,
  OLM_ENTRANCE_MIN_X,
  OLM_ENTRANCE_Y,
} from '../constants';
import { FLAME_WALL_SCORCH_DAMAGE, olmPortalDamage } from '../hazards';
import { type OlmGroundPlan, olmGround } from './ground';
import type { OlmHand, OlmPartnerView } from './view';

/**
 * What every role of an Olm team shares: its gear but for the weapons, its supplies, its prayers, when a part can be
 * hurt and how P3's hands are brought down together. A role says which part it is on, with what, and where it stands.
 */

export type OlmPart = typeof OLM_HEAD_ACTOR_ID | typeof OLM_LEFT_CLAW_ACTOR_ID | typeof OLM_RIGHT_CLAW_ACTOR_ID;

export const OLM_PARAMS = {
  ...COMBAT_PARAMS,
  aidAtHp: { default: 62, min: 30, max: 85, about: "Drink a dose of Xeric's aid at or below this HP." },
  finishPercent: {
    default: 15,
    min: 5,
    max: 40,
    about:
      'In P3 leave a hand at or below this share of its health until the other is there too, so both fall together.',
  },
} as const satisfies ParamSpecs;
type OlmParams = ParamsOf<typeof OLM_PARAMS>;

/** The armor of the Wiki's Max sets, which differ only in the magic and melee weapons. */
export const MAGIC_ARMOR: PlayerEquipment = {
  ...{ amulet: 12002, hands: 31106 }, // Occult necklace, confliction gauntlets
  ...{ head: 21018, body: 21021, legs: 21024, cape: 21791 }, // Ancestral, imbued saradomin cape
};
export const MELEE_ARMOR: PlayerEquipment = {
  ...{ amulet: 29801, hands: 22981 }, // Amulet of rancour, ferocious gloves
  ...{ head: 26382, body: 26384, legs: 26386, cape: 21295 }, // Torva, infernal cape
};
export const RANGED: GearSet = {
  worn: {
    ...{ weapon: 20997, amulet: 33639, hands: 26235 }, // Twisted bow, necklace of rupture, zaryte vambraces
    ...{ body: 27238, legs: 27241, cape: 28955 }, // Masori (f), blessed Dizana's quiver
  },
  attack: { attackRange: 10, attackSpeed: 5, meleeReach: 'cardinal' },
};

const OVERLOAD: readonly number[] = [20993, 20994, 20995, 20996];
const XERICS_AID: readonly number[] = [20981, 20982, 20983, 20984];
const REVITALISATION: readonly number[] = [20957, 20958, 20959, 20960];
const PRAYER_ENHANCE: readonly number[] = [20969, 20970, 20971, 20972];
const STAMINA: readonly number[] = [12631, 12629, 12627, 12625];

/** What a role does not use makes room for supplies: what a thrall takes, and a special attack weapon it does not open in. */
const INSTEAD: ReadonlyMap<number, number> = new Map([
  [21003, REVITALISATION[3]], // Elder maul
  [25818, STAMINA[3]], // Book of the dead
  [27281, WATER_FILLED_GOURD_VIAL_ITEM_ID], // Divine rune pouch, for water to douse a Flame Wall with
]);

/** One of the Wiki's Olm sets, opened with `worn` on: each of its pieces leaves its slot to the one it replaces. */
export function olmLoadout(preset: EncounterPreset, worn: PlayerEquipment): EncounterLoadout {
  const slotOf = new Map(Object.entries(worn).map(([slot, id]) => [id, slot as keyof PlayerEquipment]));
  return {
    equipment: { ...preset.equipment, ...worn },
    inventory: preset.inventory.map((item) => {
      if (item === null) return null;
      const slot = slotOf.get(item.id);
      const left = slot === undefined ? item.id : preset.equipment[slot];
      return left === undefined ? null : { id: INSTEAD.get(left) ?? left };
    }),
    supplies: preset.supplies ?? createEmptyCombatSupplies(),
  };
}

export interface OlmRolePlan {
  /** The part to be fighting, whether or not it can be hurt just now. */
  readonly goal: (view: OlmPartnerView) => OlmPart;
  readonly gear: Readonly<Record<OlmPart, GearSet>>;
  /** The set to make a special attack on `goal` in next, in place of its `gear`; null for an ordinary attack. */
  readonly special?: (view: OlmPartnerView, goal: OlmPart) => GearSet | null;
  /** What the role adds to the ground: where its job wants it, and where it would rather be. */
  readonly stands: (view: OlmPartnerView, goal: OlmPart) => OlmGroundPlan;
}

/** Plays a role from the barrier to the end. */
export function olmFighter(
  { goal, gear, special, stands }: OlmRolePlan,
  params: OlmParams,
): PartnerController<OlmPartnerView> {
  const wears = (view: OlmPartnerView): GearSet => {
    const part = goal(view);
    return special?.(view, part) ?? gear[part];
  };
  /** The special attack bar, on any tick the attack may leave after. Putting on the weapon, clicked before it, unlights it. */
  const lights = (view: OlmPartnerView): PlayableAction[] => {
    const part = goal(view);
    const weapon = special?.(view, part)?.worn.weapon;
    if (weapon === undefined || !canHurt(view, part)) return [];
    const { self } = view;
    return self.special.active && self.equipment.weapon === weapon ? [] : [{ type: 'specialAttackToggle' }];
  };
  const fight = combatController<OlmPartnerView>(
    {
      target: (view) => {
        const part = goal(view);
        return canHurt(view, part) ? part : null;
      },
      protect,
      gear: (view) => asWorn(wears(view), view.self),
      boost: (_view, targetId) => BOOSTS.get(targetId) ?? PrayerType.Augury,
      prepare: (view) => [...prepare(view, params), ...lights(view)],
      movement: (view) => olmGround(view, stands(view, goal(view))),
    },
    params,
  );
  return {
    decide(view) {
      if (!view.self.alive || !view.self.next.inputs) return [];
      if (view.self.tile[1] < OLM_ENTRANCE_Y) return enter(view);
      const inputs = fight.decide(view);
      const fire = fireInTheWay(view);
      if (fire === null) return inputs;
      // Out first: the click takes the place of any step or attack.
      return [
        ...inputs.filter((input) => input.kind === 'action' && input.action.type !== 'attackTarget'),
        { kind: 'action', action: { type: 'npcInteraction', targetId: fire } },
      ];
    },
  };
}

const BOOSTS: ReadonlyMap<ActorId, PrayerType> = new Map([
  [OLM_RIGHT_CLAW_ACTOR_ID, PrayerType.Augury],
  [OLM_LEFT_CLAW_ACTOR_ID, PrayerType.Piety],
  [OLM_HEAD_ACTOR_ID, PrayerType.Rigour],
]);

const HANDS: Readonly<Record<OlmHand, OlmPart>> = { mage: OLM_RIGHT_CLAW_ACTOR_ID, melee: OLM_LEFT_CLAW_ACTOR_ID };

export const handStands = ({ npcs }: OlmPartnerView, hand: OlmHand): boolean =>
  npcs.some(({ id }) => id === HANDS[hand]);

/** A hand low enough to be finished: in P3, only once the other is too. */
export const isLow = ({ health }: OlmPartnerView, hand: OlmHand, { finishPercent }: OlmParams): boolean =>
  100 * health[hand] <= finishPercent;

/**
 * The part for whoever is on `hand`: that hand, then what is left. In P3 a hand comes back unless the other falls soon
 * after it, so each is brought low first and then both are finished.
 */
export function partFor(view: OlmPartnerView, hand: OlmHand, params: OlmParams): OlmPart {
  if (view.phase === 'head') return OLM_HEAD_ACTOR_ID;
  const other = hand === 'mage' ? 'melee' : 'mage';
  if (!handStands(view, other)) return HANDS[hand];
  if (!handStands(view, hand)) return HANDS[other];
  return view.phase === 3 && isLow(view, hand, params) && !isLow(view, other, params) ? HANDS[other] : HANDS[hand];
}

/** The Melee Hand is clenched, or a hit now would land while it heals. */
export const meleeHandShut = ({ clenched, hurtsFrom, tick }: OlmPartnerView): boolean =>
  clenched || (hurtsFrom !== null && hurtsFrom > tick + 2);

/** It can be attacked, and a hit would not heal it. */
function canHurt(view: OlmPartnerView, part: OlmPart): boolean {
  if (!view.npcs.some(({ id, clickable }) => id === part && clickable)) return false;
  return part !== OLM_LEFT_CLAW_ACTOR_ID || !meleeHandShut(view);
}

/** Once on, a set attacks as the game shows it does: `attack` is only what to expect of one still to be put on. */
function asWorn(gear: GearSet, self: PartnerSelf): GearSet {
  const { attackRange, attackSpeed, meleeReach } = self;
  return self.equipment.weapon === gear.worn.weapon
    ? { worn: gear.worn, attack: { attackRange, attackSpeed, meleeReach } }
    : gear;
}

/** The answer to whichever reaches this character first, a sphere before an attack that leaves as it lands. */
function protect(view: OlmPartnerView): PrayerType | null {
  const { head, spheres, tick, self } = view;
  if (view.prayersFrom > tick + 1) return self.protection;
  const sphere = spheres.reduce<OlmPartnerView['spheres'][number] | null>(
    (first, next) => (first === null || next.lands < first.lands ? next : first),
    null,
  );
  if (sphere !== null && (head === null || !head.attackDue || sphere.lands <= head.actsOn))
    return PROTECTION[sphere.style];
  return head === null ? null : PROTECTION[view.autoStyle ?? 'magic'];
}

const PROTECTION = {
  magic: PrayerType.ProtectMagic,
  range: PrayerType.ProtectRange,
  melee: PrayerType.ProtectMelee,
} as const;

/** A tile by its columns from Olm's wall and its rows from the centre, the Melee Hand's side positive. */
export function olmTile(side: NonNullable<OlmPartnerView['side']>, column: number, row: number): Tile {
  const { minX, maxX, centerY } = OLM_ARENA_RECT;
  return side === 'east' ? [maxX - column, centerY - row] : [minX + column, centerY + row];
}

/** This partner's place among the partners, from 0, so that each can keep to tiles of its own. */
export function placeOf({ self, party }: OlmPartnerView): number {
  const partners = [self.id, ...party.map(({ id }) => id)].filter((id) => id.startsWith('partner:')).sort();
  return Math.max(0, partners.indexOf(self.id));
}

/**
 * Waits at the Mystical Barrier and goes through behind the first of the others: Olm wakes when anyone does, and when
 * that is, is the user's to say. In the user's place it goes straight in.
 */
function enter({ self, party, objects }: OlmPartnerView): readonly PlayerInput[] {
  const [x, y] = self.tile;
  const spot: Tile = [Math.min(OLM_ENTRANCE_MAX_X, Math.max(OLM_ENTRANCE_MIN_X, x)), OLM_BARRIER_APPROACH_Y];
  if (y !== spot[1]) return walkTo(spot, self);
  const go = self.id === PLAYER_ACTOR_ID || party.some(({ tile }) => tile[1] >= OLM_ENTRANCE_Y);
  return go && objects.includes(OLM_BARRIER_KEY)
    ? [{ kind: 'action', action: { type: 'locInteraction', key: OLM_BARRIER_KEY } }]
    : [];
}

/** From the click on a Fire to standing outside the walls: a tick to douse it, one for the tile to open, one to step. */
const DOUSE_TICKS = 4;

/**
 * The nearest Fire, to be doused, while shut in between two Flame Walls that would scorch before they go. A runner is
 * out in time when the wall is cast at it, so this is for one a portal put there.
 */
function fireInTheWay({ self, tick, walls, npcs }: OlmPartnerView): ActorId | null {
  const [x, y] = self.tile;
  const shutIn = walls.some(({ corridorY, scorchesOn }) => corridorY === y && scorchesOn >= tick + DOUSE_TICKS);
  if (!shutIn || !self.inventory.some((item) => item?.id === WATER_FILLED_GOURD_VIAL_ITEM_ID)) return null;
  const fires = npcs.filter(({ id, tile }) => id.startsWith(OLM_FIRE_WALL_ACTOR_PREFIX) && Math.abs(tile[1] - y) === 1);
  const away = ({ tile }: (typeof fires)[number]): number => Math.abs(tile[0] - x);
  return fires.length === 0 ? null : fires.reduce((near, fire) => (away(fire) < away(near) ? fire : near)).id;
}

/** A swap from the next corridor, two rows away, and the scorch right behind it kill from this HP down. */
const KILLED_BY_SWAP_INTO_FIRE = olmPortalDamage(3, 2) + FLAME_WALL_SCORCH_DAMAGE.max;

/** A swap is about to put this character between Flame Walls that then scorch it: past avoiding, but seen coming. */
function swapsIntoFire({ portal, walls }: OlmPartnerView): boolean {
  return (
    portal !== null &&
    portal.withId !== null &&
    walls.some(({ corridorY, scorchesOn }) => corridorY === portal.tile[1] && scorchesOn >= portal.tick)
  );
}

/** Its own potions and its legs. One dose at a time, the most pressing first, and none on a tick a restore is drunk on. */
function prepare(view: OlmPartnerView, params: OlmParams): PlayableAction[] {
  const { self, tick, phase } = view;
  const run: PlayableAction[] = !self.running && self.runEnergy > 0 ? [{ type: 'runToggle' }] : [];
  const restores = self.prayerPoints <= params.restoreAtPrayer && supplySlot(self, 'prayer', tick + 1) !== null;
  if (restores || !canUseAction(self.itemCooldowns, 'potion', tick + 1)) return run;
  const { timers, stats, hp } = self;
  const wanted: readonly (readonly [needed: boolean, doses: readonly number[]])[] = [
    [hp <= (swapsIntoFire(view) ? KILLED_BY_SWAP_INTO_FIRE : params.aidAtHp), XERICS_AID],
    [self.runEnergy <= 25 && timers.staminaTicks === 0, STAMINA],
    // Five hits of ten follow it.
    [timers.overloadTicks === 0 && hp >= 75, OVERLOAD],
    [timers.overloadTicks === 0 && phase !== null && stats.magic.current < stats.magic.max - 10, REVITALISATION],
    [timers.prayerEnhanceTicks === 0 && self.prayerPoints <= 70, PRAYER_ENHANCE],
  ];
  for (const [needed, doses] of wanted) {
    const slot = needed ? self.inventory.findIndex((item) => item !== null && doses.includes(item.id)) : -1;
    if (slot !== -1) return [...run, { type: 'itemAction', inventoryIndex: slot }];
  }
  return run;
}
