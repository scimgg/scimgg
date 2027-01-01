// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setStorageNamespace } from '../../util/storage';
import { TECHS } from '../catalog';
import { missLine, stripMessage, unrecordedReason } from '../components/stripModel';
import { loadHelpToggles, TRAINING_HELP_KEY } from '../help';
import type { TrainingHost } from '../host';
import {
  type ActiveSetupFilter,
  EVERY_SETUP,
  type Hazard,
  type LessonPlaces,
  type LessonTeaching,
  type Measure,
  type Opportunity,
  type Outcome,
  type Sample,
  type Signal,
  type Tech,
} from '../model';
import { loadTechProgress, recordSoloVerdict } from '../progress';
import { readingTicks, wordCount } from '../reading';
import {
  NOTE_TICKS,
  NOTE_WAIT_TICKS,
  REARM_DELAY_MS,
  REVIEW_FRAME_LIMIT,
  randomVariation,
  rearmDelayMs,
  resultWaitMs,
  TrainingSession,
} from '../session';
import {
  countNumber,
  fakeTrainingView,
  listTechs,
  missWords,
  practiceOffers,
  RECEIPT_LIMIT,
  type TrainingSessionView,
  topicOrder,
} from '../sessionView';
import { beforeOffset, caseTell, decision, onTile, protect, tech, techVariation, variationsOf, walkTo } from '../tech';
import type { FakeHost } from './fakeHost';
import lineDodge from './fixtures/lobby/line-dodge.tech';
import {
  AWAY,
  asPlayed,
  clickMarkers,
  everySixth,
  holdTheSpot,
  inWorld,
  lobbyTech,
  open,
  prayerSwitch,
  SPOT,
  twoWays,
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

/** One-shot with a long cycle: the example moves away at once, idle misses only at offset 150. */
const longWait = lobbyTech({
  id: 'long-wait',
  sections: [
    {
      id: 'wait',
      start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
      example: [beforeOffset(1, walkTo(AWAY))],
      goal: {
        expect: [],
        avoid: [],
        checkpoints: [onTile(AWAY, [140, 150], 'You were not on the other tile.')],
        within: 150,
        timeout: '',
      },
    },
  ],
});

/** The wave lane's example by absolute tick for groups starting on `starts`. */
function playGroups(host: FakeHost, starts: readonly number[]): void {
  for (const start of starts) {
    for (const { beforeOffset: offset, input } of waveLane.sections[0].example) {
      host.learnerScript.set(start + offset, [asPlayed(input)]);
    }
  }
}

/** How long the verdict now showing waits before the next attempt: longer after a miss, to read it. */
const verdictWait = (view: () => TrainingSessionView) => view().verdictWaitMs ?? REARM_DELAY_MS;

/** The wave lane's stored result after its second group's miss. */
const WAVE_MISS = {
  outcome: 'miss',
  reason: 'A shadow wave hit you on the home tile. Run to the next marker when the wave is four tiles ahead.',
} as const;

describe('TrainingSession in Solo, one-shot', () => {
  it('waits for the learner first, then re-arms itself after every verdict without waiting', async () => {
    const { host, session, view } = open(prayerSwitch);
    expect(view()).toMatchObject({ mode: 'solo', phase: 'preparing' });
    await host.settle();
    expect(view()).toMatchObject({
      phase: 'ready',
      actions: { start: true, restart: true, solo: true, watch: true, review: false, exit: true },
      prompt: { text: 'Ranged tell: switch to Protect from Missiles.', offset: 1, now: false },
      stats: { unit: 'attempt', attempts: 0, cleanPasses: 0 },
    });
    // Nothing moves while ready.
    expect(host.clock).toBe('held');
    expect(host.input).toBe('blocked');
    expect(host.tick()).toBe(false);

    session.start();
    expect(view()).toMatchObject({ phase: 'live', tick: 18 });
    expect(host.clock).toBe('running');
    // Solo advances as the player's own play does: their auto-advance, or their stepping.
    expect(host.pace).toBe('player');
    expect(host.input).toBe('allowed');

    // Idle: the hit on 22 lands unprayed.
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().lastVerdict).toMatchObject({ passed: false, tick: 22, sectionId: 'switch', cycle: 1 });
    expect(view().stats).toMatchObject({ attempts: 1, cleanPasses: 0 });
    expect(view().actions.review).toBe(true);
    expect(view().mode).toBe('solo');
    // The verdict shows while the fight runs on: nothing pauses.
    expect(host.clock).toBe('running');
    expect(host.ticks(2)).toBe(2);
    expect(view().stats.attempts).toBe(1);

    host.elapse(verdictWait(view) - 1);
    expect(view().phase).toBe('verdict');
    host.elapse(1);
    await host.settle();
    // Straight back to live, no ready state; the last verdict stays until the next replaces it.
    expect(view()).toMatchObject({ phase: 'live', tick: 18, lastVerdict: { passed: false, tick: 22 } });

    host.tick();
    expect(view().prompt).toEqual({ text: 'Ranged tell: switch to Protect from Missiles.', offset: 1, now: true });
    expect(view().cycle).toMatchObject({
      sectionId: 'switch',
      number: 1,
      offset: 0,
      beats: [{ offset: 1 }],
      repeating: false,
    });
    host.learner(protect('range'));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().lastVerdict).toEqual({
      passed: true,
      tick: 22,
      sectionId: null,
      cycle: null,
      evidence: null,
      reason: null,
    });
    expect(view().stats).toMatchObject({ attempts: 2, cleanPasses: 1 });
    expect(view().recent).toEqual([
      { id: 1, passed: false },
      { id: 2, passed: true },
    ]);
    expect(loadTechProgress(prayerSwitch.id, 1)).toEqual({
      goalVersion: 1,
      attempts: 2,
      successes: 1,
      lastResult: { outcome: 'clean' },
    });
  });

  it('never counts a restart as a miss', async () => {
    const { host, session, view } = open(prayerSwitch);
    await host.settle();
    session.start();
    host.tick();
    host.learner(protect('range'));
    host.tickUntil(() => view().phase === 'verdict');
    session.restart();
    await host.settle();
    host.ticks(2);
    session.restart();
    await host.settle();
    expect(view()).toMatchObject({ phase: 'live', tick: 18, stats: { attempts: 1 } });
    expect(loadTechProgress(prayerSwitch.id, 1)?.attempts).toBe(1);
  });
});

/** Lets the fight's next tick be its last: the engine commits it and advances no further. */
function endFightOnNextTick(host: ReturnType<typeof open>['host']): void {
  const advance = host.engine.advanceTick.bind(host.engine);
  vi.spyOn(host.engine, 'advanceTick').mockImplementation((target) => {
    advance(target);
    vi.spyOn(host.engine, 'canAdvance').mockReturnValue(false);
  });
}

describe('a lesson that pauses after an attempt', () => {
  const paused = tech({ ...prayerSwitch, id: 'pause-for-feedback', pauseAfterAttempt: true });

  it('holds the result, lets the player continue without scoring again, and retries from the start', async () => {
    const { host, session, view } = open(paused);
    await host.settle();
    session.start();
    session.keepFighting();
    host.tickUntil(() => view().phase === 'verdict');
    host.elapse(30_000);
    expect(host.clock).toBe('held');
    expect(host.input).toBe('blocked');
    expect(view()).toMatchObject({
      awaitsRestart: true,
      attemptEnd: { passed: false, fight: 'paused' },
      stats: { attempts: 1, cleanPasses: 0 },
    });
    const receipt = view().receipts[0];
    session.keepFighting();
    expect(host.input).toBe('allowed');
    expect(host.ticks(3)).toBe(3);
    expect(view().attemptEnd?.fight).toBe('playing');
    expect(view().receipts).toEqual([receipt]);
    session.restart();
    await host.settle();
    expect(view()).toMatchObject({ phase: 'live', tick: 18, awaitsRestart: false });
    expect(view().attemptEnd).toBeUndefined();
    host.tickUntil(() => view().cycle !== null);
    host.learner(protect('range'));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().attemptEnd).toMatchObject({ passed: true, fight: 'paused' });
    expect(view().stats).toMatchObject({ attempts: 2, cleanPasses: 1 });
    session.exit();
  });

  it('tells a scored attempt the fight’s end cut off from the end of the fight played on after it', async () => {
    const cutOff = open(paused);
    await cutOff.host.settle();
    cutOff.session.start();
    cutOff.host.tick();
    endFightOnNextTick(cutOff.host);
    cutOff.host.tick();
    expect(cutOff.view()).toMatchObject({
      phase: 'verdict',
      awaitsRestart: true,
      attemptEnd: {
        passed: false,
        reason: 'The fight ended at tick 20 before the lesson was complete.',
        fight: 'ended',
        continued: false,
      },
    });
    // There is no fight left to go on with.
    cutOff.session.keepFighting();
    expect(cutOff.view().attemptEnd).toMatchObject({ fight: 'ended', continued: false });
    expect(cutOff.host.input).toBe('blocked');

    const { host, session, view } = open(paused);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().attemptEnd).toMatchObject({ fight: 'paused', continued: false });
    session.keepFighting();
    host.tick();
    expect(view().attemptEnd).toMatchObject({ fight: 'playing', continued: true });
    endFightOnNextTick(host);
    host.tick();
    expect(view().attemptEnd).toMatchObject({ passed: false, fight: 'ended', continued: true });
  });
});

describe('TrainingSession in Solo, open-ended', () => {
  it('counts cycles through pass, miss and pass, and never stops or pauses', async () => {
    const { host, session, view } = open(waveLane);
    await host.settle();
    playGroups(host, [99, 239]);
    session.start();
    host.tickUntil(() => view().tick === 99);
    expect(view().cycle).toEqual({
      sectionId: 'cross-and-return',
      number: 1,
      offset: 0,
      length: 70,
      beats: [
        { offset: 1, prompt: 'Wave four tiles ahead: run to the first marker.' },
        { offset: 14, prompt: 'Next wave: run to the second marker.' },
        { offset: 20, prompt: 'Last wave: run to the third marker.' },
      ],
      repeating: true,
      decided: false,
    });
    expect(view().prompt).toMatchObject({ offset: 1, now: true });
    host.tickUntil(() => view().tick === 105);
    expect(view().prompt).toMatchObject({ offset: 14, now: false });

    host.tickUntil(() => view().tick === 171);
    // The miss in group 2 shows at once; play goes on.
    expect(view()).toMatchObject({
      phase: 'live',
      lastVerdict: { passed: false, tick: 171, cycle: 2, evidence: 'shadow wave hit' },
      review: { tick: 171, sectionId: 'cross-and-return', cycle: 2, evidence: 'shadow wave hit' },
      actions: { review: true },
      stats: { attempts: 1, cleanPasses: 1 },
    });
    expect(host.clock).toBe('running');

    host.tickUntil(() => view().recent.length === 3);
    expect(view().tick).toBe(309);
    expect(view().recent.map((result) => result.passed)).toEqual([true, false, true]);
    expect(view()).toMatchObject({
      phase: 'live',
      stats: { unit: 'cycle', attempts: 3, cleanPasses: 2 },
      cycle: { number: 4, offset: 0 },
    });
    expect(loadTechProgress(waveLane.id, 1)).toEqual({
      goalVersion: 1,
      attempts: 3,
      successes: 2,
      lastResult: { outcome: 'clean' },
    });
    // Past the authored count, still going.
    expect(host.ticks(80)).toBe(80);
    expect(view().stats.attempts).toBe(4);
  });

  it('holds a miss decided before Review open, and records it as waiting it out does once Review closes', async () => {
    const waited = open(waveLane);
    await waited.host.settle();
    playGroups(waited.host, [99, 239]);
    waited.session.start();
    waited.host.tickUntil(() => waited.view().recent.length === 2);
    const recorded = loadTechProgress(waveLane.id, 1);
    const { recent, stats } = waited.view();
    expect(recorded).toEqual({ goalVersion: 1, attempts: 2, successes: 1, lastResult: WAVE_MISS });
    waited.session.exit();
    localStorage.clear();

    const { host, session, view } = open(waveLane);
    await host.settle();
    playGroups(host, [99, 239]);
    session.start();
    host.tickUntil(() => view().tick === 171);
    expect(view().lastVerdict).toMatchObject({ passed: false, tick: 171, cycle: 2 });
    const before = loadTechProgress(waveLane.id, 1);
    session.review();
    // Review holds the loop as it stands: the decided miss is still open, and nothing is recorded.
    expect(loadTechProgress(waveLane.id, 1)).toEqual(before);
    expect(host.tick()).toBe(false);
    session.closeReview();
    host.tickUntil(() => view().recent.length === 2);
    expect(loadTechProgress(waveLane.id, 1)).toEqual(recorded);
    expect(view().recent).toEqual(recent);
    expect(view().stats).toEqual(stats);
    // Counted once: leaving and exiting add nothing.
    session.solo();
    await host.settle();
    session.exit();
    expect(loadTechProgress(waveLane.id, 1)).toEqual(recorded);
  });

  it.each([
    'restart',
    'watch',
    'exit',
  ] as const)('records nothing for an undecided cycle a %s interrupts, and a decided miss once', async (action) => {
    const { host, session, view } = open(waveLane);
    await host.settle();
    playGroups(host, [99]);
    session.start();
    host.tickUntil(() => view().tick === 100);
    expect(view().cycle).toMatchObject({ number: 1, decided: false });
    session[action]();
    await host.settle();
    expect(loadTechProgress(waveLane.id, 1)).toBeNull();
    expect(view().stats.attempts).toBe(0);
    if (action === 'exit') return;

    if (action === 'watch') session.solo();
    await host.settle();
    if (view().phase === 'ready') session.start();
    // Group 1 passes (counted when it closes at 169); group 2's miss is decided at 171, still open.
    host.tickUntil(() => view().tick === 171);
    expect(view()).toMatchObject({ lastVerdict: { passed: false, cycle: 2 }, cycle: { number: 2, decided: true } });
    expect(loadTechProgress(waveLane.id, 1)?.attempts).toBe(1);
    session[action]();
    await host.settle();
    expect(loadTechProgress(waveLane.id, 1)).toEqual({
      goalVersion: 1,
      attempts: 2,
      successes: 1,
      lastResult: WAVE_MISS,
    });
    session.exit();
    expect(loadTechProgress(waveLane.id, 1)?.attempts).toBe(2);
  });

  it('publishes once for the tick the fight ends on', async () => {
    const { host, session, views, view } = open(prayerSwitch);
    await host.settle();
    session.start();
    host.tick();
    endFightOnNextTick(host);
    const before = views.length;
    host.tick();
    expect(views.length - before).toBe(1);
    expect(view()).toMatchObject({ phase: 'verdict', tick: 20, lastVerdict: { passed: false, tick: 20 } });
  });

  it('publishes at most once per committed tick', async () => {
    const { host, session, views } = open(waveLane);
    await host.settle();
    session.start();
    const before = views.length;
    expect(host.ticks(150)).toBe(150);
    expect(views.length - before).toBeLessThanOrEqual(150);
    expect(new Set(views.slice(before).map((view) => view.tick)).size).toBe(views.length - before);
  });

  it('finds the rhythm through an entry again after a miss', async () => {
    const { host, session, view } = open(holdTheSpot);
    await host.settle();
    expect(view()).toMatchObject({ entry: 'finding', prompt: null });
    session.start();
    expect(view()).toMatchObject({ entry: 'finding', waitingFor: 'the sixth tick' });
    host.tickUntil(() => view().entry === 'in-cycle');
    expect(view().tick).toBe(7);
    host.tickUntil(() => view().recent.length === 2);
    expect(view().recent.map((result) => result.passed)).toEqual([true, true]);

    // Step away before the next beat: a miss, then finding the rhythm again.
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().lastVerdict?.passed === false);
    expect(view()).toMatchObject({ entry: 'finding', lastVerdict: { reason: 'You left the spot.' }, phase: 'live' });
    host.learner(walkTo(SPOT));
    host.tickUntil(() => view().recent.length === 4);
    expect(view().recent.map((result) => result.passed)).toEqual([true, true, false, true]);
    expect(view().entry).toBe('in-cycle');
    expect(loadTechProgress(holdTheSpot.id, 1)).toMatchObject({ attempts: 4, successes: 3 });
  });
});

describe('TrainingSession when the fight ends on a re-entry tick', () => {
  /** Two passes, then a step away: the third cycle misses, which sends the learner back to finding. */
  async function passTwiceThenLeave(endAt?: number) {
    const opened = open(holdTheSpot);
    const { host, session, view } = opened;
    if (endAt !== undefined) {
      const canAdvance = host.engine.canAdvance.bind(host.engine);
      vi.spyOn(host.engine, 'canAdvance').mockImplementation(() => host.engine.currentTick < endAt && canAdvance());
    }
    await host.settle();
    session.start();
    host.tickUntil(() => view().recent.length === 2);
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().lastVerdict?.passed === false || view().phase === 'verdict');
    return opened;
  }

  it('keeps the actual miss as the verdict and the Review anchor', async () => {
    const probe = await passTwiceThenLeave();
    const miss = probe.view().lastVerdict!;
    expect(miss).toMatchObject({ passed: false, sectionId: 'hold', cycle: 3, reason: 'You left the spot.' });
    expect(probe.view().entry).toBe('finding');
    probe.session.exit();
    localStorage.clear();

    const { session, view } = await passTwiceThenLeave(miss.tick);
    expect(view()).toMatchObject({
      phase: 'verdict',
      lastVerdict: miss,
      review: { tick: miss.tick, sectionId: 'hold', cycle: 3, reason: 'You left the spot.' },
      recent: [{ passed: true }, { passed: true }, { passed: false }],
      stats: { attempts: 3, cleanPasses: 2 },
    });
    session.review();
    expect(view()).toMatchObject({ mode: 'review', review: { tick: miss.tick, cycle: 3 } });
    session.seek(Number.MAX_SAFE_INTEGER);
    expect(view().tick).toBe(miss.tick);
  });
});

describe('TrainingSession in Watch', () => {
  /** prayerSwitch's demonstration: its seek's last tick, held as the opening, then ticks 19 to 26. */
  const OPENING = 18;
  const FRAMES = 9;

  async function opened(subject: Tech = prayerSwitch, options: Parameters<typeof open>[2] = {}) {
    const opening = open(subject, 'watch', { watch: 'open', ...options });
    await opening.host.settle();
    return opening;
  }

  it('rests on its held opening, nothing fed and the clock held, until the learner plays it', async () => {
    const { host, view } = await opened();
    expect(view()).toMatchObject({
      mode: 'watch',
      phase: 'paused',
      tick: OPENING,
      watch: { state: 'opening', variation: 0 },
      transport: { position: 0, captured: FRAMES, length: FRAMES, playing: false, ended: false },
    });
    // The whole demonstration was replayed quietly, then the fight set back on its opening.
    expect(host.reconstructs).toBe(1);
    expect(host.engine.currentTick).toBe(OPENING);
    expect(host.shown).toBe('live');
    expect(host.releases).toBe(0);
    expect(host.fedLog).toEqual([]);
    expect(host.clock).toBe('held');
    expect(host.tick()).toBe(false);
    expect(host.input).toBe('blocked');
    host.elapse(60_000);
    await host.settle();
    expect(view().watch?.state).toBe('opening');
    expect(host.releases).toBe(0);
  });

  it("plays the take on the learner's character at the normal tick, input blocked, to a held ending, and scores nothing", async () => {
    const { host, session, view } = await opened();
    session.watch();
    expect(view()).toMatchObject({ phase: 'watching', watch: { state: 'playing' }, transport: { playing: true } });
    // The demonstration plays by itself, whatever the player's auto-advance.
    expect(host.pace).toBe('self');
    host.learner(protect('magic'));
    expect(host.dropped).toEqual([protect('magic')]);

    host.tickUntil(() => view().phase === 'paused');
    expect(host.fedLog).toEqual([{ beforeTick: 20, input: protect('range') }]);
    expect(host.engine.getState().activePrayer).toBe('ProtectRange');
    expect(view()).toMatchObject({
      tick: 26,
      watch: { state: 'ended' },
      transport: { position: FRAMES - 1, captured: FRAMES, length: FRAMES, playing: false, ended: true },
      lastVerdict: null,
      stats: { attempts: 0 },
      recent: [],
      review: null,
    });
    expect(host.clock).toBe('held');
    expect(host.tick()).toBe(false);
    expect(loadTechProgress(prayerSwitch.id, 1)).toBeNull();
  });

  it('from another mode, shows the held opening while it is prepared, then plays', async () => {
    const { host, session, view } = open(prayerSwitch);
    await host.settle();
    session.watch();
    expect(view()).toMatchObject({ mode: 'watch', phase: 'preparing', transport: null, watch: { state: 'opening' } });
    await host.settle();
    expect(view()).toMatchObject({ mode: 'watch', phase: 'watching', watch: { state: 'playing' } });
    expect(host.clock).toBe('running');
  });

  it('seeks to the first frame paused, steps both ways, and seeks to the last as the held ending, playing nothing', async () => {
    const { host, session, view } = await opened();
    session.seek(0);
    expect(view()).toMatchObject({ tick: OPENING, watch: { state: 'paused' }, transport: { position: 0 } });
    // The fight stands on the opening: it is shown live, the interface and all.
    expect(host.shown).toBe('live');
    session.step(1);
    expect(view()).toMatchObject({ tick: 19, watch: { state: 'paused' }, transport: { position: 1 } });
    expect(host.shown).toEqual({ tick: 19, tile: expect.any(Array) });
    session.step(-1);
    expect(view().transport?.position).toBe(0);
    expect(host.shown).toBe('live');

    session.seek(FRAMES - 1);
    expect(view()).toMatchObject({ tick: 26, watch: { state: 'ended' }, transport: { ended: true } });
    expect(host.shown).toEqual(expect.objectContaining({ tick: 26 }));
    session.step(1);
    expect(view()).toMatchObject({ watch: { state: 'ended' }, transport: { position: FRAMES - 1 } });
    session.step(-1);
    expect(view()).toMatchObject({
      tick: 25,
      watch: { state: 'paused' },
      transport: { position: FRAMES - 2, ended: false },
    });
    session.seek(Number.MAX_SAFE_INTEGER);
    expect(view().transport?.position).toBe(FRAMES - 1);
    expect(host.releases).toBe(0);
    expect(host.fedLog).toEqual([]);
    expect(host.reconstructs).toBe(1);
  });

  it('shows the cycle and the prompt of the frame shown, not of the live judge', async () => {
    const { session, view } = await opened();
    expect(view().cycle).toBeNull();
    session.seek(1);
    expect(view()).toMatchObject({
      tick: 19,
      cycle: { sectionId: 'switch', number: 1, offset: 0 },
      prompt: { offset: 1, now: true },
    });
    session.step(1);
    expect(view()).toMatchObject({ tick: 20, cycle: { offset: 1 } });
    expect(view().prompt).toBeNull();
    session.seek(FRAMES - 1);
    expect(view().cycle).toBeNull();
  });

  it('plays from a frame the fight does not stand on by replaying it there quietly first, feeding nothing twice', async () => {
    const { host, session, view } = await opened();
    session.seek(3);
    session.play();
    // The frame stays shown while the fight is replayed to it; the clock waits.
    expect(view()).toMatchObject({ phase: 'watching', watch: { state: 'playing' }, transport: { position: 3 } });
    expect(host.clock).toBe('held');
    expect(host.shown).toEqual(expect.objectContaining({ tick: 21 }));
    await host.settle();
    expect(host.reconstructs).toBe(2);
    expect(host.engine.currentTick).toBe(21);
    expect(host.shown).toBe('live');
    expect(host.clock).toBe('running');
    host.tick();
    expect(view()).toMatchObject({ tick: 22, transport: { position: 4, playing: true } });
    host.tickUntil(() => view().transport?.ended === true);
    // The prayer was clicked in the quiet replay, before frame 3: never fed to the live fight.
    expect(host.fedLog).toEqual([]);
    expect(host.engine.getState().activePrayer).toBe('ProtectRange');
    expect(view().tick).toBe(26);
  });

  it('pauses where it is and plays on from there with nothing replayed', async () => {
    const { host, session, view } = await opened();
    session.play();
    host.ticks(3);
    session.pause();
    expect(view()).toMatchObject({ phase: 'paused', watch: { state: 'paused' }, transport: { position: 3 } });
    expect(host.clock).toBe('held');
    expect(host.tick()).toBe(false);
    session.play();
    expect(host.clock).toBe('running');
    host.tickUntil(() => view().transport?.ended === true);
    expect(host.reconstructs).toBe(1);
    expect(host.fedLog).toEqual([{ beforeTick: 20, input: protect('range') }]);
  });

  it('replays the same demonstration from its start once ended, by watch, play, replay and restart alike', async () => {
    for (const again of ['watch', 'play', 'replay', 'restart'] as const) {
      const { host, session, view } = await opened();
      session.watch();
      host.tickUntil(() => view().transport?.ended === true);
      session[again]();
      await host.settle();
      expect(view(), again).toMatchObject({
        phase: 'watching',
        watch: { state: 'playing' },
        transport: { position: 0, playing: true, captured: FRAMES },
      });
      // Back to the opening by the same replay, the demonstration not replayed for the transport again.
      expect(host.reconstructs, again).toBe(2);
      expect(host.engine.currentTick, again).toBe(OPENING);
      host.tickUntil(() => view().transport?.ended === true);
      expect(view().tick, again).toBe(26);
    }
  });

  it('drops a replay to play from that has not reached its frame when anything newer comes', async () => {
    const { host, session, view } = await opened();
    session.seek(3);
    host.gated = true;
    session.play();
    await host.settle();
    session.seek(5);
    host.openGates();
    await host.settle();
    expect(view()).toMatchObject({ phase: 'paused', watch: { state: 'paused' }, transport: { position: 5 } });
    expect(host.clock).toBe('held');
    expect(host.releases).toBe(0);
    expect(host.shown).toEqual(expect.objectContaining({ tick: 23 }));
    // The fight stands on no frame now: Play replays it to the one shown.
    host.gated = false;
    session.play();
    await host.settle();
    expect(host.engine.currentTick).toBe(23);
    expect(host.clock).toBe('running');
  });

  it('drops a preparation that something newer superseded', async () => {
    const { host, session, view } = open(prayerSwitch, 'watch');
    host.gated = true;
    await host.settle();
    session.solo();
    host.openGates();
    await host.settle();
    host.openGates();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'solo', phase: 'ready', watch: null, transport: null });
    expect(host.releases).toBe(0);
    expect(host.fedLog).toEqual([]);
  });

  it('shows whether the rhythm was found as it stood on the frame shown', async () => {
    const { host, session, view } = await opened(holdTheSpot);
    session.play();
    host.tickUntil(() => view().entry === 'in-cycle');
    host.ticks(2);
    session.pause();
    expect(view().entry).toBe('in-cycle');
    session.seek(0);
    expect(view().entry).toBe('finding');
  });

  it('starts Solo from a fresh ready state', async () => {
    const { host, session, view } = await opened();
    session.play();
    host.ticks(4);
    session.solo();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'solo', phase: 'ready', tick: null, transport: null, watch: null });
    expect(host.engine.currentTick).toBe(OPENING);
  });
});

// A paused example restored (`openExample(world, position)`, Stage 6): the same frame an
// uninterrupted Watch paused there shows, and the same fight from there on.
describe('TrainingSession restoring a paused example', () => {
  /** What the frame shown says and what the live fight holds under it. */
  function standing(host: FakeHost, view: TrainingSessionView) {
    const state = host.engine.getState();
    return {
      tick: view.tick,
      cycle: view.cycle,
      prompt: view.prompt,
      entry: view.entry,
      stepMarks: view.stepMarks,
      objectMarks: view.objectMarks,
      watch: view.watch,
      transport: view.transport,
      shown: host.shown,
      engineTick: host.engine.currentTick,
      player: state.playerPosition,
      path: state.playerMovementPath,
      prayer: state.activePrayer,
      npcs: state.npcs.map(({ id, alive, position }) => ({ id, alive, position })),
    };
  }

  /** The uninterrupted Watch: played from its opening, paused on frame `position`. */
  async function pausedAt(subject: Tech, position: number) {
    const opening = open(subject, 'watch', { watch: 'open' });
    await opening.host.settle();
    opening.session.play();
    opening.host.ticks(position);
    opening.session.pause();
    return opening;
  }

  /** A restore of frame `position`, settled. */
  async function restoredAt(subject: Tech, position: number) {
    const restoring = open(subject, 'watch', { watch: 'open', resumeAt: position });
    await restoring.host.settle();
    return restoring;
  }

  /** The frames worth restoring at in `subject`'s demonstration, found on an uninterrupted Watch. */
  async function landmarks(subject: Tech) {
    const { host, session, view } = await opened(subject);
    session.play();
    const frames: { readonly view: TrainingSessionView; readonly moving: boolean }[] = [
      { view: view(), moving: false },
    ];
    host.tickUntil(() => {
      frames.push({ view: view(), moving: host.engine.getState().playerMovementPath.length > 0 });
      return view().transport?.ended === true;
    });
    const fed = host.fedLog.map(({ beforeTick }) => beforeTick);
    const length = view().transport!.length;
    const tell = frames.findIndex(({ view: frame }) => frame.prompt?.now === true);
    const afterInput = frames.findIndex(({ view: frame }) => frame.tick !== null && frame.tick >= fed[0]);
    const midWalk = frames.findIndex(({ moving }, index) => index > 0 && moving);
    return { length, tell, afterInput, midWalk };
  }

  async function opened(subject: Tech) {
    const opening = open(subject, 'watch', { watch: 'open' });
    await opening.host.settle();
    return opening;
  }

  it.each([
    ['prayerSwitch', prayerSwitch],
    ['waveLane', waveLane],
  ] as const)('%s: restores each kind of frame exactly as an uninterrupted Watch paused there', async (_, subject) => {
    const { length, tell, afterInput, midWalk } = await landmarks(subject);
    const positions = {
      'before the first input': 0,
      'at a tell': tell,
      'after an input': afterInput,
      'mid-walk': midWalk,
      'near the end': length - 2,
    };
    for (const [where, position] of Object.entries(positions)) {
      if (position < 0) continue;
      const uninterrupted = await pausedAt(subject, position);
      const restored = await restoredAt(subject, position);
      expect(restored.view().watch?.state, where).toBe('paused');
      expect(standing(restored.host, restored.view()), where).toEqual(
        standing(uninterrupted.host, uninterrupted.view()),
      );
      // Only that frame was ever shown, and nothing heard, clicked or judged on the way.
      expect(
        restored.views.filter((frame) => frame.watch?.state === 'opening' && frame.transport !== null),
        where,
      ).toEqual([]);
      expect(restored.host.fedLog, where).toEqual([]);
      expect(restored.host.releases, where).toBe(0);
      expect(restored.host.audio, where).toEqual([]);
      expect(restored.view().lastVerdict, where).toBeNull();
      // Played on through the same transport: the same remaining inputs, the same ending.
      // An uninterrupted Watch feeds the next tick's inputs as it reaches a frame; a restore, on Play.
      const pausedTick = uninterrupted.view().tick!;
      uninterrupted.session.play();
      restored.session.play();
      await restored.host.settle();
      uninterrupted.host.tickUntil(() => uninterrupted.view().transport?.ended === true);
      restored.host.tickUntil(() => restored.view().transport?.ended === true);
      expect(restored.host.fedLog, where).toEqual(
        uninterrupted.host.fedLog.filter(({ beforeTick }) => beforeTick > pausedTick),
      );
      expect(standing(restored.host, restored.view()), where).toEqual(
        standing(uninterrupted.host, uninterrupted.view()),
      );
      expect(restored.view().stats, where).toEqual(uninterrupted.view().stats);
      expect(loadTechProgress(subject.id, subject.goalVersion), where).toBeNull();
    }
  });

  it('never restores the held ending, or a frame the demonstration does not have, as paused: the opening instead', async () => {
    const { length } = await landmarks(prayerSwitch);
    for (const position of [length - 1, length, -1, 2.5, Number.MAX_SAFE_INTEGER]) {
      const { host, view } = await restoredAt(prayerSwitch, position);
      expect(view(), String(position)).toMatchObject({
        watch: { state: 'opening', variation: 0 },
        transport: { position: 0, ended: false },
      });
      expect(host.shown, String(position)).toBe('live');
      expect(host.engine.currentTick, String(position)).toBe(18);
    }
  });

  it('restores the world asked for, never another', async () => {
    for (const world of [0, 1]) {
      const { view } = await (async () => {
        const restoring = open(twoWays, 'watch', { watch: 'open', variation: world, resumeAt: 1 });
        await restoring.host.settle();
        return restoring;
      })();
      expect(view().watch).toMatchObject({ state: 'paused', variation: world });
      expect(view().variation?.index).toBe(world);
    }
  });

  it('falls back to the held opening when the reconstruction fails, and plays from there', async () => {
    const { host, session, view } = open(prayerSwitch, 'watch', { watch: 'open', resumeAt: 3 });
    // The first quiet replay (the demonstration) succeeds; the restore's own fails.
    const reconstruct = host.reconstruct.bind(host);
    let calls = 0;
    host.reconstruct = (tech, play) => {
      calls += 1;
      return calls === 2 ? Promise.reject(new Error('lost')) : reconstruct(tech, play);
    };
    await host.settle();
    expect(view()).toMatchObject({
      phase: 'paused',
      error: null,
      watch: { state: 'opening' },
      transport: { position: 0 },
    });
    expect(host.engine.currentTick).toBe(18);
    expect(host.shown).toBe('live');
    session.play();
    host.tickUntil(() => view().transport?.ended === true);
    expect(host.fedLog).toEqual([{ beforeTick: 20, input: protect('range') }]);
  });

  it('drops a restore that something newer superseded while it was prepared', async () => {
    const { host, session, view } = open(prayerSwitch, 'watch', { watch: 'open', resumeAt: 3 });
    host.gated = true;
    await host.settle();
    session.openExample(0);
    host.gated = false;
    host.openGates();
    await host.settle();
    host.openGates();
    await host.settle();
    expect(view()).toMatchObject({ watch: { state: 'opening' }, transport: { position: 0 } });
    expect(host.engine.currentTick).toBe(18);
  });
});

describe('TrainingSession after a setup error', () => {
  it('offers Watch again once a retry performs the example', async () => {
    const { host, session, view } = open(prayerSwitch);
    const perform = host.performance.bind(host);
    vi.spyOn(host, 'performance')
      .mockImplementationOnce(() => Promise.reject(new Error('transient')))
      .mockImplementation(perform);
    await host.settle();
    expect(view()).toMatchObject({ phase: 'error', actions: { watch: false } });
    expect(session.getExampleTrack()).toBeNull();
    session.restart();
    await host.settle();
    expect(view()).toMatchObject({ phase: 'ready', error: null, actions: { watch: true } });
    // The performance arrived: the ghost and the pointer have an example to draw.
    expect(session.getExampleTrack()?.frames.length).toBeGreaterThan(0);
    session.watch();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'watch', phase: 'watching' });
  });
});

describe('TrainingSession in Review', () => {
  it('is unavailable until a miss, then scrubs the miss from its cycle start, and returns to ready', async () => {
    const { host, session, view } = open(prayerSwitch);
    await host.settle();
    session.review();
    expect(view()).toMatchObject({ mode: 'solo', phase: 'ready', actions: { review: false } });

    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    session.review();
    expect(view()).toMatchObject({
      mode: 'review',
      phase: 'reviewing',
      tick: 19,
      review: { tick: 22, sectionId: 'switch', cycle: 1, evidence: "Yama's ranged hit" },
      transport: { position: 0, captured: 4, length: 4, playing: true, ended: false },
    });
    expect(host.clock).toBe('held');
    expect(host.input).toBe('blocked');
    host.elapse(600 * 3);
    expect(view()).toMatchObject({ tick: 22, transport: { position: 3, playing: false, ended: true } });
    expect(host.shown).toEqual({ tick: 22, tile: [31, 37] });

    session.step(-1);
    expect(view().tick).toBe(21);
    session.replay();
    expect(view()).toMatchObject({ tick: 19, transport: { playing: true } });
    host.elapse(600);
    expect(view().tick).toBe(20);

    session.solo();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'solo', phase: 'ready', transport: null, actions: { review: true } });
    expect(host.shown).toBe('live');
    expect(loadTechProgress(prayerSwitch.id, 1)?.attempts).toBe(1);
  });

  it(`keeps at most ${REVIEW_FRAME_LIMIT} frames, the ones up to the miss`, async () => {
    const { host, session, view } = open(longWait);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().lastVerdict).toMatchObject({ passed: false, tick: 153, reason: 'You were not on the other tile.' });
    session.review();
    session.seek(0);
    expect(view()).toMatchObject({ tick: 54, transport: { captured: REVIEW_FRAME_LIMIT } });
    session.seek(REVIEW_FRAME_LIMIT);
    expect(view().tick).toBe(153);
  });

  it("shows the entry of the learner's own frames, not of the live judge", async () => {
    const { host, session, view } = open(holdTheSpot);
    await host.settle();
    session.start();
    host.tickUntil(() => view().recent.length === 2);
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().lastVerdict?.passed === false);
    // The miss sent the live judge back to finding; the missed cycle was played in the rhythm.
    expect(view().entry).toBe('finding');
    session.review();
    session.pause();
    expect(view()).toMatchObject({ mode: 'review', entry: 'in-cycle' });
    // The miss frame shows what the live strip showed on it: back to finding.
    session.seek(Number.MAX_SAFE_INTEGER);
    expect(view().entry).toBe('finding');
  });

  it('ignores a restart', async () => {
    const { host, session, view } = open(prayerSwitch);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    session.review();
    session.seek(2);
    const shown = view();
    const prepares = host.prepares;
    session.restart();
    await host.settle();
    expect(view()).toBe(shown);
    expect(host.prepares).toBe(prepares);
  });

  it('anchors on the most recent miss in open-ended practice', async () => {
    const { host, session, view } = open(waveLane);
    await host.settle();
    session.start();
    host.tickUntil(() => view().recent.length === 3);
    expect(view().review).toMatchObject({ tick: 241, cycle: 3 });
    session.review();
    expect(view()).toMatchObject({ tick: 239, transport: { captured: 3 } });
    // Open over the loop: Back returns to its next unit, the loop's fourth.
    expect(view().reviewReturn).toEqual({ attempt: 4, mode: 'solo' });
  });

  /** prayerSwitch's first attempt missed (idle), and its retry under way, `ticks` into it. */
  async function retrying(ticks = 2) {
    const opened = open(prayerSwitch);
    const { host, session, view } = opened;
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    const miss = view().latestJudged!;
    host.elapse(verdictWait(view));
    await host.settle();
    host.ticks(ticks);
    return { ...opened, miss };
  }

  it('holds the retry under way and returns to the same attempt: nothing counted, re-armed or set up', async () => {
    const { host, session, view, miss } = await retrying();
    expect(miss).toMatchObject({ unit: 1, outcome: 'miss' });
    const before = view();
    expect(before).toMatchObject({ mode: 'solo', phase: 'live', runningAttempt: 2, latestJudged: miss });
    const tick = host.engine.currentTick;
    const prepares = host.prepares;
    const position = before.cycle;

    session.review(miss.id);
    expect(view()).toMatchObject({
      mode: 'review',
      phase: 'reviewing',
      runningAttempt: null,
      reviewReturn: { attempt: 2, mode: 'solo' },
      latestJudged: miss,
      transport: { position: 0, playing: true },
    });
    expect(host).toMatchObject({ clock: 'held', input: 'blocked' });
    expect(host.shown).not.toBe('live');
    // However long it plays or rests, the held attempt does not move.
    host.elapse(60_000);
    await host.settle();
    expect(host.tick()).toBe(false);
    expect(host.engine.currentTick).toBe(tick);
    expect(host.prepares).toBe(prepares);

    session.closeReview();
    expect(view()).toMatchObject({
      mode: 'solo',
      phase: 'live',
      runningAttempt: 2,
      reviewReturn: null,
      transport: null,
      tick: before.tick,
      stats: before.stats,
      recent: before.recent,
      receipts: before.receipts,
      latestJudged: miss,
    });
    expect(view().cycle).toEqual(position);
    expect(host).toMatchObject({ clock: 'running', input: 'allowed', shown: 'live' });
    expect(loadTechProgress(prayerSwitch.id, 1)?.attempts).toBe(1);
    // The same attempt plays on to its own verdict, numbered as it was.
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().latestJudged).toMatchObject({ unit: 2 });
    expect(view().recent.map((result) => result.id)).toEqual([1, 2]);
    expect(host.prepares).toBe(prepares);
  });

  it("holds a verdict's wait, and the re-arm comes once Review closes", async () => {
    const { host, session, view } = open(prayerSwitch);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    const prepares = host.prepares;
    session.review();
    expect(view().reviewReturn).toEqual({ attempt: 1, mode: 'solo' });
    host.elapse(60_000);
    await host.settle();
    expect(host.prepares).toBe(prepares);
    session.closeReview();
    expect(view()).toMatchObject({ mode: 'solo', phase: 'verdict', runningAttempt: null });
    host.elapse(verdictWait(view));
    await host.settle();
    expect(host.prepares).toBe(prepares + 1);
    expect(view()).toMatchObject({ phase: 'live', runningAttempt: 2 });
  });

  it("holds Guided's hold with its gate, and Back answers it as before", async () => {
    const { host, session, view } = await retrying(0);
    session.guided();
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'holding');
    const gate = host.input;
    expect(view()).toMatchObject({ runningAttempt: 1, guided: { state: 'holding' } });
    session.review();
    expect(view().reviewReturn).toEqual({ attempt: 1, mode: 'guided' });
    expect(host.input).toBe('blocked');
    session.closeReview();
    expect(view()).toMatchObject({ mode: 'guided', phase: 'holding', guided: { state: 'holding' } });
    expect(host.input).toBe(gate);
    expect(host.clock).toBe('held');
    host.learner(protect('range'));
    expect(view()).toMatchObject({ phase: 'live', guided: { state: 'between' } });
    expect(host.clock).toBe('running');
  });

  it('holds Watch where it plays, and plays on from there', async () => {
    const { host, session, view } = await retrying(0);
    session.watch();
    await host.settle();
    host.tick();
    host.tick();
    const { transport } = view();
    expect(view().watch?.state).toBe('playing');
    session.review();
    expect(view().reviewReturn).toEqual({ attempt: 2, mode: 'watch' });
    expect(host.clock).toBe('held');
    session.closeReview();
    expect(view()).toMatchObject({ mode: 'watch', watch: { state: 'playing' }, transport });
    expect(host).toMatchObject({ clock: 'running', shown: 'live' });
    host.tick();
    expect(view().transport?.position).toBe(transport!.position + 1);
  });

  it('opens on nothing it cannot play: no miss, a clean receipt, or an older miss', async () => {
    const { host, session, view } = open(prayerSwitch);
    await host.settle();
    expect(view()).toMatchObject({ reviewableReceipt: null, actions: { review: false } });
    session.review(1);
    session.closeReview();
    expect(view()).toMatchObject({ mode: 'solo', phase: 'ready', reviewReturn: null });
    session.start();
    host.tick();
    host.learner(protect('range'));
    host.tickUntil(() => view().phase === 'verdict');
    const clean = view().latestJudged!;
    expect(clean).toMatchObject({ outcome: 'clean' });
    expect(session.canReview(clean.id)).toBe(false);
    session.review(clean.id);
    expect(view()).toMatchObject({ mode: 'solo', phase: 'verdict', reviewReturn: null, reviewableReceipt: null });
    expect(host.clock).toBe('running');
  });

  it('gives way to a mode switch, which starts afresh as from anywhere', async () => {
    const { host, session, view } = await retrying();
    session.review();
    session.guided();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'guided', phase: 'ready', reviewReturn: null, transport: null });
    expect(host.shown).toBe('live');
    // Nothing of Review's playback is left to move anything.
    host.elapse(60_000);
    expect(view()).toMatchObject({ mode: 'guided', phase: 'ready' });
  });
});

describe('TrainingSession mode switches and stale work', () => {
  async function withMiss() {
    const opened = open(prayerSwitch);
    await opened.host.settle();
    opened.session.start();
    opened.host.tickUntil(() => opened.view().phase === 'verdict');
    return opened;
  }

  const permutations: (readonly ('solo' | 'watch' | 'review')[])[] = [
    ['solo', 'watch', 'review'],
    ['solo', 'review', 'watch'],
    ['watch', 'solo', 'review'],
    ['watch', 'review', 'solo'],
    ['review', 'solo', 'watch'],
    ['review', 'watch', 'solo'],
  ];
  const settledPhase = { solo: 'ready', watch: 'watching', review: 'reviewing' } as const;

  it.each(permutations)('switches %s, %s, %s, settling between and not', async (...modes) => {
    for (const settle of [true, false]) {
      const { host, session, view } = await withMiss();
      for (const mode of modes) {
        session[mode]();
        if (settle) await host.settle();
        if (settle) host.ticks(2);
      }
      await host.settle();
      const last = modes[modes.length - 1];
      expect(view()).toMatchObject({ mode: last, phase: settledPhase[last], error: null });
      expect(view().stats.attempts).toBe(1);
      expect(loadTechProgress(prayerSwitch.id, 1)?.attempts).toBe(1);
      localStorage.clear();
    }
  });

  it('ignores the re-arm after a switch to Watch during the verdict', async () => {
    const { host, session, view } = await withMiss();
    session.watch();
    await host.settle();
    host.ticks(2);
    host.elapse(verdictWait(view));
    await host.settle();
    expect(view()).toMatchObject({ mode: 'watch', phase: 'watching', transport: { position: 2 } });
    // The drill's set-up, then Watch's quiet replay and its opening: no re-arm.
    expect(host.prepares).toBe(3);
  });

  it('ignores everything after exit: mid-verdict, mid-preparation and mid-watch', async () => {
    const midVerdict = await withMiss();
    midVerdict.session.exit();
    midVerdict.host.elapse(verdictWait(midVerdict.view));
    await midVerdict.host.settle();
    expect(midVerdict.host.prepares).toBe(1);
    expect(midVerdict.host.left).toBe(1);
    expect(midVerdict.host.listenerCount).toBe(0);
    expect(midVerdict.view().actions).toEqual({
      start: false,
      restart: false,
      solo: false,
      guided: false,
      watch: false,
      review: false,
      exit: false,
    });
    midVerdict.session.solo();
    midVerdict.session.exit();
    expect(midVerdict.host.left).toBe(1);

    const midPreparation = open(prayerSwitch);
    midPreparation.host.gated = true;
    await midPreparation.host.settle();
    midPreparation.session.exit();
    midPreparation.host.openGates();
    await midPreparation.host.settle();
    expect(midPreparation.view().phase).toBe('preparing');
    expect(midPreparation.host.releases).toBe(0);
    expect(midPreparation.host.clock).toBe('held');

    const midWatch = open(prayerSwitch, 'watch');
    await midWatch.host.settle();
    midWatch.host.ticks(2);
    const fed = midWatch.host.fedLog.length;
    midWatch.session.exit();
    expect(midWatch.host.tick()).toBe(false);
    midWatch.host.clock = 'running';
    midWatch.host.ticks(3);
    expect(midWatch.host.fedLog.length).toBe(fed);
    expect(midWatch.host.shown).toBe('live');
  });

  it('ignores a preparation a restart superseded', async () => {
    const { host, session, view } = await withMiss();
    host.gated = true;
    host.elapse(verdictWait(view));
    await host.settle();
    expect(view().phase).toBe('preparing');
    session.restart();
    host.openGates();
    await host.settle();
    host.openGates();
    await host.settle();
    expect(host.prepares).toBe(3);
    expect(host.releases).toBe(2);
    expect(view()).toMatchObject({ phase: 'live', tick: 18 });
    host.tick();
    host.learner(protect('range'));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().stats).toMatchObject({ attempts: 2, cleanPasses: 1 });
  });
});

describe('TrainingSession setup failures', () => {
  it('ends in an error, not a miss, when the example fails its own goal', async () => {
    const [section] = prayerSwitch.sections;
    const broken = tech({
      ...prayerSwitch,
      sections: [{ ...section, goal: { ...section.goal, avoid: [{ name: 'always', observe: () => 'no' }] } }],
    });
    const { host, session, view } = open(broken);
    await host.settle();
    expect(view()).toMatchObject({
      phase: 'error',
      error: {
        message: 'This lesson could not be set up, so nothing was counted. Try again, or pick another lesson.',
      },
      actions: { watch: false, restart: true, start: false },
      lastVerdict: null,
      stats: { attempts: 0 },
    });
    expect(view().error?.detail).toMatch(/expected the example to pass its own goal/);
    expect(host.prepares).toBe(0);
    session.watch();
    expect(view().phase).toBe('error');
    expect(loadTechProgress(broken.id, 1)).toBeNull();
  });

  it('ends in an error when the baseline is refused, and retries from ready', async () => {
    const { host, session, view } = open(prayerSwitch);
    host.refusePrepare = new Error('baseline refused');
    await host.settle();
    expect(view()).toMatchObject({ phase: 'error', error: { detail: 'baseline refused' }, actions: { watch: true } });
    host.refusePrepare = null;
    session.restart();
    await host.settle();
    expect(view()).toMatchObject({ phase: 'ready', error: null });
  });
});

describe('help toggles', () => {
  it('are remembered and only change when the learner changes them', async () => {
    const first = open(prayerSwitch);
    await first.host.settle();
    expect(first.view().help).toEqual({
      rhythmBar: true,
      markedTiles: true,
      ghost: false,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    });
    first.session.setHelp('rhythmBar', false);
    expect(first.view().help).toEqual({
      rhythmBar: false,
      markedTiles: true,
      ghost: false,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    });
    first.session.start();
    first.host.tickUntil(() => first.view().phase === 'verdict');
    expect(first.view().help.rhythmBar).toBe(false);
    first.session.exit();

    expect(loadHelpToggles()).toEqual({
      rhythmBar: false,
      markedTiles: true,
      ghost: false,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    });
    const second = open(waveLane);
    expect(second.view().help).toEqual({
      rhythmBar: false,
      markedTiles: true,
      ghost: false,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    });
    localStorage.setItem(TRAINING_HELP_KEY, JSON.stringify({ rhythmBar: 'yes', other: false }));
    expect(loadHelpToggles()).toEqual({
      rhythmBar: true,
      markedTiles: true,
      ghost: false,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    });
  });

  it('show the pointer by default, and keep a stored choice made before that default', () => {
    // Stored before the pointer existed: the default applies.
    localStorage.setItem(TRAINING_HELP_KEY, JSON.stringify({ rhythmBar: false, markedTiles: true }));
    expect(loadHelpToggles()).toMatchObject({ rhythmBar: false, pointer: true });
    // Stored while it defaulted off: the stored value is the learner's and stays.
    localStorage.setItem(
      TRAINING_HELP_KEY,
      JSON.stringify({ rhythmBar: true, markedTiles: true, ghost: false, pointer: false }),
    );
    expect(loadHelpToggles()).toMatchObject({ pointer: false });
    localStorage.removeItem(TRAINING_HELP_KEY);
    expect(loadHelpToggles()).toEqual({
      rhythmBar: true,
      markedTiles: true,
      ghost: false,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    });
  });
});

describe('views for the UI', () => {
  it('builds frozen fake views', () => {
    const view = fakeTrainingView({
      phase: 'live',
      stats: { unit: 'cycle', attempts: 9, cleanPasses: 6 },
    });
    expect(view).toMatchObject({ phase: 'live', mode: 'solo', stats: { unit: 'cycle', attempts: 9, cleanPasses: 6 } });
    expect(Object.isFrozen(view)).toBe(true);
    expect(Object.isFrozen(view.actions)).toBe(true);
  });

  it('lists the Techs for an encounter with their stored progress', async () => {
    expect(listTechs(TECHS, 'lobby')).toEqual([]);
    const { host, session, view } = open(prayerSwitch);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    // Only the encounter's Techs, in the order given; whatever else the catalog holds is not this test's.
    expect(listTechs([prayerSwitch, holdTheSpot, waveLane], 'yama_p3')).toEqual([
      {
        id: 'yama-prayer-switch',
        encounter: 'yama_p3',
        title: 'Switch prayers on the tell',
        unit: 'attempt',
        progress: {
          goalVersion: 1,
          attempts: 1,
          successes: 0,
          lastResult: {
            outcome: 'miss',
            reason:
              "Yama's ranged attack landed without Protect from Missiles, 3 ticks after its tell. Switch as soon as you see the ranged tell.",
          },
        },
        purpose: null,
        drillRepeats: true,
        topic: null,
        topicInfo: null,
        about: null,
        buildsOn: null,
        teaching: null,
        aliases: [],
        exerciseGroup: null,
        presentation: null,
        method: null,
        startHere: null,
        filter: null,
        lap: null,
        variations: [],
      },
      expect.objectContaining({ id: 'yama-wave-lane', unit: 'cycle', progress: null }),
    ]);
  });

  it("lists a lesson's course metadata: its teaching, method, start-here terms, filter and worlds", () => {
    const teaching = { opening: 'Open.', focus: 'Watch.', ending: 'Done.' };
    const filter = {
      key: 'side',
      label: 'Side',
      choices: [
        { id: 'left', label: 'Left' },
        { id: 'right', label: 'Right' },
      ],
      everyLabel: 'Both sides',
    };
    const details = { target: 'The spot', fullCycleTechId: 'stand' };
    const menu = {
      summary: 'The lobby.',
      topics: { Standing: { payoff: 'Stand still.' } },
      startHere: { techId: 'stand', terms: ['beginner'] },
      methods: { Standing: details },
      filter,
    };
    const situation = { ...holdTheSpot.situation, trainingMenu: menu };
    const withMenu = (definition: Omit<Parameters<typeof lobbyTech>[0], 'sections'>) =>
      lobbyTech({ sections: holdTheSpot.sections, situation, ...definition });
    const stand = withMenu({
      id: 'stand',
      purpose: 'method',
      topic: 'Standing',
      teaching,
      aliases: ['still'],
      variations: [
        { name: 'Left', setup: 'left' },
        { name: 'Right', setup: 'right', teaching: { opening: 'On the right.' }, aliases: ['right side'] },
      ],
    });
    const drill = withMenu({ id: 'drill', purpose: 'drill', exerciseGroup: 'Specials', presentation: 'phase' });
    const [standing, drilled] = listTechs([stand, drill], 'lobby');
    expect(standing).toMatchObject({
      teaching,
      aliases: ['still'],
      method: details,
      startHere: ['beginner'],
      filter,
      variations: [
        { index: 0, name: 'Left', setup: 'left', aliases: [], teaching },
        {
          index: 1,
          name: 'Right',
          setup: 'right',
          aliases: ['right side'],
          teaching: { ...teaching, opening: 'On the right.' },
        },
      ],
    });
    // A lesson without the filter's dimension is never restricted by it; a drill has no method details.
    expect(drilled).toMatchObject({
      teaching: null,
      exerciseGroup: 'Specials',
      presentation: 'phase',
      method: null,
      startHere: null,
      filter: null,
      variations: [],
    });
  });

  it('lists what each Tech is for, its topic, what it gives and what it builds on', () => {
    const first = lobbyTech({
      id: 'stand',
      sections: holdTheSpot.sections,
      purpose: 'learn',
      topic: 'Standing',
      about: 'Stand still.',
    });
    const second = lobbyTech({ id: 'step', sections: holdTheSpot.sections, purpose: 'drill', buildsOn: 'stand' });
    expect(listTechs([first, second], 'lobby')).toEqual([
      expect.objectContaining({
        id: 'stand',
        purpose: 'learn',
        topic: 'Standing',
        about: 'Stand still.',
        buildsOn: null,
      }),
      expect.objectContaining({ id: 'step', purpose: 'drill', topic: null, about: null, buildsOn: 'stand' }),
    ]);
  });

  it('lists whether a Drill starts again by itself, as the running lesson says it', async () => {
    const policies = [
      [prayerSwitch, true],
      [tech({ ...prayerSwitch, id: 'rests-paused', pauseAfterAttempt: true }), false],
      [tech({ ...prayerSwitch, id: 'rests-fight', purpose: 'fight' }), false],
    ] as const;
    for (const [lesson, repeats] of policies) {
      expect(listTechs([lesson], 'yama_p3')[0].drillRepeats, lesson.id).toBe(repeats);
      const { session, view } = open(lesson);
      expect(view().drillRepeats, lesson.id).toBe(repeats);
      session.exit();
    }
  });

  it('orders an encounter’s topics as its binding declares them, whatever order its Techs come in', () => {
    const menu = {
      summary: 'The lobby.',
      topics: {
        Standing: { payoff: 'Stand still.' },
        Stepping: { payoff: 'Step.', intro: 'When asked.', alternatives: ['step', 'hop'] },
        Turning: { payoff: 'Turn.' },
      },
    };
    const about = (id: string, topic: string | undefined, declared = true) => {
      const made = lobbyTech({ id, sections: holdTheSpot.sections, purpose: 'drill', ...(topic ? { topic } : {}) });
      return declared ? { ...made, situation: { ...made.situation, trainingMenu: menu } } : made;
    };
    // By file the Techs come Turning, Stepping, Standing; one uses a topic no menu lists.
    const techs = [
      about('turn', 'Turning'),
      about('step', 'Stepping'),
      about('odd', 'Extras', false),
      about('stand', 'Standing'),
    ];
    expect(topicOrder(techs, 'lobby')).toEqual(['Standing', 'Stepping', 'Turning', 'Extras']);
    expect(topicOrder(techs, 'yama_p3')).toEqual([]);
    expect(Object.isFrozen(topicOrder(techs, 'lobby'))).toBe(true);
    // Each listing carries its exact kind and its own binding's entry for its topic.
    expect(listTechs(techs, 'lobby').map((t) => [t.encounter, t.topicInfo])).toEqual([
      ['lobby', { payoff: 'Turn.' }],
      ['lobby', { payoff: 'Step.', intro: 'When asked.', alternatives: ['step', 'hop'] }],
      ['lobby', null],
      ['lobby', { payoff: 'Stand still.' }],
    ]);
  });
});

describe('randomVariation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function drawing(values: number[]) {
    const getRandomValues = vi.fn((array: Uint32Array) => {
      array[0] = values.shift() ?? 0;
      return array;
    });
    vi.stubGlobal('crypto', { getRandomValues });
    return getRandomValues;
  }

  it('redraws a value past the count instead of folding it onto a low index', () => {
    // 3 is masked to 3 and redrawn; 0xffff_fffe is masked to 2.
    const getRandomValues = drawing([3, 0xffff_fffe]);
    expect(randomVariation(3)).toBe(2);
    expect(getRandomValues).toHaveBeenCalledTimes(2);
  });

  it('needs no draw for one world, and refuses no worlds', () => {
    const getRandomValues = drawing([]);
    expect(randomVariation(1)).toBe(0);
    expect(getRandomValues).not.toHaveBeenCalled();
    expect(() => randomVariation(0)).toThrow(RangeError);
  });
});

describe('a Tech with variations', () => {
  const [fromSpot, fromAway] = [techVariation(twoWays, 0), techVariation(twoWays, 1)];

  function opened(picks: number[], mode: 'solo' | 'guided' | 'watch' = 'solo') {
    const pickVariation = vi.fn((count: number) => {
      expect(count).toBe(2);
      return picks.shift() ?? 0;
    });
    const subject = open(twoWays, mode, { pickVariation });
    const prepared = vi.spyOn(subject.host, 'prepare');
    return { ...subject, pickVariation, prepared };
  }

  it('picks a world for every attempt, never names it, and coaches with the picked one', async () => {
    const { host, session, view, pickVariation, prepared } = opened([1, 0]);
    await host.settle();
    expect(prepared).toHaveBeenLastCalledWith(fromAway);
    expect(view()).toMatchObject({ phase: 'ready', variation: null });
    // The first prompts differ between the worlds, so waiting for the start shows neither.
    expect(view().prompt).toBeNull();
    expect(session.getExampleTrack()?.cues.map((cue) => cue.input)).toEqual([walkTo(SPOT)]);

    session.start();
    host.tick();
    // The fight has shown its start: the picked world's prompt.
    expect(view().prompt).toMatchObject({ text: 'Step south.' });
    host.learner(walkTo(SPOT));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().lastVerdict).toMatchObject({ passed: true });
    host.elapse(verdictWait(view));
    await host.settle();
    // A retry is a new pick.
    expect(pickVariation).toHaveBeenCalledTimes(2);
    expect(prepared).toHaveBeenLastCalledWith(fromSpot);
    expect(view().variation).toBeNull();
    expect(session.getExampleTrack()?.cues.map((cue) => cue.input)).toEqual([walkTo(AWAY)]);
    // Progress is the lesson's, whichever world was played.
    expect(loadTechProgress('two-ways', twoWays.goalVersion)).toMatchObject({ attempts: 1, successes: 1 });
  });

  describe('before a tell', () => {
    /** Both worlds decide on offset 3, so a cycle is open three samples before its tell. */
    const later = (south: string) =>
      tech({
        ...twoWays,
        id: 'two-ways-later',
        sections: [{ ...twoWays.sections[0], example: [decision('Step north.', beforeOffset(3, walkTo(AWAY)))] }],
        variations: [
          { name: 'From the spot' },
          {
            ...twoWays.variations![1],
            example: { go: [decision(south, beforeOffset(3, walkTo(SPOT)))] },
          },
        ],
      });
    const promptsTo = async (subject: Tech, mode: 'solo' | 'guided' | 'watch') => {
      const { host, session, view } = open(subject, mode, { pickVariation: () => 1 });
      await host.settle();
      // Watch opens on its first world and plays at once.
      if (mode !== 'watch') session.start();
      await host.settle();
      const seen: (string | null)[] = [];
      for (let tick = 0; tick < 3 && view().cycle === null; tick++) host.tick();
      // From the start sample to the tell: offsets 0, 1 (not now) and 2 (now).
      for (let step = 0; step < 3; step++) {
        const prompt = view().prompt;
        seen.push(prompt === null ? null : `${prompt.now ? 'now' : 'next'}: ${prompt.text}`);
        host.tick();
      }
      return seen;
    };

    it.each([
      'solo',
      'guided',
    ] as const)("says nothing a world's prompt would give away in %s until the tell, then the picked world's", async (mode) => {
      expect(await promptsTo(later('Step south.'), mode)).toEqual([null, null, 'now: Step south.']);
      // A cue every world shares gives nothing away.
      expect(await promptsTo(later('Step north.'), mode)).toEqual([
        'next: Step north.',
        'next: Step north.',
        'now: Step north.',
      ]);
    });

    it("keeps Watch's preview of the world it names", async () => {
      expect(await promptsTo(later('Step south.'), 'watch')).toEqual([
        'next: Step north.',
        'next: Step north.',
        'now: Step north.',
      ]);
    });
  });

  it("holds Guided on the picked world's decision", async () => {
    const { host, session, view } = opened([1], 'guided');
    await host.settle();
    session.start();
    host.tickUntil(() => view().guided?.state === 'holding');
    expect(view().guided?.hold).toMatchObject({ sectionId: 'go', prompt: 'Step south.' });
    expect(view().variation).toBeNull();
  });

  it('shows the world it is asked for, names it, and keeps it: nothing rotates or picks it', async () => {
    const { host, session, view, pickVariation } = opened([]);
    await host.settle();
    const watched: (string | undefined)[] = [];
    const watch = async (variation?: number) => {
      session.watch(variation);
      await host.settle();
      watched.push(view().variation?.name);
      expect(view().watch?.variation).toBe(view().variation?.index);
    };
    // The lesson's first world by default, as often as it is watched.
    await watch();
    host.tickUntil(() => view().transport?.ended === true);
    await watch();
    session.solo();
    await host.settle();
    await watch();
    // Another world only when asked for, and then it stays.
    await watch(1);
    session.solo();
    await host.settle();
    await watch();
    session.openExample(0);
    await host.settle();
    expect(view().watch).toMatchObject({ state: 'opening', variation: 0 });
    expect(watched).toEqual([
      'From the spot',
      'From the spot',
      'From the spot',
      'From the other tile',
      'From the other tile',
    ]);
    expect(view().variation).toEqual({ name: 'From the spot', index: 0, count: 2 });
    expect(session.getExampleTrack()?.cues.map((cue) => cue.input)).toEqual([walkTo(AWAY)]);
    // Only Solo's preparations were picked: the first and the two switches back.
    expect(pickVariation).toHaveBeenCalledTimes(3);
    expect(() => session.openExample(2)).toThrow('expected a world 0..1, got 2');
  });

  it('reviews the world that was played, after a retry has picked another', async () => {
    const { host, session, view, pickVariation } = opened([1, 0]);
    session.setHelp('ghost', true);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().lastVerdict).toMatchObject({ passed: false });
    host.elapse(verdictWait(view));
    await host.settle();
    expect(session.getExampleTrack()?.cues.map((cue) => cue.input)).toEqual([walkTo(AWAY)]);

    const picks = pickVariation.mock.calls.length;
    session.review();
    expect(view()).toMatchObject({ mode: 'review', variation: { name: 'From the other tile', index: 1, count: 2 } });
    expect(session.getExampleTrack()?.cues.map((cue) => cue.input)).toEqual([walkTo(SPOT)]);
    // Back on the retry's own world, unnamed, with its own example: nothing picked anew.
    session.closeReview();
    expect(view()).toMatchObject({ mode: 'solo', variation: null, runningAttempt: 2 });
    expect(session.getExampleTrack()?.cues.map((cue) => cue.input)).toEqual([walkTo(AWAY)]);
    expect(pickVariation).toHaveBeenCalledTimes(picks);
  });

  it('tells guidance and comparability which world is playing', async () => {
    const seen: string[] = [];
    const told = tech({
      ...twoWays,
      guidance: {
        applies: ({ variation }) => {
          seen.push(`guidance: ${variation?.name} (${variation?.index})`);
          return undefined;
        },
      },
      comparability: {
        diverged: (_sample, { variation }) => {
          seen.push(`diverged: ${variation?.name}`);
          return null;
        },
        realigns: ({ variation }) => {
          seen.push(`realigns: ${variation?.name}`);
          return true;
        },
      },
    });
    const { host, session, view } = open(told, 'guided', { pickVariation: () => 1 });
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'holding');
    expect(new Set(seen)).toEqual(new Set(['diverged: From the other tile', 'guidance: From the other tile (1)']));
  });

  it('picks with no engine randomness by default', async () => {
    const random = vi.spyOn(Math, 'random');
    const { host, view } = open(twoWays);
    await host.settle();
    expect(view().phase).toBe('ready');
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();
  });

  it('names nothing for a Tech without variations', async () => {
    const { host, session, view } = open(holdTheSpot);
    await host.settle();
    expect(view().variation).toBeNull();
    session.watch();
    await host.settle();
    expect(view().variation).toBeNull();
  });
});

describe('a setup filter', () => {
  const EAST_MARKERS: LessonPlaces = { places: [SPOT], placeLabels: ['East spot'] };
  const WEST_MARKERS: LessonPlaces = { places: [AWAY], placeLabels: ['West spot'], cuePlaces: [AWAY] };
  const TEACHING: LessonTeaching = {
    opening: 'Olm is on his wall.',
    focus: 'Watch where he turns.',
    ending: 'He turned, and you followed.',
  };
  const SPLASH_ENDING = 'Your first cast splashed, so Olm faced the middle.';
  const walled = tech({
    ...twoWays,
    id: 'walled',
    teaching: TEACHING,
    situation: {
      ...twoWays.situation,
      trainingMenu: {
        summary: 'A wall at a time.',
        topics: {},
        filter: {
          key: 'wall',
          label: 'Wall',
          choices: [
            { id: 'east', label: 'East' },
            { id: 'west', label: 'West' },
          ],
          everyLabel: 'Both walls',
        },
      },
    },
    markers: EAST_MARKERS,
    // Two outcomes on the east wall, which the learner must read, and one world on the west.
    variations: [
      { name: 'East, hit', setup: 'east' },
      { name: 'East, splash', setup: 'east', aliases: ['splashed'], teaching: { ending: SPLASH_ENDING } },
      { ...twoWays.variations![1], name: 'West', setup: 'west', markers: WEST_MARKERS },
    ],
  });
  const world = (index: number) => techVariation(walled, index);
  const at = (choice: string, extra: Partial<ActiveSetupFilter> = {}): ActiveSetupFilter => ({
    encounter: walled.situation.encounter,
    key: 'wall',
    choice,
    ...extra,
  });

  function launched(
    filter: ActiveSetupFilter | undefined,
    picks: number[],
    mode: 'solo' | 'guided' | 'watch' = 'solo',
  ) {
    const counts: number[] = [];
    const pickVariation = (count: number) => {
      counts.push(count);
      return picks.shift() ?? 0;
    };
    const subject = open(walled, mode, { pickVariation, ...(filter === undefined ? {} : { filter }) });
    // The first preparation runs deferred, so a spy set now sees it.
    const prepared = vi.spyOn(subject.host, 'prepare');
    const played = () => prepared.mock.calls.map(([played]) => played);
    return { ...subject, counts, played };
  }

  it('opens Watch on the world marked for it, in the filter kept, and deals Guided and Drill every world of its wall', async () => {
    const marked = tech({
      ...walled,
      id: 'marked',
      variations: walled.variations!.map((each, index) =>
        index === 1 ? { ...each, watchFirst: true as const } : each,
      ),
    });
    for (const filter of [undefined, at('east')]) {
      const { host, session, view } = open(marked, 'watch', { watch: 'open', ...(filter ? { filter } : {}) });
      await host.settle();
      expect(view().watch).toMatchObject({ state: 'opening', variation: 1, teaching: { ending: SPLASH_ENDING } });
      // A world asked for still wins, and Watch keeps to it.
      session.watch(0);
      await host.settle();
      expect(view().watch?.variation).toBe(0);
    }
    const west = open(marked, 'watch', { watch: 'open', filter: at('west') });
    await west.host.settle();
    expect(west.view().watch?.variation).toBe(2);
    // The pick is among every world of that wall, by its place in the list, as without the mark.
    const counts: number[] = [];
    const drill = open(marked, 'solo', {
      pickVariation: (count) => {
        counts.push(count);
        return 0;
      },
    });
    const prepared = vi.spyOn(drill.host, 'prepare');
    await drill.host.settle();
    drill.session.guided();
    await drill.host.settle();
    expect(counts).toEqual([2, 2]);
    expect(prepared.mock.calls.map(([played]) => played)).toEqual([techVariation(marked, 0), techVariation(marked, 0)]);
    // The chooser's listing teaches what Watch opens on.
    const [listed] = listTechs([marked], 'lobby');
    expect(listed.teaching?.ending).toBe(SPLASH_ENDING);
    expect(listed.variations?.map((each) => each.watchFirst)).toEqual([false, true, false]);
  });

  it('samples every world once the walls are mixed, each played as its own', async () => {
    const { host, session, counts, played } = launched(at(EVERY_SETUP), [2, 0, 1]);
    await host.settle();
    session.guided();
    await host.settle();
    session.solo();
    await host.settle();
    expect(counts).toEqual([3, 3, 3]);
    expect(played()).toEqual([world(2), world(0), world(1)]);
  });

  it('retries unaided on the West it was launched on: both aids off, one attempt, and it counts', async () => {
    const { host, session, view, counts, played } = launched(at('west'), []);
    session.setHelp('ghost', true);
    session.setHelp('drillStepMarkers', true);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().latestJudged).toMatchObject({ assisted: true, aids: { ghost: true, stepMarkers: true } });
    expect(loadTechProgress(walled.id, walled.goalVersion)).toBeNull();
    const before = played().length;

    session.retryUnaided();
    await host.settle();
    expect(view().help).toMatchObject({ ghost: false, drillStepMarkers: false });
    expect(view()).toMatchObject({ mode: 'solo', phase: 'live', runningAttempt: 2, assisted: false });
    // Exactly one attempt set up, on West again; the verdict's own re-arm never comes.
    expect(played().slice(before)).toEqual([world(2)]);
    host.elapse(60_000);
    await host.settle();
    expect(played().slice(before)).toEqual([world(2)]);
    expect(counts).toEqual([]);
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().latestJudged).toMatchObject({ unit: 2, assisted: false, aids: { ghost: false, stepMarkers: false } });
    expect(loadTechProgress(walled.id, walled.goalVersion)).toMatchObject({ attempts: 1 });
  });

  it('keeps a West launch on West for Drill, Guided, a retry, a re-arm and a restart', async () => {
    const { host, session, view, counts, played } = launched(at('west'), []);
    await host.settle();
    // Drill, judged and retried.
    session.start();
    host.tickUntil(() => view().prompt?.now === true);
    expect(view().prompt).toMatchObject({ text: 'Step south.' });
    host.learner(walkTo(SPOT));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().lastVerdict).toMatchObject({ passed: true });
    host.elapse(verdictWait(view));
    await host.settle();
    session.restart();
    await host.settle();
    // Guided, played through and re-armed.
    session.guided();
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'holding');
    expect(view().guided?.hold).toMatchObject({ prompt: 'Step south.' });
    host.learner(walkTo(SPOT));
    host.tickUntil(() => view().guided?.state === 'done');
    host.elapse(REARM_DELAY_MS);
    await host.settle();
    session.startDrill();
    await host.settle();
    // One world kept: nothing to pick, and every preparation is West's.
    expect(counts).toEqual([]);
    expect(played().length).toBeGreaterThanOrEqual(6);
    expect(new Set(played())).toEqual(new Set([world(2)]));
    expect(view().markers).toEqual(WEST_MARKERS);
  });

  it('still deals both outcomes of the wall it keeps, by their own indexes', async () => {
    const { host, session, counts, played } = launched(at('east'), [1, 0, 1]);
    await host.settle();
    session.guided();
    await host.settle();
    session.solo();
    await host.settle();
    expect(counts).toEqual([2, 2, 2]);
    expect(played()).toEqual([world(1), world(0), world(1)]);
  });

  it('plays the wall Watch would open on, both its outcomes, when no example was shown and nothing is chosen', async () => {
    const west = launched(at('west'), []);
    await west.host.settle();
    west.session.exit();
    const { host, session, counts, played } = launched(undefined, [1, 0, 1]);
    await host.settle();
    session.solo();
    await host.settle();
    session.guided();
    await host.settle();
    expect(counts).toEqual([2, 2, 2]);
    expect(played()).toEqual([world(1), world(0), world(1)]);
  });

  it.each([
    'guided',
    'solo',
  ] as const)('keeps %s on the wall of the example last shown through every retry, dealing both its outcomes', async (mode) => {
    const four = tech({
      ...walled,
      id: 'four-ways',
      variations: [
        ...walled.variations!,
        { ...twoWays.variations![1], name: 'West, splash', setup: 'west', markers: WEST_MARKERS },
      ],
    });
    const { host, session } = open(four, 'watch', { watch: 'open' });
    const prepared = vi.spyOn(host, 'prepare');
    // By the default pick, over many draws: the example's world itself is never told to the attempt.
    const drawn = async (example: number) => {
      session.openExample(example);
      await host.settle();
      prepared.mockClear();
      if (mode === 'guided') session.startGuided();
      else session.startDrill();
      await host.settle();
      for (let retry = 0; retry < 40; retry++) {
        session.restart();
        await host.settle();
      }
      return new Set(prepared.mock.calls.map(([played]) => played.variation));
    };
    expect(await drawn(0)).toEqual(new Set([0, 1]));
    expect(await drawn(3)).toEqual(new Set([2, 3]));
    expect(await drawn(1)).toEqual(new Set([0, 1]));
  });

  it('plays the wall of the example its caller names, and a filter or the mixed walls win over it', async () => {
    const played = async (options: Parameters<typeof open>[2]) => {
      const { host, session } = open(walled, 'solo', { ...options, pickVariation: (count) => count - 1 });
      const prepared = vi.spyOn(host, 'prepare');
      await host.settle();
      session.guided();
      await host.settle();
      return prepared.mock.calls.map(([world]) => world.variation);
    };
    expect(await played({ variation: 2 })).toEqual([2, 2]);
    expect(await played({ variation: 0 })).toEqual([1, 1]);
    expect(await played({ variation: 0, filter: at(EVERY_SETUP) })).toEqual([2, 2]);
    expect(() => open(walled, 'guided', { variation: 0, filter: at('west') })).toThrow(
      "expected one of the launch filter's worlds 2, got 0",
    );
  });

  it('marks the missed wall in Review, and the one being played again once it closes', async () => {
    const { host, session, view, played } = launched(at(EVERY_SETUP), [2, 0]);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    const miss = view().latestJudged!;
    expect(miss.outcome).toBe('miss');
    session.restart();
    await host.settle();
    expect(played()).toEqual([world(2), world(0)]);
    session.review(miss.id);
    expect(view().mode).toBe('review');
    expect(view().markers).toBe(WEST_MARKERS);
    session.closeReview();
    expect(view().mode).toBe('solo');
    expect(view().markers).toBe(EAST_MARKERS);
  });

  it('shows Watch a world the filter keeps, and refuses one it excludes', async () => {
    const { host, session, view } = launched(at('west'), [], 'watch');
    await host.settle();
    expect(view()).toMatchObject({ watch: { variation: 2 }, variation: { name: 'West', index: 2 } });
    expect(view().markers).toEqual(WEST_MARKERS);
    expect(() => session.watch(0)).toThrow("expected one of the launch filter's worlds 2, got 0");
    expect(() => session.openExample(1)).toThrow("expected one of the launch filter's worlds 2, got 1");
    expect(view().watch?.variation).toBe(2);
    expect(() => open(walled, 'watch', { filter: at('west'), variation: 0 })).toThrow(
      "expected one of the launch filter's worlds 2, got 0",
    );
  });

  it('refuses a filter the course does not declare, never playing it as no filter', () => {
    for (const [filter, expected] of [
      [at('north'), "expected one of the 'wall' choices 'east', 'west', got 'north'"],
      // A recognition outcome is what the learner must read: no filter can choose it.
      [at('splash'), "expected one of the 'wall' choices 'east', 'west', got 'splash'"],
      [at('east', { key: 'outcome' }), "expected the filter 'wall', got 'outcome'"],
      [at('east', { encounter: 'yama' }), 'expected a filter of lobby, got one of yama'],
    ] as const) {
      const pickVariation = vi.fn(() => 0);
      expect(() => open(walled, 'solo', { filter, pickVariation })).toThrow(expected);
      expect(pickVariation).not.toHaveBeenCalled();
    }
  });

  it('refuses to launch a lesson with no world on the filter, and plays no other', () => {
    const eastOnly = tech({ ...walled, id: 'east-only', variations: walled.variations!.slice(0, 2) });
    expect(() => open(eastOnly, 'solo', { filter: at('west') })).toThrow(
      "east-only / setup filter: expected a world on 'west', but none of its worlds is",
    );
    expect(() => open(eastOnly, 'watch', { filter: at('west') })).toThrow('none of its worlds is');
  });

  describe('before the tell', () => {
    /** Every view published from the launch to the first tell, in `mode`, on world `pick`. */
    async function untilTheTell(pick: number, mode: 'solo' | 'guided') {
      const { host, session, view, views } = launched(at('east'), [pick], mode);
      await host.settle();
      session.start();
      host.tickUntil(() => view().prompt?.now === true);
      return views;
    }

    it.each([
      'solo',
      'guided',
    ] as const)('in %s, says nothing that tells the outcomes of a wall apart, and marks them alike', async (mode) => {
      for (const pick of [0, 1]) {
        const views = await untilTheTell(pick, mode);
        for (const shown of views) {
          expect(shown.variation).toBeNull();
          expect(shown.practiceTeaching).toEqual(TEACHING);
          expect(shown.markers).toEqual(EAST_MARKERS);
          const text = JSON.stringify(shown);
          for (const secret of ['East, hit', 'East, splash', 'splashed', SPLASH_ENDING]) {
            expect(text).not.toContain(secret);
          }
        }
      }
    });

    it("lets Watch say its own world's teaching, and no practice teaching", async () => {
      const { host, session, view } = launched(at('east'), [], 'watch');
      await host.settle();
      expect(view().watch?.teaching.ending).toBe(TEACHING.ending);
      session.watch(1);
      await host.settle();
      expect(view()).toMatchObject({
        practiceTeaching: null,
        variation: { name: 'East, splash' },
        watch: { teaching: { ending: SPLASH_ENDING } },
      });
    });
  });

  it("refuses worlds of one setup whose markers differ, and takes a world's set whole", () => {
    expect(() =>
      tech({
        ...walled,
        variations: [walled.variations![0], { ...walled.variations![1], markers: WEST_MARKERS }, walled.variations![2]],
      }),
    ).toThrow(
      "expected the markers of variation 0, which shares its setup 'east': worlds of one setup mark the same tiles",
    );
    expect(world(2).markers).toBe(WEST_MARKERS);
    for (const index of [0, 1]) expect(world(index).markers).toBe(EAST_MARKERS);
  });
});

describe('the example of the case a miss was', () => {
  const EAST: typeof SPOT = [SPOT[0] + 1, SPOT[1]];
  /** Wait for the tell, then step: north in one case and east in the other, asked on offset 3 of six. */
  const readTheTell = (change: Partial<Tech> = {}) =>
    lobbyTech({
      id: 'read-the-tell',
      sections: [
        {
          id: 'go',
          start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
          example: [decision('Step north.', beforeOffset(3, walkTo(AWAY)))],
          goal: {
            expect: [
              {
                name: 'stepped',
                observe: ({ state }) => (state.playerPosition.join() === SPOT.join() ? null : { passed: true }),
              },
            ],
            avoid: [
              {
                name: 'stepped early',
                observe: ({ state }, { offset }) =>
                  offset < 3 && state.playerPosition.join() !== SPOT.join() ? 'You stepped too early.' : null,
              },
            ],
            checkpoints: [],
            within: 6,
            timeout: 'You did not step.',
          },
        },
      ],
      variations: [
        { name: 'North' },
        { name: 'East', example: { go: [decision('Step east.', beforeOffset(3, walkTo(EAST)))] } },
      ],
      ...change,
    });
  async function drilling(subject: Tech, picked = 1) {
    const opened = open(subject, 'solo', { pickVariation: () => picked });
    await opened.host.settle();
    opened.session.start();
    return opened;
  }

  it('is on the receipt once the fight has shown which case it was, and opens held on it', async () => {
    const { host, session, view } = await drilling(readTheTell());
    host.tickUntil(() => {
      // A one-shot attempt offers nothing before its result.
      expect(view().missed ?? {}).not.toHaveProperty('help');
      return view().phase === 'verdict';
    });
    const miss = view().latestJudged!;
    expect(miss).toMatchObject({ outcome: 'miss', matching: { variation: 1, recovery: false } });
    // The strip still names no case in a Drill.
    expect(view().variation).toBeNull();
    session.openExample(miss.matching!.variation);
    await host.settle();
    expect(view()).toMatchObject({ mode: 'watch', watch: { state: 'opening', variation: 1 } });
    // Back in a Drill, both cases are dealt as before.
    expect(view().transport).toMatchObject({ position: 0, playing: false });
  });
  it('is the way back in a recovery lesson', async () => {
    const { host, view } = await drilling(readTheTell({ recovery: true }), 0);
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().latestJudged?.matching).toEqual({ variation: 0, recovery: true });
  });
  it('is not given for a miss left before the tell: the case stays unsaid', async () => {
    const { host, session, view } = await drilling(readTheTell());
    host.tickUntil(() => view().cycle !== null);
    host.learner(walkTo(AWAY));
    host.tick();
    expect(view().cycle?.offset).toBe(1);
    // A miss that can no longer change, settled as the learner leaves for Watch.
    session.watch();
    expect(view().latestJudged).toMatchObject({ outcome: 'miss', reason: 'You stepped too early.' });
    expect(view().latestJudged).not.toHaveProperty('matching');
  });
  it('is never on a clean result, nor where nothing tells the cases apart, nor for a lesson of one case', async () => {
    const clean = await drilling(readTheTell());
    clean.host.tickUntil(() => clean.view().cycle?.offset === 2);
    clean.host.learner(walkTo(EAST));
    clean.host.tickUntil(() => clean.view().phase === 'verdict');
    expect(clean.view().latestJudged?.outcome).toBe('clean');
    expect(clean.view().latestJudged).not.toHaveProperty('matching');
    // The same answers after the same start: only a roll still to come could differ.
    const alike = readTheTell({ variations: [{ name: 'A roll' }, { name: 'Another' }] });
    const { variations: _none, ...single } = readTheTell();
    for (const subject of [alike, single as Tech]) {
      const { host, view } = await drilling(subject, 0);
      host.tickUntil(() => view().phase === 'verdict');
      expect(view().latestJudged?.outcome).toBe('miss');
      expect(view().latestJudged).not.toHaveProperty('matching');
    }
  });

  it('is told by the last of its setup’s cases to part from it, never by another setup’s', () => {
    const at = (offset: number, to = AWAY) => ({ go: [decision('Step.', beforeOffset(offset, walkTo(to)))] });
    const lesson = readTheTell({
      variations: [
        { name: 'one', setup: 'east', example: at(3) },
        { name: 'two', setup: 'east', example: at(3, EAST) },
        { name: 'three', setup: 'east', example: at(5) },
        { name: 'four', setup: 'west', example: at(3) },
      ],
    });
    expect([0, 1, 2, 3].map((index) => caseTell(lesson, index))).toEqual([
      { spanId: 'go', offset: 3 },
      { spanId: 'go', offset: 3 },
      { spanId: 'go', offset: 3 },
      null,
    ]);
    // The same answers, after something else was played: the learner takes over knowing.
    const { situation } = lesson;
    const played = readTheTell({
      variations: [
        { name: 'as set up' },
        { name: 'later', situation: { ...situation, throughTick: situation.throughTick + 1 } },
      ],
    });
    expect(caseTell(played, 1)).toBe('takeover');
  });
});

describe('every lesson, before its tell', () => {
  /** A host that never finishes a preparation: the session stays on its launch view. */
  const stillHost = (): TrainingHost =>
    ({
      prepare: () => new Promise(() => {}),
      reconstruct: () => new Promise(() => {}),
      performance: () => new Promise(() => {}),
      subscribe: () => () => {},
      holdClock: () => {},
      releaseClock: () => {},
      feed: () => {},
      setLearnerInput: () => {},
      setFightAudioSuspended: () => {},
      captureFrame: () => null,
      presentFrame: () => {},
      presentLive: () => {},
      defer: () => {},
      setTimer: () => () => {},
      leave: () => {},
    }) satisfies TrainingHost;

  it.each(
    TECHS.map((lesson) => [lesson.id, lesson] as const),
  )('%s says only its own teaching in Drill and Guided, shows the markers authored for each world, and marks worlds of one setup and arrangement alike', (_id, lesson) => {
    const worlds = variationsOf(lesson);
    for (const mode of ['solo', 'guided'] as const) {
      for (const [index, played] of worlds.entries()) {
        const session = new TrainingSession(lesson, stillHost(), mode, inWorld(lesson, index));
        const shown = session.getSnapshot();
        session.exit();
        expect(shown.variation).toBeNull();
        expect(shown.practiceTeaching).toEqual(lesson.teaching ?? null);
        expect(shown.markers).toBe(lesson.variations?.[index].markers ?? lesson.markers);
        // Its worlds of the same setup and arrangement: the outcomes it deals there, which nothing may tell apart.
        const arranged = (at: number) => lesson.variations?.[at].arrangement;
        const outcomes = worlds.filter(
          (other, at) => other !== played && other.setup === played.setup && arranged(at) === arranged(index),
        );
        for (const other of outcomes) expect(other.markers).toEqual(played.markers);
        const own = lesson.variations?.[index];
        const text = JSON.stringify(shown);
        for (const secret of [
          ...(outcomes.length > 0 ? [own?.name, ...(own?.aliases ?? [])] : []),
          ...Object.values(own?.teaching ?? {}).filter(
            (line) => !Object.values(lesson.teaching ?? {}).includes(line as string),
          ),
        ]) {
          if (secret !== undefined) expect(text, `${lesson.id} ${mode} world ${index}`).not.toContain(secret);
        }
      }
    }
  });
});

describe('the practice rule', () => {
  it('is due in every mode and state until any lesson has a recorded attempt', async () => {
    const { host, session, view, views } = open(twoWays, 'guided', { pickVariation: () => 0 });
    await host.settle();
    session.watch();
    await host.settle();
    session.solo();
    await host.settle();
    session.start();
    // Idle: a miss, recorded.
    host.tickUntil(() => view().phase === 'verdict');
    const recorded = views.findIndex((shown) => shown.stats.attempts > 0);
    expect(recorded).toBeGreaterThan(0);
    expect(views.slice(0, recorded).every((shown) => shown.practiceRuleDue === true)).toBe(true);
    expect(new Set(views.slice(0, recorded).map((shown) => shown.mode))).toEqual(new Set(['guided', 'watch', 'solo']));
    expect(views.slice(recorded).every((shown) => shown.practiceRuleDue === false)).toBe(true);
  });

  it('is not due once an attempt is recorded on any lesson, under any goal version', async () => {
    recordSoloVerdict({ techId: 'some-other-lesson', goalVersion: 9, passed: false });
    const { host, view } = open(holdTheSpot, 'watch');
    await host.settle();
    expect(view().practiceRuleDue).toBe(false);
  });
});

describe('the cycle report', () => {
  const offTheSpot: Hazard = {
    name: 'off the spot',
    observe: ({ state }) =>
      state.playerPosition[0] === SPOT[0] && state.playerPosition[1] === SPOT[1] ? null : 'You stepped off the spot.',
  };
  const onTheSpot: Measure = {
    name: 'ticks on the spot',
    observe: ({ state }) => (state.playerPosition[0] === SPOT[0] && state.playerPosition[1] === SPOT[1] ? 1 : 0),
  };
  const stayGoal = { expect: [], avoid: [offTheSpot], checkpoints: [], within: 5, timeout: '', measures: [onTheSpot] };
  /** Open-ended: stay on the spot through every beat. */
  const stay = lobbyTech({
    id: 'stay',
    sections: [{ id: 'stay', count: 2, start: everySixth, example: [], goal: stayGoal }],
  });

  it('settles each cycle at its end with everything against it, after the live notice', async () => {
    const { host, session, view } = open(stay);
    await host.settle();
    session.start();
    host.learnerScript.set(8, [walkTo(AWAY)]);
    host.learnerScript.set(10, [walkTo(SPOT)]);
    host.tickUntil(() => view().lastVerdict !== null);
    // The slip shows at once; the cycle's report waits for its end.
    expect(view().lastVerdict).toMatchObject({ passed: false, sectionId: 'stay', cycle: 1 });
    expect(view().reports).toEqual([]);
    host.tickUntil(() => (view().reports?.length ?? 0) > 0);
    const [report] = view().reports!;
    expect(report).toMatchObject({
      sectionId: 'stay',
      cycle: 1,
      passed: false,
      complete: true,
      hazards: [{ name: 'off the spot', reasons: ['You stepped off the spot.'] }],
      missed: [],
      ended: null,
    });
    const slips = report.hazards[0].count;
    expect(slips).toBeGreaterThan(1);
    expect(report.measures).toEqual([{ name: 'ticks on the spot', count: 5 - slips }]);

    // Unchanged while nothing settles, so the strip does not re-render it.
    const settled = view().reports;
    host.tick();
    expect(view().reports).toBe(settled);

    // The next cycle's report replaces it.
    host.tickUntil(() => view().reports !== settled);
    expect(view().reports).toEqual([
      expect.objectContaining({
        sectionId: 'stay',
        cycle: 2,
        passed: true,
        hazards: [{ name: 'off the spot', count: 0, reasons: [] }],
        measures: [{ name: 'ticks on the spot', count: 5 }],
      }),
    ]);
  });

  describe('the slip', () => {
    /** Each new slip object the view published, ticking until `done`. */
    function slipsUntil(host: FakeHost, view: () => TrainingSessionView, done: () => boolean) {
      const seen: NonNullable<TrainingSessionView['slip']>[] = [];
      let last = view().slip;
      host.tickUntil(() => {
        const slip = view().slip;
        if (slip !== last && slip !== null) seen.push(slip);
        last = slip;
        return done();
      });
      return seen;
    }

    it('says each slip of the open cycle as it happens, the first as the verdict does, and clears at its close', async () => {
      const { host, session, view } = open(stay);
      await host.settle();
      session.start();
      expect(view().slip).toBeNull();
      host.learnerScript.set(8, [walkTo(AWAY)]);
      host.learnerScript.set(10, [walkTo(SPOT)]);
      const seen = slipsUntil(host, view, () => view().slip !== null && view().slip!.tick >= 9);
      const verdict = view().lastVerdict!;
      // The first is the verdict's own failure, said the same way.
      expect(seen[0]).toEqual({
        tick: verdict.tick,
        sectionId: verdict.sectionId,
        cycle: verdict.cycle,
        name: verdict.evidence,
        reason: verdict.reason,
        tip: null,
      });
      // Every later one is said on its own tick, not at the report.
      expect(seen.map((slip) => slip.tick)).toEqual([8, 9]);
      expect(seen[1]).toEqual({
        tick: 9,
        sectionId: 'stay',
        cycle: 1,
        name: 'off the spot',
        reason: 'You stepped off the spot.',
        tip: null,
      });
      expect(view().reports).toEqual([]);
      // Back on the spot: no new slip, the same object.
      const said = view().slip;
      host.tick();
      expect(view()).toMatchObject({ tick: 10, reports: [] });
      expect(view().slip).toBe(said);
      // The cycle closes: its report says the rest, and the slip is gone.
      const more = slipsUntil(host, view, () => (view().reports?.length ?? 0) > 0);
      const [report] = view().reports!;
      expect(seen.length + more.length).toBe(report.hazards[0].count);
      expect(view().slip).toBeNull();
      // Nothing about the verdict, the count or the report changed for it.
      expect(view().lastVerdict).toBe(verdict);
      expect(view().stats).toMatchObject({ attempts: 1, cleanPasses: 0 });
    });

    it('is null in Guided and Watch, through the same slips', async () => {
      for (const mode of ['guided', 'watch'] as const) {
        const { host, session, view } = open(stay, mode);
        await host.settle();
        if (mode === 'guided') session.start();
        host.learnerScript.set(8, [walkTo(AWAY)]);
        host.learnerScript.set(10, [walkTo(SPOT)]);
        expect(slipsUntil(host, view, () => host.engine.currentTick === 14)).toEqual([]);
        expect(view().slip).toBeNull();
      }
    });

    it('is null once a one-shot miss settles, and after the re-arm', async () => {
      const once = lobbyTech({
        id: 'stay-once',
        sections: [{ ...stay.sections[0], id: 'stay', count: 1, start: everySixth }],
      });
      const { host, session, view } = open(once);
      await host.settle();
      session.start();
      host.learnerScript.set(8, [walkTo(AWAY)]);
      host.tickUntil(() => view().lastVerdict !== null);
      // Said while the missed attempt plays out, gone once it settles.
      expect(view().slip).toMatchObject({ tick: 8, name: 'off the spot' });
      host.tickUntil(() => view().phase === 'verdict');
      expect(view().slip).toBeNull();
      host.elapse(verdictWait(view));
      await host.settle();
      expect(view()).toMatchObject({ phase: 'live', slip: null });
    });
  });

  it("lists a one-shot attempt's cycles together, until the next attempt settles one", async () => {
    const twoSteps = lobbyTech({
      id: 'two-steps',
      sections: [
        {
          id: 'first',
          start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
          example: [],
          goal: { ...stayGoal, within: 3 },
        },
        {
          id: 'second',
          start: { name: 'tick eight', within: 8, matches: ({ tick }) => tick === 8 },
          example: [],
          goal: { ...stayGoal, within: 3 },
        },
      ],
    });
    const { host, session, view } = open(twoSteps);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().reports?.map(({ sectionId, passed }) => [sectionId, passed])).toEqual([
      ['first', true],
      ['second', true],
    ]);
    host.elapse(verdictWait(view));
    await host.settle();
    session.start();
    host.tickUntil(() => view().reports?.length === 1);
    expect(view().reports?.[0]).toMatchObject({ sectionId: 'first', passed: true });
  });
});

describe('a take that clicks NPCs the cycle produced', () => {
  it("shows Watch each cycle's own NPCs, and points at the ones its world has", async () => {
    const { host, session, view } = open(clickMarkers, 'watch');
    await host.settle();
    session.setHelp('pointer', true);
    host.tickUntil(() => view().phase === 'paused');
    const attacked = host.fedLog.flatMap(({ input }) =>
      input.kind === 'action' && input.action.type === 'attackTarget' ? [input.action.targetId] : [],
    );
    expect(attacked).toEqual(['marker-6-a', 'marker-6-b', 'marker-12-a', 'marker-12-b']);
    // The pointer's targets are the same NPCs: the example's own world is the one Watch shows.
    expect(session.getExampleTrack()?.cues.map((cue) => cue.target)).toEqual(
      attacked.map((actorId) => ({ kind: 'npc', actorId })),
    );
  });
});

describe('an attempt the until signal ended', () => {
  const ENDING = 'The boss is dead: the phase is over.';
  const subject = lobbyTech({
    id: 'until-the-end',
    sections: [
      {
        id: 'hold',
        start: everySixth,
        until: {
          signal: { name: 'tick 20', matches: ({ tick }) => tick === 20 },
          within: 30,
          onTimeout: { passed: false, reason: 'It never ended.' },
          ending: ENDING,
        },
        example: [],
        goal: {
          expect: [],
          avoid: [],
          checkpoints: [onTile(SPOT, [1, 2], 'You left the spot.')],
          within: 5,
          timeout: '',
        },
      },
    ],
  });

  it("says the until's ending with the passing verdict", async () => {
    const { host, session, view } = open(subject);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    expect(view()).toMatchObject({
      ending: ENDING,
      lastVerdict: {
        passed: true,
        tick: expect.any(Number),
        sectionId: null,
        cycle: null,
        evidence: null,
        reason: null,
      },
    });
  });

  /** A whole fight is a place to stop: it never starts again by itself. */
  describe('a whole fight (purpose: fight) rests on its ending', () => {
    const fight = tech({ ...subject, id: 'the-whole-fight', purpose: 'fight' });

    it('stays on its ending after the kill until the learner restarts, in a Drill', async () => {
      const { host, session, view } = open(fight);
      await host.settle();
      session.start();
      host.tickUntil(() => view().phase === 'verdict');
      expect(view()).toMatchObject({
        ending: ENDING,
        lastVerdict: { passed: true },
        awaitsRestart: true,
        verdictWaitMs: null,
        actions: { restart: true },
      });
      // What ended it is seen for the usual pause, the fight still running; then the fight is held there.
      expect(host.clock).toBe('running');
      host.elapse(REARM_DELAY_MS - 1);
      await host.settle();
      expect(host.clock).toBe('running');
      host.elapse(1);
      await host.settle();
      expect(host.clock).toBe('held');
      expect(host.tick()).toBe(false);
      // Fight audio is left alone: a sound already playing (the death's) finishes.
      expect(host.audio).toEqual([]);
      // However long it is left, nothing is set up again.
      host.elapse(REARM_DELAY_MS * 20);
      await host.settle();
      expect(view()).toMatchObject({ phase: 'verdict', ending: ENDING, awaitsRestart: true });
      expect(host.prepares).toBe(1);
      session.restart();
      await host.settle();
      expect(view()).toMatchObject({ phase: 'live', ending: null, awaitsRestart: false });
      expect(host.prepares).toBe(2);
      expect(host.clock).toBe('running');
      expect(host.tick()).toBe(true);
    });

    it('stays on a miss the same way, with its reason still said', async () => {
      const { host, session, view } = open(fight);
      await host.settle();
      session.start();
      host.tickUntil(() => view().tick === 12);
      host.learner(walkTo(AWAY));
      host.tickUntil(() => view().phase === 'verdict');
      expect(view()).toMatchObject({
        awaitsRestart: true,
        verdictWaitMs: null,
        missed: { reason: 'You left the spot.' },
        lastVerdict: { passed: false },
      });
      host.elapse(REARM_DELAY_MS * 20);
      await host.settle();
      expect(view()).toMatchObject({ phase: 'verdict', missed: { reason: 'You left the spot.' } });
      expect(host.prepares).toBe(1);
    });

    it('holds the fight at once when it ends on a miss with no ending of its own: nothing runs on unjudged', async () => {
      // An end the example reaches and this learner does not: off the spot, the attempt runs out its bound.
      const [only] = fight.sections;
      const onTheSpot: Signal = {
        name: 'tick 20 on the spot',
        matches: ({ tick, state }) =>
          tick === 20 && state.playerPosition[0] === SPOT[0] && state.playerPosition[1] === SPOT[1],
      };
      const endless = tech({
        ...fight,
        id: 'never-ends',
        sections: [
          {
            ...only,
            until: { ...only.until!, signal: onTheSpot, within: 20 },
            // Nothing else to miss: only the end that never comes.
            goal: { ...only.goal, checkpoints: [], avoid: [{ name: 'nothing', observe: () => null }] },
          },
        ],
      });
      const { host, session, view } = open(endless);
      await host.settle();
      session.start();
      host.learner(walkTo(AWAY));
      host.tickUntil(() => view().phase === 'verdict');
      expect(view()).toMatchObject({
        ending: null,
        lastVerdict: { passed: false, reason: 'It never ended.' },
        awaitsRestart: true,
        missed: { reason: 'It never ended.' },
      });
      expect(host.clock).toBe('held');
      expect(host.tick()).toBe(false);
      expect(host.audio).toEqual([]);
      // A change of mode sets the fight up afresh, like a restart.
      session.watch();
      await host.settle();
      expect(view()).toMatchObject({ mode: 'watch', awaitsRestart: false });
      expect(host.clock).toBe('running');
    });

    it('stays on it in Guided too, played through, until the learner restarts', async () => {
      const { host, session, view } = open(fight, 'guided');
      await host.settle();
      session.start();
      host.tickUntil(() => view().guided?.state === 'done');
      expect(view()).toMatchObject({ ending: ENDING, awaitsRestart: true, guided: { playedThrough: true } });
      host.elapse(REARM_DELAY_MS * 20);
      await host.settle();
      expect(view()).toMatchObject({ ending: ENDING, awaitsRestart: true, guided: { state: 'done' } });
      expect(host.prepares).toBe(1);
      expect(host.clock).toBe('held');
      // Not suspended by the end's hold: every suspension a decision's hold made was lifted.
      expect(host.audio.at(-1) ?? false).toBe(false);
      session.restart();
      await host.settle();
      expect(view()).toMatchObject({ mode: 'guided', phase: 'live', ending: null, awaitsRestart: false });
    });

    it('leaves every other lesson repeating: the same Tech with another purpose sets up again', async () => {
      const { host, session, view } = open(subject);
      await host.settle();
      session.start();
      host.tickUntil(() => view().phase === 'verdict');
      // Long enough to read the ending with the result.
      const wait = resultWaitMs(`${subject.title} Clean. ${ENDING}`);
      expect(view()).toMatchObject({ ending: ENDING, awaitsRestart: false, verdictWaitMs: wait });
      host.elapse(wait);
      await host.settle();
      expect(view()).toMatchObject({ phase: 'live', ending: null });
    });
  });

  it('says it after a miss too, and not once the fight is set up again', async () => {
    const { host, session, view } = open(subject);
    await host.settle();
    session.start();
    host.tickUntil(() => view().tick === 12);
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view()).toMatchObject({ ending: ENDING, lastVerdict: { passed: false, reason: 'You left the spot.' } });
    host.elapse(verdictWait(view));
    await host.settle();
    expect(view()).toMatchObject({ phase: 'live', ending: null });
  });
});

describe('open-ended practice the boss’s death ends', () => {
  const ENDING = 'The boss is dead: the phase is over.';
  const offTheSpot: Hazard = {
    name: 'off the spot',
    observe: ({ state }) =>
      state.playerPosition[0] === SPOT[0] && state.playerPosition[1] === SPOT[1] ? null : 'Off the spot.',
  };
  /** Each sixth tick a cycle, clean when the player stays put for its whole window; the boss dies on `kill`. */
  const toTheKill = (kill: number, start: Opportunity = everySixth) =>
    lobbyTech({
      id: 'to-the-kill',
      sections: [
        {
          id: 'loop',
          name: 'Loop',
          count: 2,
          start,
          endsWhen: { signal: { name: 'the kill', matches: ({ tick }) => tick === kill }, ending: ENDING },
          example: [],
          goal: { expect: [], avoid: [offTheSpot], checkpoints: [], within: 5, timeout: '' },
        },
      ],
    });

  it('ends on the kill: the cycle it cuts short is not counted, and the fight is set up afresh', async () => {
    const subject = toTheKill(21);
    const { host, session, view } = open(subject);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    // Loop 3 opened on 18; the kill on 21 interrupts it, so no third clean pass on 23.
    expect(view()).toMatchObject({
      tick: 21,
      ending: ENDING,
      lastVerdict: { passed: true, sectionId: 'loop', cycle: 2 },
      recent: [{ passed: true }, { passed: true }],
      stats: { unit: 'cycle', attempts: 2, cleanPasses: 2 },
    });
    expect(loadTechProgress(subject.id, 1)).toMatchObject({ attempts: 2, successes: 2 });
    host.elapse(verdictWait(view));
    await host.settle();
    expect(host.prepares).toBe(2);
    expect(view()).toMatchObject({ phase: 'live', ending: null });
  });

  it('says the ending after a missed loop, keeping the miss', async () => {
    const { host, session, view } = open(toTheKill(21));
    await host.settle();
    session.start();
    host.tickUntil(() => view().tick === 18);
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view()).toMatchObject({
      tick: 21,
      ending: ENDING,
      lastVerdict: { passed: false, sectionId: 'loop', cycle: 3, reason: 'Off the spot.' },
      recent: [{ passed: true }, { passed: true }, { passed: false }],
    });
    // The miss as ever; the strip says the ending beside it, in its own neutral note.
    expect(stripMessage(view())).toMatchObject({ tone: 'miss', lead: 'Loop 3 missed.', text: 'Off the spot.' });
  });

  it('with nothing decided, ends on the ending alone: no failure, nothing counted', async () => {
    // A loop starts only with the player on the spot; the learner leaves it at once, so none opens.
    const onTheSpot: Opportunity = {
      name: 'the sixth tick on the spot',
      within: 30,
      matches: ({ tick, state }) => tick % 6 === 0 && state.playerPosition[1] === SPOT[1],
    };
    const { host, session, view } = open(toTheKill(21, onTheSpot));
    await host.settle();
    session.start();
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view()).toMatchObject({
      tick: 21,
      ending: ENDING,
      lastVerdict: null,
      review: null,
      recent: [],
      stats: { attempts: 0, cleanPasses: 0 },
    });
    expect(stripMessage(view())).toEqual({ tone: 'neutral', lead: null, text: ENDING, flashKey: null });
  });

  it('interrupts a one-shot attempt it cuts short: said, not counted, and set up afresh', async () => {
    // Only the learner's own fight ends early: the example, which never leaves the spot, reaches its end.
    const kill: Signal = {
      name: 'the kill',
      matches: ({ tick, state }) => tick === 10 && state.playerPosition[1] !== SPOT[1],
    };
    const waits: Outcome = { name: 'waits', observe: (_, { offset }) => (offset === 5 ? { passed: true } : null) };
    const [loop] = toTheKill(10).sections;
    const goal = { ...loop.goal, expect: [waits], avoid: [] };
    const subject = lobbyTech({
      id: 'once-to-the-kill',
      sections: [{ ...loop, count: 1, goal, endsWhen: { signal: kill, ending: ENDING } }],
    });
    const { host, session, view } = open(subject);
    await host.settle();
    session.start();
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view()).toMatchObject({
      tick: 10,
      ending: ENDING,
      lastVerdict: null,
      review: null,
      recent: [],
      receipts: [{ unit: null, outcome: 'interrupted', ending: ENDING, reason: null }],
      stats: { attempts: 0, cleanPasses: 0 },
    });
    expect(loadTechProgress(subject.id, 1)).toBeNull();
    expect(stripMessage(view())).toEqual({ tone: 'neutral', lead: null, text: ENDING, flashKey: null });
    host.elapse(verdictWait(view));
    await host.settle();
    expect(host.prepares).toBe(2);
    expect(view()).toMatchObject({ phase: 'live', ending: null });
  });

  it('in Guided, says the ending, then sets the fight up afresh and waits, even after a miss', async () => {
    const { host, session, view } = open(toTheKill(21), 'guided');
    await host.settle();
    session.start();
    host.tickUntil(() => view().tick === 18);
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().note?.kind === 'miss');
    host.tickUntil(() => view().tick === 21);
    // The authored end: not a restart.
    expect(view()).toMatchObject({ ending: ENDING, guided: { state: 'done' } });
    expect(view().note?.kind).not.toBe('restarted');
    expect(host.clock).not.toBe('held');
    host.elapse(verdictWait(view));
    await host.settle();
    expect(host.prepares).toBe(2);
    expect(view()).toMatchObject({ phase: 'ready', mode: 'guided', ending: null, guided: { playedThrough: true } });
  });

  describe('when the fight goes on after the ending', () => {
    const goesOn = (kill: number) => {
      const subject = toTheKill(kill);
      const [loop] = subject.sections;
      return { ...subject, sections: [{ ...loop, endsWhen: { ...loop.endsWhen!, fightGoesOn: true as const } }] };
    };

    it('in Guided, leaves the fight running and the learner in control, judged no further, until they restart', async () => {
      const { host, session, view } = open(goesOn(21), 'guided');
      await host.settle();
      session.start();
      host.tickUntil(() => view().tick === 21);
      expect(view()).toMatchObject({ phase: 'live', ending: ENDING, guided: { state: 'done', playedThrough: true } });
      host.elapse(verdictWait(view) * 4);
      await host.settle();
      expect(host.prepares).toBe(1);
      expect(host).toMatchObject({ clock: 'running', input: 'allowed' });
      // Their own clicks land, and nothing more is said.
      host.learner(walkTo(AWAY));
      expect(host.ticks(12)).toBe(12);
      expect(host.engine.getState().playerPosition).toEqual(AWAY);
      expect(view()).toMatchObject({ phase: 'live', ending: ENDING, note: null, guided: { state: 'done' } });
      // The usual restart sets it up again.
      session.restart();
      await host.settle();
      expect(host.prepares).toBe(2);
      expect(view()).toMatchObject({ phase: 'live', ending: null });
    });

    it('in Guided, retires a note said before the handoff once read, and the ending once the fight ends too', async () => {
      const { host, session, view } = open(goesOn(21), 'guided');
      let over = false;
      const canAdvance = host.engine.canAdvance.bind(host.engine);
      vi.spyOn(host.engine, 'canAdvance').mockImplementation(() => !over && canAdvance());
      await host.settle();
      session.start();
      host.tickUntil(() => view().tick === 18);
      host.learner(walkTo(AWAY));
      host.tickUntil(() => view().tick === 21);
      const note = view().note!;
      expect(note).toMatchObject({ kind: 'miss', text: 'Off the spot.' });
      expect(view()).toMatchObject({ phase: 'live', ending: ENDING, guided: { state: 'done', handedOver: true } });
      // The fight is the learner's; the note is read out and gives way, as it would before the handoff.
      host.ticks(readingTicks(note.text) + 1);
      expect(view()).toMatchObject({ phase: 'live', note: null, ending: ENDING, guided: { handedOver: true } });
      expect(view().tick).toBeGreaterThan(21);
      // The fight ends too: what said it goes on is withdrawn, and stays in the results.
      over = true;
      host.tick();
      expect(view()).toMatchObject({ ending: null, note: null, guided: { state: 'done', handedOver: false } });
      expect(view().receipts.at(-1)).toMatchObject({ ending: ENDING });
    });

    it('in Guided, withdraws why the ghost is the example only once the handed-over fight ends', async () => {
      const REFERENCE = 'Out of step. Restart to practice again.';
      const subject = {
        ...goesOn(21),
        comparability: {
          diverged: () => null,
          matchAt: ({ sample }: { readonly sample: Sample }) =>
            sample.tick >= 20 ? { kind: 'reference' as const, reason: REFERENCE } : { kind: 'aligned' as const },
        },
      };
      const { host, session, view } = open(subject, 'guided');
      const canAdvance = host.engine.canAdvance.bind(host.engine);
      vi.spyOn(host.engine, 'canAdvance').mockImplementation(() => host.engine.currentTick < 22 && canAdvance());
      await host.settle();
      session.setHelp('ghost', true);
      session.start();
      host.tickUntil(() => view().tick === 20);
      expect(view().referenceNote).toBe(REFERENCE);
      host.tick();
      // Handed over on 21, still being read.
      expect(view()).toMatchObject({ tick: 21, referenceNote: REFERENCE, guided: { handedOver: true } });
      // The fight ends on 22: nothing on the finished rail says what no longer runs.
      host.tick();
      expect(view()).toMatchObject({ tick: 22, phase: 'live', ending: null, note: null, referenceNote: null });
    });

    it('in a Drill, still repeats after the verdict', async () => {
      const { host, session, view } = open(goesOn(21));
      await host.settle();
      session.start();
      host.tickUntil(() => view().phase === 'verdict');
      expect(view()).toMatchObject({ ending: ENDING });
      host.elapse(verdictWait(view));
      await host.settle();
      expect(host.prepares).toBe(2);
      expect(view()).toMatchObject({ phase: 'live', ending: null });
    });

    it('is refused without an ending to say so', () => {
      const [loop] = toTheKill(21).sections;
      expect(() =>
        lobbyTech({
          id: 'goes-on-unsaid',
          sections: [{ ...loop, endsWhen: { signal: loop.endsWhen!.signal, fightGoesOn: true } }],
        }),
      ).toThrow(/expected an ending on an endsWhen whose fight goes on/);
    });

    it('is refused on a whole fight, which rests on its ending', () => {
      const subject = goesOn(21);
      expect(() => lobbyTech({ ...subject, id: 'goes-on-fight', purpose: 'fight' })).toThrow(
        "goes-on-fight / loop: expected no fightGoesOn on a Tech with purpose 'fight', which rests on its ending. Inspect sections[0].endsWhen.fightGoesOn.",
      );
      expect(() => lobbyTech({ ...subject, id: 'goes-on-drill', purpose: 'drill' })).not.toThrow();
    });
  });
});

describe('a unit settled before or under Review', () => {
  /** One-shot over two sections: a miss in the first is final long before the attempt ends. */
  const twoSteps = lobbyTech({
    id: 'two-steps',
    sections: [
      {
        id: 'out',
        start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
        example: [beforeOffset(1, walkTo(AWAY))],
        goal: {
          expect: [],
          avoid: [],
          checkpoints: [onTile(AWAY, [1, 4], 'You did not step out.')],
          within: 6,
          timeout: '',
        },
      },
      {
        id: 'back',
        start: { name: 'tick fifteen', within: 20, matches: ({ tick }) => tick === 15 },
        example: [beforeOffset(1, walkTo(SPOT))],
        goal: {
          expect: [],
          avoid: [],
          checkpoints: [onTile(SPOT, [1, 4], 'You did not step back.')],
          within: 6,
          timeout: '',
        },
      },
    ],
  });

  /** Every way Review can end without Back, and Back itself, from the session's side. */
  const ENDINGS = {
    closeReview: (session: TrainingSession<unknown>) => session.closeReview(),
    watch: (session: TrainingSession<unknown>) => session.watch(),
    guided: (session: TrainingSession<unknown>) => session.guided(),
    solo: (session: TrainingSession<unknown>) => session.solo(),
    startDrill: (session: TrainingSession<unknown>) => session.startDrill(),
    exit: (session: TrainingSession<unknown>) => session.exit(),
  } as const;

  it.each(
    Object.keys(ENDINGS) as (keyof typeof ENDINGS)[],
  )('records a one-shot miss final before Review once when Review ends by %s', async (ending) => {
    const { host, session, view } = open(twoSteps);
    await host.settle();
    session.start();
    // The first section's miss is final; the attempt goes on to its second.
    host.tickUntil(() => view().lastVerdict?.passed === false);
    expect(view()).toMatchObject({ phase: 'live', lastVerdict: { reason: 'You did not step out.' }, recent: [] });
    session.review();
    session.review();
    expect(loadTechProgress(twoSteps.id, 1)).toBeNull();
    ENDINGS[ending](session as TrainingSession<unknown>);
    await host.settle();
    // Back plays the same attempt on to its end, which settles it; anything else settles it now.
    if (ending === 'closeReview') host.tickUntil(() => view().phase === 'verdict');
    const once = {
      goalVersion: 1,
      attempts: 1,
      successes: 0,
      lastResult: { outcome: 'miss', reason: 'You did not step out.' },
    };
    expect(loadTechProgress(twoSteps.id, 1)).toEqual(once);
    if (ending !== 'exit') {
      expect(view().latestJudged).toMatchObject({ unit: 1, outcome: 'miss', reason: 'You did not step out.' });
      expect(view().receipts.filter((receipt) => receipt.outcome === 'miss')).toHaveLength(1);
    }
    // Reopening Review and leaving any way adds nothing.
    session.review();
    session.closeReview();
    session.review();
    session.exit();
    await host.settle();
    expect(loadTechProgress(twoSteps.id, 1)).toEqual(once);
  });

  it.each(
    Object.keys(ENDINGS) as (keyof typeof ENDINGS)[],
  )('records an open-ended miss decided before Review once when Review ends by %s', async (ending) => {
    const { host, session, view } = open(waveLane);
    await host.settle();
    playGroups(host, [99, 239]);
    session.start();
    host.tickUntil(() => view().tick === 171);
    expect(view()).toMatchObject({ lastVerdict: { passed: false, cycle: 2 }, cycle: { number: 2, decided: true } });
    session.review();
    session.review();
    ENDINGS[ending](session as TrainingSession<unknown>);
    await host.settle();
    if (ending === 'closeReview') host.tickUntil(() => view().recent.length === 2);
    const once = { goalVersion: 1, attempts: 2, successes: 1, lastResult: WAVE_MISS };
    expect(loadTechProgress(waveLane.id, 1)).toEqual(once);
    session.review();
    session.closeReview();
    session.exit();
    expect(loadTechProgress(waveLane.id, 1)).toEqual(once);
  });

  it('records a clean pass settled before Review once, however Review ends', async () => {
    for (const ending of Object.keys(ENDINGS) as (keyof typeof ENDINGS)[]) {
      localStorage.clear();
      const { host, session, view } = open(prayerSwitch);
      await host.settle();
      session.start();
      host.tickUntil(() => view().phase === 'verdict');
      host.elapse(verdictWait(view));
      await host.settle();
      host.tick();
      host.learner(protect('range'));
      host.tickUntil(() => view().phase === 'verdict');
      expect(view().latestJudged).toMatchObject({ unit: 2, outcome: 'clean' });
      const recorded = loadTechProgress(prayerSwitch.id, 1);
      expect(recorded).toEqual({ goalVersion: 1, attempts: 2, successes: 1, lastResult: { outcome: 'clean' } });
      session.review();
      ENDINGS[ending](session as TrainingSession<unknown>);
      await host.settle();
      expect(loadTechProgress(prayerSwitch.id, 1), ending).toEqual(recorded);
      session.exit();
    }
  });

  it('records the miss once when a setup under Review fails, and the error closes Review', async () => {
    const { host, session, view } = open(prayerSwitch);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    const once = {
      goalVersion: 1,
      attempts: 1,
      successes: 0,
      lastResult: { outcome: 'miss', reason: view().latestJudged!.reason },
    };
    expect(loadTechProgress(prayerSwitch.id, 1)).toEqual(once);
    // The re-arm's setup is under way when Review opens, and fails under it.
    host.gated = true;
    host.refusePrepare = new Error('no situation');
    host.elapse(verdictWait(view));
    await host.settle();
    expect(view().phase).toBe('preparing');
    session.review();
    expect(view().mode).toBe('review');
    host.openGates();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'solo', phase: 'error', reviewReturn: null, transport: null });
    expect(host.shown).toBe('live');
    session.exit();
    expect(loadTechProgress(prayerSwitch.id, 1)).toEqual(once);
  });
});

describe('results across attempts', () => {
  it('keeps the latest judged unit through a retry and mode switches, until another settles', async () => {
    const { host, session, view } = open(prayerSwitch);
    await host.settle();
    expect(view()).toMatchObject({ latestJudged: null, runningAttempt: null });
    session.start();
    expect(view().runningAttempt).toBe(1);
    host.tickUntil(() => view().phase === 'verdict');
    const miss = view().latestJudged!;
    expect(miss).toMatchObject({ unit: 1, outcome: 'miss', assisted: false });
    host.elapse(verdictWait(view));
    await host.settle();
    expect(view()).toMatchObject({ phase: 'live', runningAttempt: 2, latestJudged: miss });
    session.guided();
    await host.settle();
    session.start();
    expect(view()).toMatchObject({ mode: 'guided', runningAttempt: 1, latestJudged: miss });
    session.watch();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'watch', runningAttempt: null, latestJudged: miss });
    session.startDrill();
    await host.settle();
    // An interrupted attempt is no judged unit: the miss stays the latest.
    session.restart();
    await host.settle();
    expect(view()).toMatchObject({ runningAttempt: 2, latestJudged: miss });
    host.tick();
    host.learner(protect('range'));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().latestJudged).toMatchObject({ unit: 2, outcome: 'clean' });
  });

  it("stores a recorded miss's reason, and an assisted unit's result never", async () => {
    const { host, session, view } = open(prayerSwitch);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    const { reason } = view().latestJudged!;
    expect(loadTechProgress(prayerSwitch.id, 1)).toEqual({
      goalVersion: 1,
      attempts: 1,
      successes: 0,
      lastResult: { outcome: 'miss', reason },
    });
    session.setHelp('ghost', true);
    session.restart();
    await host.settle();
    host.tick();
    host.learner(protect('range'));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().latestJudged).toMatchObject({ unit: 2, outcome: 'clean', assisted: true });
    // Explained in the session's results; the stored result is still the recorded miss.
    expect(loadTechProgress(prayerSwitch.id, 1)?.lastResult).toEqual({ outcome: 'miss', reason });
  });

  it('records the aids a unit was played with, an aid turned off mid-unit included, and fixes them once settled', async () => {
    const { host, session, view } = open(prayerSwitch);
    session.setHelp('drillStepMarkers', true);
    await host.settle();
    session.start();
    host.tick();
    // Off before the result is in: the attempt was still played with them.
    session.setHelp('drillStepMarkers', false);
    host.tickUntil(() => view().phase === 'verdict');
    const receipt = view().latestJudged!;
    expect(receipt).toMatchObject({ assisted: true, aids: { ghost: false, stepMarkers: true } });
    expect(loadTechProgress(prayerSwitch.id, 1)).toBeNull();
    session.setHelp('ghost', true);
    expect(view().receipts.at(-1)).toBe(receipt);
    expect(view().latestJudged).toBe(receipt);
  });

  it('numbers the running unit as its receipt will in open-ended practice', async () => {
    const { host, session, view } = open(waveLane);
    await host.settle();
    playGroups(host, [99, 239]);
    session.start();
    expect(view().runningAttempt).toBe(1);
    host.tickUntil(() => view().receipts.length === 1);
    expect(view().receipts[0]).toMatchObject({ unit: 1, outcome: 'clean', aids: { ghost: false, stepMarkers: false } });
    expect(view().runningAttempt).toBe(2);
    host.tickUntil(() => view().receipts.length === 2);
    expect(view()).toMatchObject({ latestJudged: { unit: 2, outcome: 'miss' }, runningAttempt: 3 });
  });
});

describe("the lesson's place in its course", () => {
  const NEXT = { techId: 'yama-wave-lane', title: 'Wave lane', courseId: 'yama_p3', revisit: false } as const;
  const links = () => ({ started: vi.fn(), next: vi.fn(() => NEXT) });

  it('is selected on the first deliberate Drill or Guided setup, never by Watch or a retry', async () => {
    const practice = links();
    const { host, session, view } = open(prayerSwitch, 'watch', { practice });
    await host.settle();
    expect(practice.started).not.toHaveBeenCalled();
    expect(view().next).toEqual(NEXT);
    session.solo();
    await host.settle();
    expect(practice.started).toHaveBeenCalledTimes(1);
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    host.elapse(verdictWait(view));
    await host.settle();
    session.guided();
    await host.settle();
    session.restart();
    await host.settle();
    expect(practice.started).toHaveBeenCalledTimes(1);

    const guided = links();
    const opened = open(prayerSwitch, 'guided', { practice: guided });
    await opened.host.settle();
    expect(guided.started).toHaveBeenCalledTimes(1);
  });

  it('is not selected by a setup that failed', async () => {
    const practice = links();
    const { host, view } = open(prayerSwitch, 'solo', { practice });
    host.refusePrepare = new Error('no situation');
    await host.settle();
    expect(view().phase).toBe('error');
    expect(practice.started).not.toHaveBeenCalled();
  });

  it('reads Next again after each recorded attempt, and not after an assisted one', async () => {
    const practice = links();
    const { host, session, view } = open(prayerSwitch, 'solo', { practice });
    await host.settle();
    // On opening, and once its start selected the path.
    expect(practice.next).toHaveBeenCalledTimes(2);
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    expect(practice.next).toHaveBeenCalledTimes(3);
    session.setHelp('ghost', true);
    session.restart();
    await host.settle();
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().latestJudged).toMatchObject({ assisted: true });
    expect(practice.next).toHaveBeenCalledTimes(3);
  });
});

describe('settled result receipts', () => {
  const ENDING = 'The boss is dead: the phase is over.';
  /** One attempt: be on the spot just after the sixth tick. */
  const oneShot = lobbyTech({
    id: 'one-shot',
    sections: [
      {
        id: 'hold',
        start: everySixth,
        example: [],
        goal: {
          expect: [],
          avoid: [],
          checkpoints: [onTile(SPOT, [1, 2], 'You left the spot.')],
          within: 5,
          timeout: '',
        },
      },
    ],
  });
  /** Open-ended: a loop every sixth tick, clean while the player stays put; the boss dies on `kill`. */
  const offTheSpot: Hazard = {
    name: 'off the spot',
    observe: ({ state }) =>
      state.playerPosition[0] === SPOT[0] && state.playerPosition[1] === SPOT[1] ? null : 'Off the spot.',
  };
  const toTheKill = (kill: number) =>
    lobbyTech({
      id: 'to-the-kill',
      sections: [
        {
          id: 'loop',
          name: 'Loop',
          count: 2,
          start: everySixth,
          endsWhen: { signal: { name: 'the kill', matches: ({ tick }) => tick === kill }, ending: ENDING },
          example: [],
          goal: { expect: [], avoid: [offTheSpot], checkpoints: [], within: 5, timeout: '' },
        },
      ],
    });

  async function started(subject: Tech) {
    const opened = open(subject);
    await opened.host.settle();
    opened.session.start();
    return opened;
  }

  it('files a clean attempt once it settles, frozen, with its report and no ending', async () => {
    const { host, view } = await started(oneShot);
    expect(view().receipts).toEqual([]);
    host.tickUntil(() => view().phase === 'verdict');
    const [receipt] = view().receipts;
    expect(view().receipts).toHaveLength(1);
    expect(receipt).toMatchObject({
      id: 1,
      unit: 1,
      techId: 'one-shot',
      mode: 'solo',
      outcome: 'clean',
      sectionId: null,
      cycle: null,
      assisted: false,
      evidence: null,
      reason: null,
      slips: [],
      reports: [{ sectionId: 'hold', cycle: 1, passed: true }],
      ending: null,
    });
    expect(receipt.id).toBe(view().recent[0].id);
    expect(Object.isFrozen(receipt) && Object.isFrozen(receipt.reports)).toBe(true);
    expect(Object.isFrozen(view().receipts)).toBe(true);
  });

  describe('after a result, time to read it before the next attempt', () => {
    const TIP = 'Stay on the spot until the sixth tick.';
    const LONG =
      'You left the spot before the sixth tick had come round, and the attempt only counts if you are standing on it then.';
    const longMiss = lobbyTech({
      id: 'long-miss',
      sections: [
        {
          ...oneShot.sections[0],
          goal: { ...oneShot.sections[0].goal, checkpoints: [onTile(SPOT, [1, 2], LONG)] },
        },
      ],
    });

    it('waits the reading time of the miss, never less than the usual pause', () => {
      // A short reason still has the reading rule's minimum, which is longer than the usual pause.
      const short = { reason: 'You left the spot.' };
      expect(rearmDelayMs(short)).toBe(readingTicks('Missed. You left the spot.') * 600);
      expect(rearmDelayMs(short)).toBeGreaterThan(REARM_DELAY_MS);
      expect(rearmDelayMs({ reason: LONG })).toBe(readingTicks(`Missed. ${LONG}`) * 600);
      expect(rearmDelayMs({ reason: LONG })).toBeGreaterThan(rearmDelayMs(short));
    });

    it('counts the tip shown with the miss: the lead, the reason and the tip are read together', () => {
      expect(missWords({ reason: LONG, tip: null })).toBe(`Missed. ${LONG}`);
      expect(missWords({ reason: LONG, tip: TIP })).toBe(`Missed. ${LONG} ${TIP}`);
      expect(rearmDelayMs({ reason: LONG, tip: TIP })).toBe(readingTicks(`Missed. ${LONG} ${TIP}`) * 600);
      expect(rearmDelayMs({ reason: LONG, tip: TIP })).toBeGreaterThan(rearmDelayMs({ reason: LONG, tip: null }));
    });

    it('waits for the tip too when the missed check has one, and keeps the miss said through the wait', async () => {
      const [check] = longMiss.sections[0].goal.checkpoints;
      const tipped = tech({
        ...longMiss,
        id: 'long-miss-tip',
        tips: [{ text: TIP, checks: [check.name], decisions: [], follow: () => [] }],
      });
      const { host, view } = await started(tipped);
      host.learner(walkTo(AWAY));
      host.tickUntil(() => view().phase === 'verdict');
      const wait = rearmDelayMs({ reason: LONG, tip: TIP });
      expect(view()).toMatchObject({ verdictWaitMs: wait, missed: { reason: LONG, tip: TIP } });
      expect(wait).toBe(readingTicks(missWords(view().missed!)) * 600);
      host.elapse(wait - 1);
      await host.settle();
      expect(view()).toMatchObject({ phase: 'verdict', missed: { tip: TIP } });
      host.elapse(1);
      await host.settle();
      expect(view()).toMatchObject({ phase: 'live', missed: null, verdictWaitMs: null });
    });

    it('keeps the reason said through the wait, then sets the next attempt up', async () => {
      const { host, view } = await started(longMiss);
      host.learner(walkTo(AWAY));
      host.tickUntil(() => view().phase === 'verdict');
      const wait = rearmDelayMs({ reason: LONG });
      expect(view()).toMatchObject({ verdictWaitMs: wait, missed: { reason: LONG }, lastVerdict: { passed: false } });
      expect(missLine({ ...view(), phase: 'live' })).toMatchObject({ lead: 'Missed.', text: LONG });
      // The fight runs on meanwhile; the line and the wait stay as they are.
      host.ticks(3);
      host.elapse(wait - 1);
      await host.settle();
      expect(view()).toMatchObject({ phase: 'verdict', verdictWaitMs: wait, missed: { reason: LONG } });
      expect(host.prepares).toBe(1);
      host.elapse(1);
      await host.settle();
      expect(view()).toMatchObject({ phase: 'live', missed: null, verdictWaitMs: null });
      expect(host.prepares).toBe(2);
    });

    it('keeps a clean result up as long as it takes to read, by the same rule, then sets the next attempt up', async () => {
      const { host, view } = await started(longMiss);
      host.tickUntil(() => view().phase === 'verdict');
      const wait = readingTicks(`${longMiss.title} Clean.`) * 600;
      expect(wait).toBeGreaterThan(REARM_DELAY_MS);
      expect(view()).toMatchObject({ lastVerdict: { passed: true }, missed: null, verdictWaitMs: wait });
      // The fight runs on meanwhile; the wait stays as it is.
      host.ticks(3);
      host.elapse(wait - 1);
      await host.settle();
      expect(view()).toMatchObject({ phase: 'verdict', verdictWaitMs: wait });
      host.elapse(1);
      await host.settle();
      expect(view()).toMatchObject({ phase: 'live', verdictWaitMs: null });
      expect(host.prepares).toBe(2);
    });

    it('reads the next lesson with a clean result, and why an assisted one was not recorded instead', async () => {
      const next = { techId: 'next', title: 'The lesson after this one', courseId: 'lobby', revisit: false };
      const practice = { started: () => {}, next: () => next };
      const clean = open(longMiss, 'solo', { practice, start: true });
      await clean.host.settle();
      clean.host.tickUntil(() => clean.view().phase === 'verdict');
      expect(clean.view().verdictWaitMs).toBe(resultWaitMs(`${longMiss.title} Clean. ${next.title}`));
      const assisted = open(longMiss, 'solo', { practice, start: true });
      assisted.session.setHelp('ghost', true);
      await assisted.host.settle();
      assisted.host.tickUntil(() => assisted.view().phase === 'verdict');
      expect(assisted.view().latestJudged).toMatchObject({ outcome: 'clean', assisted: true });
      expect(assisted.view().verdictWaitMs).toBe(
        resultWaitMs(`${longMiss.title} Clean. ${unrecordedReason(assisted.view().latestJudged!)}`),
      );
    });

    it('never makes a restart wait after a clean attempt either', async () => {
      const { host, session, view } = await started(longMiss);
      host.tickUntil(() => view().phase === 'verdict');
      const wait = view().verdictWaitMs!;
      session.restart();
      await host.settle();
      expect(view()).toMatchObject({ phase: 'live', verdictWaitMs: null });
      expect(host.prepares).toBe(2);
      host.elapse(wait * 2);
      await host.settle();
      expect(host.prepares).toBe(2);
    });

    it('never makes a restart wait: it starts the next attempt at once and clears the line', async () => {
      const { host, session, view } = await started(longMiss);
      host.learner(walkTo(AWAY));
      host.tickUntil(() => view().phase === 'verdict');
      expect(view().missed).not.toBeNull();
      session.restart();
      expect(view()).toMatchObject({ phase: 'preparing', missed: null, verdictWaitMs: null });
      await host.settle();
      expect(view()).toMatchObject({ phase: 'live', missed: null });
      expect(host.prepares).toBe(2);
      // The wait it cut short sets nothing up again.
      host.elapse(rearmDelayMs({ reason: LONG }) * 2);
      await host.settle();
      expect(host.prepares).toBe(2);
      expect(view().phase).toBe('live');
    });

    it('leaves Guided as it was: its run ends and is set up again after the usual pause', async () => {
      const opened = open(longMiss, 'guided');
      await opened.host.settle();
      opened.session.start();
      opened.host.learner(walkTo(AWAY));
      opened.host.tickUntil(() => opened.view().guided?.state === 'done');
      expect(opened.view()).toMatchObject({ missed: null, verdictWaitMs: null });
      opened.host.elapse(REARM_DELAY_MS);
      await opened.host.settle();
      expect(opened.host.prepares).toBe(2);
    });
  });

  describe('the lesson that practices a missed check alone', () => {
    /** The loop's hazard, naming the Tech that practices it alone; a reminder beside it names one too. */
    const practiced = (id: string, practicedIn: string) =>
      lobbyTech({
        id,
        sections: [
          {
            id: 'loop',
            name: 'Loop',
            count: 2,
            start: everySixth,
            example: [],
            goal: {
              expect: [],
              avoid: [
                { ...offTheSpot, practicedIn },
                {
                  ...offTheSpot,
                  name: 'off the spot, as advice',
                  reminder: { advice: 'Stay on the spot.' },
                  practicedIn: 'reminded-alone',
                },
              ],
              checkpoints: [],
              within: 5,
              timeout: '',
            },
          },
        ],
      });
    const alone = lobbyTech({ id: 'spot-alone', title: 'Stay on the spot', sections: oneShot.sections });

    it('is on a miss’s receipt by the check missed, never on a clean one or for a reminder', async () => {
      const { host, view } = await started(practiced('layered', 'spot-alone'));
      host.tickUntil(() => view().receipts.length === 1);
      expect(view().receipts[0]).toMatchObject({ outcome: 'clean', practice: [] });
      host.learner(walkTo(AWAY));
      // The fight goes on from this miss, so what is said of it as it happens offers it already.
      host.tickUntil(() => view().missed != null);
      expect(view().missed?.help).toEqual({ practice: [{ check: 'off the spot', techId: 'spot-alone' }] });
      host.tickUntil(() => view().receipts.length === 2);
      const miss = view().receipts[1];
      expect(miss).toMatchObject({ outcome: 'miss', practice: [{ check: 'off the spot', techId: 'spot-alone' }] });
      expect(Object.isFrozen(miss.practice)).toBe(true);
      // Its title comes from the catalog; a Tech the catalog does not have offers nothing.
      expect(practiceOffers(miss, [alone])).toEqual([
        { techId: 'spot-alone', title: 'Stay on the spot', checks: ['off the spot'] },
      ]);
      expect(practiceOffers(miss, [])).toEqual([]);
      // On the setup it was missed on, for a lesson that has a world there.
      const walled = tech({
        ...alone,
        variations: [
          { name: 'East', setup: 'east' },
          { name: 'West', setup: 'west' },
        ],
      });
      const onWest = { ...miss, setup: 'west' };
      expect(practiceOffers(onWest, [walled])[0]).toMatchObject({ techId: 'spot-alone', setup: 'west' });
      expect(practiceOffers({ ...miss, setup: 'north' }, [walled])[0]).not.toHaveProperty('setup');
      expect(practiceOffers(onWest, [alone])[0]).not.toHaveProperty('setup');
      expect(practiceOffers(view().receipts[0], [alone])).toEqual([]);
      expect(practiceOffers(null, [alone])).toEqual([]);
    });

    /**
     * The offer is read from what the cycle settled with, not from the few slips kept for display: the
     * judge names one slip a sample and a receipt keeps eight, so a missed check can have none.
     */
    it('offers every lesson a settled miss names: two checks missed on one sample, and more than a receipt keeps slips for', async () => {
      const also = (name: string, practicedIn: string): Hazard => ({ ...offTheSpot, name, practicedIn });
      const many = Array.from({ length: 9 }, (_, index) => also(`check ${index + 1}`, `alone-${index + 1}`));
      const layered = lobbyTech({
        id: 'many-at-once',
        sections: [
          {
            id: 'hold',
            start: everySixth,
            example: [],
            goal: {
              expect: [],
              avoid: [{ ...offTheSpot, practicedIn: 'spot-alone' }, ...many],
              checkpoints: [],
              within: 5,
              timeout: '',
            },
          },
        ],
      });
      const { host, view } = await started(layered);
      host.learner(walkTo(AWAY));
      host.tickUntil(() => view().receipts.length === 1);
      const [miss] = view().receipts;
      // All ten fired on the same samples: the verdict's own check first, then the rest in the goal's order.
      expect(miss.reports[0].hazards.every((hazard) => hazard.count > 0)).toBe(true);
      expect(miss.practice).toEqual([
        { check: 'off the spot', techId: 'spot-alone' },
        ...many.map((check) => ({ check: check.name, techId: check.practicedIn })),
      ]);
    });

    it('takes a check’s lesson from the section it was missed in, where two sections name the same check', async () => {
      const section = (id: string, tick: number, practicedIn: string) => ({
        id,
        start: { name: `tick ${tick}`, within: 12, matches: (sample: Sample) => sample.tick === tick },
        example: [],
        goal: { expect: [], avoid: [{ ...offTheSpot, practicedIn }], checkpoints: [], within: 3, timeout: '' },
      });
      const twice = lobbyTech({
        id: 'same-check-twice',
        sections: [section('first', 3, 'first-alone'), section('second', 9, 'second-alone')],
      });
      // Off the spot for the first section only: back on it before the second begins.
      const one = await started(twice);
      one.host.learner(walkTo(AWAY));
      one.host.learnerScript.set(7, [walkTo(SPOT)]);
      one.host.tickUntil(() => one.view().receipts.length === 1);
      expect(one.view().receipts[0].reports.map((report) => [report.sectionId, report.passed])).toEqual([
        ['first', false],
        ['second', true],
      ]);
      expect(one.view().receipts[0].practice).toEqual([{ check: 'off the spot', techId: 'first-alone' }]);
      // Off it throughout: each section's own lesson, the verdict's first.
      const both = await started(twice);
      both.host.learner(walkTo(AWAY));
      both.host.tickUntil(() => both.view().receipts.length === 1);
      expect(both.view().receipts[0].practice).toEqual([
        { check: 'off the spot', techId: 'first-alone' },
        { check: 'off the spot', techId: 'second-alone' },
      ]);
    });

    it('is not offered inside that lesson itself', async () => {
      const { host, view } = await started(practiced('spot-alone', 'spot-alone'));
      host.learner(walkTo(AWAY));
      host.tickUntil(() => view().receipts.some((receipt) => receipt.outcome === 'miss'));
      expect(view().receipts.find((receipt) => receipt.outcome === 'miss')!.practice).toEqual([]);
    });
  });

  /**
   * An open-ended drill runs for as long as the learner practices: what it keeps for a cycle is
   * dropped once that cycle's receipt is filed, and Review of a miss holds its own copy.
   */
  it('keeps a long open-ended run’s bookkeeping to the cycles still open, and Review of a miss still works', async () => {
    const [x, y] = SPOT;
    const offTheLine: Outcome = {
      name: 'off the line',
      observe: (sample, { start, offset }) =>
        offset < 3
          ? null
          : sample.state.playerPosition[0] === start.state.playerPosition[0]
            ? { passed: false, reason: 'The line hit you.' }
            : { passed: true },
    };
    // A line through the learner's tile every sixth tick, with a marked step off it: a marker each cycle.
    const lineLoop = lobbyTech({
      id: 'line-loop',
      guidance: lineDodge.guidance,
      sections: [
        {
          id: 'loop',
          count: 2,
          start: everySixth,
          example: [
            decision('Step east off the line.', beforeOffset(1, walkTo([x + 1, y]))),
            beforeOffset(4, walkTo(SPOT)),
          ],
          goal: { expect: [offTheLine], avoid: [], checkpoints: [], within: 5, timeout: '' },
        },
      ],
    });
    const { host, session, view } = await started(lineLoop);
    // The drill's own markers on (every cycle is assisted, and marked); the learner never steps: a miss each cycle.
    session.setHelp('drillStepMarkers', true);
    host.tickUntil(() => view().receipts.filter((receipt) => receipt.outcome === 'miss').length >= 3);
    const kept = () => {
      const { run } = session as unknown as {
        run: {
          marks: readonly unknown[];
          stood: Map<string, unknown>;
          starts: Map<string, unknown>;
          slips: Map<string, unknown>;
          assistedCycles: Set<string>;
          cycleReports: readonly unknown[];
        };
      };
      return {
        marks: run.marks.length,
        stood: run.stood.size,
        starts: run.starts.size,
        slips: run.slips.size,
        assistedCycles: run.assistedCycles.size,
        cycleReports: run.cycleReports.length,
      };
    };
    host.tickUntil(() => (view().tick ?? 0) >= 6 * 80);
    // Eighty cycles on, only the open cycle's is kept, and at most the one just closed.
    expect(view().stats).toMatchObject({ attempts: 0 });
    expect(view().recent.at(-1)).toMatchObject({ passed: false, assisted: true });
    const late = kept();
    for (const [what, size] of Object.entries(late)) expect(size, what).toBeLessThanOrEqual(2);
    expect(late.cycleReports).toBe(0);
    expect((view().stepMarks ?? []).length).toBeLessThanOrEqual(2);
    // The latest miss is still reviewable, with its own frames and its marker, and where the learner stood.
    const receipt = view().receipts.at(-1)!;
    expect(receipt).toMatchObject({ outcome: 'miss', reports: [{ passed: false }], slips: [{ name: 'off the line' }] });
    session.review(view().reviewableReceipt!);
    expect(view()).toMatchObject({ mode: 'review', review: { reason: 'The line hit you.' } });
    expect(view().transport!.captured).toBeGreaterThan(0);
    expect(view().stepMarks).toEqual([expect.objectContaining({ step: [x + 1, y], stood: SPOT })]);
  });

  it('files a miss with its words as shown, its slip, and Review of exactly it', async () => {
    const { host, session, view } = await started(oneShot);
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().phase === 'verdict');
    const [receipt] = view().receipts;
    expect(receipt).toMatchObject({
      outcome: 'miss',
      unit: 1,
      evidence: view().lastVerdict!.evidence,
      reason: 'You left the spot.',
      slips: [{ name: view().lastVerdict!.evidence, reason: 'You left the spot.' }],
      reports: [{ passed: false }],
    });
    expect(view().reviewableReceipt).toBe(receipt.id);
    expect(session.canReview(receipt.id)).toBe(true);
    expect(session.canReview(receipt.id + 1)).toBe(false);
    session.review(receipt.id + 1);
    expect(view().mode).toBe('solo');
    session.review(receipt.id);
    expect(view()).toMatchObject({
      mode: 'review',
      review: { tick: view().lastVerdict!.tick, reason: 'You left the spot.' },
    });
    // Back to drill: its ready state, one Start away.
    session.solo();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'solo', phase: 'ready' });
  });

  it('marks a unit played with the ghost as assisted', async () => {
    const opened = open(oneShot);
    await opened.host.settle();
    opened.session.setHelp('ghost', true);
    opened.session.start();
    opened.host.tickUntil(() => opened.view().phase === 'verdict');
    expect(opened.view().receipts[0]).toMatchObject({ outcome: 'clean', assisted: true, unit: 1 });
  });

  it('files each loop as it settles, the same list between settlements', async () => {
    const { host, view } = await started(toTheKill(200));
    host.tickUntil(() => view().receipts.length === 1);
    const first = view().receipts;
    expect(first[0]).toMatchObject({ outcome: 'clean', sectionId: 'loop', cycle: 1, unit: 1 });
    // Ticks inside the next loop settle nothing: the very same array.
    host.ticks(3);
    expect(view().receipts).toBe(first);
    host.tickUntil(() => view().receipts.length === 2);
    expect(view().receipts).not.toBe(first);
    expect(view().receipts[0]).toBe(first[0]);
  });

  it('keeps an ending that interrupts an undecided loop as that loop, interrupted, inventing no result', async () => {
    const { host, view } = await started(toTheKill(21));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().receipts.map(({ outcome, unit, ending }) => ({ outcome, unit, ending }))).toEqual([
      { outcome: 'clean', unit: 1, ending: null },
      { outcome: 'clean', unit: 2, ending: null },
      { outcome: 'interrupted', unit: null, ending: ENDING },
    ]);
    expect(view().receipts[2]).toMatchObject({ cycle: 3, evidence: null, reason: null, reports: [] });
    // Kept after the next setup clears the view's ending.
    host.elapse(verdictWait(view));
    await host.settle();
    expect(view()).toMatchObject({ phase: 'live', ending: null });
    expect(view().receipts[2].ending).toBe(ENDING);
  });

  it('files an ending between loops as an ending alone', async () => {
    // Loop 2 closes on 17; the boss dies on 18, before a third opens.
    const { host, view } = await started(toTheKill(18));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().receipts.at(-1)).toMatchObject({ outcome: null, unit: null, mode: 'solo', ending: ENDING });
    expect(view().receipts).toHaveLength(3);
  });

  it('files nothing for a loop the learner leaves undecided by switching', async () => {
    const { host, session, view } = await started(toTheKill(200));
    host.tickUntil(() => view().receipts.length === 1);
    host.tickUntil(() => view().cycle?.number === 2);
    session.guided();
    await host.settle();
    expect(view().receipts).toHaveLength(1);
  });

  it(`keeps at most ${RECEIPT_LIMIT}, dropping the oldest; a receipt held stays readable`, async () => {
    const { host, view } = await started(toTheKill(100_000));
    host.tickUntil(() => view().receipts.length === 1);
    const oldest = view().receipts[0];
    host.tickUntil(() => view().receipts.at(-1)!.id === RECEIPT_LIMIT + 1, (RECEIPT_LIMIT + 2) * 6);
    expect(view().receipts).toHaveLength(RECEIPT_LIMIT);
    expect(view().receipts[0].id).toBe(2);
    expect(view().receipts).not.toContain(oldest);
    expect(oldest).toMatchObject({ id: 1, outcome: 'clean', cycle: 1 });
  });

  it('reviews only the most recent miss: an older one stays readable but is refused', async () => {
    const { host, session, view } = await started(holdTheSpot);
    host.tickUntil(() => view().entry === 'in-cycle');
    const miss = async () => {
      const filed = view().receipts.at(-1)?.id ?? 0;
      host.learner(walkTo(AWAY));
      host.tickUntil(() => (view().receipts.at(-1)?.id ?? 0) > filed && view().receipts.at(-1)?.outcome === 'miss');
      const missed = view().receipts.at(-1)!;
      host.learner(walkTo(SPOT));
      host.tickUntil(() => view().entry === 'in-cycle');
      return missed;
    };
    const older = await miss();
    expect(session.canReview(older.id)).toBe(true);
    const newer = await miss();
    expect(newer.id).not.toBe(older.id);
    expect(session.canReview(older.id)).toBe(false);
    expect(view().reviewableReceipt).toBe(newer.id);
    session.review(older.id);
    expect(view().mode).toBe('solo');
    session.review(newer.id);
    expect(view()).toMatchObject({ mode: 'review', review: { sectionId: newer.sectionId, cycle: newer.cycle } });
    expect(older.reason).toBe('You left the spot.');
  });

  it('files a Guided run that an ending stopped as the ending alone', async () => {
    const opened = open(toTheKill(21), 'guided');
    await opened.host.settle();
    opened.session.start();
    opened.host.tickUntil(() => opened.view().guided?.playedThrough === true);
    expect(opened.view().receipts).toEqual([
      expect.objectContaining({ mode: 'guided', outcome: null, ending: ENDING }),
    ]);
  });
});

describe('atomic start intents', () => {
  it('prepares the mode and starts it once, straight from any state', async () => {
    const { host, session, view } = open(holdTheSpot, 'watch');
    await host.settle();
    const before = host.prepares;
    session.startGuided();
    expect(view()).toMatchObject({ mode: 'guided', phase: 'preparing' });
    await host.settle();
    expect(view()).toMatchObject({ mode: 'guided', phase: 'live' });
    expect(host.prepares).toBe(before + 1);
    expect(host.clock).toBe('running');
    host.ticks(2);
    await host.settle();
    expect(host.prepares).toBe(before + 1);
    session.startDrill();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'solo', phase: 'live' });
    expect(host.prepares).toBe(before + 2);
  });

  it('is canceled by a newer intent: only the last one starts', async () => {
    const { host, session, view } = open(holdTheSpot);
    await host.settle();
    host.gated = true;
    session.startGuided();
    await host.settle();
    session.startDrill();
    host.openGates();
    await host.settle();
    host.openGates();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'solo', phase: 'live' });
  });

  it('is canceled by exit or a plain switch, the clock held', async () => {
    const left = open(holdTheSpot);
    await left.host.settle();
    left.host.gated = true;
    left.session.startDrill();
    await left.host.settle();
    left.session.exit();
    left.host.openGates();
    await left.host.settle();
    // Nothing started from the canceled intent.
    expect(left.host.clock).toBe('held');
    expect(left.view().phase).not.toBe('live');
    expect(left.host.ticks(3)).toBe(0);

    const switched = open(holdTheSpot);
    await switched.host.settle();
    switched.session.startDrill();
    switched.session.guided();
    await switched.host.settle();
    expect(switched.view()).toMatchObject({ mode: 'guided', phase: 'ready' });
    expect(switched.host.clock).toBe('held');
  });

  it('leaves the clock held on a setup error', async () => {
    const { host, session, view } = open(holdTheSpot);
    await host.settle();
    host.refusePrepare = new Error('no arena');
    session.startDrill();
    await host.settle();
    expect(view()).toMatchObject({ phase: 'error', error: { detail: 'no arena' } });
    expect(host.clock).toBe('held');
  });

  it('opens straight into a start when asked to, once', async () => {
    const guided = open(holdTheSpot, 'guided', { start: true });
    await guided.host.settle();
    expect(guided.view()).toMatchObject({ mode: 'guided', phase: 'live' });
    expect(guided.host.prepares).toBe(1);
    const drill = open(holdTheSpot, 'solo', { start: true });
    await drill.host.settle();
    expect(drill.view()).toMatchObject({ mode: 'solo', phase: 'live' });
    expect(drill.host.prepares).toBe(1);
    // Without it, as ever: ready.
    const ready = open(holdTheSpot, 'solo');
    await ready.host.settle();
    expect(ready.view()).toMatchObject({ mode: 'solo', phase: 'ready' });
  });

  it('leaves the one-shot re-arm at 1.5 s', () => {
    expect(REARM_DELAY_MS).toBe(1500);
  });
});

describe('a preview: Watch opened beside the menu', () => {
  /** One attempt: be on the spot just after the sixth tick; the example stands there. */
  const shortLesson = lobbyTech({
    id: 'short-lesson',
    sections: [
      {
        id: 'hold',
        start: everySixth,
        example: [],
        goal: {
          expect: [],
          avoid: [],
          checkpoints: [onTile(SPOT, [1, 2], 'You left the spot.')],
          within: 5,
          timeout: '',
        },
      },
    ],
  });

  it('plays at once, as the deliberate Play it is, once to its held ending, and never loops', async () => {
    const { host, view } = open(shortLesson, 'watch', { preview: true });
    await host.settle();
    expect(view()).toMatchObject({ mode: 'watch', preview: true, watch: { state: 'playing' } });
    expect(host.releases).toBe(1);
    const prepared = host.prepares;
    host.tickUntil(() => view().transport?.ended === true);
    expect(view()).toMatchObject({ phase: 'paused', watch: { state: 'ended' } });
    // However long it rests on its ending, nothing plays it again.
    host.elapse(60_000);
    await host.settle();
    expect(view()).toMatchObject({ phase: 'paused', watch: { state: 'ended' } });
    expect(host.prepares).toBe(prepared);
    expect(host.tick()).toBe(false);
    // Nothing judged, counted, filed or stored: the menu's suggested start still sees a lesson never tried.
    expect(view()).toMatchObject({
      stats: { attempts: 0, cleanPasses: 0 },
      recent: [],
      receipts: [],
      lastVerdict: null,
    });
    expect(loadTechProgress(shortLesson.id, 1)).toBeNull();
  });
});

describe('the lesson’s count', () => {
  const at = (...ticks: readonly number[]) => ({ starts: ({ tick }: Sample) => ticks.includes(tick), length: 3 });
  /** The example's frames run from tick 19 to 26: a count from 20, one from 24. */
  const counted: Tech = { ...prayerSwitch, count: at(20, 24) };
  const SHOWN = [null, 1, 2, 3, null, 1, 2, 3];
  const number = countNumber;

  it('counts from each start in Watch, shows nothing before the first or past its length, and follows the scrub', async () => {
    const { host, session, view } = open(counted, 'watch');
    await host.settle();
    expect(view().count).toBeNull();
    const played: (number | null)[] = [];
    for (let n = 0; n < SHOWN.length; n++) {
      host.tick();
      played.push(number(view()));
    }
    // The held opening is the first frame, before any count.
    const FRAMES = [null, ...SHOWN];
    expect(view().transport).toMatchObject({ ended: true, captured: FRAMES.length });
    expect(played).toEqual(SHOWN);
    for (const position of [6, 0, 3, 4, 1, 7]) {
      session.seek(position);
      expect(number(view()), `frame ${position}`).toBe(FRAMES[position]);
    }
    session.step(-1);
    expect(number(view())).toBe(FRAMES[6]);
    // Played again from its opening: the same numbers.
    session.seek(0);
    session.play();
    await host.settle();
    const replayed = [number(view())];
    for (let n = 1; n < FRAMES.length; n++) {
      host.tick();
      replayed.push(number(view()));
    }
    expect(replayed).toEqual(FRAMES);
  });

  it('starts again before its last number, and keeps one object while one count runs', async () => {
    const { host, view } = open({ ...prayerSwitch, count: at(19, 21) }, 'watch');
    await host.settle();
    host.tick();
    const first = view().count;
    host.tick();
    expect(view().count).toBe(first);
    expect(number(view())).toBe(2);
    host.tick();
    expect(number(view())).toBe(1);
  });

  it('counts a start on the tick the lesson is set up on', async () => {
    const { host, view } = open({ ...prayerSwitch, count: at(18) }, 'watch');
    await host.settle();
    expect([view().tick, number(view())]).toEqual([18, 1]);
    host.tick();
    expect(number(view())).toBe(2);
  });

  it('stands still through a Guided hold, and goes on when it is answered', async () => {
    const { host, session, view } = open({ ...prayerSwitch, count: { ...at(18), length: 20 } }, 'guided');
    await host.settle();
    expect(view()).toMatchObject({ phase: 'ready', count: null });
    session.start();
    host.tickUntil(() => view().phase === 'holding');
    const held = number(view());
    expect(held).toBe(view().tick! - 17);
    host.elapse(6000);
    expect(host.tick()).toBe(false);
    expect(number(view())).toBe(held);
    host.learner(protect('range'));
    host.tick();
    expect(number(view())).toBe(held! + 1);
  });

  it('counts the learner’s own fight in Guided, whenever they did it', async () => {
    const arrival: Tech = {
      ...longWait,
      count: {
        starts: ({ state }) =>
          state.playerPosition[1] === AWAY[1] && state.playerPreviousPosition[1] !== state.playerPosition[1],
        length: 5,
      },
    };
    const startOf = (views: readonly TrainingSessionView[]) => views.find(({ count }) => count)?.tick;
    const example = open(arrival, 'watch');
    await example.host.settle();
    example.host.ticks(12);
    const learner = open(arrival, 'guided');
    await learner.host.settle();
    learner.session.start();
    learner.host.learnerScript.set(9, [walkTo(AWAY)]);
    learner.host.ticks(12);
    // The first view with a count is its 1.
    expect(startOf(learner.views)! - startOf(example.views)!).toBe(9 - 4);
    expect(learner.views.find(({ count }) => count)!.count!.startTick).toBe(startOf(learner.views));
  });

  it('stops once Guided’s last judged tick has passed, and is given up while a fight rests on its end', async () => {
    const always = { starts: ({ tick }: Sample) => tick === 18, length: 500 };
    const { host, session, view } = open({ ...prayerSwitch, count: always }, 'guided');
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'holding');
    host.learner(protect('range'));
    host.tickUntil(() => view().guided?.state === 'done');
    expect(view().count).not.toBeNull();
    host.tick();
    expect(view().count).toBeNull();

    const resting = open({ ...prayerSwitch, purpose: 'fight', count: always }, 'guided');
    await resting.host.settle();
    resting.session.start();
    resting.host.tickUntil(() => resting.view().phase === 'holding');
    resting.host.learner(protect('range'));
    resting.host.tickUntil(() => resting.view().guided?.state === 'done');
    expect(resting.view().awaitsRestart).toBe(true);
    expect(resting.view().count).toBeUndefined();
  });

  it('counts in a drill as in Watch, assisting nothing, and in Review on the frame shown', async () => {
    const { host, session, view, views } = open(counted, 'solo');
    await host.settle();
    expect(view().count).toBeNull();
    session.start();
    const played: [number, number | null][] = [];
    while (view().phase === 'live') {
      host.tick();
      played.push([view().tick!, number(view())]);
    }
    expect(played.length).toBeGreaterThan(3);
    expect(played).toEqual(played.map((_, index) => [19 + index, SHOWN[index]]));
    expect(views.some(({ assisted }) => assisted)).toBe(false);
    session.review();
    expect(view().mode).toBe('review');
    for (const position of [2, 0, 3]) {
      session.seek(position);
      expect(number(view()), `frame ${position}`).toBe(played.find(([tick]) => tick === view().tick)![1]);
    }
    // The next attempt starts with none again.
    session.solo();
    expect(view().count).toBeNull();
  });

  it.each([
    'solo',
    'guided',
  ] as const)('is given up on the results of a paused lesson in %s, and while the player goes on', async (mode) => {
    const always = { starts: () => true, length: 3 };
    const { host, session, view } = open({ ...prayerSwitch, pauseAfterAttempt: true, count: always }, mode);
    await host.settle();
    session.start();
    if (mode === 'guided') {
      host.tickUntil(() => view().phase === 'holding');
      host.learner(protect('range'));
    }
    host.tickUntil(() => view().attemptEnd !== undefined);
    expect(view().count).toBeUndefined();
    session.keepFighting();
    expect(view().attemptEnd?.fight).toBe('playing');
    host.tick();
    expect(view().count).toBeUndefined();
    session.restart();
    expect(view().count).toBeNull();
  });

  it('is given up on exit, and never kept by a lesson without one', async () => {
    const watched = open(counted, 'watch');
    await watched.host.settle();
    watched.host.ticks(2);
    expect(number(watched.view())).toBe(1);
    watched.session.exit();
    expect(watched.view().count).toBeUndefined();

    const plain = open(prayerSwitch, 'watch');
    await plain.host.settle();
    plain.host.ticks(8);
    expect(plain.views.every(({ count }) => count === undefined)).toBe(true);
  });
});

describe('a reminder in a drill', () => {
  const wandered: Hazard = {
    name: 'off the spot',
    observe: ({ state }) => (state.playerPosition[1] === SPOT[1] ? null : 'You wandered off the spot.'),
    reminder: { advice: 'Stay on the spot between steps.' },
  };
  /** One attempt: be on the spot just after tick three; wandering off afterward is only a reminder. */
  const strolls = lobbyTech({
    id: 'strolls',
    sections: [
      {
        id: 'go',
        start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
        example: [],
        goal: {
          expect: [],
          avoid: [wandered],
          checkpoints: [onTile(SPOT, [1, 2], 'You were not on the spot.')],
          within: 8,
          timeout: '',
        },
      },
    ],
  });

  it('says its advice once as it happens and counts the attempt clean, with nothing to review', async () => {
    const { host, session, view, views } = open(strolls);
    await host.settle();
    session.start();
    host.learnerScript.set(6, [walkTo(AWAY)]);
    host.tickUntil(() => view().note !== null);
    expect(view()).toMatchObject({
      phase: 'live',
      slip: null,
      note: { kind: 'reminder', text: 'Stay on the spot between steps.' },
    });
    expect(stripMessage(view())).toMatchObject({ tone: 'neutral', text: '' });
    host.tickUntil(() => view().phase === 'verdict');
    // Said once though it fired on every sample after: one occurrence.
    expect(new Set(views.map((shown) => shown.note).filter((note) => note !== null)).size).toBe(1);
    expect(view()).toMatchObject({
      lastVerdict: { passed: true },
      recent: [{ passed: true }],
      review: null,
      reviewableReceipt: null,
      stats: { attempts: 1, cleanPasses: 1 },
    });
    expect(session.canReview(view().receipts[0].id)).toBe(false);
    expect(view().receipts[0]).toMatchObject({
      outcome: 'clean',
      evidence: null,
      reason: null,
      slips: [],
      reports: [
        {
          passed: true,
          hazards: [],
          reminders: [{ kind: 'hazard', name: 'off the spot', advice: 'Stay on the spot between steps.', count: 1 }],
        },
      ],
    });
    expect(loadTechProgress(strolls.id, 1)).toMatchObject({ attempts: 1, successes: 1 });
  });
});

/**
 * Nothing the session says changes faster than it can be read: a note stays as long as its words take
 * (`readingTicks`), and one said meanwhile waits for it rather than replace it.
 */
describe('how long a note is said for', () => {
  const LONG =
    'Stay on the spot between steps, because a step cancels your attack and the next one only starts when you click again.';
  const SHORT = 'Keep your prayer on.';
  /** Advice said on each of `ticks`: a reminder hazard that goes against the learner on those samples alone. */
  const saidOn = (name: string, advice: string, ...ticks: number[]): Hazard => ({
    name,
    observe: ({ tick }) => (ticks.includes(tick) ? 'It happened.' : null),
    reminder: { advice },
  });
  const never: Hazard = { name: 'never', observe: () => null };
  /** A drill that stays live for forty ticks, saying `advice` as it goes. */
  const talks = (...advice: Hazard[]) =>
    lobbyTech({
      id: 'talks',
      sections: [
        {
          id: 'go',
          start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
          example: [],
          goal: { expect: [], avoid: [never, ...advice], checkpoints: [], within: 40, timeout: '' },
        },
      ],
    });

  /** The note's text on each tick from 4 to `through`. */
  async function notesOf(subject: Tech, through: number): Promise<Map<number, string | null>> {
    const { host, session, view } = open(subject);
    await host.settle();
    session.start();
    const shown = new Map<number, string | null>();
    host.tickUntil(() => {
      const tick = view().tick ?? 0;
      if (tick >= 4) shown.set(tick, view().note?.text ?? null);
      return tick >= through;
    });
    session.exit();
    return shown;
  }
  const ticksShowing = (shown: Map<number, string | null>, text: string) =>
    [...shown].filter(([, note]) => note === text).map(([tick]) => tick);
  const span = (from: number, ticks: number) => Array.from({ length: ticks + 1 }, (_, index) => from + index);

  it('follows the reading rule: three ticks for ten words and two to notice it, never under five', () => {
    expect(wordCount(LONG)).toBe(22);
    expect(readingTicks(LONG)).toBe(9);
    expect(readingTicks(SHORT)).toBe(NOTE_TICKS);
    expect(readingTicks('')).toBe(NOTE_TICKS);
  });

  it('says a long note for as long as it takes to read, a short one for the minimum', async () => {
    const long = await notesOf(talks(saidOn('long', LONG, 5)), 20);
    expect(ticksShowing(long, LONG)).toEqual(span(5, readingTicks(LONG)));
    const short = await notesOf(talks(saidOn('short', SHORT, 5)), 20);
    expect(ticksShowing(short, SHORT)).toEqual(span(5, NOTE_TICKS));
  });

  it('never replaces a note still being read: the next one waits, then has its own full time', async () => {
    const shown = await notesOf(talks(saidOn('long', LONG, 5), saidOn('short', SHORT, 8)), 30);
    const longTicks = span(5, readingTicks(LONG));
    expect(ticksShowing(shown, LONG)).toEqual(longTicks);
    const next = longTicks.at(-1)! + 1;
    expect(ticksShowing(shown, SHORT)).toEqual(span(next, readingTicks(SHORT)));
  });

  it('drops a waiting note whose turn does not come in time, rather than say it late', async () => {
    // Said on tick 6, behind a note read through tick 14: its turn would come nine ticks later.
    const shown = await notesOf(talks(saidOn('long', LONG, 5), saidOn('short', SHORT, 6)), 30);
    expect(14 + 1 - 6).toBeGreaterThan(NOTE_WAIT_TICKS);
    expect(ticksShowing(shown, LONG)).toEqual(span(5, readingTicks(LONG)));
    expect(ticksShowing(shown, SHORT)).toEqual([]);
  });

  it('does not say the line already showing a second time: it stays that much longer', async () => {
    const shown = await notesOf(talks(saidOn('short', SHORT, 5, 8)), 30);
    expect(ticksShowing(shown, SHORT)).toEqual(span(5, 3 + readingTicks(SHORT)));
  });

  /** A drill of loops, each six ticks, whose required hazards fire on the samples given: a miss each. */
  const missesOn = (...hazards: Hazard[]) =>
    lobbyTech({
      id: 'misses',
      sections: [
        {
          id: 'loop',
          name: 'Loop',
          count: 2,
          start: everySixth,
          example: [],
          goal: { expect: [], avoid: hazards, checkpoints: [], within: 5, timeout: '' },
        },
      ],
    });
  /** Hits a learner who is off the spot on any of `ticks`; the example never leaves it. */
  const hitOn = (name: string, reason: string, ...ticks: number[]): Hazard => ({
    name,
    observe: ({ tick, state }) => (ticks.includes(tick) && state.playerPosition[1] !== SPOT[1] ? reason : null),
  });
  /** What the Drill says of a miss (`missLine`) on each tick from 6 to `through`. */
  async function missesOf(subject: Tech, through: number): Promise<Map<number, string | null>> {
    const { host, session, view } = open(subject);
    await host.settle();
    session.start();
    host.learner(walkTo(AWAY));
    const shown = new Map<number, string | null>();
    host.tickUntil(() => {
      const tick = view().tick ?? 0;
      if (tick >= 6) shown.set(tick, missLine(view())?.text ?? null);
      return tick >= through;
    });
    session.exit();
    return shown;
  }

  it('says a Drill’s miss as it happens, for as long as it takes to read, while the fight runs on', async () => {
    const shown = await missesOf(missesOn(hitOn('long', LONG, 8)), 30);
    expect(ticksShowing(shown, LONG)).toEqual(span(8, readingTicks(`Missed. ${LONG}`)));
    const short = await missesOf(missesOn(hitOn('short', SHORT, 8)), 30);
    expect(ticksShowing(short, SHORT)).toEqual(span(8, readingTicks(`Missed. ${SHORT}`)));
  });

  it('says a miss whose check has a tip for the time the reason and the tip take together', async () => {
    const TIP = 'Stay on the spot until the loop is over.';
    const tipped = tech({
      ...missesOn(hitOn('long', LONG, 8)),
      tips: [{ text: TIP, checks: ['long'], decisions: [], follow: () => [] }],
    });
    const shown = await missesOf(tipped, 30);
    expect(readingTicks(`Missed. ${LONG} ${TIP}`)).toBeGreaterThan(readingTicks(`Missed. ${LONG}`));
    expect(ticksShowing(shown, LONG)).toEqual(span(8, readingTicks(`Missed. ${LONG} ${TIP}`)));
  });

  it('never replaces a miss still being read: the next one follows it, with its own full time', async () => {
    const shown = await missesOf(missesOn(hitOn('long', LONG, 8), hitOn('short', SHORT, 14)), 40);
    const longTicks = span(8, readingTicks(`Missed. ${LONG}`));
    expect(ticksShowing(shown, LONG)).toEqual(longTicks);
    expect(ticksShowing(shown, SHORT)).toEqual(span(longTicks.at(-1)! + 1, readingTicks(`Missed. ${SHORT}`)));
  });

  it('says a miss that goes on over several ticks once, and keeps it in the view for the strip alone', async () => {
    const { host, session, view, views } = open(missesOn(hitOn('long', LONG, 8, 9, 10)));
    await host.settle();
    session.start();
    host.learner(walkTo(AWAY));
    host.tickUntil(() => (view().tick ?? 0) >= 12);
    expect(view().missed).toMatchObject({ tick: 8, name: 'long', reason: LONG });
    expect(new Set(views.map((each) => each.missed).filter((missed) => missed != null)).size).toBe(1);
    // Guided, Watch and a Drill between attempts say nothing here.
    session.guided();
    expect(view().missed).toBeNull();
    session.exit();
  });
});
