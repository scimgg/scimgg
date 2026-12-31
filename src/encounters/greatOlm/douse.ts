/**
 * What a Fire's (7558) `Douse` uses, decided from the player's spellbook, Magic level, runes and
 * inventory: a water or ice spell from range, else a water vessel from beside the Fire, else nothing.
 * Facts and their sources: great-olm-facts-spec.md (Flame, Douse); the simulator's choices:
 * great-olm-policy.md (Flame Wall).
 */
import type { PlayerActor } from '../../core/actors/PlayerActor';
import { checkSpellCast } from '../../core/combat/runeAvailability';
import type { NpcInteractionReach } from '../../core/encounters/types';
import { activeSpellbook } from '../../core/spellbookSwap';
import {
  EMPTY_GOURD_VIAL_ITEM_ID,
  EMPTY_VIAL_ID,
  GRICOLLERS_CAN_ITEM_ID,
  VIAL_OF_WATER_ITEM_ID,
  WATER_FILLED_GOURD_VIAL_ITEM_ID,
  WATERING_CAN_DOSE_ITEM_IDS,
  WATERING_CAN_EMPTY_ITEM_ID,
} from '../../data/itemIds';
import { DEFAULT_SPELL_ATTACK_RANGE } from '../../data/spellCatalog';
import type { SpellbookType } from '../../types/spellbook';

/**
 * A spell's douse as the game draws it: the cast on the player, a projectile and an impact graphic on
 * the Fire's tile 60 cycles later. Its sounds are `olmAudioRules`' (keyed by the spell's name).
 */
export interface DouseSpell {
  readonly name: string;
  /** The spell's ordinary cast seq (`spellVisuals.ts`), standing in for the walk-merge variant the game plays. */
  readonly castAnimationId: number;
  /** On the player at height 92; -1 for none. */
  readonly castSpotAnimId: number;
  /** -1 for none. */
  readonly projectileId: number;
  /** Ice Burst's and Ice Barrage's fall onto the Fire from above it rather than flying from the player. */
  readonly projectileFromTarget?: true;
  readonly projectileEndHeight: number;
  /** -1 for none. */
  readonly impactSpotAnimId: number;
  readonly impactHeight: number;
}

/**
 * The spells a Douse casts, by spellbook, lowest level first: it casts the first one the player can,
 * at their current Magic level (live kills: Water Bolt with Water Blast's runes carried, Ice Blitz
 * rather than Ice Barrage after a boost to 101 lifted a douse that had failed at 81).
 *
 * Observed (`sub-3282`, `sub-3285`, `sub-3389` and live kills): Water Strike, Water Bolt, Water Wave,
 * Ice Rush, Ice Blitz. Every projectile flies from cycle 51 to 60 at slope 16, start offset 64 and
 * height 172 whatever the distance; every impact is 60 cycles late. Water Blast, Water Surge, Ice
 * Burst and Ice Barrage were never seen douse and take their combat graphics (`spellVisuals.ts`) on
 * the same timing (policy).
 */
export const DOUSE_SPELLS: Readonly<Record<SpellbookType, readonly DouseSpell[]>> = {
  standard: [
    standardDouse('Water Strike', 1162, 93, 94, 95),
    standardDouse('Water Bolt', 1162, 120, 121, 122),
    standardDouse('Water Blast', 1162, 135, 136, 137),
    standardDouse('Water Wave', 1167, 161, 162, 163),
    standardDouse('Water Surge', 7855, 1458, 1459, 1460),
  ],
  ancient: [
    {
      name: 'Ice Rush',
      castAnimationId: 10091,
      castSpotAnimId: -1,
      projectileId: 360,
      projectileEndHeight: 0,
      impactSpotAnimId: 361,
      impactHeight: 0,
    },
    {
      name: 'Ice Burst',
      castAnimationId: 10092,
      castSpotAnimId: -1,
      projectileId: 366,
      projectileFromTarget: true,
      projectileEndHeight: 0,
      impactSpotAnimId: 363,
      impactHeight: 0,
    },
    // Not its combat impact (367): every Blitz douse lands 363.
    {
      name: 'Ice Blitz',
      castAnimationId: 10091,
      castSpotAnimId: 366,
      projectileId: -1,
      projectileEndHeight: 0,
      impactSpotAnimId: 363,
      impactHeight: 0,
    },
    {
      name: 'Ice Barrage',
      castAnimationId: 10092,
      castSpotAnimId: -1,
      projectileId: 368,
      projectileFromTarget: true,
      projectileEndHeight: 0,
      impactSpotAnimId: 369,
      impactHeight: 0,
    },
  ],
  // Observed 5 times: projectile 1669 with sound 3614 and no other graphic. The seq is RuneLite's
  // `AnimationID.DREAM_PLAYER_HUMIDIFY_SPELL`; the projectile's end height is the Water spells' (policy).
  lunar: [
    {
      name: 'Humidify',
      castAnimationId: 6294,
      castSpotAnimId: -1,
      projectileId: 1669,
      projectileEndHeight: 124,
      impactSpotAnimId: -1,
      impactHeight: 0,
    },
  ],
  arceuus: [],
};

/**
 * Every graphic and projectile a spell's Douse draws, for the render config to preload: the scene's
 * cue player draws only effects already loaded, and drops a graphic still unloaded when it is due.
 */
export const DOUSE_SPOT_ANIM_IDS: readonly number[] = [
  ...new Set(
    Object.values(DOUSE_SPELLS)
      .flat()
      .flatMap((spell) => [spell.castSpotAnimId, spell.projectileId, spell.impactSpotAnimId])
      .filter((id) => id >= 0),
  ),
];

/** The Water spells: their impact 32 above the tile and the projectile ending at 124 (observed for Strike, Bolt and Wave). */
function standardDouse(
  name: string,
  castAnimationId: number,
  castSpotAnimId: number,
  projectileId: number,
  impactSpotAnimId: number,
): DouseSpell {
  return {
    name,
    castAnimationId,
    castSpotAnimId,
    projectileId,
    projectileEndHeight: 124,
    impactSpotAnimId,
    impactHeight: 32,
  };
}

/**
 * A water vessel and what one douse leaves of it: `leaves` is the item it becomes, or null when it
 * never runs out.
 *
 * - Watering can(8) to (1): a dose a douse, down to the empty Watering can (live kills: 8 of 8).
 * - Gricoller's can: the Wiki says it douses while it has water; its charges are not modeled (policy).
 * - Vial of water: used up, leaving a Vial (the maintainer's account of the game; no source).
 * - Water-filled gourd vial: the Wiki's CoX strategy guide says it douses; the Wiki does not say what
 *   is left, and the simulator leaves an Empty gourd vial (policy).
 */
export const DOUSE_ITEMS: ReadonlyMap<number, { readonly leaves: number | null }> = new Map([
  ...WATERING_CAN_DOSE_ITEM_IDS.map((id, index): [number, { readonly leaves: number | null }] => [
    id,
    { leaves: index === 0 ? WATERING_CAN_EMPTY_ITEM_ID : WATERING_CAN_DOSE_ITEM_IDS[index - 1] },
  ]),
  [GRICOLLERS_CAN_ITEM_ID, { leaves: null }],
  [VIAL_OF_WATER_ITEM_ID, { leaves: EMPTY_VIAL_ID }],
  [WATER_FILLED_GOURD_VIAL_ITEM_ID, { leaves: EMPTY_GOURD_VIAL_ITEM_ID }],
]);

/** A water vessel's douse: the player stoops (seq 827) with sound 2401, 10 cycles late (live kills, watering cans). */
export const DOUSE_ITEM_ANIMATION_ID = 827;

export type DouseMethod =
  | { readonly kind: 'spell'; readonly spell: DouseSpell }
  | { readonly kind: 'item'; readonly slotIndex: number; readonly itemId: number; readonly leaves: number | null };

/** The lowest-level spell of the player's spellbook a Douse can cast now, or null. */
export function findDouseSpell(player: PlayerActor): DouseSpell | null {
  const castContext = {
    equipment: player.equipment,
    inventory: player.inventory,
    runePouch: player.combatSupplies.runePouch,
    magicLevel: player.stats.magic.current,
  };
  return DOUSE_SPELLS[activeSpellbook(player)].find((spell) => checkSpellCast(spell.name, castContext).ok) ?? null;
}

/** What a Douse would use now: a spell first, else the first water vessel in the inventory, else null. */
export function findDouseMethod(player: PlayerActor): DouseMethod | null {
  const spell = findDouseSpell(player);
  if (spell) return { kind: 'spell', spell };
  for (let slotIndex = 0; slotIndex < player.inventory.length; slotIndex++) {
    const itemId = player.inventory[slotIndex]?.id;
    const item = itemId === undefined ? undefined : DOUSE_ITEMS.get(itemId);
    if (itemId !== undefined && item) return { kind: 'item', slotIndex, itemId, leaves: item.leaves };
  }
  return null;
}

/**
 * Where a Douse resolves from: a spell's range with line of sight (the Fires do not block it), or
 * beside the Fire, a diagonal tile included, for a water vessel and for a failure.
 */
export function douseReach(player: PlayerActor): NpcInteractionReach {
  return findDouseSpell(player)
    ? { range: DEFAULT_SPELL_ATTACK_RANGE, meleeReach: 'diagonal' }
    : { range: 1, meleeReach: 'diagonal' };
}
