import { describe, expect, it } from 'vitest';
import type { CacheInfo } from '../../../rs/cache/CacheInfo';
import { SeqType } from '../../../rs/config/seqtype/SeqType';
import { type PrimarySpec, ReplayPrimaryIndex } from '../../core/replayPrimaryIndex';
import type {
  AnimClipRef,
  FrameClipRef,
  NpcAnimationSet,
  NpcAnimationUpdateInput,
  NpcAnimModelAdapter,
} from '../animationTypes';
import { CLIENT_TICK_MS } from '../animationTypes';
import { NpcAnimationController, npcPrimarySpec } from '../NpcAnimationController';

const TEST_CACHE_INFO: CacheInfo = {
  name: 'test',
  game: 'oldschool',
  environment: 'test',
  revision: 0,
  timestamp: '1970-01-01T00:00:00.000Z',
  size: 0,
};

function createFrameClip(id: string, frameIds: number[], frameLengths: number[]): FrameClipRef {
  const seqId = frameIds[0] ?? 0;
  const seqType = new SeqType(seqId, TEST_CACHE_INFO);
  seqType.frameIds = [...frameIds];
  seqType.frameLengths = [...frameLengths];

  return {
    kind: 'frame',
    id,
    seqId,
    seqType,
    frameIds,
    frameLengths,
  };
}

function createMockAnimSet(): NpcAnimationSet {
  return {
    idle: createFrameClip('idle', [0], [1]),
    walk: createFrameClip('walk', [1], [1]),
    attack: createFrameClip('attack', [2, 3], [2, 2]),
    turnLeft: createFrameClip('turnLeft', [4, 5, 6], [1, 1, 1]),
    turnRight: createFrameClip('turnRight', [7, 8, 9], [1, 1, 1]),
  };
}

function createMockAdapter(): NpcAnimModelAdapter {
  return {
    resetPose: () => {},
    applyFrame: () => {},
    applyFrameInterleaved: () => {},
    applySkeletal: () => {},
    resize: () => {},
    commitPose: () => {},
  };
}

function makeInput(overrides: Partial<NpcAnimationUpdateInput> = {}): NpcAnimationUpdateInput {
  return {
    deltaMs: CLIENT_TICK_MS,
    speedMultiplier: 1,
    turn: { isTurning: false, turnDeltaSigned: 0 },
    movement: { isMoving: false },
    ...overrides,
  };
}

describe('NpcAnimationController', () => {
  it.each([
    [true, 100 + 7],
    [false, 200],
  ])('carries the base clock over a pose change only with keepsBasePhase (%s)', (keepsBasePhase, frame) => {
    const frames = (first: number) => Array.from({ length: 10 }, (_, index) => first + index);
    const ones = Array<number>(10).fill(1);
    const animationSet = {
      idle: createFrameClip('idle', frames(0), ones),
      walk: createFrameClip('walk', keepsBasePhase ? frames(100) : frames(200), ones),
      keepsBasePhase,
    };
    const controller = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });
    for (let i = 0; i < 6; i++) controller.update(makeInput());
    controller.update(makeInput({ movement: { isMoving: true } }));
    const state = controller.getFrameState();
    expect(state?.seqType.frameIds[state.currentFrameIndex]).toBe(frame);
  });

  it('reports each sequence frame in order when an attack reuses pose frames', () => {
    const attack = createFrameClip('attack', [10, 11, 12, 13, 14, 12, 13], [1, 1, 1, 1, 1, 1, 1]);
    const controller = new NpcAnimationController({ animationSet: { attack }, modelAdapter: createMockAdapter() });
    controller.triggerAttack();
    controller.update(makeInput({ deltaMs: 0 }));
    const frames = attack.frameIds.map(() => {
      const frame = controller.getFrameState()?.currentFrameIndex;
      controller.update(makeInput());
      return frame;
    });
    expect(frames).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it.each(['loop', 'loopFrameStep'] as const)('restores the canonical %s base phase directly', (idlePlayMode) => {
    const idle = createFrameClip('idle', [100, 101, 102], [2, 3, 5]);
    idle.seqType.frameStep = 2;
    const animationSet = { idle, idlePlayMode };
    const reference = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });
    const sought = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });
    for (let cycle = 0; cycle < 21; cycle++) reference.update(makeInput());
    reference.update(makeInput({ deltaMs: 10 }));
    sought.restoreBaseAt(21.5, false);
    sought.update(makeInput({ deltaMs: 0 }));
    expect(sought.getFrameState()).toEqual(reference.getFrameState());
    expect(sought.getFrameState()?.currentFrameIndex).toBe(idlePlayMode === 'loop' ? 0 : 2);
    expect(sought['tickRemainderMs']).toBe(10);
  });

  it('plays held time on an ordinary idle only, leaving clips, a scripted idle and the update clock', () => {
    const idle = createFrameClip('idle', [100, 101, 102], [2, 3, 5]);
    const attack = createFrameClip('attack', [200, 201, 202], [4, 4, 4]);
    /** The frame shown after `heldCycles` of hold half a cycle in, and on each of the 8 cycles after GO. */
    const play = (heldCycles: number, scriptedIdle: boolean, clip?: FrameClipRef) => {
      const controller = new NpcAnimationController({
        animationSet: { idle, scriptedIdle },
        modelAdapter: createMockAdapter(),
      });
      if (clip) controller.triggerAttack({ clip });
      controller.update(makeInput({ deltaMs: 0 }));
      controller.update(makeInput({ deltaMs: 10 }));
      for (let cycle = 0; cycle < heldCycles; cycle++) controller.advanceHeldIdle(CLIENT_TICK_MS);
      const held = controller.getFrameState()?.currentFrameIndex;
      expect(controller['tickRemainderMs']).toBe(10);
      const afterGo = Array.from({ length: 8 }, () => {
        controller.update(makeInput());
        return controller.getFrameState()?.currentFrameIndex;
      });
      return { held, afterGo };
    };

    // An ordinary idle plays on through the hold.
    expect(play(0, false).held).toBe(0);
    expect(play(5, false).held).toBe(2);
    // A clip playing over it, and a scripted idle, carry on after GO exactly as without the hold.
    expect(play(5, false, attack)).toEqual(play(0, false, attack));
    expect(play(5, true)).toEqual(play(0, true));
  });

  it('restores a corpse at its local death age without updating intermediate poses', () => {
    const animationSet = { ...createMockAnimSet(), death: createFrameClip('death', [100, 101, 102], [20, 20, 20]) };
    const reference = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });
    reference.triggerDeath();
    for (let cycle = 0; cycle < 45; cycle++) reference.update(makeInput());
    reference.update(makeInput({ deltaMs: 10 }));
    let commits = 0;
    const sought = new NpcAnimationController({
      animationSet,
      modelAdapter: {
        ...createMockAdapter(),
        commitPose() {
          commits++;
        },
      },
    });
    sought.restoreDeathAt(45.5);
    expect(commits).toBe(0);
    sought.update(makeInput({ deltaMs: 0 }));
    expect(sought.getFrameState()).toEqual(reference.getFrameState());
    expect(sought.getActiveState()).toBe('death');
    expect(commits).toBe(1);
  });

  describe('a set with no idle clip', () => {
    function recordingAdapter() {
      const poses: (number | 'rest')[] = [];
      let pending: number | 'rest' = 'rest';
      const adapter: NpcAnimModelAdapter = {
        ...createMockAdapter(),
        resetPose: () => {
          pending = 'rest';
        },
        applyFrame: (frameId) => {
          pending = frameId;
        },
        commitPose: () => {
          poses.push(pending);
        },
      };
      return { adapter, poses };
    }

    it('rests unanimated with nothing playing, plays one-shot and walk clips, then returns to rest', () => {
      const attack = createFrameClip('attack', [20, 21], [2, 2]);
      const walk = createFrameClip('walk', [30], [1]);
      const { adapter, poses } = recordingAdapter();
      const controller = new NpcAnimationController({ animationSet: { attack, walk }, modelAdapter: adapter });

      controller.update(makeInput());
      expect(controller.getFrameState()).toBeNull();
      expect(controller.getAnimationHeightOffset()).toBe(0);
      // Already at rest: nothing to rebuild.
      expect(poses).toEqual([]);

      controller.triggerAttack();
      controller.update(makeInput({ deltaMs: 0 }));
      expect(controller.getFrameState()).toMatchObject({ seqId: 20, currentFrameIndex: 0 });
      for (let cycle = 0; cycle < 4; cycle++) controller.update(makeInput());
      expect(controller.getFrameState()).toBeNull();
      expect(controller.getActiveState()).toBe('idle');

      controller.update(makeInput({ movement: { isMoving: true } }));
      expect(controller.getActiveState()).toBe('walk');
      controller.update(makeInput());
      expect(controller.getFrameState()).toBeNull();
      expect(poses).toEqual([20, 21, 'rest', 30, 'rest']);
    });

    it('holds a restored primary that never retires and drops it back to rest on reset', () => {
      const spawn = createFrameClip('spawn', [40, 41, 42], [2, 3, 5]);
      const { adapter, poses } = recordingAdapter();
      const controller = new NpcAnimationController({ animationSet: { spawn }, modelAdapter: adapter });
      controller.restorePrimaryAt({
        clip: spawn,
        duration: Number.POSITIVE_INFINITY,
        elapsedTicks: 4,
        delayClientTicks: 0,
        remainderMs: 0,
      });
      controller.update(makeInput({ deltaMs: 0 }));
      expect(controller.getFrameState()).toMatchObject({ seqId: 40, currentFrameIndex: 1 });
      for (let cycle = 0; cycle < 30; cycle++) controller.update(makeInput());
      expect(controller.getFrameState()).toMatchObject({ seqId: 40, currentFrameIndex: 2 });

      controller.reset();
      controller.update(makeInput());
      expect(poses).toEqual([41, 42, 'rest']);
    });
  });

  describe('a set that holds its finished clips', () => {
    it('keeps a finished attack on its last frame instead of returning to the idle', () => {
      const idle = createFrameClip('idle', [60], [1]);
      const attack = createFrameClip('attack', [20, 21], [2, 2]);
      const held = new NpcAnimationController({
        animationSet: { idle, attack, holdFinishedClips: true },
        modelAdapter: createMockAdapter(),
      });
      const plain = new NpcAnimationController({ animationSet: { idle, attack }, modelAdapter: createMockAdapter() });
      for (const controller of [held, plain]) {
        controller.triggerAttack();
        controller.update(makeInput({ deltaMs: 0 }));
        for (let cycle = 0; cycle < 10; cycle++) controller.update(makeInput());
      }
      expect(held.getFrameState()).toMatchObject({ seqId: 20, currentFrameIndex: 1 });
      expect(held.getActiveState()).toBe('attack');
      expect(plain.getFrameState()).toMatchObject({ seqId: 60 });
    });

    it('lets any new clip replace the held clip, whatever its priority', () => {
      const attack = createFrameClip('attack', [20, 21], [2, 2]);
      attack.seqType.forcedPriority = 10;
      const defend = createFrameClip('defend', [50, 51], [2, 2]);
      defend.seqType.forcedPriority = 1;
      const controller = new NpcAnimationController({
        animationSet: { attack, holdFinishedClips: true },
        modelAdapter: createMockAdapter(),
      });
      controller.triggerAttack();
      controller.update(makeInput({ deltaMs: 0 }));
      // Still playing: the lower-priority clip loses.
      controller.triggerAttack({ clip: defend });
      controller.update(makeInput());
      expect(controller.getFrameState()).toMatchObject({ seqId: 20 });
      for (let cycle = 0; cycle < 10; cycle++) controller.update(makeInput());
      expect(controller.getFrameState()).toMatchObject({ seqId: 20, currentFrameIndex: 1 });
      // Played out and held: it no longer contends.
      controller.triggerAttack({ clip: defend });
      controller.update(makeInput());
      expect(controller.getFrameState()).toMatchObject({ seqId: 50 });
    });
  });

  describe('a looping attack clip (`loops`)', () => {
    function loopingClips() {
      const idle = createFrameClip('idle', [60], [1]);
      // Loops its last two frames (frameStep 2), at priority 4.
      const hold = { ...createFrameClip('hold', [20, 21, 22], [2, 2, 2]), loops: true };
      hold.seqType.frameStep = 2;
      hold.seqType.forcedPriority = 4;
      const lower = createFrameClip('lower', [30, 31], [2, 2]);
      lower.seqType.forcedPriority = 3;
      const release = createFrameClip('release', [40, 41], [2, 2]);
      release.seqType.forcedPriority = 6;
      return { animationSet: { idle, attack: hold, attackClips: { hold, lower, release } }, hold, lower, release };
    }

    it('loops per its frameStep instead of ending, keeps out lower clips, and gives way to a higher one', () => {
      const { animationSet, lower, release } = loopingClips();
      const controller = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });
      controller.triggerAttack();
      controller.update(makeInput({ deltaMs: 0 }));
      const frames: number[] = [];
      for (let cycle = 0; cycle < 14; cycle++) {
        frames.push(controller.getFrameState()?.currentFrameIndex ?? -1);
        controller.update(makeInput());
      }
      // The intro once, then frames 1 and 2 over and over; never back to the idle.
      expect(frames).toEqual([0, 0, 1, 1, 2, 2, 1, 1, 2, 2, 1, 1, 2, 2]);
      expect(npcPrimarySpec(animationSet.attack).duration).toBe(Number.POSITIVE_INFINITY);
      controller.triggerAttack({ clip: lower });
      controller.update(makeInput());
      expect(controller.getFrameState()).toMatchObject({ seqId: 20 });
      controller.triggerAttack({ clip: release });
      controller.update(makeInput());
      expect(controller.getFrameState()).toMatchObject({ seqId: 40, currentFrameIndex: 0 });
      for (let cycle = 0; cycle < 4; cycle++) controller.update(makeInput());
      expect(controller.getFrameState()).toMatchObject({ seqId: 60 });
    });

    it('restores a replay seek into its loop on the live frame', () => {
      const { animationSet, hold } = loopingClips();
      const live = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });
      const sought = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });
      const timeline = new ReplayPrimaryIndex<PrimarySpec<AnimClipRef>, AnimClipRef>([
        { frameIndex: 0, tick: 0, value: npcPrimarySpec(hold) },
      ]);
      live.triggerAttack();
      live.update(makeInput({ deltaMs: 0 }));
      for (let cycle = 1; cycle <= 40; cycle++) {
        live.update(makeInput());
        sought.restorePrimaryAt(timeline.sample({ cycle, throughFrameIndex: 0 }, animationSet, (cue) => cue).primary);
        sought.update(makeInput({ deltaMs: 0 }));
        expect(sought.getFrameState(), `cycle ${cycle}`).toEqual(live.getFrameState());
      }
    });
  });

  describe('a looping attack clip sent again while it runs', () => {
    // A one-tick loop the server sends on every tick of a charge: 6 cycles of 3 frames, looping the whole clip.
    function chargeClips(replyMode = 2) {
      const idle = createFrameClip('idle', [60], [1]);
      const loop = { ...createFrameClip('loop', [20, 21, 22], [2, 2, 2]), loops: true, playsOnWhenResent: true };
      loop.seqType.frameStep = 3;
      loop.seqType.replyMode = replyMode;
      const once = createFrameClip('once', [30, 31, 32], [2, 2, 2]);
      const cancel = createFrameClip('cancel', [40, 41], [2, 2]);
      cancel.seqType.forcedPriority = 7;
      return { animationSet: { idle, attack: loop, attackClips: { loop, once, cancel } }, loop, once, cancel };
    }
    /** The frame shown on each of `cycles` cycles, with `clip` cued again on every cycle in `resend`. */
    function framesOf(
      controller: NpcAnimationController,
      clip: AnimClipRef,
      cycles: number,
      resend: readonly number[],
    ): string[] {
      const frames: string[] = [];
      for (let cycle = 0; cycle < cycles; cycle++) {
        if (resend.includes(cycle)) controller.triggerAttack({ clip });
        controller.update(makeInput(cycle === 0 ? { deltaMs: 0 } : {}));
        const state = controller.getFrameState();
        frames.push(`${state?.seqId}:${state?.currentFrameIndex}`);
      }
      return frames;
    }

    it('plays on without starting over, wherever in the loop the next cue lands', () => {
      const { animationSet, loop } = chargeClips();
      const controller = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });
      // Cued a cycle early, on time and a cycle late: none of them moves the loop.
      const frames = framesOf(controller, loop, 20, [0, 5, 12, 19]);
      expect(frames).toEqual(
        framesOf(new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() }), loop, 20, [0]),
      );
      expect(frames.slice(0, 8)).toEqual(['20:0', '20:0', '20:1', '20:1', '20:2', '20:2', '20:0', '20:0']);
      expect(npcPrimarySpec(loop).continues).toBe(true);
    });

    it('starts over when the clip is not declared to play on, as every looping clip did before', () => {
      const { animationSet, loop } = chargeClips();
      const plain = { ...loop, playsOnWhenResent: undefined };
      const controller = new NpcAnimationController({
        animationSet: { ...animationSet, attack: plain, attackClips: { ...animationSet.attackClips, loop: plain } },
        modelAdapter: createMockAdapter(),
      });
      const frames = framesOf(controller, plain, 8, [0, 3]);
      expect(frames.slice(2, 6)).toEqual(['20:1', '20:0', '20:0', '20:1']);
      expect(npcPrimarySpec(plain).continues).toBe(false);
    });

    it('starts over where the sequence replies by restarting (reply mode 1)', () => {
      const { animationSet, loop } = chargeClips(1);
      const controller = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });
      const frames = framesOf(controller, loop, 8, [0, 3]);
      expect(frames.slice(2, 6)).toEqual(['20:1', '20:0', '20:0', '20:1']);
      expect(npcPrimarySpec(loop).continues).toBe(false);
    });

    it('still starts a one-play clip over, and a looping clip with a set duration', () => {
      const { animationSet, loop, once } = chargeClips();
      const controller = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });
      const frames = framesOf(controller, once, 6, [0, 3]);
      expect(frames.slice(2, 5)).toEqual(['30:1', '30:0', '30:0']);
      expect(npcPrimarySpec(once).continues).toBe(false);
      expect(npcPrimarySpec(loop, { durationClientTicks: 6 }).continues).toBe(false);
    });

    it('starts again after a higher clip took the slot and ended, as the server keeps sending it', () => {
      const { animationSet, loop, cancel } = chargeClips();
      const controller = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });
      framesOf(controller, loop, 4, [0]);
      controller.triggerAttack({ clip: cancel });
      controller.update(makeInput());
      expect(controller.getFrameState()).toMatchObject({ seqId: 40 });
      // Sent while the cancel clip plays: refused. Sent once it has ended: the loop from its first frame.
      controller.triggerAttack({ clip: loop });
      controller.update(makeInput());
      expect(controller.getFrameState()).toMatchObject({ seqId: 40 });
      for (let cycle = 0; cycle < 4; cycle++) controller.update(makeInput());
      controller.triggerAttack({ clip: loop });
      controller.update(makeInput());
      expect(controller.getFrameState()).toMatchObject({ seqId: 20, currentFrameIndex: 0 });
    });

    it('a replay seek lands on the live frame through every resend', () => {
      const { animationSet, loop, cancel } = chargeClips();
      const live = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });
      const sought = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });
      // The loop on ticks 0 to 3 (cycles 0, 30, 60, 90), the cancel clip mid-way through tick 2.
      const cues = [
        { frameIndex: 0, tick: 0, cycle: 0, value: npcPrimarySpec(loop) },
        { frameIndex: 0, tick: 1, cycle: 30, value: npcPrimarySpec(loop) },
        { frameIndex: 0, tick: 2, cycle: 60, value: npcPrimarySpec(loop) },
        { frameIndex: 0, tick: 2, cycle: 70, value: npcPrimarySpec(cancel) },
        { frameIndex: 0, tick: 3, cycle: 90, value: npcPrimarySpec(loop) },
      ];
      const timeline = new ReplayPrimaryIndex<PrimarySpec<AnimClipRef>, AnimClipRef>(cues);
      for (let cycle = 0; cycle <= 110; cycle++) {
        for (const cue of cues) if (cue.cycle === cycle) live.triggerAttack({ clip: cue.value.clip });
        live.update(makeInput(cycle === 0 ? { deltaMs: 0 } : {}));
        sought.restorePrimaryAt(timeline.sample({ cycle, throughFrameIndex: 0 }, animationSet, (cue) => cue).primary);
        sought.update(makeInput({ deltaMs: 0 }));
        expect(sought.getFrameState(), `cycle ${cycle}`).toEqual(live.getFrameState());
      }
    });
  });

  describe('accepted replay primary restoration', () => {
    it('matches chronological delayed Yama phases, duration override and rejected secondary cues', () => {
      const attack = createFrameClip('attack', [100, 101, 102], [20, 20, 20]);
      const secondary = createFrameClip('secondary', [200, 201], [20, 20]);
      attack.seqType.forcedPriority = 10;
      secondary.seqType.forcedPriority = 5;
      const animationSet = { idle: createFrameClip('idle', [0], [1]), attack };
      const live = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });
      const sought = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });
      const timeline = new ReplayPrimaryIndex<PrimarySpec<AnimClipRef>, AnimClipRef>([
        { frameIndex: 0, tick: 0, value: npcPrimarySpec(attack, { durationClientTicks: 90, delayClientTicks: 30 }) },
        { frameIndex: 1, tick: 0, value: npcPrimarySpec(secondary) },
      ]);
      live.triggerAttack({ durationClientTicks: 90, delayClientTicks: 30 });
      live.triggerAttack({ clip: secondary });
      live.update(makeInput({ deltaMs: 0 }));
      const expected = new Map<number, ReturnType<NpcAnimationController['getFrameState']>>();
      for (let cycle = 0; cycle <= 120; cycle++) {
        if (cycle > 0) live.update(makeInput());
        expected.set(cycle, live.getFrameState());
      }
      for (const cycle of [70, 29, 30, 50, 100, 119, 120]) {
        sought.restorePrimaryAt(timeline.sample({ cycle, throughFrameIndex: 1 }, animationSet, (cue) => cue).primary);
        sought.update(makeInput({ deltaMs: 0 }));
        expect(sought.getFrameState()).toEqual(expected.get(cycle));
      }
    });

    it('resumes from fractional primary phase without consuming the reconstruction render delta', () => {
      const animationSet = createMockAnimSet();
      if (!animationSet.attack) expect.fail('Missing test attack');
      const timeline = new ReplayPrimaryIndex<PrimarySpec<AnimClipRef>, AnimClipRef>([
        { frameIndex: 0, tick: 0, value: npcPrimarySpec(animationSet.attack) },
      ]);
      const controller = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });
      controller.restorePrimaryAt(
        timeline.sample({ cycle: 1.5, throughFrameIndex: 0 }, animationSet, (cue) => cue).primary,
      );
      controller.update(makeInput({ deltaMs: 600 }));
      expect(controller.getFrameState()?.currentFrameIndex).toBe(0);
      controller.update(makeInput({ deltaMs: 10 }));
      expect(controller.getFrameState()?.currentFrameIndex).toBe(1);
    });
  });
  describe('animation height offset', () => {
    it('uses the primary offset while idle and the base offset while moving or turning', () => {
      const animationSet = createMockAnimSet();
      if (!animationSet.attack || !animationSet.walk || !animationSet.turnRight) {
        throw new Error('Expected complete test animation set');
      }
      animationSet.attack.seqType.masks = [0, 1, 9999999];
      Object.assign(animationSet.idle!.seqType, { heightOffset: 3 });
      Object.assign(animationSet.walk.seqType, { heightOffset: 7 });
      Object.assign(animationSet.turnRight.seqType, { heightOffset: 11 });
      Object.assign(animationSet.attack.seqType, { heightOffset: 15 });
      const controller = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });

      controller.triggerAttack();
      controller.update(makeInput());
      expect(controller.getAnimationHeightOffset()).toBe(15);

      controller.update(makeInput({ movement: { isMoving: true } }));
      expect(controller.getAnimationHeightOffset()).toBe(7);

      controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: 50 } }));
      expect(controller.getAnimationHeightOffset()).toBe(11);
    });

    it('suppresses a turn state when its clip is the idle sequence', () => {
      const animationSet = createMockAnimSet();
      if (!animationSet.attack) throw new Error('Expected attack clip');
      animationSet.attack.seqType.masks = [0, 1, 9999999];
      animationSet.attack.seqType.heightOffset = 15;
      animationSet.turnRight = animationSet.idle;
      const controller = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });

      controller.triggerAttack();
      controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: 50 } }));

      expect(controller.getAnimationHeightOffset()).toBe(15);
    });
  });

  describe('No turn clips (e.g. Yama): turning falls back to walk animation', () => {
    function createNoTurnClipAnimSet(): NpcAnimationSet {
      return {
        idle: createFrameClip('idle', [0], [1]),
        walk: createFrameClip('walk', [1], [1]),
        attack: createFrameClip('attack', [2, 3], [2, 2]),
      };
    }

    it('should play walk (via turn state) when turning with no turn clips', () => {
      const controller = new NpcAnimationController({
        animationSet: createNoTurnClipAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: -50 } }));
      expect(controller.getActiveState()).toBe('turnLeft');
    });

    it('should use turnRight state when delta is positive', () => {
      const controller = new NpcAnimationController({
        animationSet: createNoTurnClipAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: 50 } }));
      expect(controller.getActiveState()).toBe('turnRight');
    });

    it('should not oscillate walk↔idle due to grace period on turn state', () => {
      const controller = new NpcAnimationController({
        animationSet: createNoTurnClipAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: -10 } }));
      expect(controller.getActiveState()).toBe('turnLeft');

      controller.update(makeInput({ turn: { isTurning: false, turnDeltaSigned: 0 } }));
      expect(controller.getActiveState()).toBe('turnLeft');

      controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: -10 } }));
      expect(controller.getActiveState()).toBe('turnLeft');

      controller.update(makeInput({ turn: { isTurning: false, turnDeltaSigned: 0 } }));
      expect(controller.getActiveState()).toBe('turnLeft');
    });

    it('should transition to idle after grace period expires', () => {
      const controller = new NpcAnimationController({
        animationSet: createNoTurnClipAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: -50 } }));
      expect(controller.getActiveState()).toBe('turnLeft');

      for (let i = 0; i < 10; i++) {
        controller.update(makeInput({ turn: { isTurning: false, turnDeltaSigned: 0 } }));
      }
      expect(controller.getActiveState()).toBe('idle');
    });

    it('should play walk when moving even without turn clips', () => {
      const controller = new NpcAnimationController({
        animationSet: createNoTurnClipAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      controller.update(
        makeInput({
          turn: { isTurning: true, turnDeltaSigned: -50 },
          movement: { isMoving: true },
        }),
      );
      expect(controller.getActiveState()).toBe('turnLeft');
    });

    it('should stay idle when turning with no turn clips and no walk clip', () => {
      const noWalkAnimSet: NpcAnimationSet = {
        idle: createFrameClip('idle', [0], [1]),
      };
      const controller = new NpcAnimationController({
        animationSet: noWalkAnimSet,
        modelAdapter: createMockAdapter(),
      });

      controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: -50 } }));
      expect(controller.getActiveState()).toBe('idle');
    });
  });

  describe('Turn animation without stuttering', () => {
    it('should not transition turn→idle for brief isTurning=false gaps (grace period)', () => {
      const controller = new NpcAnimationController({
        animationSet: createMockAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: -50 } }));
      expect(controller.getActiveState()).toBe('turnLeft');

      // Grace period is 10 ticks — these 3 updates (3 ticks) should NOT transition
      controller.update(makeInput({ turn: { isTurning: false, turnDeltaSigned: 0 } }));
      expect(controller.getActiveState()).toBe('turnLeft');

      controller.update(makeInput({ turn: { isTurning: false, turnDeltaSigned: 0 } }));
      expect(controller.getActiveState()).toBe('turnLeft');

      controller.update(makeInput({ turn: { isTurning: false, turnDeltaSigned: 0 } }));
      expect(controller.getActiveState()).toBe('turnLeft');

      // After 10 total ticks of no turning, should transition to idle
      for (let i = 0; i < 7; i++) {
        controller.update(makeInput({ turn: { isTurning: false, turnDeltaSigned: 0 } }));
      }
      expect(controller.getActiveState()).toBe('idle');
    });

    it('should keep turn clip active through brief false gaps even after turn clip duration is exceeded', () => {
      const controller = new NpcAnimationController({
        animationSet: createMockAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: -50 } }));
      expect(controller.getActiveState()).toBe('turnLeft');

      for (let i = 0; i < 5; i++) {
        controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: -50 } }));
      }

      controller.update(makeInput({ turn: { isTurning: false, turnDeltaSigned: 0 } }));
      expect(controller.getActiveState()).toBe('turnLeft');
    });

    it('should NOT reset turn animation when isTurning flickers false briefly', () => {
      const controller = new NpcAnimationController({
        animationSet: createMockAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: -50 } }));
      expect(controller.getActiveState()).toBe('turnLeft');

      controller.update(makeInput({ turn: { isTurning: false, turnDeltaSigned: 0 } }));
      expect(controller.getActiveState()).toBe('turnLeft');
    });

    it('should transition to idle after turn animation completes its duration', () => {
      const controller = new NpcAnimationController({
        animationSet: createMockAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: -50 } }));
      expect(controller.getActiveState()).toBe('turnLeft');

      for (let i = 0; i < 10; i++) {
        controller.update(makeInput({ turn: { isTurning: false, turnDeltaSigned: 0 } }));
      }

      expect(controller.getActiveState()).toBe('idle');
    });

    it('should still allow attack to interrupt a turn', () => {
      const controller = new NpcAnimationController({
        animationSet: createMockAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: -50 } }));
      expect(controller.getActiveState()).toBe('turnLeft');

      controller.triggerAttack();
      controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: -50 } }));
      expect(controller.getActiveState()).toBe('attack');
    });

    it('should not stutter when isTurning rapidly alternates true/false', () => {
      const controller = new NpcAnimationController({
        animationSet: createMockAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: -30 } }));
      expect(controller.getActiveState()).toBe('turnLeft');

      controller.update(makeInput({ turn: { isTurning: false, turnDeltaSigned: 0 } }));
      expect(controller.getActiveState()).toBe('turnLeft');

      controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: -30 } }));
      expect(controller.getActiveState()).toBe('turnLeft');
    });

    it('should start new turn direction if direction changes during hold', () => {
      const controller = new NpcAnimationController({
        animationSet: createMockAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: -50 } }));
      expect(controller.getActiveState()).toBe('turnLeft');

      controller.update(makeInput({ turn: { isTurning: true, turnDeltaSigned: 50 } }));
      expect(controller.getActiveState()).toBe('turnRight');
    });
  });

  describe('delayClientTicks', () => {
    it('should activate immediate attack on next update when no delay is provided', () => {
      const controller = new NpcAnimationController({
        animationSet: createMockAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      controller.triggerAttack();
      controller.update(makeInput());

      expect(controller.getActiveState()).toBe('attack');
    });

    it('should stay idle during delay period before activating attack', () => {
      const controller = new NpcAnimationController({
        animationSet: createMockAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      controller.triggerAttack({ delayClientTicks: 60 });
      controller.update(makeInput({ deltaMs: CLIENT_TICK_MS }));
      expect(controller.getActiveState()).toBe('idle');

      controller.update(makeInput({ deltaMs: 59 * CLIENT_TICK_MS }));
      expect(controller.getActiveState()).toBe('idle');

      controller.update(makeInput({ deltaMs: CLIENT_TICK_MS }));
      expect(controller.getActiveState()).toBe('attack');
    });

    it('should activate delayed attack once delay elapses', () => {
      const controller = new NpcAnimationController({
        animationSet: createMockAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      controller.triggerAttack({ delayClientTicks: 30 });

      controller.update(makeInput({ deltaMs: CLIENT_TICK_MS }));
      expect(controller.getActiveState()).toBe('idle');

      controller.update(makeInput({ deltaMs: 30 * CLIENT_TICK_MS }));
      expect(controller.getActiveState()).toBe('attack');
    });

    it('should replace a pending delayed attack with a newer delayed signal', () => {
      const controller = new NpcAnimationController({
        animationSet: createMockAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      controller.triggerAttack({ delayClientTicks: 60 });
      controller.triggerAttack({ delayClientTicks: 30 });

      controller.update(makeInput({ deltaMs: CLIENT_TICK_MS }));
      expect(controller.getActiveState()).toBe('idle');

      controller.update(makeInput({ deltaMs: 30 * CLIENT_TICK_MS }));
      expect(controller.getActiveState()).toBe('attack');
    });
  });

  describe('sequence priority arbitration (OSRS forcedPriority)', () => {
    /**
     * JalTok-Jad's real cache `forcedPriority` values (seq config opcode 5, the
     * field the arbitration compares): `jaltokjad_attack_ranged` (7593) = 10,
     * `jaltokjad_defend` (7591) = 4. Same shape for every Zuk-wave NPC, e.g.
     * `zuk_attack` (10) vs `zuk_defend` (6).
     */
    function createJadClips(): { range: FrameClipRef; defend: FrameClipRef } {
      const range = createFrameClip('range', [20, 21, 22, 23], [2, 2, 2, 2]);
      range.seqType.forcedPriority = 10;
      const defend = createFrameClip('defend', [30, 31], [2, 2]);
      defend.seqType.forcedPriority = 4;
      return { range, defend };
    }

    it('discards a lower-priority defend clip while an attack clip is still playing', () => {
      const { range, defend } = createJadClips();
      const controller = new NpcAnimationController({
        animationSet: createMockAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      controller.triggerAttack({ clip: range });
      controller.update(makeInput());
      expect(controller.getFrameState()?.seqId).toBe(range.seqId);

      // Player lands a hit one client tick into the 8-tick attack clip. In OSRS
      // the defend sequence is dropped outright and the attack plays through.
      controller.triggerAttack({ clip: defend });
      controller.update(makeInput());

      expect(controller.getFrameState()?.seqId).toBe(range.seqId);
    });

    it('lets an interrupting clip take the slot from a higher-priority one, live and in a replay', () => {
      // The Leviathan's stun idle (10294, priority 4) over its throw end (10280, priority 5).
      const throwEnd = createFrameClip('throwEnd', [40, 41, 42], [10, 10, 10]);
      throwEnd.seqType.forcedPriority = 5;
      const stun = createFrameClip('stun', [50, 51], [60, 60]);
      stun.seqType.forcedPriority = 4;
      const controller = new NpcAnimationController({
        animationSet: createMockAnimSet(),
        modelAdapter: createMockAdapter(),
      });
      controller.triggerAttack({ clip: throwEnd });
      controller.update(makeInput());
      controller.triggerAttack({ clip: stun, interrupts: true });
      controller.update(makeInput());
      expect(controller.getFrameState()?.seqId).toBe(stun.seqId);

      const timeline = new ReplayPrimaryIndex<PrimarySpec<AnimClipRef>, AnimClipRef>([
        { frameIndex: 0, tick: 0, value: npcPrimarySpec(throwEnd) },
        { frameIndex: 0, tick: 0, cycle: 1, value: npcPrimarySpec(stun, { interrupts: true }) },
      ]);
      const animationSet = createMockAnimSet();
      expect(timeline.sample({ cycle: 2, throughFrameIndex: 0 }, animationSet, (cue) => cue).primary?.clip).toBe(stun);
      const plain = new ReplayPrimaryIndex<PrimarySpec<AnimClipRef>, AnimClipRef>([
        { frameIndex: 0, tick: 0, value: npcPrimarySpec(throwEnd) },
        { frameIndex: 0, tick: 0, cycle: 1, value: npcPrimarySpec(stun) },
      ]);
      expect(plain.sample({ cycle: 2, throughFrameIndex: 0 }, animationSet, (cue) => cue).primary?.clip).toBe(throwEnd);
    });

    it('plays the defend clip once the attack clip has retired', () => {
      const animationSet = createMockAnimSet();
      const { range, defend } = createJadClips();
      const controller = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });

      controller.triggerAttack({ clip: range });
      controller.update(makeInput());
      // Run the 8-client-tick attack clip to completion so the slot empties.
      controller.update(makeInput({ deltaMs: 8 * CLIENT_TICK_MS }));
      expect(controller.getFrameState()?.seqId).toBe(animationSet.idle?.seqId);

      controller.triggerAttack({ clip: defend });
      controller.update(makeInput());

      expect(controller.getFrameState()?.seqId).toBe(defend.seqId);
    });

    it('lets a higher-priority attack clip interrupt a defend clip mid-play', () => {
      const { range, defend } = createJadClips();
      const controller = new NpcAnimationController({
        animationSet: createMockAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      controller.triggerAttack({ clip: defend });
      controller.update(makeInput());
      expect(controller.getFrameState()?.seqId).toBe(defend.seqId);

      controller.triggerAttack({ clip: range });
      controller.update(makeInput());

      expect(controller.getFrameState()?.seqId).toBe(range.seqId);
    });

    it('does not let a lower-priority clip cancel one still counting down its start delay', () => {
      const animationSet = createMockAnimSet();
      const { range, defend } = createJadClips();
      const controller = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });

      controller.triggerAttack({ clip: range, delayClientTicks: 4 });
      controller.triggerAttack({ clip: defend });
      controller.update(makeInput());
      // The delayed attack already owns the sequence slot, so the defend loses
      // and the base pose shows until the delay elapses.
      expect(controller.getFrameState()?.seqId).toBe(animationSet.idle?.seqId);

      controller.update(makeInput({ deltaMs: 4 * CLIENT_TICK_MS }));

      expect(controller.getFrameState()?.seqId).toBe(range.seqId);
    });

    it('lets an equal-priority clip take the slot under the >= rule', () => {
      const first = createFrameClip('first', [40, 41, 42, 43], [2, 2, 2, 2]);
      const second = createFrameClip('second', [50, 51], [2, 2]);
      const controller = new NpcAnimationController({
        animationSet: createMockAnimSet(),
        modelAdapter: createMockAdapter(),
      });

      // Both keep SeqType's default forcedPriority of 5.
      controller.triggerAttack({ clip: first });
      controller.update(makeInput());
      controller.triggerAttack({ clip: second });
      controller.update(makeInput());

      expect(controller.getFrameState()?.seqId).toBe(second.seqId);
    });
  });
});

describe('NpcAnimationController.reset (replay timeline discontinuity)', () => {
  it('clears queued signals, a delayed primary clip, tick remainder, and turn state', () => {
    const controller = new NpcAnimationController({
      animationSet: createMockAnimSet(),
      modelAdapter: createMockAdapter(),
    });
    (controller as any).signalQueue.push({ type: 'attack' });
    (controller as any).primaryTrack = {
      state: 'attack',
      clip: createMockAnimSet().idle,
      mode: 'oneshot',
      elapsedTicks: 0,
      durationClientTicks: 4,
      delayClientTicks: 10,
    };
    (controller as any).tickRemainderMs = 123;
    (controller as any)._turnReleaseCount = 5;

    controller.reset();

    expect((controller as any).signalQueue).toHaveLength(0);
    expect((controller as any).primaryTrack).toBeNull();
    expect((controller as any).tickRemainderMs).toBe(0);
    expect((controller as any)._turnReleaseCount).toBe(0);
    // lastPoseKey is deliberately NOT cleared. It is derived purely from
    // (clipId, frameId), so update() already rebuilds the model exactly when the
    // resolved pose differs. Clearing it forced a redundant full rebuild on every
    // frame of a replay scrub (one discontinuity per frame, per NPC).
    expect(controller.getActiveState()).toBe('idle');
  });

  it('drops an active attack clip back to the idle base pose', () => {
    const controller = new NpcAnimationController({
      animationSet: createMockAnimSet(),
      modelAdapter: createMockAdapter(),
    });
    controller.triggerAttack();
    controller.update(makeInput());
    expect(controller.getActiveState()).toBe('attack');

    controller.reset();

    expect(controller.getActiveState()).toBe('idle');
    // A subsequent zero-delta update holds the idle pose (no stale attack frame).
    controller.update(makeInput({ deltaMs: 0 }));
    expect(controller.getActiveState()).toBe('idle');
  });

  it('PERF: resetting an already-idle NPC rebuilds nothing', () => {
    let commits = 0;
    const modelAdapter: NpcAnimModelAdapter = { ...createMockAdapter(), commitPose: () => commits++ };
    const animationSet = createMockAnimSet();
    animationSet.idle = createFrameClip('idle', [0, 1, 2, 3], [1, 1, 1, 1]);
    const controller = new NpcAnimationController({ animationSet, modelAdapter });
    controller.update(makeInput());
    commits = 0;

    // A scrub fires one reset + update per animation frame, for every live NPC.
    for (let i = 0; i < 30; i++) {
      controller.reset();
      controller.update(makeInput({ deltaMs: 0 }));
    }

    expect(commits).toBe(0);
  });

  it('PERF: reset does not rewind a free-running idle loop', () => {
    const animationSet = createMockAnimSet();
    animationSet.idle = createFrameClip('idle', [0, 1, 2, 3], [1, 1, 1, 1]);
    const controller = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });
    controller.update(makeInput());
    controller.update(makeInput());
    const before = controller.getFrameState()?.currentFrameIndex;
    expect(before).toBeGreaterThan(0);

    controller.reset();

    expect(controller.getFrameState()?.currentFrameIndex).toBe(before);
  });
});
describe('NpcAnimationController.update with skipPose', () => {
  /** Two controllers on one clip set, updated alike but for `skipPose`; `posed` lists the frames each was posed on. */
  function pair() {
    const animationSet: NpcAnimationSet = {
      idle: createFrameClip('idle', [100, 101, 102, 103], [2, 2, 2, 2]),
      walk: createFrameClip('walk', [110, 111, 112], [3, 3, 3]),
      attack: createFrameClip('attack', [120, 121], [4, 4]),
      death: createFrameClip('death', [130, 131, 132], [2, 2, 2]),
    };
    return [0, 1].map(() => {
      const posed: number[] = [];
      let applied = -1;
      const modelAdapter: NpcAnimModelAdapter = {
        ...createMockAdapter(),
        applyFrame: (frameId) => {
          applied = frameId;
        },
        commitPose: () => posed.push(applied),
      };
      return { controller: new NpcAnimationController({ animationSet, modelAdapter }), posed };
    });
  }

  it('plays every clip on unposed, and poses the frame it has reached on the first update without it', () => {
    const [drawn, undrawn] = pair();
    for (let cycle = 0; cycle < 60; cycle++) {
      const skipPose = cycle >= 3 && cycle % 20 !== 19;
      // Idle, then an attack over it, then a walk, at a frame rate that leaves part cycles over.
      if (cycle === 12) for (const { controller } of [drawn, undrawn]) controller.triggerAttack();
      const input = makeInput({ deltaMs: 1000 / 60, movement: { isMoving: cycle > 35 } });
      const before = undrawn.posed.length;
      drawn.controller.update(input);
      undrawn.controller.update({ ...input, skipPose });
      expect(undrawn.controller.getFrameState()).toEqual(drawn.controller.getFrameState());
      expect(undrawn.controller.getActiveState()).toBe(drawn.controller.getActiveState());
      if (skipPose) expect(undrawn.posed).toHaveLength(before);
      else expect(undrawn.posed.at(-1)).toBe(drawn.posed.at(-1));
    }
    expect(undrawn.posed.length).toBeLessThan(drawn.posed.length);
  });

  it('leaves a death clip unposed too, and catches it up', () => {
    const [drawn, undrawn] = pair();
    for (const { controller } of [drawn, undrawn]) controller.triggerDeath();
    for (let cycle = 0; cycle < 3; cycle++) {
      drawn.controller.update(makeInput());
      undrawn.controller.update(makeInput({ skipPose: true }));
    }
    expect(undrawn.posed).toEqual([]);
    for (const { controller } of [drawn, undrawn]) controller.update(makeInput({ deltaMs: 0 }));
    expect(undrawn.posed).toEqual([drawn.posed.at(-1)]);
  });

  it('does not pose again a model whose pose never changed meanwhile', () => {
    const [{ controller, posed }] = pair();
    controller.update(makeInput({ deltaMs: 0 }));
    controller.update(makeInput({ deltaMs: 8 * CLIENT_TICK_MS, skipPose: true }));
    controller.update(makeInput({ deltaMs: 0 }));
    expect(posed).toEqual([100]);
  });
});

describe("NpcAnimationController idle 'loopFrameStep' mode", () => {
  function createIdleFrameClip(frameIds: number[], frameLengths: number[], frameStep: number): FrameClipRef {
    const clip = createFrameClip('idle', frameIds, frameLengths);
    clip.seqType.frameStep = frameStep;
    return clip;
  }

  // Sample the active frame index via the public getFrameState(): once before any
  // update (elapsedTicks 0), then once per client tick (one tick per update()).
  function sampleFrameIndices(animationSet: NpcAnimationSet, ticks: number): number[] {
    const controller = new NpcAnimationController({ animationSet, modelAdapter: createMockAdapter() });
    const frames = [controller.getFrameState()?.currentFrameIndex ?? -1];
    for (let i = 0; i < ticks; i++) {
      controller.update(makeInput());
      frames.push(controller.getFrameState()?.currentFrameIndex ?? -1);
    }
    return frames;
  }

  it('plays the intro once, then loops only the last frameStep frames (frameStep = 2)', () => {
    const idle = createIdleFrameClip([10, 11, 12, 13], [1, 1, 1, 1], 2);
    // Intro 0→1→2→3 plays once; then only the tail (indices 2,3) repeats.
    expect(sampleFrameIndices({ idle, idlePlayMode: 'loopFrameStep' }, 7)).toEqual([0, 1, 2, 3, 2, 3, 2, 3]);
  });

  it('holds the final frame when frameStep is -1 (play once)', () => {
    const idle = createIdleFrameClip([10, 11, 12, 13], [1, 1, 1, 1], -1);
    expect(sampleFrameIndices({ idle, idlePlayMode: 'loopFrameStep' }, 7)).toEqual([0, 1, 2, 3, 3, 3, 3, 3]);
  });

  it("defaults idle to whole-seq 'loop' when no play mode is set (ignores frameStep)", () => {
    const idle = createIdleFrameClip([10, 11, 12, 13], [1, 1, 1, 1], 2);
    expect(sampleFrameIndices({ idle }, 7)).toEqual([0, 1, 2, 3, 0, 1, 2, 3]);
  });
});

describe('NpcAnimationController animation smoothing', () => {
  const smooth = (overrides: Partial<NpcAnimationUpdateInput> = {}) =>
    makeInput({ animationSmoothing: true, ...overrides });
  const still = smooth({ deltaMs: 0 });

  /** Records every committed pose: a frame id, `frame>next interval/count` for a tween, `a+b` for a layered pair. */
  function recording(animationSet: NpcAnimationSet) {
    const poses: string[] = [];
    const modelAdapter: NpcAnimModelAdapter = {
      ...createMockAdapter(),
      applyFrame: (frameId, tween) =>
        poses.push(tween ? `${frameId}>${tween.nextFrameId} ${tween.interval}/${tween.intervalCount}` : `${frameId}`),
      applyFrameInterleaved: (primary, secondary) => poses.push(`${primary}+${secondary}`),
    };
    return { controller: new NpcAnimationController({ animationSet, modelAdapter }), poses };
  }

  it('advances the tween each client cycle, round a loop, and skips a cycle already posed', () => {
    const { controller, poses } = recording({ idle: createFrameClip('idle', [10, 11, 12], [2, 3, 2]) });
    // Two display frames per client cycle.
    for (let half = 0; half < 18; half++) controller.update(smooth({ deltaMs: CLIENT_TICK_MS / 2 }));
    const loop = ['10', '10>11 1/2', '11', '11>12 1/3', '11>12 2/3', '12', '12>10 1/2'];
    expect(poses).toEqual([...loop, '10', '10>11 1/2', '11']);
  });

  it('goes back to where a `frameStep` loop does, and holds the last frame when nothing follows it', () => {
    const lastPose = (frameStep: number) => {
      const idle = createFrameClip('idle', [10, 11, 12], [2, 2, 2]);
      idle.seqType.frameStep = frameStep;
      const { controller, poses } = recording({ idle, idlePlayMode: 'loopFrameStep' });
      controller.update(smooth({ deltaMs: 5 * CLIENT_TICK_MS }));
      return poses.at(-1);
    };
    expect([lastPose(2), lastPose(-1)]).toEqual(['12>11 1/2', '12']);
  });

  it('tells apart two showings of one frame that lead to different frames', () => {
    const { controller, poses } = recording({ idle: createFrameClip('idle', [10, 11, 10, 12], [2, 2, 2, 2]) });
    controller.update(smooth());
    controller.update(smooth({ deltaMs: 4 * CLIENT_TICK_MS }));
    expect(poses).toEqual(['10>11 1/2', '10>12 1/2']);
  });

  it('tells apart two sequences played by clips of one name', () => {
    const { controller, poses } = recording({ idle: createFrameClip('idle', [10], [1]) });
    // Zulrah's opening rise and its later emerge are both its `spawn`.
    for (const [seqId, length] of [
      [5071, 5],
      [5073, 3],
    ] as const) {
      const spec = npcPrimarySpec({ ...createFrameClip('spawn', [20, 21], [length, length]), seqId });
      controller.restorePrimaryAt({ ...spec, elapsedTicks: 1, delayClientTicks: 0, remainderMs: 0 });
      controller.update(still);
    }
    expect(poses).toEqual(['20>21 1/5', '20>21 1/3']);
  });

  it('tweens an attack shown alone, but neither frame of one layered over the walk by its masks', () => {
    const attack = createFrameClip('attack', [20, 21], [3, 3]);
    attack.seqType.masks = [1];
    const walk = createFrameClip('walk', [30, 31], [3, 3]);
    const { controller, poses } = recording({ idle: createFrameClip('idle', [10], [1]), walk, attack });
    controller.triggerAttack();
    controller.update(still);
    controller.update(smooth());
    controller.update(smooth({ movement: { isMoving: true } }));
    controller.update(smooth({ movement: { isMoving: true } }));
    expect(poses).toEqual(['20', '20>21 1/3', '20+30', '21+30']);
  });

  it('shows a toggle with no time passing', () => {
    const { controller, poses } = recording({ idle: createFrameClip('idle', [10, 11], [4, 4]) });
    controller.update(makeInput());
    controller.update(still);
    controller.update(makeInput({ deltaMs: 0 }));
    expect(poses).toEqual(['10', '10>11 1/4', '10']);
  });

  it('shows the same tween after a seek as playback does at that cycle, for the attack and the base under it', () => {
    const attack = createFrameClip('attack', [20, 21, 22], [5, 7, 4]);
    const animationSet = { idle: createFrameClip('idle', [10, 11, 12], [6, 5, 3]), attack };
    const live = recording(animationSet);
    const timeline = new ReplayPrimaryIndex<PrimarySpec<AnimClipRef>, AnimClipRef>([
      { frameIndex: 0, tick: 0, value: npcPrimarySpec(attack) },
    ]);
    live.controller.triggerAttack();
    live.controller.update(still);
    for (let cycle = 0; cycle <= 40; cycle++) {
      if (cycle > 0) live.controller.update(smooth());
      const sought = recording(animationSet);
      const { primary } = timeline.sample({ cycle: cycle + 0.5, throughFrameIndex: 0 }, animationSet, (spec) => spec);
      sought.controller.restorePrimaryAt(primary);
      sought.controller.restoreBaseAt(cycle + 0.5, false);
      sought.controller.update(still);
      expect(sought.poses.at(-1)).toBe(live.poses.at(-1));
    }
  });
});
