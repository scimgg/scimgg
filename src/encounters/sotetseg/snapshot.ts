import type { ActorId } from '../../core/actors/types';
import type { Coordinate } from '../../types/simulation';
import { SOTETSEG_ROOM_CYCLE } from './constants';

/** The ticks between the hit that starts a maze and the teleport: the runner is chosen and he cannot be attacked. */
export interface SotetsegSummons {
  readonly runnerId: ActorId;
  readonly startedOn: number;
}

export interface SotetsegMaze {
  /** Who was sent below. Only they are shown the whole path. */
  readonly runnerId: ActorId;
  /** The tick everyone was moved to its start. */
  readonly startedOn: number;
  /** The safe tiles in walking order, in the arena; the runner's lie under them in the Shadow Realm. */
  readonly path: readonly Coordinate[];
  /** The arena tile over the one the runner stands on below, safe or not, which glows for everyone else. */
  readonly lit: Coordinate | null;
  /**
   * Every wrong tile the user has stepped on or run across in this maze, once each, where it was: in the arena or in the
   * Shadow Realm. Missing from recordings of `replayVersion` 1.
   */
  readonly mistakes?: readonly Coordinate[];
}

/** Who is in the Shadow Realm. They can still be there after the maze is over. */
export interface SotetsegBelow {
  readonly runnerId: ActorId;
  /** The tick they were moved there. */
  readonly arrivedOn: number;
}

/**
 * The white light over the view, as a maze begins and again as its runner leaves the Shadow Realm. The first is kept
 * until the words the runner reads on it have gone too.
 */
export interface SotetsegLight {
  /** Whom the maze chose. */
  readonly runnerId: ActorId;
  /** It is the runner's way back, which nobody else sees, rather than the start of the maze. */
  readonly isWayBack: boolean;
  /** The ticks it begins to rise on and to go on. */
  readonly risesOn: number;
  readonly fadesOn: number;
}

/** The room's clock on `tick`, from 1 to 4. Whether the maze is over is looked at on 4. */
export const sotetsegRoomTick = (tick: number, roomOffset: number): number =>
  ((tick + roomOffset) % SOTETSEG_ROOM_CYCLE) + 1;

export interface SotetsegHiddenPartner {
  readonly id: ActorId;
  readonly hidden: true;
}

export interface SotetsegPublicState {
  /** 1 to 3: one more than the mazes begun. */
  readonly phase: 1 | 2 | 3;
  /** Added to a tick, its place in the room's 4-tick cycle ({@link sotetsegRoomTick}). */
  readonly roomOffset: number;
  /** The first tick after the last practice jump: the renderer drops the replaced fight's earlier cues. */
  readonly cueCutBeforeTick?: number;
  readonly summons?: SotetsegSummons;
  readonly maze?: SotetsegMaze;
  readonly below?: SotetsegBelow;
  readonly light?: SotetsegLight;
  /** The partners the user cannot see: whoever is in the Shadow Realm is apart from everyone else. */
  readonly partners?: readonly SotetsegHiddenPartner[];
}

export type SotetsegVisuals = Record<string, never>;
