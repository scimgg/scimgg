import { describe, expect, it } from 'vitest';
import { OSRS_TICK_MS } from '../../../types/simulation';
import { moved, partnerState, stood } from '../../partner/__tests__/partnerFixtures';
import { NO_MOVEMENT_BLOCK, PlayerMotion, type PlayerMotionClock } from '../playerMotion';
import { partnerMotionFacts } from '../playerMotionFacts';
import { recordedPlayerVisual } from '../replayPresentation';

const START = partnerState({ position: [10, 10], facingAngle: 512 });
const RUN = moved(
  START,
  [
    [11, 10],
    [12, 10],
  ],
  1536,
);

describe('a player in a replay', () => {
  const NORTH = moved(
    RUN,
    [
      [12, 11],
      [12, 12],
    ],
    1024,
  );
  const ticks = [START, RUN, NORTH, stood(NORTH)].map(partnerMotionFacts);

  /** Moves one player by the playhead, as the viewport does. */
  function replay() {
    const motion = new PlayerMotion(ticks[0], 0);
    let seekRevision = 0;
    const show = (playheadMs: number) => {
      const frameIndex = Math.min(ticks.length - 1, Math.floor(playheadMs / OSRS_TICK_MS));
      const clock: PlayerMotionClock = {
        currentTick: frameIndex,
        timelineKey: 'replay',
        paused: false,
        tickProgress: playheadMs / OSRS_TICK_MS - frameIndex,
        tickIntervalMs: OSRS_TICK_MS,
        deltaMs: 16,
        speedMultiplier: 1,
        replay: { frameIndex, seekRevision },
      };
      return motion.advance(clock, ticks[frameIndex], NO_MOVEMENT_BLOCK).visual;
    };
    return {
      play: show,
      seek: (playheadMs: number) => {
        seekRevision++;
        return show(playheadMs);
      },
    };
  }

  it.each([
    { way: 'reached directly', from: [] },
    { way: 'stepped forward to', from: [0] },
    { way: 'stepped back to', from: [1200] },
    { way: 'stepped past and back to', from: [0, 600, 1200] },
    { way: 'scrubbed to', from: [1200, 0, 300, 1700, 500] },
  ])('stands where the tick recorded it when $way', ({ from }) => {
    const view = replay();
    for (const playheadMs of from) view.seek(playheadMs);
    const { position, facingAngle } = view.seek(600);
    expect(position).toEqual([10, 10]);
    expect(position).toEqual(recordedPlayerVisual(ticks[1], 0).position);
    expect(facingAngle).toBe(1536);

    // Playing on from there runs the recorded route, already facing along it.
    for (let playheadMs = 620; playheadMs < 1200; playheadMs += 20)
      expect(view.play(playheadMs).position[0], `at ${playheadMs} ms`).toBeCloseTo(
        10 + Math.min(2, ((playheadMs - 600) / 20) * (8 / 128)),
      );
  });

  it('is not placed anew by playing across the ticks', () => {
    const view = replay();
    let last = view.seek(0);
    let turned = false;
    for (let playheadMs = 20; playheadMs < 2400; playheadMs += 20) {
      const next = view.play(playheadMs);
      const step = Math.max(...next.position.map((value, axis) => Math.abs(value - last.position[axis])));
      // A run's 8 units a cycle, or the 16 of one catching up after a turn slowed it.
      expect(step, `at ${playheadMs} ms`).toBeLessThanOrEqual(16 / 128);
      const turn = (next.facingAngle - last.facingAngle) & 2047;
      // 32 a cycle; rounding can put two cycles in one frame.
      expect(Math.min(turn, 2048 - turn), `at ${playheadMs} ms`).toBeLessThanOrEqual(64);
      turned ||= turn !== 0;
      last = next;
    }
    expect(turned).toBe(true);
    expect(last.position).toEqual([12, 12]);
  });
});

describe('a live player when the game speed changes mid-step', () => {
  const FRAME_MS = 20;

  /** Its place and facing by game time (ms into the tick), the speed going from `before` to `after` at 200. */
  function watch(tick: typeof START, before: number, after: number): Map<number, unknown> {
    const motion = new PlayerMotion(partnerMotionFacts(START), 0);
    const seen = new Map<number, unknown>();
    let elapsedMs = 0;
    for (let gameMs = 0; gameMs < OSRS_TICK_MS; ) {
      const speedMultiplier = gameMs < 200 ? before : after;
      const tickIntervalMs = OSRS_TICK_MS / speedMultiplier;
      elapsedMs += FRAME_MS;
      gameMs += FRAME_MS * speedMultiplier;
      const { visual } = motion.advance(
        {
          currentTick: 1,
          timelineKey: 'live',
          paused: false,
          tickProgress: Math.min(1, elapsedMs / tickIntervalMs),
          tickIntervalMs,
          deltaMs: FRAME_MS,
          speedMultiplier,
        },
        partnerMotionFacts(tick),
        NO_MOVEMENT_BLOCK,
      );
      seen.set(gameMs, { position: visual.position, facingAngle: visual.facingAngle });
    }
    return seen;
  }

  it.each([
    {
      name: 'running west',
      tick: moved(
        START,
        [
          [9, 10],
          [8, 10],
        ],
        512,
      ),
      at400: { position: [8.75, 10], facingAngle: 512 },
    },
    {
      name: 'turning round',
      tick: stood(START, { facingAngle: 1536 }),
      at400: { position: [10, 10], facingAngle: 1152 },
    },
  ])('carries on from where it is, by game time: $name', ({ tick, at400 }) => {
    const steady = watch(tick, 1, 1);
    expect(steady.get(400)).toEqual(at400);
    for (const [before, after] of [
      [1, 2],
      [2, 1],
      [1, 0.5],
    ]) {
      let compared = 0;
      for (const [gameMs, shown] of watch(tick, before, after)) {
        if (!steady.has(gameMs)) continue;
        expect(shown, `${before} to ${after} times speed, at ${gameMs} ms`).toEqual(steady.get(gameMs));
        compared++;
      }
      expect(compared).toBeGreaterThan(15);
    }
  });
});

describe('a live player when the timeline is replaced', () => {
  // The last tick of a lesson's quiet seek walked it here: the state shown has that tick's movement on it.
  const NORTH = moved(
    START,
    [
      [10, 11],
      [10, 12],
    ],
    1024,
  );
  const TICK = 13;

  function player() {
    const motion = new PlayerMotion(partnerMotionFacts(START), TICK - 1);
    return (clock: Partial<PlayerMotionClock>, tick = NORTH) => {
      const { visual } = motion.advance(
        {
          currentTick: TICK,
          timelineKey: 'preview',
          paused: false,
          tickProgress: 1,
          tickIntervalMs: OSRS_TICK_MS,
          deltaMs: 20,
          speedMultiplier: 1,
          ...clock,
        },
        partnerMotionFacts(tick),
        NO_MOVEMENT_BLOCK,
      );
      return { position: visual.position, facingAngle: visual.facingAngle, moving: visual.isVisuallyMoving };
    };
  }
  const STANDING = { position: [10, 12], facingAngle: 1024, moving: false };

  it('stands where a finished tick left it, and does not walk that tick again', () => {
    const show = player();
    show({});
    for (let frame = 0; frame < 40; frame++) expect(show({ timelineKey: 'example' })).toEqual(STANDING);
  });

  it('stands while the tick is shown finished, then walks the next one from there', () => {
    const show = player();
    // A cut from any tick: a seek among frames of one timeline, or a new one.
    show({ currentTick: 4 }, stood(START));
    for (let frame = 0; frame < 40; frame++) expect(show({ settled: true })).toEqual(STANDING);
    const next = moved(NORTH, [[10, 13]], 1024);
    let last = 12;
    for (let elapsedMs = 20; elapsedMs <= 800; elapsedMs += 20) {
      const { position } = show({ currentTick: TICK + 1, tickProgress: Math.min(1, elapsedMs / OSRS_TICK_MS) }, next);
      expect(position[1] - last, `at ${elapsedMs} ms`).toBeGreaterThanOrEqual(0);
      expect(position[1] - last, `at ${elapsedMs} ms`).toBeLessThanOrEqual(4 / 128);
      last = position[1];
    }
    expect(last).toBe(13);
  });

  it.each([0, 0.25, 0.75])('carries on through a tick replaced %s of the way into it', (tickProgress) => {
    const show = player();
    show({ currentTick: 4 }, stood(START));
    const { position } = recordedPlayerVisual(partnerMotionFacts(NORTH), tickProgress);
    let last = show({ timelineKey: 'example', tickProgress, deltaMs: 0 }).position[1];
    expect(last).toBeCloseTo(position[1]);
    for (let frame = 0; frame < 80; frame++) {
      const y = show({ timelineKey: 'example', tickProgress: 1 }).position[1];
      expect(y).toBeGreaterThanOrEqual(last);
      last = y;
    }
    expect(last).toBe(12);
  });

  it('walks on, turning, to the next tick shown on a timeline of its own', () => {
    const show = player();
    show({ settled: true });
    const east = moved(NORTH, [[11, 12]], 1536);
    const first = show({ currentTick: TICK + 1, timelineKey: 'frame', tickProgress: 0.02 }, east);
    expect(first.position[0]).toBeLessThan(10.1);
    // From where it faced, a client cycle's turn at a time.
    expect(first.facingAngle).toBe(1024 + 32);
  });
});
