import { afterEach, describe, expect, it } from 'vitest';
import { setArenaConfig } from '../../core/constants';
import type { GameEvent } from '../../core/events/types';
import { type ReplayDisplayFrame, ReplayRecorder, type ReplayRecorderData } from '../../core/ReplayRecorder';
import { ReplaySafetyError } from '../../core/replaySafety';
import type { ReplayEffectContextNpc } from '../../render/core/replayEffectContext';
import { ReplayEffectIndex } from '../../render/core/replayEffectIndex';
import { queuedDeathFixture, recordCapacityFixture } from '../../test/helpers/replayCapacityFixture';
import type { Coordinate, NpcCrawlMovement, PartnerState } from '../../types/simulation';
import { MAX_REPLAY_FRAMES } from '../format/limits';
import { clipReplayData } from '../replayClip';
import { createReplayEffectContext } from '../replayClipContext';

afterEach(() => {
  setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
});

function roundTrip(data: ReplayRecorderData): ReplayRecorderData {
  const recorder = new ReplayRecorder();
  recorder.load(data);
  return recorder.exportData();
}

const CONTEXT_NPC_FIELDS = [
  'id',
  'npcTypeId',
  'archetypeId',
  'role',
  'alive',
  'position',
  'previousPosition',
  'movementPath',
  'crawlMovement',
  'facingAngle',
  'lockedFacing',
  'actionFacing',
  'combatTargetId',
  'size',
  'hp',
  'maxHp',
  'spawnTick',
  'despawnTick',
  'deathAnimationTick',
  'deathCause',
  'outline',
] as const satisfies readonly (keyof ReplayEffectContextNpc)[];

function crawlingFixture(): ReplayRecorderData {
  const baseline = recordCapacityFixture(6).exportData();
  const stationary = baseline.frames[0]!.state;
  const crawlMovement: NpcCrawlMovement = { from: [10, 10], to: [10, 11], startTick: 1 };
  return {
    ...baseline,
    frames: baseline.frames.map((frame, tick) => ({
      ...frame,
      events: [],
      state: {
        ...stationary,
        currentTick: tick,
        playerPreviousPosition: stationary.playerPosition,
        playerMovementPath: [],
        npcs: stationary.npcs.map((npc) => ({
          ...npc,
          position: (tick === 0 ? [10, 10] : [10, 11]) as Coordinate,
          previousPosition: (tick <= 1 ? [10, 10] : [10, 11]) as Coordinate,
          movementPath: undefined,
          crawlMovement: tick === 0 ? undefined : crawlMovement,
        })),
      },
    })),
  };
}

describe('replay effect context', () => {
  it("keeps only the indexed part of each earlier frame, and the clip's own frames whole", () => {
    const source = recordCapacityFixture(8).exportData();
    const clip = clipReplayData(source, { startFrame: 5, endFrame: 7 });
    const context = clip.frames[0]?.effectContext ?? [];

    expect(context.length).toBeGreaterThan(0);
    expect(context.at(-1)?.throughTick).toBe(source.frames[4]?.state.currentTick);
    for (const frame of context) {
      expect(Object.keys(frame.state).sort()).toEqual(
        [
          'currentTick',
          'npcs',
          'playerEquipment',
          'playerMovementPath',
          'playerPosition',
          'playerPreviousPosition',
          'primaryNpcPosition',
          'primaryNpcSize',
        ].sort(),
      );
      expect(frame).not.toHaveProperty('actions');
      for (const npc of frame.state.npcs) expect(CONTEXT_NPC_FIELDS).toEqual(expect.arrayContaining(Object.keys(npc)));
    }
    expect(clip.frames.slice(1).every((frame) => frame.effectContext === undefined)).toBe(true);
    expect(clip.frames[0]?.state).toBe(source.frames[5]?.state);
  });

  it('starts a new entry on the tick a queued death falls, so the actor history reads its fall', () => {
    const source = queuedDeathFixture(8);
    const context = createReplayEffectContext(source.frames, 6);
    // Killed on tick 2 and still standing through tick 3, the flare falls on tick 4 with nothing else changing.
    expect(context.map((frame) => [frame.state.currentTick, frame.throughTick])).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
    ]);
    expect(context[1]?.state.npcs.find((npc) => npc.id === 'flare')).toMatchObject({
      deathAnimationTick: 4,
      deathCause: 'detonated',
    });

    const original = new ReplayEffectIndex(source.frames);
    const clipped = new ReplayEffectIndex(roundTrip(clipReplayData(source, { startFrame: 6, endFrame: 7 })).frames);
    for (const [cycle, sinceCycle] of [
      [90, 60],
      [119, 90],
      [150, 120],
      [180, 150],
    ] as const) {
      const sample = (index: ReplayEffectIndex, throughFrameIndex: number) =>
        index.actors.sampler({ cycle, throughFrameIndex })(cycle, sinceCycle)('flare');
      expect(sample(clipped, 0)).toEqual(sample(original, 6));
    }
    expect(original.actors.sampler({ cycle: 119, throughFrameIndex: 6 })(119, 90)('flare')).toEqual([26, 30]);
    expect(original.actors.sampler({ cycle: 150, throughFrameIndex: 6 })(150, 120)('flare')).toBeNull();
  });

  it('extends an earlier clip context when re-clipped rather than rebuilding it', () => {
    const source = recordCapacityFixture(10).exportData();
    const first = roundTrip(clipReplayData(source, { startFrame: 4, endFrame: 9 }));
    const second = clipReplayData(first, { startFrame: 2, endFrame: 5 });
    const direct = clipReplayData(source, { startFrame: 6, endFrame: 9 });

    expect(second.frames[0]?.effectContext).toEqual(direct.frames[0]?.effectContext);
    expect(second.clip?.sourceStartFrame).toBe(6);
  });

  it("carries an older event shape into the context, and a load reads it in today's", () => {
    const baseline = recordCapacityFixture(4).exportData();
    const old: GameEvent = { type: 'inferno_clear_minions', eventId: 9000, tick: 1, npcTypeIds: [7699] };
    const source: ReplayRecorderData = {
      ...baseline,
      frames: baseline.frames.map((frame, index) =>
        index === 1 ? { ...frame, events: [...frame.events, old] } : frame,
      ),
    };

    const clip = clipReplayData(source, { startFrame: 2, endFrame: 3 });
    const recorder = new ReplayRecorder();
    recorder.load(clip);

    expect(clip.frames[0]?.effectContext?.flatMap(({ events }) => events)).toContainEqual(old);
    const loaded = recorder.getDisplayFrames()[0]?.effectContext?.flatMap(({ events }) => events) ?? [];
    expect(loaded).toContainEqual({ ...old, type: 'actor_presentations_removed' });
    expect(loaded.map((event) => event.type)).not.toContain('inferno_clear_minions');
  });

  it('refuses a context longer than the replay frame bound', () => {
    const [first] = recordCapacityFixture(1).exportData().frames;
    if (!first) throw new Error('Expected the fixture to record a frame');
    // A frame that moves every tick never coalesces.
    const frames: ReplayDisplayFrame[] = Array.from({ length: MAX_REPLAY_FRAMES + 2 }, (_, tick) => ({
      ...first,
      events: [],
      state: {
        ...first.state,
        currentTick: tick,
        playerPosition: [tick % 2, 0],
        playerPreviousPosition: [(tick + 1) % 2, 0],
      },
    }));

    expect(() => createReplayEffectContext(frames, MAX_REPLAY_FRAMES)).not.toThrow();
    expect(() => createReplayEffectContext(frames, MAX_REPLAY_FRAMES + 1)).toThrow(ReplaySafetyError);
  });
});

describe('simulated partners in the replay effect context', () => {
  /** Nothing moves but the partner, a step on ticks 3 and 4, and the hit that kills it on tick 6. */
  function partnerFixture(): ReplayRecorderData {
    const baseline = recordCapacityFixture(9).exportData();
    const stationary = baseline.frames[0]!.state;
    const steps: readonly Coordinate[] = [0, 0, 0, 1, 2, 2, 2, 2, 2].map((east) => [20 + east, 20]);
    return {
      ...baseline,
      frames: baseline.frames.map((frame, tick) => {
        const from = steps[Math.max(0, tick - 1)];
        const moved = from[0] !== steps[tick][0];
        const partner: PartnerState = {
          id: 'partner:1',
          roleId: 'mage',
          label: 'Mage',
          alive: tick < 6,
          ...(tick < 6 ? {} : { diedTick: 6 }),
          hp: tick < 6 ? 99 : 0,
          maxHp: 99,
          position: steps[tick],
          previousPosition: from,
          movementPath: moved ? [steps[tick]] : [],
          facingAngle: 1536,
          isMoving: moved,
          isRunning: false,
          equipment: { weapon: 4151 },
          activePrayer: null,
          attackTarget: null,
        };
        return {
          ...frame,
          events: [],
          state: {
            ...stationary,
            currentTick: tick,
            playerPreviousPosition: stationary.playerPosition,
            playerMovementPath: [],
            npcs: [],
            partners: [partner],
          },
        };
      }),
    };
  }

  it('carries them, and keeps apart the ticks on which only one of them moved or died', () => {
    const { frames } = partnerFixture();
    const context = createReplayEffectContext(frames, 8);
    expect(context.map((frame) => [frame.state.currentTick, frame.throughTick])).toEqual([
      [0, 2],
      [3, 3],
      [4, 4],
      [5, 5],
      [6, 7],
    ]);
    expect(context[1]?.state.partners).toEqual(frames[3]?.state.partners);
  });

  it('places a partner where the whole recording does, from before the cut on', () => {
    const source = partnerFixture();
    const whole = new ReplayEffectIndex(source.frames);
    const clip = new ReplayEffectIndex(roundTrip(clipReplayData(source, { startFrame: 5, endFrame: 8 })).frames);
    for (const cycle of [60, 105, 120, 135, 150]) {
      const at = (index: ReplayEffectIndex, throughFrameIndex: number) =>
        index.actors.sampler({ cycle: 170, throughFrameIndex })(cycle, 30)('partner:1');
      expect(at(whole, 5)).not.toBeNull();
      expect(at(clip, 0), `cycle ${cycle}`).toEqual(at(whole, 5));
    }
  });
});

describe('crawl replay effect context', () => {
  it('recorder clones the optional segment and retains it across both ticks without a special codec', () => {
    const source = crawlingFixture();
    const recorder = new ReplayRecorder();
    recorder.startRun(source.runConfig!);
    for (const frame of source.frames) recorder.recordFrame(frame.tick, frame.input, frame.state, frame.events);
    const recorded = recorder.exportData();
    const segment = source.frames[1]?.state.npcs[0]?.crawlMovement;
    expect(segment).toBeDefined();
    for (const tick of [1, 2]) {
      const copy = recorded.frames[tick]?.state.npcs[0]?.crawlMovement;
      expect(copy).toEqual(segment);
      expect(copy).not.toBe(segment);
      expect(copy?.from).not.toBe(segment?.from);
    }
    const imported = roundTrip(source);
    for (const tick of [1, 2]) expect(imported.frames[tick]?.state.npcs[0]?.crawlMovement).toEqual(segment);
  });

  it('does not coalesce an unfinished second tick even when previous position equals position', () => {
    const source = crawlingFixture();
    const context = createReplayEffectContext(source.frames, source.frames.length);
    expect(context.map((frame) => [frame.state.currentTick, frame.throughTick])).toEqual([
      [0, 0],
      [1, 1],
      [2, 2],
      [3, 5],
    ]);
    expect(context[2]?.state.npcs[0]?.crawlMovement).toEqual(source.frames[1]?.state.npcs[0]?.crawlMovement);
  });

  it('keeps a second-tick clip opening and historical crawl aim through reloading and reclipping', () => {
    const source = crawlingFixture();
    const clip = roundTrip(clipReplayData(source, { startFrame: 2, endFrame: 5 }));
    const segment = source.frames[1]?.state.npcs[0]?.crawlMovement;
    expect(clip.frames[0]?.state.npcs[0]?.crawlMovement).toEqual(segment);
    expect(clip.frames[0]?.effectContext?.at(-1)?.state.npcs[0]?.crawlMovement).toEqual(segment);
    const original = new ReplayEffectIndex(source.frames);
    const imported = new ReplayEffectIndex(clip.frames);
    const originalDestination = { cycle: 75, throughFrameIndex: 2 };
    const clipDestination = { cycle: 75, throughFrameIndex: 0 };
    for (const [cycle, expected] of [
      [45, [10, 10.25]],
      [60, [10, 10.5]],
      [75, [10, 10.75]],
    ] as const) {
      expect(original.actors.sampler(originalDestination)(cycle, 30)('yama')).toEqual(expected);
      expect(imported.actors.sampler(clipDestination)(cycle, 30)('yama')).toEqual(expected);
    }
    const reclipped = roundTrip(clipReplayData(clip, { startFrame: 1, endFrame: 3 }));
    expect(reclipped.frames[0]?.effectContext?.some((frame) => frame.state.currentTick === 2)).toBe(true);
    expect(
      new ReplayEffectIndex(reclipped.frames).actors.sampler({ cycle: 75, throughFrameIndex: 0 })(75, 30)('yama'),
    ).toEqual([10, 10.75]);
  });

  it('preserves the single-tick slide when a record has no segment', () => {
    const source = crawlingFixture();
    const legacy = roundTrip({
      ...source,
      frames: source.frames.map((frame) => ({
        ...frame,
        state: { ...frame.state, npcs: frame.state.npcs.map(({ crawlMovement: _crawl, ...npc }) => npc) },
      })),
    });
    const index = new ReplayEffectIndex(legacy.frames);
    const destination = { cycle: 75, throughFrameIndex: 2 };
    expect(index.actors.sampler(destination)(45, 30)('yama')).toEqual([10, 10.5]);
    expect(index.actors.sampler(destination)(75, 30)('yama')).toEqual([10, 11]);
    expect(legacy.frames[1]?.state.npcs[0]).not.toHaveProperty('crawlMovement');
  });
});
