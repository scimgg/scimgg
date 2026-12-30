import type { ActorId } from '../../core/actors/types';
import type { EncounterContext, EncounterPartyMember } from '../../core/encounters/types';
import type { WorldState } from '../../core/WorldState';

/** The most simulated partners the fight holds beside the user: a full raid party. */
export const VERZIK_MAX_PARTNERS = 4;

/** A dead partner's body lies in the room through this many ticks after the lethal hit. */
const BODY_TICKS = 8;

/** A character in the room: alive, or a body still lying there. */
export type VerzikPlayer = Pick<EncounterPartyMember, 'id' | 'actor' | 'position'>;

/** What the fight has put on one character. A practice jump clears it. */
interface VerzikPlayerHazards {
  /** The first tick they may act again after a Phase 2 bounce. */
  stunUntil: number;
  /** An urnbomb hit them this tick (`PhaseTwoCombat.prepareNpcBand`). */
  ateUrnbomb: boolean;
  /** The web that binds them. */
  boundWeb: string | null;
  /** The first tick their Aranea boots can save them from another web. */
  araneaWebReadyAt: number;
  /** The tick their next tornado appears, once theirs has hit them. */
  tornadoRespawnAt: number | null;
  /** The first tick their tornado moves. */
  tornadoMovesAt: number;
  /** What their tornado's hit this tick heals her. */
  tornadoHeal: number;
  /** Their hitpoints on the tick before the power blast lands. */
  blastHpCap: number | null;
}

interface VerzikPlayerState extends VerzikPlayerHazards {
  /** The tick of the lethal hit. */
  diedTick: number | null;
}

function noHazards(): VerzikPlayerHazards {
  return {
    stunUntil: 0,
    ateUrnbomb: false,
    boundWeb: null,
    araneaWebReadyAt: 0,
    tornadoRespawnAt: null,
    tornadoMovesAt: 1,
    tornadoHeal: 0,
    blastHpCap: null,
  };
}

/** What Verzik's fight keeps about each character in it. */
export class VerzikPlayers {
  private readonly states = new Map<ActorId, VerzikPlayerState>();

  of(id: ActorId): VerzikPlayerState {
    let state = this.states.get(id);
    if (state === undefined) {
      state = { ...noHazards(), diedTick: null };
      this.states.set(id, state);
    }
    return state;
  }

  /** For a new run. */
  reset(): void {
    this.states.clear();
  }

  /** For a practice jump, which leaves the dead dead. */
  clearHazards(): void {
    for (const state of this.states.values()) Object.assign(state, noHazards());
  }

  /** Notes who has died by now, on `tick`: called wherever a tick's hits are in. */
  noteDeaths(world: Readonly<WorldState>, tick: number): void {
    for (const { id, alive } of world.getPlayers()) if (!alive) this.of(id).diedTick ??= tick;
  }

  /** How many ticks ago `id` died: 0 on the tick of the lethal hit, undefined while alive. */
  ticksDead({ id, actor }: Pick<VerzikPlayer, 'id' | 'actor'>, tick: number): number | undefined {
    return actor.alive ? undefined : tick - (this.of(id).diedTick ?? tick);
  }

  /** The last tick `id`'s body is in the room, once it has died. */
  bodyLastTick(id: ActorId): number | undefined {
    const { diedTick } = this.of(id);
    return diedTick === null ? undefined : diedTick + BODY_TICKS;
  }

  /** {@link livingPlayers}, and whoever died no more than `ticks` ago. */
  livingAndDying(ctx: Pick<EncounterContext, 'party' | 'tick' | 'world'>, ticks = BODY_TICKS): readonly VerzikPlayer[] {
    const living = livingPlayers(ctx);
    const dying = ctx.world
      .getPlayers()
      .filter((actor) => !living.some(({ id }) => id === actor.id))
      .filter((actor) => (this.ticksDead({ id: actor.id, actor }, ctx.tick) ?? 0) <= ticks)
      .map((actor) => ({ id: actor.id, actor, position: actor.position }));
    return dying.length === 0 ? living : [...living, ...dying];
  }
}

/** Everyone alive. With nobody left, the user, whose death ends the run on this tick. */
export function livingPlayers({ party }: Pick<EncounterContext, 'party'>): readonly EncounterPartyMember[] {
  const living = party.filter(({ actor }) => actor.alive);
  return living.length > 0 ? living : party.slice(0, 1);
}

/** One of `players` at random. A lone one is not rolled for, which keeps solo's rolls as they are. */
export function pickPlayer<P>(players: readonly P[], roll: () => number): P {
  return players.length === 1 ? players[0] : players[Math.floor(roll() * players.length)];
}
