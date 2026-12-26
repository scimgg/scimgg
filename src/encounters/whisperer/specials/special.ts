import type { NpcActor } from '../../../core/actors/NpcActor';
import type { EncounterContext, EnvironmentalDamage } from '../../../core/encounters/types';
import type { SpecialKind, WHISPERER_MESSAGES } from '../constants';
import type { SeedVisual } from '../snapshot';

export type RealmChangeContext = { readonly tick: number; readonly world: Pick<EncounterContext['world'], 'getNpc'> };

/** What a special reads and changes in the fight around it. */
export interface SpecialFight {
  readonly ctx: EncounterContext;
  readonly boss: NpcActor;
  readonly random: () => number;
  readonly shadowRealm: boolean;
  /** Damage to the player this tick; the fight takes the sanity that goes with it. */
  readonly damages: EnvironmentalDamage[];
  /** The same, `ticks` from now, even once the special is over. */
  hitLater(ticks: number, damage: EnvironmentalDamage): void;
  /** Damage to her from another source than the player, `ticks` from now, even once the special is over. */
  hurtBossLater(ticks: number, amount: number): void;
  gainSanity(amount: number): void;
  loseSanity(amount: number): void;
  closeFragment(): void;
  say(message: keyof typeof WHISPERER_MESSAGES): void;
}

/**
 * One of her three specials from the fragment's pulse on (`WhispererEncounter` owns her teleport before it, and the
 * bind after).
 */
export interface Special {
  readonly kind: SpecialKind;
  /** From its end to the way out of the Shadow Realm and to her bind, where they differ from `SPECIAL_END_TICKS`. */
  readonly endTicks?: { readonly exit: number; readonly bind: number };
  start(fight: SpecialFight): void;
  /** Her turn, `age` ticks after the pulse, before the player moves. True once the special is over. */
  step(age: number, fight: SpecialFight): boolean;
  /** The end of the tick, after every hit of it has landed. */
  endTick?(ctx: Pick<EncounterContext, 'tickEvents' | 'world'>): void;
  /** What her charge bar shows, `age` ticks after the pulse: the ticks left of the time the player has. */
  charge(age: number): { readonly remaining: number; readonly total: number } | null;
  onNpcDefeated?(npcId: string, fight: SpecialFight): void;
  /** The player crossed between the realms. */
  onRealmChange?(shadowRealm: boolean, ctx: RealmChangeContext): void;
  /** Removes what it put in the arena. */
  clear(ctx: Pick<EncounterContext, 'despawnNpc'>): void;
  /** South-west tiles of standing 2×2 blockers. */
  blockers?(): readonly (readonly [x: number, y: number])[];
  seeds?(): readonly SeedVisual[];
}
