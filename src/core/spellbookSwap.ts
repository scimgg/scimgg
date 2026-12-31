/**
 * Spellbook Swap (https://oldschool.runescape.wiki/w/Spellbook_Swap): the borrowed book and the delay its cast
 * puts on the caster. The rules, their sources and the recorded counts are in docs/architecture/spellbook-swap.md.
 */

import type { SpellbookType } from '../types/spellbook';
import type { PlayerActor } from './actors/PlayerActor';

/** A book Spellbook Swap offers: every one but the Lunar book it is cast from. */
export type SwappableSpellbook = Exclude<SpellbookType, 'lunar'>;

/** In the order the spell offers them. */
export const SWAPPABLE_SPELLBOOKS: readonly SwappableSpellbook[] = ['standard', 'ancient', 'arceuus'];

/** "The player has 2 minutes to cast the spell" (Wiki); RuneLite's Spellbook Reset timer counts 120 seconds. */
export const SPELLBOOK_SWAP_DURATION_TICKS = 200;

/**
 * Ticks the cast holds the caster for: cast on T, they neither act nor take a hit on T, T+1 and T+2, and both
 * resume on T+3.
 */
export const SPELLBOOK_SWAP_DELAY_TICKS = 3;

/** A borrowed book. Never written to the loadout, whose own book is what the player returns to. */
export interface SwappedSpellbook {
  readonly book: SwappableSpellbook;
  /** The tick whose timers take the book away again; a spell cast on it still counts. */
  readonly expiresTick: number;
}

/** The book the player casts from now: the borrowed one while there is one, else the loadout's own. */
export function activeSpellbook(player: Pick<PlayerActor, 'combatSupplies' | 'swappedSpellbook'>): SpellbookType {
  return player.swappedSpellbook?.book ?? player.combatSupplies.spellbook;
}

/**
 * Called where a spell of the active book has been cast: "after casting one spell from the chosen spellbook, the
 * player will return to the Lunar spellbook" (Wiki). A cast that fails must not reach it.
 */
export function spendSpellbookSwap(player: Pick<PlayerActor, 'swappedSpellbook'>): void {
  delete player.swappedSpellbook;
}
