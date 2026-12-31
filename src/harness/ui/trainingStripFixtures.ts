import { TECHS } from '../../training/catalog';
import { HEAD_ATTACK_CHECK } from '../../training/content/great-olm/binding';
import {
  ACCURATE_PROMPT,
  attacksCheck,
  FIRST_LONGRANGE_PROMPT,
  OFF_TRACK,
  STAYED_ACCURATE,
  TANK_PROMPT,
} from '../../training/content/great-olm/shadowCycle';
import { EARLY } from '../../training/content/great-olm/turnTiming';
import { DEFAULT_HELP } from '../../training/help';
import { rearmDelayMs } from '../../training/session';
import {
  type AuthoredTake,
  type AuthoringView,
  type BeatView,
  type CycleReportView,
  type CycleView,
  fakeTrainingView,
  type GuidedTarget,
  lapView,
  type RecentResult,
  type ResultReceipt,
  studyView,
  type TrainingPhase,
  type TrainingSessionView,
  type WatchView,
} from '../../training/sessionView';
import { resolvedTeaching } from '../../training/tech';
import { PrayerType } from '../../types/simulation';

/**
 * The training strip's states as fake session views, for `?trainingStrip=<name>`
 * (TrainingStripPreview). A strip only shows deep in a drill on the real fight, which the harness
 * must not drive (AGENTS.md, browser reach limit), so these name every face the strip has: a one-off
 * decision, an open-ended cycle with and without an entry, Guided's hold and its other states, an
 * assisted drill, the example out of step, Watch, Review and the error.
 *
 * The copy is the Yama Techs' own (`src/training/content/yama/`), so lengths are realistic.
 */

const DECISION = {
  techId: 'yama-prayer-switch',
  title: 'Switch prayers on the tell',
} as const;

const DECISION_BEATS: readonly BeatView[] = [{ offset: 1, prompt: 'Ranged tell: switch to Protect from Missiles.' }];

const CYCLE = {
  techId: 'yama-wave-lane',
  title: 'Hold the wave lane',
} as const;

const CYCLE_BEATS: readonly BeatView[] = [
  { offset: 1, prompt: 'Wave four tiles ahead: run to the first marker.' },
  { offset: 14, prompt: 'Next wave: run to the second marker.' },
  { offset: 20, prompt: 'Last wave: run to the third marker.' },
];

const MISS_REASON = "Yama's shadow attack hit you with no protection prayer on.";
const WAVE_MISS_REASON = 'A shadow wave hit you. Move sooner. Two tiles away is too late.';

/** `+` a pass, `-` a miss; `p` and `m` the same played with the ghost (assisted). */
function results(pattern: string): RecentResult[] {
  return [...pattern].map((mark, index) =>
    mark === 'p' || mark === 'm'
      ? { id: index + 1, passed: mark === 'p', assisted: true as const }
      : { id: index + 1, passed: mark === '+' },
  );
}

function decisionCycle(offset: number, decided = false): CycleView {
  return { sectionId: 'switch', number: 1, offset, length: 7, beats: DECISION_BEATS, repeating: false, decided };
}

function laneCycle(number: number, offset: number, decided = false): CycleView {
  return { sectionId: 'cross-and-return', number, offset, length: 70, beats: CYCLE_BEATS, repeating: true, decided };
}

const DECISION_STATS = { unit: 'attempt', attempts: 14, cleanPasses: 11 } as const;
const CYCLE_STATS = { unit: 'cycle', attempts: 23, cleanPasses: 17 } as const;
const WATCH_ACTIONS = {
  start: false,
  restart: false,
  solo: true,
  guided: true,
  watch: true,
  review: true,
  exit: true,
} as const;
const LIVE_ACTIONS = {
  start: false,
  restart: true,
  solo: true,
  guided: true,
  watch: true,
  review: true,
  exit: true,
} as const;

const WRONG_PRAYER = 'Not that prayer.';

const OUT_OF_STEP = 'Yama aimed this wave at your tile, so the example is playing a different fight.';

const HOLD = {
  sectionId: 'switch',
  cycle: 1,
  offset: 1,
  tick: 405,
  prompt: DECISION_BEATS[0].prompt,
  steps: [{ text: DECISION_BEATS[0].prompt, done: false }],
  wrong: null,
} as const;

/** A beat of two inputs: the prayer, then the step to the marker. */
const TWO_STEPS = [
  { text: 'Switch to Protect from Magic.', done: true },
  { text: 'Step to the second marker.', done: false },
] as const;

const GUIDED_LIVE = { mode: 'guided', phase: 'live', actions: LIVE_ACTIONS } as const;

/*
 * Authoring (development builds): the wave lane's take as `authorTake` (src/training/authoring.ts)
 * writes it and reports on it, with the Tech's real section, tiles and offsets.
 */
const SNIPPET_HEAD = [
  "// The take recorded for yama-wave-lane. Mark each decision: decision('prompt', beforeOffset(...)).",
  "// section 'cross-and-return'",
  'example: [',
];

function laneSnippet(...inputs: string[]): string {
  return [...SNIPPET_HEAD, ...inputs.map((input) => `  ${input},`), '],'].join('\n');
}

const LANE_TAKE = laneSnippet(
  'beforeOffset(1, walkTo([30, 38]))',
  'beforeOffset(14, walkTo([30, 36]))',
  'beforeOffset(20, walkTo([30, 34]))',
  'beforeOffset(38, walkTo([30, 40]))',
);

/** The learner drills' two fights (`content/yama/learnerPath.ts`). */
const PHASE_WORLDS = ['Yama opens with shadow', 'Yama opens with fire'] as const;

const NOTHING_REJECTED = { rejected: [], disagreements: [], firstDifference: null } as const;

export const AUTHORED_TAKES = {
  usable: {
    ...NOTHING_REJECTED,
    snippet: LANE_TAKE,
    usable: true,
    goal: { passed: true },
    report: ['Take for yama-wave-lane: usable.', 'It passes the goal.', 'Its frames match what was played.'],
  },
  goalFailed: {
    ...NOTHING_REJECTED,
    snippet: laneSnippet(
      'beforeOffset(1, walkTo([30, 38]))',
      'beforeOffset(16, walkTo([30, 36]))',
      'beforeOffset(20, walkTo([30, 34]))',
      'beforeOffset(38, walkTo([30, 40]))',
    ),
    usable: false,
    goal: { passed: false, tick: 233, reason: WAVE_MISS_REASON },
    firstDifference: { tick: 229, field: 'tile', take: '[30,38]', played: '[30,37]' },
    report: [
      'Take for yama-wave-lane: not usable.',
      `It fails the goal on tick 233: ${WAVE_MISS_REASON}`,
      'Its frames first differ from what was played on tick 229, in tile: take [30,38], played [30,37].',
    ],
  },
  rejected: {
    snippet: null,
    usable: false,
    rejected: [
      {
        tick: 196,
        type: 'walk',
        reason: 'made while no cycle was open: a take only holds inputs inside a cycle',
      },
      {
        tick: 241,
        type: 'debugTeleport',
        reason:
          "expected one of the player's own actions, got 'debugTeleport' (debug, reset and encounter commands are not inputs)",
      },
    ],
    disagreements: [],
    goal: null,
    firstDifference: null,
    report: [
      'No take for yama-wave-lane: 2 recorded input(s) cannot be part of one.',
      'Tick 196, walk: made while no cycle was open: a take only holds inputs inside a cycle.',
      "Tick 241, debugTeleport: expected one of the player's own actions, got 'debugTeleport' (debug, reset and encounter commands are not inputs).",
      'The recording was stopped before the attempt ended.',
    ],
  },
  disagreements: {
    snippet: LANE_TAKE,
    usable: true,
    rejected: [],
    disagreements: [
      {
        spanId: 'cross-and-return',
        cycle: 3,
        onlyFirst: ['beforeOffset(38, walkTo([30, 40]))'],
        onlyThis: ['beforeOffset(37, walkTo([30, 40]))', 'beforeOffset(39, protect(null))'],
        reordered: [],
      },
    ],
    goal: { passed: true },
    firstDifference: null,
    report: [
      'Take for yama-wave-lane: usable.',
      'It passes the goal.',
      'Its frames match what was played.',
      "section 'cross-and-return', cycle 3 was played differently from cycle 1 (the one taken). Only cycle 1: beforeOffset(38, walkTo([30, 40])). Only cycle 3: beforeOffset(37, walkTo([30, 40])), beforeOffset(39, protect(null)).",
    ],
  },
} as const satisfies Record<string, AuthoredTake>;

/** The wave lane prepared again after a recording, with the authoring state given. */
function authored(authoring: AuthoringView): TrainingSessionView {
  return fakeTrainingView({
    ...CYCLE,
    prompt: { text: CYCLE_BEATS[0].prompt, offset: 1, now: false },
    stats: CYCLE_STATS,
    recent: results('++-++++-++'),
    authoring,
  });
}

/*
 * A whole-phase drill: Yama's real 70-tick loop, judged on what the fight resolved, one hazard per
 * mechanic. Names, prompts and reasons are the Yama binding's (`content/yama/binding.ts`); the fourth
 * learner drill (the void flares) is assumed to add `void flare exploded` the same way.
 */
const PHASE = {
  techId: 'yama-mage-waves',
  title: 'Skip waves while dodging fireballs',
  // As the whole-phase drills name their sections: an opening that plays once, then the loop.
  sectionNames: { opening: { name: 'Opening', repeats: false }, loop: { name: 'Cycle', repeats: true } },
} as const;

const PHASE_ALL = { ...PHASE, techId: 'yama-mage-flares', title: 'Switch from Yama to the flares' } as const;

const PHASE_BEATS: readonly BeatView[] = [
  { offset: 4, prompt: 'Fire: Protect from Magic.' },
  { offset: 12, prompt: 'Step into the wave.' },
  { offset: 15, prompt: 'Fireballs north–south: step east.' },
  { offset: 24, prompt: 'Shadow: Protect from Missiles.' },
  { offset: 37, prompt: 'Step into the wave.' },
  { offset: 44, prompt: 'Fireballs east–west: step north.' },
  { offset: 52, prompt: 'Fire: Protect from Magic.' },
  { offset: 60, prompt: 'Step into the wave.' },
];

function phaseLoop(number: number, offset: number, decided = false): CycleView {
  return { sectionId: 'loop', number, offset, length: 70, beats: PHASE_BEATS, repeating: true, decided };
}

const PHASE_STATS = { unit: 'cycle', attempts: 9, cleanPasses: 4 } as const;

const PHASE_REASONS = {
  'unprotected attack': "Yama's fire attack hit you through Protect from Missiles.",
  'Shadow Crash hit': 'A Shadow Crash fireball landed on you.',
  'shadow wave hit': WAVE_MISS_REASON,
  'void flare exploded':
    'A flare exploded. That hurts you and heals Yama. Attack the flares as soon as you can click them.',
} as const;

type PhaseHazard = keyof typeof PHASE_REASONS;

const WAVES_HAZARDS: readonly PhaseHazard[] = ['unprotected attack', 'Shadow Crash hit', 'shadow wave hit'];

/** The learner path's one reminder, as the binding declares it: advice, never a miss. */
const KEEP_ATTACKING = 'Moving stops your attack. Click Yama again after each dodge.';
const ALL_HAZARDS: readonly PhaseHazard[] = [...WAVES_HAZARDS, 'void flare exploded'];

/**
 * A settled loop of the whole-phase drill: each hazard's count (absent: 0), with the binding's reason,
 * and how often the learner stopped attacking, its reminder.
 */
function phaseReport(
  cycle: number,
  fired: Partial<Record<PhaseHazard | 'stopped attacking', number>>,
  change: Partial<CycleReportView> = {},
  hazards: readonly PhaseHazard[] = WAVES_HAZARDS,
): CycleReportView {
  const tallies = hazards.map((name) => {
    const count = fired[name] ?? 0;
    return { name, count, reasons: count === 0 ? [] : [PHASE_REASONS[name]] };
  });
  return {
    sectionId: 'loop',
    cycle,
    passed: tallies.every((tally) => tally.count === 0),
    complete: true,
    hazards: tallies,
    missed: [],
    reminders: [
      { kind: 'hazard', name: 'stopped attacking', advice: KEEP_ATTACKING, count: fired['stopped attacking'] ?? 0 },
    ],
    ended: null,
    measures: [],
    ...change,
  };
}

/** The neutral counts a whole-phase drill might declare (the brief's examples). */
const PHASE_MEASURES = [
  { name: 'casts on Yama', count: 31 },
  { name: 'perfect dodges (of 3)', count: 2 },
] as const;

function phaseVerdict(cycle: number, hazard: PhaseHazard | null, tick: number) {
  return hazard === null
    ? { passed: true, tick, sectionId: 'loop', cycle, evidence: null, reason: null }
    : { passed: false, tick, sectionId: 'loop', cycle, evidence: hazard, reason: PHASE_REASONS[hazard] };
}

/** The whole phase rests on the kill until the learner chooses Play again. */
function phaseEnding(change: Partial<TrainingSessionView>): TrainingSessionView {
  return fakeTrainingView({
    ...PHASE,
    techId: 'yama-mage-phase',
    title: 'Defeat Yama in phase 3',
    phase: 'verdict',
    actions: LIVE_ACTIONS,
    ending: 'Yama is dead. Phase 3 is done.',
    drillRepeats: false,
    awaitsRestart: true,
    stats: { unit: 'attempt', attempts: 4, cleanPasses: 2 },
    recent: results('-+-+'),
    reports: [phaseReport(7, {}, { measures: PHASE_MEASURES }, ALL_HAZARDS)],
    tick: 914,
    ...change,
  });
}

/** The whole-phase drill playing loop 6, with loop 5's verdict and report. */
function phaseDrill(change: Partial<TrainingSessionView>): TrainingSessionView {
  return fakeTrainingView({
    ...PHASE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: phaseLoop(6, 3),
    prompt: { text: PHASE_BEATS[0].prompt, offset: 4, now: false },
    stats: PHASE_STATS,
    recent: results('-+-++-+--+'),
    tick: 535,
    ...change,
  });
}

const FIXTURES = {
  preparing: fakeTrainingView({ ...DECISION, phase: 'preparing', actions: { ...LIVE_ACTIONS, review: false } }),
  ready: fakeTrainingView({
    ...DECISION,
    prompt: { text: DECISION_BEATS[0].prompt, offset: 1, now: false },
    stats: { unit: 'attempt', attempts: 0, cleanPasses: 0 },
  }),
  waiting: fakeTrainingView({
    ...DECISION,
    phase: 'live',
    actions: LIVE_ACTIONS,
    waitingFor: "Yama's ranged tell",
    lastVerdict: { passed: true, tick: 398, sectionId: null, cycle: null, evidence: null, reason: null },
    stats: DECISION_STATS,
    recent: results('++-+++-+++'),
    tick: 401,
  }),
  tell: fakeTrainingView({
    ...DECISION,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: decisionCycle(0),
    prompt: { text: DECISION_BEATS[0].prompt, offset: 1, now: true },
    stats: DECISION_STATS,
    recent: results('++-+++-+++'),
    tick: 405,
  }),
  'attempt-paused': fakeTrainingView({
    ...DECISION,
    phase: 'verdict',
    actions: LIVE_ACTIONS,
    title: 'Tank by stepping under',
    drillRepeats: false,
    awaitsRestart: true,
    attemptEnd: {
      passed: false,
      reason: 'You were in melee range. If your step landed as she attacked, it was a tick late.',
      tip: 'Her attack is 1. Click under on 6, Verzik on 7.',
      fight: 'paused',
      continued: false,
      measures: [
        { name: 'Scythe swings', count: 4 },
        { name: 'Off-prayer hits', count: 1 },
      ],
    },
  }),
  'verdict-pass': fakeTrainingView({
    ...DECISION,
    phase: 'verdict',
    actions: LIVE_ACTIONS,
    lastVerdict: { passed: true, tick: 412, sectionId: null, cycle: null, evidence: null, reason: null },
    stats: { ...DECISION_STATS, attempts: 15, cleanPasses: 12 },
    recent: results('+-+++-++++'),
    tick: 412,
  }),
  'verdict-miss': fakeTrainingView({
    ...DECISION,
    phase: 'verdict',
    actions: LIVE_ACTIONS,
    lastVerdict: {
      passed: false,
      tick: 412,
      sectionId: 'switch',
      cycle: 1,
      evidence: "Yama's ranged hit",
      reason: MISS_REASON,
    },
    review: { tick: 412, sectionId: 'switch', cycle: 1, evidence: "Yama's ranged hit", reason: MISS_REASON },
    stats: { ...DECISION_STATS, attempts: 15 },
    recent: results('-+++-+++-'),
    tick: 412,
  }),
  'cycle-ready': fakeTrainingView({
    ...CYCLE,
    prompt: { text: CYCLE_BEATS[0].prompt, offset: 1, now: false },
    stats: { ...CYCLE_STATS },
  }),
  'cycle-live': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: laneCycle(4, 9),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: false },
    lastVerdict: { passed: true, tick: 302, sectionId: 'cross-and-return', cycle: 3, evidence: null, reason: null },
    stats: CYCLE_STATS,
    recent: results('++-++++-++'),
    tick: 311,
  }),
  'cycle-beat': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: laneCycle(4, 13),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: true },
    lastVerdict: { passed: true, tick: 302, sectionId: 'cross-and-return', cycle: 3, evidence: null, reason: null },
    stats: CYCLE_STATS,
    recent: results('++-++++-++'),
    tick: 315,
  }),
  'cycle-miss': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    slip: { tick: 388, sectionId: 'cross-and-return', cycle: 5, name: 'shadow wave hit', reason: WAVE_MISS_REASON },
    actions: LIVE_ACTIONS,
    cycle: laneCycle(5, 31, true),
    prompt: null,
    lastVerdict: {
      passed: false,
      tick: 388,
      sectionId: 'cross-and-return',
      cycle: 5,
      evidence: 'shadow wave hit',
      reason: WAVE_MISS_REASON,
    },
    review: {
      tick: 388,
      sectionId: 'cross-and-return',
      cycle: 5,
      evidence: 'shadow wave hit',
      reason: WAVE_MISS_REASON,
    },
    stats: { ...CYCLE_STATS, attempts: 24 },
    recent: results('+-++++-++-'),
    tick: 390,
  }),
  // The whole-phase drill's settled loop under the next one: clean, slips, every hazard, measures.
  'report-clean': phaseDrill({
    lastVerdict: phaseVerdict(5, null, 532),
    reports: [phaseReport(5, {})],
  }),
  'report-slips': phaseDrill({
    lastVerdict: phaseVerdict(5, 'Shadow Crash hit', 481),
    reports: [phaseReport(5, { 'Shadow Crash hit': 2, 'stopped attacking': 1 })],
  }),
  // A clean loop the learner stopped attacking in twice: clean, with the reminder under its own heading.
  'report-reminders': phaseDrill({
    lastVerdict: phaseVerdict(5, null, 532),
    reports: [phaseReport(5, { 'stopped attacking': 2 }, { measures: PHASE_MEASURES })],
  }),
  // The drill says the reminder as it happens, in the line between decisions; the loop stays clean.
  'drill-reminder': phaseDrill({
    cycle: phaseLoop(6, 19),
    prompt: null,
    lastVerdict: phaseVerdict(5, null, 532),
    reports: [phaseReport(5, {})],
    note: { kind: 'reminder', text: KEEP_ATTACKING },
    tick: 551,
  }),
  // The fourth drill, every mechanic in: four of five hazards fired, and the measures.
  'report-many': phaseDrill({
    ...PHASE_ALL,
    lastVerdict: phaseVerdict(5, 'unprotected attack', 470),
    reports: [
      phaseReport(
        5,
        { 'unprotected attack': 1, 'stopped attacking': 3, 'Shadow Crash hit': 2, 'void flare exploded': 1 },
        { measures: PHASE_MEASURES },
        ALL_HAZARDS,
      ),
    ],
  }),
  // A clean loop with measures: the line says it was clean, the row carries only the measures.
  'report-measures': phaseDrill({
    lastVerdict: phaseVerdict(5, null, 532),
    reports: [phaseReport(5, {}, { measures: PHASE_MEASURES })],
  }),
  // Loop 6 has a slip on the line already; loop 5's clean report stays in full until loop 6 settles.
  'report-clean-then-miss': phaseDrill({
    slip: { tick: 548, sectionId: 'loop', cycle: 6, name: 'shadow wave hit', reason: PHASE_REASONS['shadow wave hit'] },
    cycle: phaseLoop(6, 16, true),
    prompt: { text: PHASE_BEATS[2].prompt, offset: 15, now: false },
    lastVerdict: phaseVerdict(6, 'shadow wave hit', 548),
    reports: [phaseReport(5, {}, { measures: PHASE_MEASURES })],
    tick: 551,
  }),
  // A new decision arrives while the previous loop's slips are still available to inspect.
  'report-next-tell': phaseDrill({
    cycle: phaseLoop(6, 11),
    prompt: { offset: PHASE_BEATS[1].offset, now: true, text: PHASE_BEATS[1].prompt },
    lastVerdict: phaseVerdict(5, 'Shadow Crash hit', 481),
    reports: [phaseReport(5, { 'Shadow Crash hit': 2 }, { measures: PHASE_MEASURES })],
    tick: 543,
  }),
  'slip-first': phaseDrill({
    cycle: phaseLoop(6, 4, true),
    prompt: null,
    lastVerdict: phaseVerdict(6, 'unprotected attack', 536),
    missed: {
      tick: 536,
      sectionId: 'loop',
      cycle: 6,
      name: 'unprotected attack',
      reason: PHASE_REASONS['unprotected attack'],
    },
    review: {
      tick: 536,
      sectionId: 'loop',
      cycle: 6,
      evidence: 'unprotected attack',
      reason: PHASE_REASONS['unprotected attack'],
    },
    slip: {
      tick: 536,
      sectionId: 'loop',
      cycle: 6,
      name: 'unprotected attack',
      reason: PHASE_REASONS['unprotected attack'],
    },
    reports: [phaseReport(5, {})],
    tick: 536,
  }),
  'slip-later': phaseDrill({
    cycle: phaseLoop(6, 34, true),
    prompt: null,
    lastVerdict: phaseVerdict(6, 'unprotected attack', 536),
    missed: {
      tick: 566,
      sectionId: 'loop',
      cycle: 6,
      name: 'shadow wave hit',
      reason: PHASE_REASONS['shadow wave hit'],
    },
    slip: { tick: 566, sectionId: 'loop', cycle: 6, name: 'shadow wave hit', reason: PHASE_REASONS['shadow wave hit'] },
    reports: [phaseReport(5, {})],
    tick: 566,
  }),
  // "Defeat Yama in phase 3" ends on the kill: the attempt's pass says why, beside the last loop's measures.
  'report-ending': phaseEnding({
    lastVerdict: { passed: true, tick: 912, sectionId: null, cycle: null, evidence: null, reason: null },
  }),
  // The kill after a missed attempt: the miss as ever, then why the fight stopped.
  'report-ending-after-miss': phaseEnding({
    lastVerdict: {
      passed: false,
      tick: 911,
      sectionId: 'loop',
      cycle: 7,
      evidence: 'Shadow Crash hit',
      reason: PHASE_REASONS['Shadow Crash hit'],
    },
    stats: { unit: 'attempt', attempts: 4, cleanPasses: 1 },
    recent: results('-+--'),
    reports: [phaseReport(7, { 'Shadow Crash hit': 1 }, { measures: PHASE_MEASURES }, ALL_HAZARDS)],
  }),
  // Open-ended practice ended by the kill before it decided a loop: only the ending is said.
  'report-ending-undecided': phaseEnding({
    techId: PHASE.techId,
    title: PHASE.title,
    lastVerdict: null,
    stats: { unit: 'cycle', attempts: 12, cleanPasses: 8 },
    recent: results('-+-++-+-++++'),
    reports: [],
  }),
  // Review of a missed loop: the line has the miss, the row the rest of that loop.
  'report-review': fakeTrainingView({
    ...PHASE,
    mode: 'review',
    phase: 'reviewing',
    actions: WATCH_ACTIONS,
    prompt: null,
    review: {
      tick: 481,
      sectionId: 'loop',
      cycle: 5,
      evidence: 'Shadow Crash hit',
      reason: PHASE_REASONS['Shadow Crash hit'],
    },
    lastVerdict: phaseVerdict(5, 'Shadow Crash hit', 481),
    reports: [phaseReport(5, { 'Shadow Crash hit': 2, 'stopped attacking': 1 })],
    transport: { position: 31, captured: 70, length: 70, playing: false, ended: false },
    variation: { name: 'Yama opens with fire', index: 1, count: 2 },
    stats: PHASE_STATS,
    recent: results('-+-++-+--+'),
    tick: 481,
  }),
  // Guided keeps the Drill's report out: it is not judged.
  'report-guided': fakeTrainingView({
    ...PHASE,
    ...GUIDED_LIVE,
    cycle: phaseLoop(2, 10),
    prompt: { text: PHASE_BEATS[1].prompt, offset: 12, now: false },
    reports: [phaseReport(5, { 'Shadow Crash hit': 2 })],
    stats: PHASE_STATS,
    guided: { state: 'between', hold: null },
    tick: 300,
  }),
  'entry-finding': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    entry: 'finding',
    cycle: {
      sectionId: 'entry',
      number: 2,
      offset: 3,
      length: 9,
      beats: [CYCLE_BEATS[0]],
      repeating: true,
      decided: false,
    },
    prompt: null,
    stats: CYCLE_STATS,
    recent: results('++-++++-++'),
    tick: 121,
  }),
  'entry-in-cycle': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    entry: 'in-cycle',
    cycle: laneCycle(2, 40),
    prompt: null,
    lastVerdict: { passed: true, tick: 210, sectionId: 'cross-and-return', cycle: 1, evidence: null, reason: null },
    stats: { ...CYCLE_STATS },
    recent: results('-++++-++++'),
    tick: 250,
  }),
  'entry-lost': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    entry: 'lost',
    waitingFor: 'the lead shadow wave reaching the second marker',
    lastVerdict: {
      passed: false,
      tick: 288,
      sectionId: 'cross-and-return',
      cycle: 3,
      evidence: 'shadow wave hit',
      reason: WAVE_MISS_REASON,
    },
    review: {
      tick: 288,
      sectionId: 'cross-and-return',
      cycle: 3,
      evidence: 'shadow wave hit',
      reason: WAVE_MISS_REASON,
    },
    stats: { ...CYCLE_STATS },
    recent: results('++++-++++-'),
    tick: 291,
  }),
  'help-off': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: laneCycle(4, 9),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: false },
    stats: CYCLE_STATS,
    recent: results('++-++++-++'),
    help: {
      rhythmBar: false,
      markedTiles: false,
      ghost: false,
      pointer: false,
      stepMarkers: false,
      drillStepMarkers: false,
    },
    tick: 311,
  }),
  'watch-playing': fakeTrainingView({
    ...CYCLE,
    mode: 'watch',
    phase: 'watching',
    actions: WATCH_ACTIONS,
    cycle: laneCycle(1, 13),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: true },
    transport: { position: 40, captured: 41, length: 238, playing: true, ended: false },
    stats: CYCLE_STATS,
    tick: 138,
  }),
  // Watch on a Tech with variations: the world it shows is named, and which of how many.
  'watch-variation': fakeTrainingView({
    ...PHASE,
    mode: 'watch',
    phase: 'watching',
    actions: WATCH_ACTIONS,
    cycle: phaseLoop(1, 11),
    prompt: { text: PHASE_BEATS[1].prompt, offset: 12, now: true },
    transport: { position: 58, captured: 59, length: 210, playing: true, ended: false },
    stats: PHASE_STATS,
    variation: { name: 'Yama opens with fire', index: 1, count: 2 },
    tick: 158,
  }),
  // The end of a viewing: replay keeps this fight.
  'watch-variation-ended': fakeTrainingView({
    ...PHASE,
    mode: 'watch',
    phase: 'paused',
    actions: WATCH_ACTIONS,
    prompt: null,
    transport: { position: 209, captured: 210, length: 210, playing: false, ended: true },
    stats: PHASE_STATS,
    variation: { name: 'Yama opens with shadow', index: 0, count: 2 },
    tick: 309,
  }),
  'watch-paused': fakeTrainingView({
    ...CYCLE,
    mode: 'watch',
    phase: 'paused',
    actions: WATCH_ACTIONS,
    cycle: laneCycle(1, 19),
    prompt: { text: CYCLE_BEATS[2].prompt, offset: 20, now: true },
    transport: { position: 46, captured: 52, length: 238, playing: false, ended: false },
    stats: CYCLE_STATS,
    tick: 144,
  }),
  'watch-ended': fakeTrainingView({
    ...DECISION,
    mode: 'watch',
    phase: 'paused',
    actions: WATCH_ACTIONS,
    prompt: null,
    transport: { position: 8, captured: 9, length: 9, playing: false, ended: true },
    stats: DECISION_STATS,
    tick: 413,
  }),
  review: fakeTrainingView({
    ...DECISION,
    mode: 'review',
    phase: 'reviewing',
    actions: WATCH_ACTIONS,
    prompt: null,
    review: { tick: 412, sectionId: 'switch', cycle: 1, evidence: "Yama's ranged hit", reason: MISS_REASON },
    lastVerdict: {
      passed: false,
      tick: 412,
      sectionId: 'switch',
      cycle: 1,
      evidence: "Yama's ranged hit",
      reason: MISS_REASON,
    },
    transport: { position: 5, captured: 9, length: 9, playing: false, ended: false },
    stats: { ...DECISION_STATS },
    recent: results('-+++-+++-'),
    tick: 409,
  }),
  'review-ended': fakeTrainingView({
    ...DECISION,
    mode: 'review',
    phase: 'reviewing',
    actions: WATCH_ACTIONS,
    prompt: null,
    review: { tick: 412, sectionId: 'switch', cycle: 1, evidence: 'hit', reason: MISS_REASON },
    transport: { position: 8, captured: 9, length: 9, playing: false, ended: true },
    stats: DECISION_STATS,
  }),
  'watch-error': fakeTrainingView({
    ...DECISION,
    mode: 'watch',
    phase: 'error',
    actions: { ...WATCH_ACTIONS, watch: false, restart: false },
    error: {
      message: 'This lesson could not be set up, so nothing was counted. Try again, or pick another lesson.',
      detail: 'The example could not be prepared.',
    },
  }),
  error: fakeTrainingView({
    ...DECISION,
    phase: 'error',
    actions: { start: false, restart: true, solo: true, guided: true, watch: false, review: false, exit: true },
    prompt: null,
    error: {
      message: 'This lesson could not be set up, so nothing was counted. Try again, or pick another lesson.',
      detail: 'yama-prayer-switch, tick 18: expected the seek to stop on tick 18, but it stopped on tick 17.',
    },
  }),
  'guided-ready': fakeTrainingView({
    ...DECISION,
    mode: 'guided',
    prompt: { text: DECISION_BEATS[0].prompt, offset: 1, now: false },
    stats: DECISION_STATS,
    guided: { state: 'between', hold: null },
  }),
  'guided-between': fakeTrainingView({
    ...CYCLE,
    ...GUIDED_LIVE,
    cycle: laneCycle(2, 9),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: false },
    // A Drill verdict from before stays out of Guided.
    lastVerdict: { passed: true, tick: 302, sectionId: 'cross-and-return', cycle: 3, evidence: null, reason: null },
    stats: CYCLE_STATS,
    guided: { state: 'between', hold: null },
    tick: 220,
  }),
  'guided-holding': fakeTrainingView({
    ...DECISION,
    ...GUIDED_LIVE,
    phase: 'holding',
    cycle: decisionCycle(0),
    prompt: { text: DECISION_BEATS[0].prompt, offset: 1, now: true },
    stats: DECISION_STATS,
    guided: { state: 'holding', hold: HOLD },
    tick: 405,
  }),
  'guided-wrong': fakeTrainingView({
    ...DECISION,
    ...GUIDED_LIVE,
    phase: 'holding',
    cycle: decisionCycle(0),
    prompt: { text: DECISION_BEATS[0].prompt, offset: 1, now: true },
    stats: DECISION_STATS,
    guided: { state: 'holding', hold: { ...HOLD, wrong: WRONG_PRAYER } },
    tick: 405,
  }),
  'guided-refusal': fakeTrainingView({
    ...PHASE,
    ...GUIDED_LIVE,
    phase: 'holding',
    cycle: phaseLoop(6, 14),
    guided: {
      state: 'holding',
      hold: {
        sectionId: 'loop',
        cycle: 6,
        offset: 15,
        tick: 546,
        prompt: 'Fireballs north–south: step to either side.',
        steps: [{ text: 'Fireballs north–south: step to either side.', done: false }],
        wrong: 'That step: caught by the explosion along the line.',
      },
    },
    tick: 546,
  }),
  'guided-steps': fakeTrainingView({
    ...CYCLE,
    ...GUIDED_LIVE,
    phase: 'holding',
    cycle: laneCycle(2, 13),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: true },
    stats: CYCLE_STATS,
    guided: {
      state: 'holding',
      hold: {
        sectionId: 'cross-and-return',
        cycle: 2,
        offset: 14,
        tick: 233,
        prompt: TWO_STEPS.map((step) => step.text).join(' '),
        steps: TWO_STEPS,
        wrong: null,
      },
    },
    tick: 233,
  }),
  // Guided did not hold on a tell the learner had already answered: the prayer was on.
  'guided-skip-satisfied': fakeTrainingView({
    ...DECISION,
    ...GUIDED_LIVE,
    cycle: decisionCycle(2),
    prompt: null,
    stats: DECISION_STATS,
    guided: {
      state: 'between',
      hold: null,
      skipped: {
        tick: 405,
        prompt: DECISION_BEATS[0].prompt,
        kind: 'satisfied',
        reason: 'Protect from Missiles is already on.',
      },
    },
    tick: 407,
  }),
  // A decision that did not arise: nothing to turn off.
  'guided-skip-not-applicable': fakeTrainingView({
    ...CYCLE,
    ...GUIDED_LIVE,
    cycle: laneCycle(2, 22),
    prompt: { text: CYCLE_BEATS[2].prompt, offset: 20, now: false },
    stats: CYCLE_STATS,
    guided: {
      state: 'between',
      hold: null,
      skipped: {
        tick: 239,
        prompt: 'Wave four tiles ahead: run to the first marker.',
        kind: 'not-applicable',
        reason: 'This crossing starts from the home tile, and you are not on it.',
      },
    },
    tick: 241,
  }),
  // A beat of two inputs, the first already done: held for the second only.
  'guided-skip-partial': fakeTrainingView({
    ...CYCLE,
    ...GUIDED_LIVE,
    phase: 'holding',
    cycle: laneCycle(2, 13),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: true },
    stats: CYCLE_STATS,
    guided: {
      state: 'holding',
      hold: {
        sectionId: 'cross-and-return',
        cycle: 2,
        offset: 14,
        tick: 233,
        prompt: TWO_STEPS[1].text,
        steps: [{ text: TWO_STEPS[1].text, done: false }],
        wrong: null,
      },
      skipped: {
        tick: 233,
        prompt: TWO_STEPS[0].text,
        kind: 'satisfied',
        reason: 'Protect from Missiles is already on.',
      },
    },
    tick: 233,
  }),
  // The wrong-answer text for a click made with Ctrl held when the example made it without.
  'guided-wrong-ctrl': fakeTrainingView({
    ...DECISION,
    ...GUIDED_LIVE,
    phase: 'holding',
    cycle: decisionCycle(0),
    prompt: { text: DECISION_BEATS[0].prompt, offset: 1, now: true },
    stats: DECISION_STATS,
    guided: {
      state: 'holding',
      hold: { ...HOLD, wrong: 'Click without Ctrl, as the example did.' },
    },
    tick: 405,
  }),
  // Between holds, the learner has not clicked Yama again after a step: advice, and Guided goes on.
  'guided-reminder': fakeTrainingView({
    ...PHASE,
    ...GUIDED_LIVE,
    cycle: phaseLoop(6, 19),
    prompt: null,
    stats: PHASE_STATS,
    guided: { state: 'between', hold: null },
    note: { kind: 'reminder', text: KEEP_ATTACKING },
    tick: 551,
  }),
  // A required check went against the learner: said aside, and the next decision is held as ever.
  'guided-miss': fakeTrainingView({
    ...CYCLE,
    ...GUIDED_LIVE,
    cycle: laneCycle(3, 31),
    prompt: null,
    stats: CYCLE_STATS,
    guided: { state: 'between', hold: null },
    note: { kind: 'miss', text: WAVE_MISS_REASON },
    tick: 301,
  }),
  // The run ended before its authored end: set up again, guided from its first decision.
  'guided-restarted': fakeTrainingView({
    ...DECISION,
    mode: 'guided',
    phase: 'preparing',
    actions: { ...LIVE_ACTIONS, review: false },
    stats: DECISION_STATS,
    guided: { state: 'between', hold: null },
    note: {
      kind: 'restarted',
      text: 'The fight ended at tick 409 before the lesson was complete. The fight is set up again from the start.',
    },
  }),
  'guided-done': fakeTrainingView({
    ...DECISION,
    ...GUIDED_LIVE,
    prompt: null,
    stats: DECISION_STATS,
    guided: { state: 'done', hold: null, playedThrough: true },
    tick: 412,
  }),
  // The fight set up again after it: Guided waits here for the learner's choice.
  'guided-played-through-ready': fakeTrainingView({
    ...DECISION,
    mode: 'guided',
    prompt: { text: DECISION_BEATS[0].prompt, offset: 1, now: false },
    stats: DECISION_STATS,
    guided: { state: 'between', hold: null, playedThrough: true },
  }),
  assisted: fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: laneCycle(6, 9),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: false },
    lastVerdict: { passed: true, tick: 402, sectionId: 'cross-and-return', cycle: 5, evidence: null, reason: null },
    stats: CYCLE_STATS,
    recent: results('++-++++pmp'),
    help: {
      rhythmBar: true,
      markedTiles: true,
      ghost: true,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    },
    assisted: true,
    tick: 411,
  }),
  'assisted-ready': fakeTrainingView({
    ...DECISION,
    prompt: { text: DECISION_BEATS[0].prompt, offset: 1, now: false },
    stats: DECISION_STATS,
    help: {
      rhythmBar: true,
      markedTiles: true,
      ghost: true,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    },
    assisted: true,
  }),
  'out-of-step': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: laneCycle(6, 22),
    prompt: null,
    stats: CYCLE_STATS,
    recent: results('++-++++ppp'),
    help: {
      rhythmBar: true,
      markedTiles: true,
      ghost: true,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    },
    assisted: true,
    outOfSync: { reason: OUT_OF_STEP },
    tick: 424,
  }),
  // The same drill out of step with the ghost off: nothing of the example is shown, so no note.
  'out-of-step-ghost-off': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: laneCycle(6, 22),
    prompt: null,
    stats: CYCLE_STATS,
    recent: results('++-++++-++'),
    outOfSync: { reason: OUT_OF_STEP },
    tick: 424,
  }),
  'out-of-step-review': fakeTrainingView({
    ...CYCLE,
    mode: 'review',
    phase: 'reviewing',
    actions: WATCH_ACTIONS,
    prompt: null,
    review: {
      tick: 388,
      sectionId: 'cross-and-return',
      cycle: 5,
      evidence: 'shadow wave hit',
      reason: WAVE_MISS_REASON,
    },
    transport: { position: 21, captured: 40, length: 40, playing: false, ended: false },
    stats: { ...CYCLE_STATS },
    help: {
      rhythmBar: true,
      markedTiles: true,
      ghost: true,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    },
    outOfSync: { reason: OUT_OF_STEP },
    tick: 381,
  }),
  // Review compares the frame shown with the example, so it notes it with the ghost off too.
  'out-of-step-review-ghost-off': fakeTrainingView({
    ...CYCLE,
    mode: 'review',
    phase: 'reviewing',
    actions: WATCH_ACTIONS,
    prompt: null,
    review: {
      tick: 388,
      sectionId: 'cross-and-return',
      cycle: 5,
      evidence: 'shadow wave hit',
      reason: WAVE_MISS_REASON,
    },
    transport: { position: 21, captured: 40, length: 40, playing: false, ended: false },
    stats: { ...CYCLE_STATS },
    outOfSync: { reason: OUT_OF_STEP },
    tick: 381,
  }),
  // Authoring: the Options entry (open Options to see it), a recording, and each finished take.
  'authoring-idle': authored({ state: 'idle', inputs: 0, take: null }),
  'authoring-recording': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: laneCycle(1, 9),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: false },
    stats: CYCLE_STATS,
    recent: results('++-++++-++'),
    authoring: { state: 'recording', inputs: 2, take: null },
    tick: 216,
  }),
  'authoring-checking': authored({ state: 'done', inputs: 12, take: null }),
  // A Tech with two fights: the author picks one in Options; the recording names it.
  'authoring-variations': fakeTrainingView({
    ...PHASE,
    prompt: { text: PHASE_BEATS[0].prompt, offset: 4, now: false },
    stats: PHASE_STATS,
    authoring: { state: 'idle', inputs: 0, take: null, variations: PHASE_WORLDS },
  }),
  'authoring-recording-variation': fakeTrainingView({
    ...PHASE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: phaseLoop(1, 20),
    prompt: { text: PHASE_BEATS[3].prompt, offset: 24, now: false },
    stats: PHASE_STATS,
    authoring: { state: 'recording', inputs: 6, take: null, variations: PHASE_WORLDS },
    variation: { name: PHASE_WORLDS[1], index: 1, count: 2 },
    tick: 140,
  }),
  'authoring-usable': authored({ state: 'done', inputs: 12, take: AUTHORED_TAKES.usable }),
  'authoring-goal-failed': authored({ state: 'done', inputs: 12, take: AUTHORED_TAKES.goalFailed }),
  'authoring-rejected': authored({ state: 'done', inputs: 9, take: AUTHORED_TAKES.rejected }),
  'authoring-disagreements': authored({ state: 'done', inputs: 13, take: AUTHORED_TAKES.disagreements }),
  'toggles-on': fakeTrainingView({
    ...CYCLE,
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: laneCycle(4, 9),
    prompt: { text: CYCLE_BEATS[1].prompt, offset: 14, now: false },
    stats: CYCLE_STATS,
    recent: results('++-++++pmp'),
    help: {
      rhythmBar: true,
      markedTiles: true,
      ghost: true,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    },
    assisted: true,
    tick: 311,
  }),
} satisfies Record<string, TrainingSessionView>;

const readLines = {
  techId: 'yama-crash-read',
  title: 'Dodge the fireballs',
  help: {
    rhythmBar: false,
    ghost: false,
    markedTiles: true,
    pointer: true,
    stepMarkers: true,
    drillStepMarkers: false,
  },
} as const;
const crashMiss = 'The explosion caught you. Step across the line of fireballs, not along it.';
const crashTip = 'Step one tile to the side of the line of fireballs.';
const miss: ResultReceipt = {
  id: 4,
  unit: 4,
  techId: readLines.techId,
  mode: 'solo',
  outcome: 'miss',
  sectionId: null,
  cycle: null,
  tick: 66,
  assisted: false,
  evidence: 'Shadow Crash hit',
  reason: crashMiss,
  tip: crashTip,
  slips: [],
  reports: [],
  ending: null,
};
const clean: ResultReceipt = { ...miss, id: 3, unit: 3, outcome: 'clean', evidence: null, reason: null, tip: null };
const readResults = { ...readLines, receipts: [clean, miss], reviewableReceipt: 4, actions: LIVE_ACTIONS };
function exampleHold(prompt: string) {
  return fakeTrainingView({
    ...FIXTURES['guided-holding'],
    techId: 'yama-mage-phase',
    title: 'Defeat Yama in phase 3',
    guided: { state: 'holding', hold: { ...HOLD, prompt, steps: [{ text: prompt, done: false }], tip: null } },
  });
}
/** A deciding miss published during its full reading interval. The check supplies the advice or declines it. */
function exampleVerdict(
  techId: string,
  title: string,
  sectionId: string,
  name: string,
  reason: string,
  tip: string | null,
) {
  const slip = { tick: 66, sectionId, cycle: 1, name, reason, tip };
  const receipt = { ...miss, techId, evidence: name, reason, tip, slips: [slip] };
  return fakeTrainingView({
    ...readResults,
    techId,
    title,
    phase: 'verdict',
    receipts: [receipt],
    missed: slip,
    verdictWaitMs: rearmDelayMs(slip),
  });
}
const consoleStates = {
  'console-first-attack': exampleHold('Attack Yama.'),
  'console-back-to-attack': exampleHold('Attack Yama again.'),
  'console-perfect-miss': exampleVerdict(
    'yama-perfect-dodge',
    'Land a perfect dodge',
    'burst',
    'perfect dodge, first Shadow Crash',
    'You missed the first perfect dodge. Step exactly one tile to the side of the center fireball. Two tiles is too far.',
    null,
  ),
  'console-wave-miss': exampleVerdict(
    'yama-shadow-waves',
    'Step through shadow waves',
    'waves',
    'shadow wave hit',
    WAVE_MISS_REASON,
    'From the middle, step toward the wave when it is four tiles away.',
  ),
  'console-wave-off-middle': exampleVerdict(
    'yama-shadow-waves',
    'Step through shadow waves',
    'waves',
    'shadow wave hit',
    'A shadow wave hit you. Stand where its two arms cross so you can skip it in one step.',
    null,
  ),
  // Both the cause and the correction must fit in Fixed's narrow Results reader.
  'console-melee-result': fakeTrainingView({
    techId: 'yama-melee-step-out',
    title: "Step out of reach of Yama's axe",
    phase: 'verdict',
    actions: LIVE_ACTIONS,
    receipts: [
      {
        ...miss,
        techId: 'yama-melee-step-out',
        evidence: 'Melee hit',
        tip: 'Count his attack as 1. Click out on 6, Yama on 7.',
        reason: 'Yama chose his axe while you were in reach. Step out earlier.',
      },
    ],
    reviewableReceipt: miss.id,
  }),
  'console-prayer-hold': fakeTrainingView({
    ...FIXTURES['guided-holding'],
    techId: 'yama-mage-prayers',
    title: 'Match your prayer to each attack',
    guided: {
      state: 'holding',
      hold: {
        ...HOLD,
        prompt: 'Shadow: Protect from Missiles.',
        tip: 'Fire: Protect from Magic. Shadow: Protect from Missiles.',
        steps: [{ text: 'Shadow: Protect from Missiles.', done: false }],
      },
    },
  }),
  // A long lesson title (the framework's Duke fixture's; no shipped lesson) and a settled result for Fixed's narrow rail.
  'console-long': fakeTrainingView({
    phase: 'live',
    techId: 'duke-gaze-cover',
    title: 'Take cover from Freezing Gaze',
    actions: LIVE_ACTIONS,
    cycle: decisionCycle(2),
    receipts: [{ ...clean, techId: 'duke-gaze-cover' }],
  }),
  'console-ready': fakeTrainingView({ ...readLines }),
  'console-watch': fakeTrainingView({ ...FIXTURES['watch-playing'], ...readLines }),
  'console-watch-ended': fakeTrainingView({
    ...FIXTURES['watch-ended'],
    ...readLines,
    variation: { name: 'First fireballs north–south', index: 0, count: 2 },
  }),
  'console-held': fakeTrainingView({
    ...FIXTURES['guided-holding'],
    ...readLines,
    guided: {
      state: 'holding',
      hold: {
        ...HOLD,
        prompt: 'Fireballs north–south: step to either side.',
        steps: [{ text: 'Fireballs north–south: step to either side.', done: false }],
      },
    },
  }),
  'console-guided-done': fakeTrainingView({ ...FIXTURES['guided-played-through-ready'], ...readLines }),
  'console-live': fakeTrainingView({ ...readLines, phase: 'live', actions: LIVE_ACTIONS }),
  'console-miss': exampleVerdict(readLines.techId, readLines.title, 'burst', 'Shadow Crash hit', crashMiss, crashTip),
  'console-rearmed': fakeTrainingView({ ...readResults, phase: 'live' }),
  'console-review': fakeTrainingView({
    ...FIXTURES.review,
    ...readResults,
    mode: 'review',
    review: { sectionId: 'burst', cycle: 1, tick: 66, reason: crashMiss, evidence: 'Shadow Crash hit' },
  }),
};

/** Give the older report previews the settled receipt they stand for, not a live result feed. */
function receiptFixture(v: TrainingSessionView): TrainingSessionView {
  if ((!v.reports?.length && !v.ending) || (v.mode === 'guided' && !v.ending)) return v;
  const report = v.reports?.at(-1);
  const outcome = v.ending && !v.lastVerdict ? null : report?.passed ? 'clean' : 'miss';
  const r: ResultReceipt = {
    id: 1,
    unit: outcome ? (v.recent.at(-1)?.id ?? 1) : null,
    techId: v.techId,
    mode: v.mode === 'guided' ? 'guided' : 'solo',
    outcome,
    sectionId: v.stats.unit === 'cycle' ? (report?.sectionId ?? null) : null,
    cycle: v.stats.unit === 'cycle' ? (report?.cycle ?? null) : null,
    tick: v.tick ?? 0,
    assisted: v.assisted,
    evidence: outcome === 'miss' ? (v.lastVerdict?.evidence ?? null) : null,
    reason: outcome === 'miss' ? (v.lastVerdict?.reason ?? null) : null,
    slips: [],
    reports: v.reports ?? [],
    ending: v.ending,
    practice:
      v === FIXTURES['report-many']
        ? [
            { check: 'unprotected attack', techId: 'yama-mage-prayers' },
            { check: 'Shadow Crash hit', techId: 'yama-crash-read' },
            { check: 'void flare exploded', techId: 'yama-flare-pair' },
          ]
        : [],
  };
  return fakeTrainingView({ ...v, receipts: [r], reviewableReceipt: outcome === 'miss' ? 1 : null });
}

function controlHold(techId: string, target: GuidedTarget, prompt: string, tip: string | null) {
  const lesson = TECHS.find((tech) => tech.id === techId);
  if (!lesson) throw new Error(`Unknown Guided lesson: ${techId}`);
  return fakeTrainingView({
    ...GUIDED_LIVE,
    techId,
    title: lesson.title,
    phase: 'holding',
    practiceRuleDue: true,
    prompt: { text: prompt, offset: 1, now: true },
    guided: {
      state: 'holding',
      hold: {
        ...HOLD,
        prompt,
        tip,
        steps: [{ text: prompt, done: false }],
        target,
      },
    },
  });
}

const prayerHold = (techId: string, prayer: PrayerType, prompt: string, tip: string | null) =>
  controlHold(techId, { kind: 'prayer', prayer }, prompt, tip);

// ?trainingStrip=guided-green&tab=inventory, then click the real Prayer tab.
const practiceFixtures = {
  'guided-green': prayerHold(
    'zulrah-protection-prayer',
    PrayerType.ProtectRange,
    'Green: Protect from Missiles.',
    'Turn on Protect from Missiles before green Zulrah attacks.',
  ),
  'guided-sphere': prayerHold('olm-prayer-spheres', PrayerType.ProtectMelee, 'Aggression: Protect from Melee.', null),
  'guided-yama': prayerHold(
    'yama-mage-prayers',
    PrayerType.ProtectRange,
    'Shadow: Protect from Missiles.',
    'Fire: Protect from Magic. Shadow: Protect from Missiles.',
  ),
  // The same with the Combat tab.
  'guided-style': controlHold(
    'olm-shadow-west-start',
    { kind: 'attack-style', name: 'Longrange', icon: 'powered_staff_longrange.png' },
    FIRST_LONGRANGE_PROMPT,
    null,
  ),
  'guided-style-back': controlHold(
    'olm-shadow-west-start',
    { kind: 'attack-style', name: 'Accurate', icon: 'powered_staff_accurate.png' },
    ACCURATE_PROMPT,
    null,
  ),
  'shadow-miss': exampleVerdict(
    'olm-shadow-west-start',
    TECHS.find((t) => t.id === 'olm-shadow-west-start')!.title,
    'casts',
    attacksCheck('LR'),
    `LR: ${STAYED_ACCURATE}`,
    null,
  ),
  'guided-after-miss': fakeTrainingView({
    ...exampleHold('Your spell splashed. Run farther, to the After a miss tile.'),
    techId: 'olm-mage-splash',
    title: TECHS.find((t) => t.id === 'olm-mage-splash')!.title,
  }),
};

/** Part `label` of `techId`'s sign with `done` of its casts made, or off track. */
function lapAt(
  techId: string,
  phase: TrainingPhase,
  label: string | null,
  done = 0,
  state: 'active' | 'repeat' = 'active',
) {
  const lesson = TECHS.find((tech) => tech.id === techId);
  if (!lesson?.lap) throw new Error(`Missing the lap of ${techId}`);
  const { parts } = lesson.lap;
  const part = parts.findIndex((each) => each.label === label);
  const place =
    label === null
      ? ({ state: 'off-track', reason: OFF_TRACK.attacked } as const)
      : { state, part, done, next: (part + 1) % parts.length };
  return { techId, title: lesson.title, phase, lap: lapView(lesson, phase, place) };
}

// ?trainingStrip=lap-west-guided, lap-east-drill, lap-west-off, lap-east-repeat, etc.
const lapFixtures = Object.fromEntries(
  (['west', 'east'] as const).flatMap((wall) => {
    const id = `olm-shadow-${wall}-lap`;
    const label = wall === 'west' ? 'PULL' : 'TANK';
    const prompt = wall === 'west' ? 'Attack the mage hand. This is PULL.' : TANK_PROMPT;
    const live = { actions: LIVE_ACTIONS, prompt: null, runningAttempt: 1 } as const;
    return Object.entries({
      ready: fakeTrainingView({
        ...lapAt(id, 'ready', 'LR'),
        lap: lapView(TECHS.find((t) => t.id === id)!, 'ready', null),
      }),
      guided: fakeTrainingView({ ...exampleHold(prompt), ...lapAt(id, 'holding', label) }),
      flow: fakeTrainingView({
        ...live,
        ...GUIDED_LIVE,
        ...lapAt(id, 'live', label, 1),
        guided: { state: 'between', hold: null, flow: { text: 'Run past the middle.', now: true, wrong: null } },
      }),
      drill: fakeTrainingView({ ...live, ...lapAt(id, 'live', label, 1) }),
      repeat: fakeTrainingView({ ...live, ...lapAt(id, 'live', 'LR', 0, 'repeat') }),
      off: fakeTrainingView({ ...live, ...lapAt(id, 'live', null) }),
    }).map(([state, view]) => [`lap-${wall}-${state}`, view] as const);
  }),
) as Record<`lap-${'west' | 'east'}-${'ready' | 'guided' | 'flow' | 'drill' | 'repeat' | 'off'}`, TrainingSessionView>;

/** Olm's count as the counted lesson shows it, on `now`. */
function countAt(now: number) {
  const count = TECHS.find((t) => t.id === 'olm-turn-timing')?.count;
  if (!count) throw new Error('Missing the counted lesson');
  const { length, beat } = count;
  return { tick: now - 1, count: { startTick: 0, length, beat } };
}

// ?trainingStrip=count-drill&trainingStripTicks=1: the count beside Guided's hold, a live Drill and its misses.
function countStates() {
  const lesson = TECHS.find((t) => t.id === 'olm-turn-timing');
  if (!lesson) throw new Error('Missing the counted lesson');
  const identity = { techId: lesson.id, title: lesson.title, practiceTeaching: lesson.teaching };
  const cycle = { ...decisionCycle(3), beats: [{ offset: 4, prompt: 'Click the mage hand now, on 3.' }] };
  const live = { ...identity, phase: 'live', actions: LIVE_ACTIONS, cycle } as const;
  const [{ prompt }] = cycle.beats;
  return {
    'count-guided-live': fakeTrainingView({
      ...live,
      ...GUIDED_LIVE,
      ...countAt(1),
      guided: { state: 'between', hold: null },
    }),
    'count-guided': fakeTrainingView({
      ...GUIDED_LIVE,
      ...identity,
      cycle,
      ...countAt(3),
      phase: 'holding',
      prompt: { text: prompt, offset: 4, now: true },
      guided: { state: 'holding', hold: { ...HOLD, prompt, steps: [{ text: prompt, done: false }] } },
    }),
    'count-drill': fakeTrainingView({ ...live, ...countAt(1), prompt: null, runningAttempt: 1 }),
    'count-click': fakeTrainingView({ ...live, ...countAt(3), runningAttempt: 1 }),
    'count-acts': fakeTrainingView({ ...live, ...countAt(4), runningAttempt: 1 }),
    'count-early': fakeTrainingView({
      ...exampleVerdict(lesson.id, lesson.title, 'turn', HEAD_ATTACK_CHECK, EARLY, null),
      ...countAt(4),
    }),
  };
}
const countFixtures = countStates();

// One hand-built judgment, then a second attempt with that same receipt available in Results.
function resultStates() {
  const lesson = TECHS.find((t) => t.id === 'olm-melee-cycle');
  const following = TECHS.find((t) => t.id === 'olm-melee-setup');
  if (!lesson || !following) throw new Error('Missing 4:1 lessons');
  const identity = { techId: lesson.id, title: lesson.title, practiceTeaching: lesson.teaching };
  const next = { techId: following.id, title: following.title, courseId: 'great_olm', revisit: false };
  // Its first turn practiced alone, and a lesson of the way back after a mistake.
  const [turn, recovery] = ['olm-melee-turn', 'olm-mage-recover'].map((id) => {
    const found = TECHS.find((t) => t.id === id);
    if (!found) throw new Error(`Missing ${id}`);
    return { techId: found.id, title: found.title, practiceTeaching: found.teaching };
  });
  const review = {
    tick: 8,
    sectionId: 'cycle',
    cycle: 1,
    evidence: 'Reaching the Turn Olm tile',
    reason: 'You stayed on the Swing here tile instead of running to the Turn Olm tile.',
  };
  const missed: ResultReceipt = {
    ...miss,
    techId: lesson.id,
    id: 1,
    unit: 1,
    tick: review.tick,
    evidence: review.evidence,
    reason: review.reason,
    tip: 'Run to the Turn Olm tile on your second swing.',
  };
  const passed: ResultReceipt = { ...clean, id: 1, unit: 1, techId: lesson.id };
  const aided = { ...passed, assisted: true, aids: { ghost: true, stepMarkers: false } };
  const unplayed: ResultReceipt = {
    ...missed,
    techId: recovery.techId,
    reason: 'You cast on the wrong tick.',
    evidence: 'Your first cast back in the cycle',
    tip: undefined,
    practice: [{ check: 'Your first cast back in the cycle', techId: 'olm-mage-cycle' }],
    matching: { variation: 0, recovery: true },
  };
  function verdict(receipt: ResultReceipt, who = identity) {
    const canReview = receipt.outcome === 'miss';
    return fakeTrainingView({
      ...who,
      phase: 'verdict',
      next,
      actions: { ...LIVE_ACTIONS, review: canReview },
      receipts: [receipt],
      latestJudged: receipt,
      reviewableReceipt: canReview ? receipt.id : null,
      review: canReview ? review : null,
      assisted: receipt.assisted,
      help: { ...DEFAULT_HELP, ghost: receipt.assisted },
      stats: { unit: 'attempt', attempts: receipt.assisted ? 0 : 1, cleanPasses: receipt === passed ? 1 : 0 },
    });
  }
  const history = fakeTrainingView({ ...verdict(missed), phase: 'live', runningAttempt: 2 });
  function reviewing(mode: 'solo' | 'guided' | 'watch', from = history) {
    return fakeTrainingView({
      ...from,
      mode: 'review',
      phase: 'reviewing',
      runningAttempt: null,
      reviewReturn: { attempt: 2, mode },
      actions: { ...WATCH_ACTIONS, review: false },
      transport: { position: 8, captured: 9, length: 9, playing: false, ended: true },
      variation: { name: 'West wall', index: 0, count: 2 },
    });
  }
  return {
    'first-guided': fakeTrainingView({
      ...identity,
      mode: 'guided',
      guided: { state: 'between', hold: null },
      practiceRuleDue: true,
    }),
    'first-drill': fakeTrainingView({ ...identity, phase: 'preparing', practiceRuleDue: true }),
    'result-history': history,
    'result-guided': fakeTrainingView({ ...FIXTURES['guided-played-through-ready'], ...identity }),
    'result-assisted': verdict(aided),
    'result-miss': verdict(missed),
    'result-clean': verdict(passed),
    'result-revisit': fakeTrainingView({
      ...verdict(passed),
      next: { ...next, techId: lesson.id, title: lesson.title, revisit: true },
    }),
    'result-review': reviewing('solo'),
    'result-review-watch': reviewing('watch'),
    'result-review-guided': reviewing('guided'),
    // A miss with one lesson to practice it in; one in a recovery lesson, whose example goes before the
    // practice it has as well (that is in Results).
    'result-offer': verdict({ ...missed, practice: [{ check: review.evidence, techId: turn.techId }] }),
    // The same offer while the fight goes on, to separate practice.
    'result-offer-live': fakeTrainingView({
      techId: following.id,
      title: following.title,
      phase: 'live',
      runningAttempt: 1,
      actions: LIVE_ACTIONS,
      missed: {
        tick: 20,
        sectionId: 'lap',
        cycle: 1,
        name: 'first swing',
        reason: 'You missed the first swing after Olm attacked. Click the melee hand as he attacks.',
        help: { practice: [{ check: 'first swing', techId: 'olm-melee-turn' }] },
      },
    }),
    'result-recover': verdict(unplayed, recovery),
    'result-review-recover': reviewing('solo', verdict(unplayed, recovery)),
    // That practice, with the way back to the lap (`wayBackIn`): done, played through, and still going.
    'result-back': verdict({ ...passed, techId: turn.techId }, turn),
    'result-back-guided': fakeTrainingView({ ...FIXTURES['guided-played-through-ready'], ...turn }),
    'result-back-live': fakeTrainingView({
      ...verdict({ ...missed, techId: turn.techId }, turn),
      phase: 'live',
      runningAttempt: 2,
    }),
  };
}
const resultFixtures = resultStates();

// Presentation samples, not timing evidence. The recovery preview borrows the 4:1 lesson's
// catalog slot so the study pane, steps and transport are the real ones.
type Check = NonNullable<TrainingSessionView['check']>;
const checked = (state: Check['state'], happened: string, answer: string | null = null): Check => ({
  state,
  happened,
  answer,
});
const readings = {
  empty: checked('open', 'No hit yet'),
  attack: checked('open', 'Olm hit you once'),
  double: checked('fix', 'Olm hit you twice', 'Skip a hit next cycle.'),
  rest: checked('good', 'Olm hit you once', "You're in the cycle. Keep going."),
  special: checked('fix', 'Olm used his special', 'His next attack starts a new cycle.'),
};
const recoveryTitle = 'Get back into the cycle';
const recoveryStudy = {
  lengthTicks: 30,
  marks: [
    { offset: 0, tag: 'Hit twice', label: 'Hit twice', observation: 'Olm hits you twice.' },
    { offset: 12, tag: 'Skip a hit', label: 'Skip a hit', observation: 'One hit instead of two.' },
    { offset: 20, tag: 'Swing twice', label: 'Swing twice', observation: 'Attack, then rest.' },
  ],
};

function checkAt(frame: number) {
  if (frame < 2) return readings.empty;
  if (frame < 6) return readings.attack;
  // A late second attack corrects the initial reading. Keep it through the run back and swing.
  if (frame < 9) return readings.rest;
  if (frame < 16) return readings.double;
  return frame < 20 ? readings.attack : readings.rest;
}

/** The way back the `result-back*` states carry; the app owns it, so no session view does. */
export function wayBackIn(fixture: TrainingStripFixture) {
  if (!fixture.startsWith('result-back')) return undefined;
  const { techId, title } = resultFixtures['result-miss'];
  return { techId, title, detail: 'West wall · Drill', label: 'Back to lesson' };
}

/** A hand-built transport over the lesson's actual words. No preparation, world or engine ticks. */
const WATCH_EXAMPLES = {
  // Lesson, frames before the section starts, last frame, inspection frame. Include the
  // settled opening and Watch-only continuation, not just the length of the judged lap.
  three: ['olm-mage-cycle', 4, 17, 9],
  four: ['olm-melee-cycle', 2, 19, 11],
  turn: ['olm-melee-turn', 1, 10, 6],
  zulrah: ['zulrah-start-and-tail', 0, 48, 14],
  bandos: ['bandos-door-altar-lap', 4, 29, 14],
  sphere: ['olm-prayer-spheres', 0, 8, 4],
  count: ['olm-turn-timing', 3, 8, 6],
  shadow: ['olm-shadow-west-lap', 1, 67, 31],
  'shadow-east': ['olm-shadow-east-lap', 1, 47, 21],
} as const;

export function watchAt(view: TrainingSessionView, frame: number, state: WatchView['state']): TrainingSessionView {
  const { watch, transport } = view;
  if (!watch || !transport) return view;
  const position = Math.max(0, Math.min(frame, transport.length - 1));
  const ended = position === transport.length - 1;
  const playing = !ended && state === 'playing';
  const example = Object.values(WATCH_EXAMPLES).find(([id]) => id === view.techId);
  const lesson = TECHS.find((tech) => tech.id === view.techId);
  const { study, count, lap } = lesson ?? {};
  const frames = Array.from({ length: transport.length }, (_, tick) => ({ tick }));
  const recovery = view.title === recoveryTitle;
  const shown = recovery
    ? studyView(recoveryStudy, frames, 0, position)
    : study && example
      ? studyView(study, frames, example[1] - (study.clipStartOffset ?? 0), position)
      : null;
  // The lap's marks are on its parts' first casts, five ticks apart from there.
  const mark = shown?.current == null ? null : shown.marks[shown.current];
  const sincePart = mark === null || !example ? 0 : position - example[1] - mark.offset;
  return fakeTrainingView({
    ...view,
    transport: { ...transport, position, playing, ended },
    // The counted lesson opens on 1, the tick after Olm acted.
    ...(count ? countAt((position % count.length) + 1) : { count: null }),
    watch: {
      ...watch,
      state: ended ? 'ended' : state,
      study: shown,
    },
    ...(lap && mark
      ? lapAt(
          view.techId,
          playing ? 'watching' : 'paused',
          mark.tag,
          Math.floor(sincePart / 5) + 1,
          mark.repeat ? 'repeat' : 'active',
        )
      : lesson && lap
        ? { lap: lapView(lesson, 'ready', null) }
        : {}),
    ...(recovery && { check: checkAt(position) }),
    phase: playing ? 'watching' : 'paused',
  });
}

function watchStates([id, , last, inspect]: (typeof WATCH_EXAMPLES)[keyof typeof WATCH_EXAMPLES]) {
  const lesson = TECHS.find((tech) => tech.id === id);
  if (!lesson) throw new Error(`Unknown Watch example: ${id}`);
  const { variations } = lesson;
  const opening = fakeTrainingView({
    techId: id,
    title: lesson.title,
    mode: 'watch',
    phase: 'paused',
    prompt: null,
    actions: { ...WATCH_ACTIONS, review: false },
    variation: variations?.length ? { name: variations[0].name, index: 0, count: variations.length } : null,
    transport: { position: 0, length: last + 1, captured: last + 1, playing: false, ended: false },
    watch: {
      state: 'opening',
      variation: 0,
      teaching: resolvedTeaching(lesson, 0),
      study: null,
    },
  });
  return {
    opening: watchAt(opening, 0, 'opening'),
    playing: watchAt(opening, inspect - 1, 'playing'),
    paused: watchAt(opening, inspect, 'paused'),
    zero: watchAt(opening, 0, 'paused'),
    step: watchAt(opening, 1, 'paused'),
    resume: watchAt(opening, 1, 'playing'),
    ended: watchAt(opening, last, 'ended'),
    first: fakeTrainingView({ ...watchAt(opening, last, 'ended'), practiceRuleDue: true }),
    back: watchAt(opening, last - 1, 'paused'),
  };
}

// ?trainingStrip=watch-four-paused, watch-turn-zero, watch-three-step, watch-zulrah-ended, etc.
type WatchFixture = `watch-${keyof typeof WATCH_EXAMPLES}-${keyof ReturnType<typeof watchStates>}`;
const watchFixtures = Object.fromEntries(
  Object.entries(WATCH_EXAMPLES).flatMap(([name, example]) =>
    Object.entries(watchStates(example)).map(([state, view]) => [`watch-${name}-${state}`, view]),
  ),
);

function checkStates() {
  const four = watchStates(WATCH_EXAMPLES.four);
  const base = fakeTrainingView({
    ...four.opening,
    title: recoveryTitle,
    transport: { ...four.opening.transport!, length: 31, captured: 31 },
    watch: {
      ...four.opening.watch!,
      teaching: {
        focus:
          'In a good cycle Olm hits you once. If he hits you twice instead of once, you need to skip a hit to get back into the cycle.',
      },
    },
  });
  const drill = {
    title: recoveryTitle,
    phase: 'live',
    actions: LIVE_ACTIONS,
    prompt: null,
    runningAttempt: 1,
  } as const;
  const fixed = watchAt(base, 26, 'paused');
  return {
    'watch-check-opening': watchAt(base, 0, 'opening'),
    'watch-check-playing': watchAt(base, 0, 'playing'),
    'watch-check-empty': watchAt(base, 1, 'paused'),
    'watch-check-attack': watchAt(base, 2, 'paused'),
    'watch-check-double': watchAt(base, 9, 'paused'),
    'watch-check-fix': watchAt(base, 14, 'paused'),
    'watch-check-rest': fixed,
    'watch-check-plain': fakeTrainingView({ ...fixed, watch: { ...fixed.watch!, study: null } }),
    'watch-check-special': fakeTrainingView({ ...watchAt(base, 2, 'paused'), check: readings.special }),
    'watch-four-check': fakeTrainingView({ ...four.paused, check: readings.rest }),
    'check-empty': fakeTrainingView({ ...drill, check: readings.empty }),
    'check-attack': fakeTrainingView({ ...drill, check: readings.attack }),
    'check-double': fakeTrainingView({ ...drill, check: readings.double }),
    'check-rest': fakeTrainingView({ ...drill, check: readings.rest }),
    'check-special': fakeTrainingView({ ...drill, check: readings.special }),
    'check-guided': fakeTrainingView({
      ...exampleHold('Run to the Turn Olm tile.'),
      title: recoveryTitle,
      check: readings.double,
    }),
    'check-review': fakeTrainingView({ ...resultFixtures['result-review'], check: readings.rest }),
  };
}
const checkFixtures = checkStates();
export type TrainingStripFixture =
  | keyof typeof FIXTURES
  | keyof typeof consoleStates
  | keyof typeof practiceFixtures
  | keyof typeof lapFixtures
  | keyof typeof resultFixtures
  | keyof typeof countFixtures
  | keyof typeof checkFixtures
  | WatchFixture;
export const TRAINING_STRIP_FIXTURES = {
  ...Object.fromEntries(Object.entries(FIXTURES).map(([key, v]) => [key, receiptFixture(v)])),
  ...consoleStates,
  ...practiceFixtures,
  ...lapFixtures,
  ...resultFixtures,
  ...countFixtures,
  ...checkFixtures,
  ...watchFixtures,
} as Record<TrainingStripFixture, TrainingSessionView>;

export function isTrainingStripFixture(value: string | null): value is TrainingStripFixture {
  return value !== null && Object.hasOwn(TRAINING_STRIP_FIXTURES, value);
}
