import { type Coordinate, OSRS_TICK_MS } from '../../types/simulation';
import type { StartPositionPreparation } from '../../types/startPositionPreparation';
import { type PlayerVisualState, PlayerVisualTracker } from './interpolation';
import type { PlayerMotionFacts } from './playerMotionFacts';
import { recordedPlayerVisual } from './replayPresentation';

/** Whether a player's playing clip holds its walking or running steps back. */
export interface PlayerMovementBlock {
  readonly blocksRunning: boolean;
  readonly blocksWalking: boolean;
}

export const NO_MOVEMENT_BLOCK: PlayerMovementBlock = { blocksRunning: false, blocksWalking: false };

/** One frame of the 3D view's clock: the same for every player drawn in it. */
export interface PlayerMotionClock {
  readonly currentTick: number;
  readonly timelineKey: string;
  readonly paused: boolean;
  /** How far (0..1) into the tick after `currentTick`'s commit the frame is. */
  readonly tickProgress: number;
  readonly tickIntervalMs: number;
  /** Wall time since the previous frame, live. */
  readonly deltaMs: number;
  readonly speedMultiplier: number;
  /** The recorded frame shown; absent live. */
  readonly replay?: {
    readonly frameIndex: number;
    /** `ReplayFrameStore.getSeekRevision`: a new one places the player as recorded, however near the last frame. */
    readonly seekRevision: number;
  };
  /** The tick is shown finished (`SceneArrival`): players stand where it left them until the next one. */
  readonly settled?: boolean;
  /** A frame of a run restored from a recording, until live play carries on from it. */
  readonly restored?: { readonly firstFrame: boolean; readonly held: boolean };
}

export interface PlayerMotionFrame {
  readonly visual: PlayerVisualState;
  /** The player was placed on its tile without walking there. */
  readonly teleported: boolean;
  /** Recorded time this frame moved the replay on by; 0 on a seek, and live. */
  readonly replayDeltaMs: number;
}

/**
 * Moves one player's body in the 3D view: feeds its `PlayerVisualTracker` the simulation's ticks and
 * advances it by the view's clock. Every player drawn has one of its own, and it is never told whose it
 * is: anything only some players have (the countdown walk) is an input the others leave out.
 */
export class PlayerMotion {
  private readonly tracker: PlayerVisualTracker;
  private lastTick: number;
  /** Drives the snap on a same-tick timeline swap. */
  private lastTimelineKey: string | undefined;
  private lastReplayFrame: { readonly timeMs: number; readonly seekRevision: number } | null = null;
  /** The countdown positioning step last fed to the tracker, so each is walked exactly once. */
  private lastPreparation: Pick<StartPositionPreparation, 'boundary' | 'sequence'> | null = null;
  /** The simulation tile last observed, to see the player placed without a tick. */
  private lastTile: Readonly<Coordinate>;

  constructor({ tile, facing }: PlayerMotionFacts, currentTick: number) {
    this.tracker = new PlayerVisualTracker(tile[0], tile[1]);
    this.tracker.facingAngle = facing;
    this.lastTick = currentTick;
    this.lastTile = [tile[0], tile[1]];
  }

  /** `movementBlock` is that of the clip the last frame left the player playing. */
  advance(
    clock: PlayerMotionClock,
    facts: PlayerMotionFacts,
    movementBlock: PlayerMovementBlock,
    preparation: StartPositionPreparation | null = null,
  ): PlayerMotionFrame {
    const { tracker } = this;
    const { currentTick, replay, restored, tickProgress } = clock;
    const held = clock.paused || clock.settled === true;
    const { tile, facing, forcedMove } = facts;
    const place = (at: readonly [number, number], angle: number) => {
      tracker.reset(at[0], at[1]);
      tracker.facingAngle = angle;
    };

    const tickDelta = currentTick - this.lastTick;
    // A timeline swap (live ↔ replay, Take Over, scene load) can land on the
    // SAME tick number, so tickDelta alone misses it and the tracker would
    // keep sliding along the previous timeline's queued path. Treat it like a
    // rewind: snap to the new timeline's position/facing.
    const timelineChanged = this.lastTimelineKey !== undefined && this.lastTimelineKey !== clock.timelineKey;
    this.lastTimelineKey = clock.timelineKey;
    const recorded = replay ? recordedPlayerVisual(facts, tickProgress) : null;
    let replayDeltaMs = 0;
    let { path } = facts;
    let snapped = false;
    /**
     * Placed as far into the displayed tick's movement as the clock is, with only the rest of its route
     * left to walk. A tick already over is not walked again from the tile it ended on.
     */
    const cutToTick = () => {
      const over = held || tickProgress >= 1;
      const cut = over ? null : recordedPlayerVisual(facts, tickProgress);
      if (cut) {
        place(cut.position, tickProgress === 0 ? facing : cut.facingAngle);
        path = path.slice(Math.floor(tickProgress * path.length));
      } else {
        place(tile, facing);
        tracker.lastProcessedTick = currentTick;
      }
      snapped = true;
    };
    if (replay && recorded) {
      const timeMs = (replay.frameIndex + tickProgress) * OSRS_TICK_MS;
      const previous = this.lastReplayFrame;
      if (
        !previous ||
        timeMs < previous.timeMs ||
        timelineChanged ||
        tickDelta > 1 ||
        previous.seekRevision !== replay.seekRevision
      ) {
        place(recorded.position, tickProgress === 0 ? facing : recorded.facingAngle);
        path = path.slice(Math.floor(tickProgress * path.length));
      } else {
        replayDeltaMs = timeMs - previous.timeMs;
      }
      this.lastReplayFrame = { timeMs, seekRevision: replay.seekRevision };
    } else if (restored?.firstFrame) {
      place(restored.held ? tile : facts.previousTile, facing);
      tracker.lastProcessedTick = restored.held ? currentTick : currentTick - 1;
    } else if (
      held ||
      // The next tick of what is drawn, on a timeline of its own (Watch stepping on from the live fight
      // to its recorded frame), is walked on to from here.
      (timelineChanged && !(tickDelta === 1 && tracker.routeEndsOn(facts.previousTile))) ||
      // A rewind onto the tile the in-flight step is already heading for (a restart where the player
      // stands) lets that step finish rather than jumping the model there.
      (tickDelta < 0 && !tracker.routeEndsOn(tile)) ||
      tickDelta > 8
    ) {
      cutToTick();
    } else if (tickDelta > 1) {
      tracker.lastProcessedTick = currentTick - 1;
    }
    this.lastTick = currentTick;
    if (!replay) this.lastReplayFrame = null;

    // Countdown positioning moves the player while the tick stays 0, which the tick test below
    // never sees. A step seen on a frame that snapped the tracker is already in that snap.
    const seen = this.lastPreparation;
    if (preparation && (preparation.boundary !== seen?.boundary || preparation.sequence > seen.sequence)) {
      this.lastPreparation = { boundary: preparation.boundary, sequence: preparation.sequence };
      if (!snapped) tracker.enqueueSteps(preparation.step.stepTiles, preparation.step.isRunning);
    }

    // The sim can also place the player without a tick: a restart from a run still on tick 0 (its
    // countdown or landing), or a tick-zero setup edit that moves the start. The tick test below
    // never sees those, so the same unwalked-placement rule runs on the tile changing. A countdown
    // step is not one: its route is queued above (its descriptor arrives no later than its state).
    const placedWithoutTick =
      !replay &&
      !snapped &&
      currentTick === tracker.lastProcessedTick &&
      (tile[0] !== this.lastTile[0] || tile[1] !== this.lastTile[1]);
    this.lastTile = [tile[0], tile[1]];

    let teleported = false;
    if (currentTick !== tracker.lastProcessedTick) {
      tracker.enqueueTickMovement(currentTick, path, facts.running);
      // A forced move glides through the rest of its tick instead of snapping.
      if (forcedMove) tracker.startForcedMove(forcedMove.to, (1 - tickProgress) * OSRS_TICK_MS, forcedMove.stumble);
      teleported = tracker.snapToUnwalkedPlacement(tile, facing);
      if (path.length === 0) tracker.setTargetAngle(facing);
      tracker.setInteracting(facts.attacking);
      tracker.setForcedFacingAngle(facts.attacking ? facing : null);
    } else if (placedWithoutTick) {
      teleported = tracker.snapToUnwalkedPlacement(tile, facing);
    }

    tracker.setPrimaryAnimBlocking(movementBlock.blocksRunning, movementBlock.blocksWalking);

    // A replay step can start before the forced move does, so its pose comes from the playhead.
    // Turning still runs on the step's time.
    if (recorded && forcedMove) {
      tracker.advance(replayDeltaMs, 1);
      tracker.syncForcedMove(recorded.position, forcedMove.to, (1 - tickProgress) * OSRS_TICK_MS, forcedMove.stumble);
    }
    const visual = replay
      ? tracker.advance(forcedMove ? 0 : replayDeltaMs, 1)
      : tracker.advance(
          restored?.firstFrame && !restored.held ? tickProgress * clock.tickIntervalMs : clock.deltaMs,
          clock.speedMultiplier,
        );
    return { visual, teleported, replayDeltaMs };
  }
}
