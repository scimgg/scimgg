import type { EncounterPartyMember } from '../../core/encounters/types';
import type { Coordinate, MechanicsConfig } from '../../types/simulation';
import { OLM_ENTRANCE_Y } from './constants';
import { olmPlayerStart } from './controls';

/** The most simulated partners the fight holds beside the user. */
export const OLM_MAX_PARTNERS = 3;

/** How far east of the user's default start each slot's partner opens: in a row, the user second from the west. */
const PARTNER_START_OFFSETS = [1, -1, 2] as const;

/** Where the partner in `slot` stands when a run opens: beside the user, on their side of the Mystical Barrier. */
export function olmPartnerStart(slot: number, mechanics: Readonly<Partial<MechanicsConfig>>): Coordinate {
  const [x, y] = olmPlayerStart(mechanics);
  return [x + PARTNER_START_OFFSETS[slot - 1], y];
}

/**
 * A dead partner's body lies on the floor through this many ticks after the lethal hit (every recorded death). Until
 * it goes Olm still counts it, turns to it and attacks it.
 */
export const OLM_BODY_TICKS = 8;

/** A character as Olm sees it: alive, or a body still on the floor. */
export type OlmPlayer = Pick<EncounterPartyMember, 'id' | 'actor' | 'position'>;

/** What Olm has put on one character. A phase jump and the head's death clear it. */
interface OlmPlayerHazards {
  /** Ticks left of a Deep Burn, 0 without one (`stepDeepBurns`). */
  burnTicksRemaining: number;
  /** The tick a Deep Burn in flight lands and starts the burn. */
  deepBurnLandTick: number | null;
  /** An Acid Drip: pools are added after `castTick` through `endTick`. */
  acidDrip: { readonly castTick: number; readonly endTick: number } | null;
  /** Targeted Falling Crystals still to drop, the next on `nextTick`. */
  targetedCrystals: { readonly remaining: number; readonly nextTick: number } | null;
  /** A Flame Wall hit them this tick; the leap waits for their own turn (`finishFlameWallLeap`). */
  flameWallLeapDue: boolean;
}

/** What the fight keeps about one character. */
export interface OlmPlayerState extends OlmPlayerHazards {
  /** Deferred crossing after arriving on `[31..34, 32]` while moving (`p_arrivedelay`, 1-tick pause). */
  barrierPass: { readonly tick: number; readonly x: number } | null;
  /** The tick after a crossing (`b + 1`), when an idle player turns back to the Mystical Barrier. */
  barrierTurnTick: number | null;
  /** A dead partner's: the last tick its body is there ({@link OLM_BODY_TICKS}). */
  bodyLastTick: number | null;
}

function noHazards(): OlmPlayerHazards {
  return {
    burnTicksRemaining: 0,
    deepBurnLandTick: null,
    acidDrip: null,
    targetedCrystals: null,
    flameWallLeapDue: false,
  };
}

export function createOlmPlayerState(): OlmPlayerState {
  return { ...noHazards(), barrierPass: null, barrierTurnTick: null, bodyLastTick: null };
}

export function clearOlmPlayerHazards(state: OlmPlayerState): void {
  Object.assign(state, noHazards());
}

/**
 * Whoever is past the Mystical Barrier: anyone still south of it is not in the fight. With nobody past it (a
 * practice phase jump made outside), everyone, so that the fight has someone to act on.
 */
export function inOlmRoom<P extends Pick<OlmPlayer, 'position'>>(players: readonly P[]): readonly P[] {
  const inside = players.filter(({ position }) => position[1] >= OLM_ENTRANCE_Y);
  return inside.length > 0 ? inside : players;
}
