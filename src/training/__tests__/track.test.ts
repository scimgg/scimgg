// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GHOST_LABEL, GHOST_REFERENCE_LABEL, GhostInputSource } from '../../hooks/trainingGhost';
import { setStorageNamespace } from '../../util/storage';
import { railNote, syncNote } from '../components/stripModel';
import type { ExampleMatch, ExampleMatchContext, Tech } from '../model';
import { loadTechProgress } from '../progress';
import { readingTicks } from '../reading';
import { NO_EXAMPLE_MOMENT } from '../session';
import { REFERENCE_LEAD } from '../sessionView';
import { beforeOffset, onTile, protect, walkTo } from '../tech';
import {
  cuesAround,
  type ExampleTrack,
  exampleFrameAt,
  exampleOver,
  exampleTickAt,
  GHOST_LEAD_TICKS,
  upcomingFootprints,
} from '../track';
import {
  AWAY,
  asPlayed,
  everySixth,
  holdTheSpot,
  lobbyTech,
  open,
  prayerSwitch,
  SPOT,
  waveLane,
} from './sessionFixtures';
import { saveArena } from './testEngine';

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  setStorageNamespace('');
  localStorage.clear();
});
afterEach(() => {
  restoreArena();
  localStorage.clear();
});

const AIMED = 'The beat was aimed at your own tile.';
/** The latest results stored for the fixture lessons' outcomes. */
const CLEAN = { outcome: 'clean' } as const;
const WAVE_MISS = {
  outcome: 'miss',
  reason: 'A shadow wave hit you on the home tile. Run to the next marker when the wave is four tiles ahead.',
} as const;
const RANGED_MISS = {
  outcome: 'miss',
  reason:
    "Yama's ranged attack landed without Protect from Missiles, 3 ticks after its tell. Switch as soon as you see the ranged tell.",
} as const;

/** Three beats; the example stops matching on tick 8 and only the third cycle's start brings it back. */
function aimedBeats(observed: number[]): Tech {
  return lobbyTech({
    id: 'aimed-beats',
    comparability: {
      diverged: (sample) => {
        observed.push(sample.tick);
        return sample.tick === 8 ? AIMED : null;
      },
      realigns: ({ cycle }) => cycle !== 2,
    },
    sections: [
      {
        id: 'beat',
        count: 3,
        start: everySixth,
        example: [beforeOffset(1, walkTo(SPOT))],
        goal: { expect: [], avoid: [], checkpoints: [onTile(SPOT, [1, 2], 'Off the spot.')], within: 5, timeout: '' },
      },
    ],
  });
}

async function soloStarted(subject: Tech) {
  const opened = open(subject);
  await opened.host.settle();
  opened.session.start();
  return opened;
}

describe('the example track', () => {
  it('is there once the example is performed, and keeps its identity until something in it changes', async () => {
    const { host, session } = open(waveLane);
    expect(session.getExampleTrack()).toBeNull();
    await host.settle();
    const ready = session.getExampleTrack()!;
    expect(ready).toMatchObject({
      leadTicks: GHOST_LEAD_TICKS,
      comparable: true,
      reason: null,
      ghost: false,
      pointer: false,
      alignment: { learnerTick: 97, exampleTick: 97, sectionId: null, cycle: null },
    });
    expect(ready.frames[0].tick).toBe(98);
    expect(Object.isFrozen(ready)).toBe(true);

    session.start();
    const live = session.getExampleTrack()!;
    expect(live.attempt).not.toBe(ready.attempt);
    host.tick();
    expect(session.getExampleTrack()).toBe(live);
    // The first cycle starts on 99: re-anchored on the example's own first cycle.
    host.tickUntil(() => host.engine.currentTick === 99);
    const cycle = session.getExampleTrack()!;
    expect(cycle).not.toBe(live);
    expect(cycle.attempt).toBe(live.attempt);
    expect(cycle.alignment).toEqual({ learnerTick: 99, exampleTick: 99, sectionId: 'cross-and-return', cycle: 1 });
    host.tick();
    expect(session.getExampleTrack()).toBe(cycle);

    session.setHelp('ghost', true);
    const ghosted = session.getExampleTrack()!;
    expect(ghosted).toMatchObject({ ghost: true, attempt: cycle.attempt });
    expect(ghosted).not.toBe(cycle);

    session.restart();
    await host.settle();
    expect(session.getExampleTrack()!.attempt).not.toBe(ghosted.attempt);
    const rearmed = session.getExampleTrack()!;
    session.setHelp('pointer', true);
    session.watch();
    await host.settle();
    expect(session.getExampleTrack()).toMatchObject({ ghost: false, pointer: true });
    expect(session.getExampleTrack()!.attempt).not.toBe(rearmed.attempt);
  });

  it('never lets an early or a late learner drag the ghost inside a cycle', async () => {
    const idle = await soloStarted(waveLane);
    idle.host.tickUntil(() => idle.host.engine.currentTick === 100);
    const early = await soloStarted(waveLane);
    // Off to the first marker a tick before the example goes.
    early.host.learner(walkTo([30, 38]));
    early.host.tickUntil(() => early.host.engine.currentTick === 100);
    expect(early.host.engine.getState().playerPosition).not.toEqual(idle.host.engine.getState().playerPosition);

    const [idleTrack, earlyTrack] = [idle.session.getExampleTrack()!, early.session.getExampleTrack()!];
    for (const tick of [100, 101, 105]) {
      expect(exampleFrameAt(earlyTrack, tick)).toEqual(exampleFrameAt(idleTrack, tick));
      expect(exampleFrameAt(idleTrack, tick)?.tick).toBe(tick);
    }
    // The example runs ahead onto the first marker.
    expect(upcomingFootprints(idleTrack, 99)).toContainEqual([30, 38]);
  });

  it("re-aligns a learner who finds the rhythm a cycle late onto the example's own cycle", async () => {
    const { host, session, view } = await soloStarted(holdTheSpot);
    // Away for the first beat, back for the second: the rhythm is found a candidate late.
    host.learner(walkTo(AWAY));
    host.tickUntil(() => host.engine.currentTick === 9);
    host.learner(walkTo(SPOT));
    host.tickUntil(() => view().cycle?.sectionId === 'hold');
    const learnerStart = view().cycle!.offset === 0 ? view().tick! : -1;
    const track = session.getExampleTrack()!;
    const exampleStart = track.alignment.exampleTick;
    expect(track.alignment).toMatchObject({ learnerTick: learnerStart, sectionId: 'hold', cycle: 1 });
    expect(learnerStart - exampleStart).toBe(6);
    expect(exampleTickAt(track, learnerStart + 2)).toBe(exampleStart + 2);
  });

  it("anchors a learner past the example's cycles on its last one", async () => {
    const { host, session, view } = await soloStarted(waveLane);
    host.tickUntil(() => view().cycle?.number === 4);
    expect(session.getExampleTrack()!.alignment).toEqual({
      learnerTick: 309,
      exampleTick: 239,
      sectionId: 'cross-and-return',
      cycle: 4,
    });
  });

  it('aligns Review on the reviewed cycle and Watch on its own ticks', async () => {
    const { host, session, view } = await soloStarted(waveLane);
    host.tickUntil(() => view().lastVerdict?.passed === false);
    session.review();
    expect(session.getExampleTrack()!.alignment).toMatchObject({ learnerTick: 99, exampleTick: 99, cycle: 1 });
    session.setHelp('pointer', true);
    session.watch();
    await host.settle();
    host.ticks(1);
    const watched = session.getExampleTrack()!;
    expect(watched).toMatchObject({ pointer: true, alignment: { learnerTick: 97, exampleTick: 97 } });
    // Aligned to the playhead: the first marker's cue shows from its tell.
    expect(cuesAround(watched, 99).map((cue) => cue.tick)).toEqual([100]);
  });
});

describe('comparability', () => {
  it('needs nothing for the Yama Techs: their example always matches', async () => {
    for (const subject of [prayerSwitch, waveLane]) {
      const { host, session, view } = await soloStarted(subject);
      host.ticks(80);
      expect(subject.comparability).toBeUndefined();
      expect(session.getExampleTrack()).toMatchObject({ comparable: true, reason: null });
      expect(view().outOfSync).toBeNull();
      session.exit();
    }
  });

  it('goes out of sync with a reason, and back only at a start the binding accepts', async () => {
    const observed: number[] = [];
    const { host, session, view } = await soloStarted(aimedBeats(observed));
    host.tickUntil(() => host.engine.currentTick === 8);
    expect(view().outOfSync).toEqual({ reason: AIMED });
    const out = session.getExampleTrack()!;
    expect(out).toMatchObject({ comparable: false, reason: AIMED });
    expect(exampleFrameAt(out, 9)).toBeNull();
    expect(upcomingFootprints(out, 9)).toEqual([]);
    // The second cycle's start is refused; the third's is accepted.
    host.tickUntil(() => host.engine.currentTick === 12);
    expect(view()).toMatchObject({ outOfSync: { reason: AIMED }, cycle: { number: 2 } });
    host.tickUntil(() => host.engine.currentTick === 18);
    expect(view()).toMatchObject({ outOfSync: null, cycle: { number: 3 } });
    expect(session.getExampleTrack()).toMatchObject({ comparable: true, reason: null });
    // Observed only while matching.
    expect(observed.filter((tick) => tick > 8 && tick < 18)).toEqual([]);
    expect(observed).toContain(18);
  });
});

describe('per-sample matching', () => {
  const OFF_ROUTE = 'You are off the route for this beat.';
  const OUT_OF_RHYTHM = 'Your beats are out of step. Restart to practice them again.';
  /** What `matchAt` was asked, per sample. */
  type Asked = {
    readonly tick: number;
    readonly position: ExampleMatchContext['position'];
    readonly aligned: number | null;
  };

  /**
   * Three beats every sixth tick: out to the other tile, back to the spot. A learner who stays on
   * the spot misses each cycle. `policy` says what the example
   * shows beside each sample; `asked` records every question.
   */
  function matchedBeats(policy: (context: ExampleMatchContext) => ExampleMatch, asked: Asked[] = []): Tech {
    return lobbyTech({
      id: 'matched-beats',
      comparability: {
        diverged: () => null,
        matchAt: (context) => {
          asked.push({ tick: context.sample.tick, position: context.position, aligned: context.aligned?.tick ?? null });
          return policy(context);
        },
      },
      sections: [
        {
          id: 'beat',
          count: 3,
          start: everySixth,
          example: [beforeOffset(1, walkTo(AWAY)), beforeOffset(3, walkTo(SPOT))],
          goal: {
            expect: [],
            avoid: [],
            checkpoints: [onTile(AWAY, [1, 2], 'Not out on the other tile.')],
            within: 5,
            timeout: '',
          },
        },
      ],
    });
  }

  const offset = (track: ExampleTrack) => track.alignment.exampleTick - track.alignment.learnerTick;

  it('hides the ghost on one sample and shows it again on the next, inside the same cycle', async () => {
    const asked: Asked[] = [];
    const subject = matchedBeats(
      ({ sample }) => (sample.tick === 8 ? { kind: 'hidden', reason: OFF_ROUTE } : { kind: 'aligned' }),
      asked,
    );
    const { host, session, view } = await soloStarted(subject);
    host.tickUntil(() => host.engine.currentTick === 8);
    expect(view()).toMatchObject({ outOfSync: { reason: OFF_ROUTE }, cycle: { number: 1 } });
    expect(session.getExampleTrack()).toMatchObject({ comparable: false, reason: OFF_ROUTE });
    host.tick();
    expect(view()).toMatchObject({ outOfSync: null, cycle: { number: 1 } });
    const back = session.getExampleTrack()!;
    expect(back).toMatchObject({ comparable: true, reason: null });
    expect(exampleFrameAt(back, 9)?.tick).toBe(9);
    // Asked on every sample, the hidden one and the one after it included, with the learner's cycle.
    expect(asked.map(({ tick }) => tick)).toEqual([3, 4, 5, 6, 7, 8, 9]);
    expect(asked.find(({ tick }) => tick === 8)).toEqual({
      tick: 8,
      position: { sectionId: 'beat', cycle: 1, offset: 2 },
      aligned: 8,
    });
    expect(asked[0]).toMatchObject({ position: null, aligned: 3 });
  });

  it('places the example on the moment named, keeping one track while the offset holds', async () => {
    // One tick behind the learner from tick 7 to 10, then the ordinary alignment again.
    const subject = matchedBeats(({ sample, position }) =>
      position !== null && sample.tick >= 7 && sample.tick <= 10
        ? { kind: 'at', sectionId: 'beat', cycle: 1, offset: position.offset - 1 }
        : { kind: 'aligned' },
    );
    const { host, session } = await soloStarted(subject);
    host.tickUntil(() => host.engine.currentTick === 7);
    const behind = session.getExampleTrack()!;
    expect(offset(behind)).toBe(-1);
    expect(exampleFrameAt(behind, 7)?.tick).toBe(6);
    host.tick();
    host.tick();
    expect(session.getExampleTrack()).toBe(behind);
    host.tickUntil(() => host.engine.currentTick === 11);
    expect(offset(session.getExampleTrack()!)).toBe(0);
  });

  it('never shows a moment the example has no frame for, nor runs on into its next cycle', async () => {
    const policies: Record<number, ExampleMatch> = {
      7: { kind: 'at', sectionId: 'beat', cycle: 1, offset: 99 },
      8: { kind: 'at', sectionId: 'nowhere', cycle: 1, offset: 0 },
      9: { kind: 'at', sectionId: 'beat', cycle: 1, offset: 5 },
      10: { kind: 'at', sectionId: 'beat', cycle: 1, offset: 6 },
    };
    const subject = matchedBeats(({ sample }) => policies[sample.tick] ?? { kind: 'aligned' });
    const { host, session, view } = await soloStarted(subject);
    host.tickUntil(() => host.engine.currentTick === 7);
    expect(view().outOfSync).toEqual({ reason: NO_EXAMPLE_MOMENT });
    host.tick();
    expect(view().outOfSync).toEqual({ reason: NO_EXAMPLE_MOMENT });
    // The example's last tick of its first cycle, the one before its second starts on 12.
    host.tick();
    const last = session.getExampleTrack()!;
    expect(last).toMatchObject({ comparable: true, alignment: { sectionId: 'beat', cycle: 1, through: 11 } });
    expect(exampleFrameAt(last, 9)?.tick).toBe(11);
    // Its look-ahead stops there: the second cycle's step out is not marked.
    expect(upcomingFootprints(last, 9)).toEqual([]);
    expect(upcomingFootprints({ ...last, alignment: { ...last.alignment, through: undefined } }, 9)).toContainEqual(
      AWAY,
    );
    expect(exampleOver(last, 10)).toBe(true);
    host.tick();
    expect(view().outOfSync).toEqual({ reason: NO_EXAMPLE_MOMENT });
    expect(session.getExampleTrack()!.alignment.cycle).toBe(1);
  });

  it('changes nothing the judge or Watch does', async () => {
    const hidden = matchedBeats(() => ({ kind: 'hidden', reason: OFF_ROUTE }));
    const reference = matchedBeats(() => ({ kind: 'reference', reason: OUT_OF_RHYTHM }));
    const plain = lobbyTech({ ...hidden, comparability: undefined });
    const results = [];
    for (const subject of [hidden, reference, plain]) {
      const { host, view, session } = await soloStarted(subject);
      host.tickUntil(() => view().recent.length === 2);
      results.push(view().recent);
      session.exit();
    }
    expect(results[0]).toEqual(results[2]);
    expect(results[1]).toEqual(results[2]);

    const asked: Asked[] = [];
    const { host, session } = open(
      matchedBeats(() => ({ kind: 'hidden', reason: OFF_ROUTE }), asked),
      'watch',
    );
    await host.settle();
    const performance = session.getExampleTrack()!.frames;
    host.ticks(8);
    expect(asked).toEqual([]);
    expect(session.getExampleTrack()).toMatchObject({
      comparable: true,
      alignment: { learnerTick: 2, exampleTick: 2 },
    });
    expect(session.getExampleTrack()!.alignment).not.toHaveProperty('through');
    expect(session.getExampleTrack()!.frames).toBe(performance);
  });

  it('is reviewed frame by frame as it was shown live, scrubbing either way', async () => {
    const subject = matchedBeats(({ sample, position }) => {
      if (sample.tick === 7) return { kind: 'hidden', reason: OFF_ROUTE };
      if (position !== null && (sample.tick === 8 || sample.tick === 9))
        return { kind: 'at', sectionId: 'beat', cycle: 1, offset: position.offset - 1 };
      return { kind: 'aligned' };
    });
    const { host, session, view } = await soloStarted(subject);
    const live = new Map<number, { readonly reason: string | null; readonly offset: number }>();
    host.tickUntil(() => {
      const track = session.getExampleTrack()!;
      live.set(view().tick!, { reason: track.reason, offset: offset(track) });
      return view().lastVerdict?.passed === false;
    });
    // The missed cycle as it was shown: aligned on its start, hidden, then a tick behind.
    expect([6, 7, 8].map((tick) => live.get(tick))).toEqual([
      { reason: null, offset: 0 },
      { reason: OFF_ROUTE, offset: 0 },
      { reason: null, offset: -1 },
    ]);
    session.review();
    const frames = view().transport!.captured;
    expect(frames).toBe(3);
    const shown = () => {
      const track = session.getExampleTrack()!;
      return { reason: track.reason, offset: offset(track) };
    };
    const order = [...Array(frames).keys()];
    for (const position of [...order, ...order.reverse()]) {
      session.seek(position);
      expect(shown(), `frame ${position}`).toEqual(live.get(view().tick!));
      expect(view().outOfSync).toEqual(live.get(view().tick!)!.reason === null ? null : { reason: OFF_ROUTE });
    }
  });
});

describe('per-sample matching: the example as a reference', () => {
  const OUT_OF_RHYTHM = 'Your beats are out of step. Restart to practice them again.';

  /** The per-sample beats of the block above, with the example's own lap: out, then back. */
  function referenceBeats(policy: (context: ExampleMatchContext) => ExampleMatch): Tech {
    return lobbyTech({
      id: 'reference-beats',
      comparability: { diverged: () => null, matchAt: policy },
      sections: [
        {
          id: 'beat',
          count: 3,
          start: everySixth,
          example: [beforeOffset(1, walkTo(AWAY)), beforeOffset(3, walkTo(SPOT))],
          goal: {
            expect: [],
            avoid: [],
            checkpoints: [onTile(AWAY, [1, 2], 'Not out on the other tile.')],
            within: 5,
            timeout: '',
          },
        },
      ],
    });
  }

  it('draws the clean example, labeled and uncoached, across its cycle start, and coaches again on the tick it matches', async () => {
    // A reference from 7 through 13, over the example's second cycle starting on 12.
    const subject = referenceBeats(({ sample }) =>
      sample.tick >= 7 && sample.tick <= 13 ? { kind: 'reference', reason: OUT_OF_RHYTHM } : { kind: 'aligned' },
    );
    const { host, session, view } = await soloStarted(subject);
    session.setHelp('ghost', true);
    const source = new GhostInputSource('s');
    for (const tick of [8, 12, 13]) {
      host.tickUntil(() => host.engine.currentTick === tick);
      const track = session.getExampleTrack()!;
      expect(track, `tick ${tick}`).toMatchObject({ comparable: false, reference: true, reason: OUT_OF_RHYTHM });
      // On the ordinary alignment, the example's own cycle start included: no frame of another tick.
      expect(exampleFrameAt(track, tick)?.tick).toBe(tick);
      expect(track.alignment).not.toHaveProperty('through');
      expect(source.next(track, tick)).toMatchObject({
        visible: true,
        label: GHOST_REFERENCE_LABEL,
        footprints: [],
        speech: [],
        clickCrosses: false,
      });
      expect(view().outOfSync).toEqual({ reason: OUT_OF_RHYTHM, reference: true });
      expect(syncNote(view())).toEqual({ lead: 'Example only.', text: OUT_OF_RHYTHM });
    }
    // Its footprints are there to show, and not shown, while it is a reference.
    const uncoached = session.getExampleTrack()!;
    expect(upcomingFootprints({ ...uncoached, comparable: true }, 13)).not.toEqual([]);
    expect(upcomingFootprints(uncoached, 13)).toEqual([]);

    host.tick();
    const coached = session.getExampleTrack()!;
    expect(coached).toMatchObject({ comparable: true, reason: null });
    expect(coached).not.toHaveProperty('reference');
    expect(view().outOfSync).toBeNull();
    const back = source.next(coached, 14)!;
    expect(back).toMatchObject({ visible: true, label: GHOST_LABEL });
    expect(back).not.toHaveProperty('clickCrosses');
    expect(back.footprints).toEqual(upcomingFootprints(coached, 14));
    expect(back.footprints).not.toEqual([]);
  });

  it('goes on from the example’s last cycle when the learner’s cycles outrun it, and is never drawn past its last frame', async () => {
    const subject = referenceBeats(() => ({ kind: 'reference', reason: OUT_OF_RHYTHM }));
    const { host, session } = await soloStarted(subject);
    session.setHelp('ghost', true);
    const last = session.getExampleTrack()!.frames.at(-1)!.tick;
    expect(last).toBe(23);
    host.tickUntil(() => host.engine.currentTick === 23);
    expect(exampleFrameAt(session.getExampleTrack()!, 23)?.tick).toBe(23);
    // The learner's fourth cycle starts on 24: on the example's third, from its start.
    host.tick();
    const fourth = session.getExampleTrack()!;
    expect(fourth).toMatchObject({ reference: true, alignment: { learnerTick: 24, exampleTick: 18, cycle: 4 } });
    expect(exampleFrameAt(fourth, 24)?.tick).toBe(18);
    const source = new GhostInputSource('s');
    expect(source.next(fourth, 29)?.visible).toBe(true);
    expect(source.next(fourth, 30)).toMatchObject({ visible: false, footprints: [], speech: [] });
  });

  /**
   * The rail's winning line on each tick through `last` (`railNote`, as the strip draws it), with the
   * learner going out to the other tile on `out` so later cycles pass.
   */
  async function railed(
    policy: (context: ExampleMatchContext) => ExampleMatch,
    { ghost = true, out = 9, last = 30 }: { ghost?: boolean; out?: number; last?: number } = {},
  ) {
    const { host, session, view } = await soloStarted(referenceBeats(policy));
    session.setHelp('ghost', ghost);
    const lines = new Map<number, string | null>();
    host.tickUntil(() => {
      const line = railNote(view());
      lines.set(view().tick!, line === null ? null : `${line.lead} ${line.text}`);
      if (view().tick === out) host.learner(walkTo(AWAY));
      return view().tick === last;
    });
    session.exit();
    return lines;
  }
  const between = (lines: Map<number, string | null>, from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, index) => lines.get(from + index));

  const MISSED = 'Missed. Not out on the other tile.';
  const EXPLAINED = `${REFERENCE_LEAD} ${OUT_OF_RHYTHM}`;
  const referenceFrom =
    (from: number, to: number) =>
    ({ sample }: ExampleMatchContext): ExampleMatch =>
      sample.tick >= from && sample.tick <= to ? { kind: 'reference', reason: OUT_OF_RHYTHM } : { kind: 'aligned' };

  it('says why on the rail only once nothing before it has the line, and not at all if it ends first', async () => {
    // A reference on 8 alone, the tick the idle learner misses cycle 1: the miss has the line 8-13.
    const lines = await railed(referenceFrom(8, 8));
    expect(between(lines, 3, 7)).toEqual(Array(5).fill(null));
    expect(between(lines, 8, 13)).toEqual(Array(6).fill(MISSED));
    // Matching again since 9, it is never said, even with the line free from 14.
    expect(between(lines, 14, 30)).toEqual(Array(17).fill(null));
  });

  it('outlasting what had the line, says why for its full reading time from when it takes it', async () => {
    const reading = readingTicks(EXPLAINED);
    // A reference from 8 through 15: the miss has the line 8-13, then the reason from 14, read through
    // 14 + reading though matching again from 16, as a note is (`Spoken`).
    const lines = await railed(referenceFrom(8, 15));
    expect(between(lines, 8, 13)).toEqual(Array(6).fill(MISSED));
    expect(between(lines, 14, 14 + reading)).toEqual(Array(reading + 1).fill(EXPLAINED));
    expect(between(lines, 15 + reading, 30)).toEqual(Array(16 - reading).fill(null));
    // With the ghost off there is no reference to explain.
    const off = await railed(referenceFrom(8, 15), { ghost: false });
    expect([...off.values()]).not.toContain(EXPLAINED);
  });

  it('says why at once when the ghost is turned on during a reference', async () => {
    const { host, session, view } = await soloStarted(referenceBeats(referenceFrom(8, 20)));
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().tick === 15);
    expect(view().referenceNote).toBeNull();
    expect(railNote(view())).toBeNull();
    session.setHelp('ghost', true);
    expect(view()).toMatchObject({ tick: 15, referenceNote: OUT_OF_RHYTHM });
    expect(railNote(view())).toMatchObject({ lead: REFERENCE_LEAD, text: OUT_OF_RHYTHM });
    session.setHelp('ghost', false);
    expect(view().referenceNote).toBeNull();
  });

  it('is reviewed as a reference or as the example, frame by frame, scrubbing either way', async () => {
    const subject = referenceBeats(({ sample }) =>
      sample.tick === 7 ? { kind: 'reference', reason: OUT_OF_RHYTHM } : { kind: 'aligned' },
    );
    const { host, session, view } = await soloStarted(subject);
    const shown = () => {
      const track = session.getExampleTrack()!;
      return { reference: track.reference === true, reason: track.reason, outOfSync: view().outOfSync };
    };
    const live = new Map<number, ReturnType<typeof shown>>();
    host.tickUntil(() => {
      live.set(view().tick!, shown());
      return view().lastVerdict?.passed === false;
    });
    expect([6, 7, 8].map((tick) => live.get(tick)?.reference)).toEqual([false, true, false]);
    session.review();
    const order = [...Array(view().transport!.captured).keys()];
    for (const position of [...order, ...order.reverse()]) {
      session.seek(position);
      expect(shown(), `frame ${position}`).toEqual(live.get(view().tick!));
    }
  });
});

describe('the ghost in a drill', () => {
  it('is off by default, and a unit played with it shows but is never stored', async () => {
    const { host, session, view } = open(prayerSwitch);
    await host.settle();
    expect(view().help.ghost).toBe(false);
    session.setHelp('ghost', true);
    expect(view()).toMatchObject({ assisted: true });
    session.start();
    host.learnerScript.set(20, [protect('range')]);
    host.tickUntil(() => view().phase === 'verdict');
    expect(view()).toMatchObject({
      lastVerdict: { passed: true },
      recent: [{ id: 1, passed: true, assisted: true }],
      stats: { attempts: 0 },
    });
    expect(loadTechProgress(prayerSwitch.id, 1)).toBeNull();

    // Off again: the next attempt is the learner's own, and is stored.
    session.setHelp('ghost', false);
    host.elapse(view().verdictWaitMs!);
    await host.settle();
    expect(view()).toMatchObject({ phase: 'live', assisted: false });
    host.learnerScript.set(20, [protect('range')]);
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().recent).toEqual([
      { id: 1, passed: true, assisted: true },
      { id: 2, passed: true },
    ]);
    expect(loadTechProgress(prayerSwitch.id, 1)).toEqual({
      goalVersion: 1,
      attempts: 1,
      successes: 1,
      lastResult: CLEAN,
    });
  });

  it('marks only the open-ended cycles it was on in', async () => {
    const { host, session, view } = await soloStarted(waveLane);
    for (const { beforeOffset: offset, input } of waveLane.sections[0].example) {
      host.learnerScript.set(99 + offset, [asPlayed(input)]);
    }
    host.tickUntil(() => host.engine.currentTick === 120);
    // On, then off, inside the first cycle; the second is idle and unassisted.
    session.setHelp('ghost', true);
    expect(view().assisted).toBe(true);
    host.ticks(10);
    session.setHelp('ghost', false);
    expect(view().assisted).toBe(true);
    host.tickUntil(() => view().recent.length === 2);
    expect(view().recent).toEqual([
      { id: 1, passed: true, assisted: true },
      { id: 2, passed: false },
    ]);
    expect(loadTechProgress(waveLane.id, 1)).toEqual({
      goalVersion: 1,
      attempts: 1,
      successes: 0,
      lastResult: WAVE_MISS,
    });
  });
});

describe('the ghost after a verdict', () => {
  it('leaves an open-ended cycle missed without it unassisted, at its closure and on exit', async () => {
    for (const leave of ['closure', 'exit'] as const) {
      localStorage.clear();
      const { host, session, view } = await soloStarted(waveLane);
      host.tickUntil(() => view().lastVerdict?.passed === false);
      expect(view().tick).toBe(101);
      // The miss is final: help turned on and off after it does not reach back.
      session.setHelp('ghost', true);
      expect(view().assisted).toBe(false);
      host.ticks(2);
      session.setHelp('ghost', false);
      if (leave === 'closure') {
        host.tickUntil(() => view().recent.length === 1);
        expect(view().recent).toEqual([{ id: 1, passed: false }]);
      } else {
        session.exit();
      }
      expect(loadTechProgress(waveLane.id, 1)).toEqual({
        goalVersion: 1,
        attempts: 1,
        successes: 0,
        lastResult: WAVE_MISS,
      });
    }
  });

  it('leaves a one-shot attempt already failed unassisted', async () => {
    const { host, session, view } = await soloStarted(prayerSwitch);
    host.tickUntil(() => view().lastVerdict?.passed === false);
    expect(view().phase).toBe('live');
    session.setHelp('ghost', true);
    expect(view().assisted).toBe(false);
    host.tickUntil(() => view().phase === 'verdict');
    session.setHelp('ghost', false);
    expect(view().recent).toEqual([{ id: 1, passed: false }]);
    expect(loadTechProgress(prayerSwitch.id, 1)).toEqual({
      goalVersion: 1,
      attempts: 1,
      successes: 0,
      lastResult: RANGED_MISS,
    });
  });

  it('leaves a one-shot attempt already passed for good unassisted, and stores the clean pass', async () => {
    const { host, session, view } = await soloStarted(prayerSwitch);
    host.learnerScript.set(20, [protect('range')]);
    // The ranged hit lands with the prayer up on 22: the only cycle has passed, and nothing can undo it.
    host.tickUntil(() => host.engine.currentTick === 22);
    expect(view().phase).toBe('live');
    session.setHelp('ghost', true);
    expect(view().assisted).toBe(false);
    host.tickUntil(() => view().phase === 'verdict');
    expect(view()).toMatchObject({
      tick: 26,
      lastVerdict: { passed: true, tick: 22 },
      recent: [{ id: 1, passed: true }],
      stats: { attempts: 1, cleanPasses: 1 },
    });
    expect(view().recent[0]).not.toHaveProperty('assisted');
    expect(loadTechProgress(prayerSwitch.id, 1)).toEqual({
      goalVersion: 1,
      attempts: 1,
      successes: 1,
      lastResult: CLEAN,
    });
  });

  it('marks a one-shot attempt whose earlier section passed, when the ghost is on as a later one fails', async () => {
    const outThenBack = lobbyTech({
      id: 'out-then-back',
      sections: [
        {
          id: 'out',
          start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
          example: [beforeOffset(1, walkTo(AWAY))],
          goal: {
            expect: [],
            avoid: [],
            checkpoints: [onTile(AWAY, [1, 4], 'You stayed in.')],
            within: 5,
            timeout: '',
          },
        },
        {
          id: 'back',
          start: { name: 'tick nine', within: 5, matches: ({ tick }) => tick === 9 },
          example: [beforeOffset(1, walkTo(SPOT))],
          goal: {
            expect: [],
            avoid: [],
            checkpoints: [onTile(SPOT, [1, 4], 'You stayed out.')],
            within: 5,
            timeout: '',
          },
        },
      ],
    });
    const { host, session, view } = await soloStarted(outThenBack);
    host.learner(walkTo(AWAY));
    host.tickUntil(() => host.engine.currentTick === 5);
    expect(host.engine.getState().playerPosition).toEqual(AWAY);
    // The first section passed; the attempt can still fail, so the ghost turned on now counts.
    session.setHelp('ghost', true);
    expect(view().assisted).toBe(true);
    host.tickUntil(() => view().phase === 'verdict');
    expect(view()).toMatchObject({
      lastVerdict: { passed: false, sectionId: 'back' },
      recent: [{ id: 1, passed: false, assisted: true }],
    });
    expect(loadTechProgress(outThenBack.id, 1)).toBeNull();
  });

  it('still counts a unit assisted when the ghost was turned off before its verdict', async () => {
    const { host, session, view } = await soloStarted(prayerSwitch);
    session.setHelp('ghost', true);
    host.tick();
    session.setHelp('ghost', false);
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().recent).toEqual([{ id: 1, passed: false, assisted: true }]);
    expect(loadTechProgress(prayerSwitch.id, 1)).toBeNull();
  });
});
