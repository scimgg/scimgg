// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BANDOS_DOOR_KEY } from '../../../../encounters/bandos/constants';
import { GHOST_LABEL, GHOST_REFERENCE_LABEL, GhostInputSource } from '../../../../hooks/trainingGhost';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { setStorageNamespace } from '../../../../util/storage';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { memoryStorage } from '../../../__tests__/memoryStorage';
import { engineFor, itemStatsAvailable, loadItemStats, plainEngineFor, saveArena } from '../../../__tests__/testEngine';
import { TrainingDriver } from '../../../driver';
import type { Tech, TickInput } from '../../../model';
import { NO_EXAMPLE_MOMENT, TrainingSession } from '../../../session';
import { clickObject, walkTo } from '../../../tech';
import { exampleFrameAt } from '../../../track';
import { attackSergeant, bandos, CLEANUP_ORDER, GRAARDOR, protectAgainst, SERGEANTS, type Sergeant } from '../binding';
import doorAltar from '../door-altar.tech';
import doorAltarLap from '../door-altar-lap.tech';
import { APPEARS_ON, LAP_COMPARABILITY, LAP_TICKS, lapMatch, lapsThrough, OUT_OF_STEP } from '../doorAltar';
import { GRAARDOR_DIES_ON, LAP_SEEDS, SHADOW_SEEDS, SHADOW_SERGEANT_SEEDS } from '../seeds';
import sergeants from '../sergeants.tech';
import shadow from '../shadow.tech';
import shadowCrossing from '../shadow-crossing.tech';
import shadowLap from '../shadow-lap.tech';
import {
  ATTACKED,
  FISH_GONE,
  lapInputs,
  SHADOW_COMPARABILITY,
  LAP_TICKS as SHADOW_LAP_TICKS,
  shadowMatch,
  shadowSituation,
} from '../shadowLap';
import { playInputs } from './bandosRun';

/**
 * The ghost's policies on the engine, with the game's item stats. The door-altar lessons show the
 * example only where the learner's lap is in step with it, read afresh on every sample, and never move
 * it in time. The clean-up follows the sergeant the order puts next, from the death that made him next.
 */

const WITH_ITEM_STATS = itemStatsAvailable();
let itemStats: ObjTypeLoader | null = null;
beforeAll(async () => {
  if (WITH_ITEM_STATS) itemStats = await loadItemStats();
}, REAL_CACHE_TEST_TIMEOUT_MS);
let restoreArena = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  vi.stubGlobal('localStorage', memoryStorage());
  setStorageNamespace('');
});
afterEach(() => {
  restoreArena();
  vi.unstubAllGlobals();
});

/** The tick `offset` ticks after Graardor appears. */
const at = (offset: number) => APPEARS_ON + offset;
/** What `lapMatch` says on a sample, as `kind: reason`; null where it shows the example as it is. */
const hidden = (reason: string) => `hidden: ${reason}`;
const OFF_ROUTE = hidden("You're too far from the tile for this shot.");
const REFERENCE = `reference: ${OUT_OF_STEP}`;

/** Per tick from Graardor's appearance: what the lap shows of the example, as `kind: reason`, or null where it is aligned. */
function hiddenBy(sergeantsIn: boolean, inputs: readonly TickInput[], through: number): Map<number, string | null> {
  const situation = bandos.situation({ sergeants: sergeantsIn, ...LAP_SEEDS });
  const tech = { ...doorAltarLap, situation };
  const driver = new TrainingDriver(plainEngineFor(tech, itemStats));
  driver.applySituation(tech);
  const shown = new Map<number, string | null>();
  for (let tick = 1; tick <= through; tick++) {
    for (const input of inputs) if (input.beforeTick === tick) driver.apply(input.input);
    const sample = driver.advance();
    if (sample === null) break;
    // Read during the tick, as the session asks: the sample is only valid now.
    const match = lapMatch(sample);
    if (tick >= APPEARS_ON)
      shown.set(tick - APPEARS_ON, match.kind === 'aligned' ? null : `${match.kind}: ${match.reason}`);
  }
  return shown;
}

/** The lap's inputs with those on `offsets` taken out and `extra` added. */
function edited(offsets: readonly number[], extra: readonly TickInput[] = [], through = at(48)): TickInput[] {
  return [...lapsThrough(through).filter((input) => !offsets.map(at).includes(input.beforeTick)), ...extra];
}

/** The offsets on which the example is not shown as it is, with what is said. */
const hides = (shown: Map<number, string | null>) => [...shown].filter(([, reason]) => reason !== null);

describe('the door-altar ghost', () => {
  it('is the same policy in every ranged lesson', () => {
    for (const lesson of [doorAltarLap, doorAltar]) expect(lesson.comparability).toBe(LAP_COMPARABILITY);
  });

  it.skipIf(!WITH_ITEM_STATS)(
    'shows the clean lap on every sample up to his death, with and without the sergeants',
    () => {
      for (const sergeantsIn of [false, true]) {
        // The tick he dies on in this very run (in its fourth lap): every sample before it is shown.
        const through = at(5 * LAP_TICKS);
        const situation = bandos.situation({ sergeants: sergeantsIn, ...LAP_SEEDS });
        const rows = playInputs(doorAltarLap, situation, lapsThrough(through), through, itemStats!);
        const death = rows.find((row) => row.died.includes(GRAARDOR))?.tick;
        expect(death, `sergeants ${sergeantsIn}`).toBeGreaterThan(at(3 * LAP_TICKS));
        const shown = hiddenBy(sergeantsIn, lapsThrough(death! - 1), death! - 1);
        expect(shown.size, `sergeants ${sergeantsIn}`).toBe(death! - APPEARS_ON);
        expect(hides(shown), `sergeants ${sergeantsIn}`).toEqual([]);
      }
    },
  );

  it.skipIf(!WITH_ITEM_STATS)('keeps showing it through a step off the row that still makes the shot', () => {
    // From the first A tile, out east of the row and on to the second A tile in time for its shot.
    const shown = hiddenBy(
      false,
      edited(
        [6],
        [
          { beforeTick: at(6), input: walkTo([56, 51]) },
          { beforeTick: at(7), input: walkTo([54, 54]) },
        ],
      ),
      at(30),
    );
    expect(hides(shown)).toEqual([]);
  });

  it.skipIf(!WITH_ITEM_STATS)(
    'hides it off the route and shows it on the first sample back, after the missed shot',
    () => {
      // Off to the side instead of to the second A tile, so its shot is missed, then on to Shoot-Door.
      const shown = hiddenBy(false, edited([6, 9], [{ beforeTick: at(6), input: walkTo([56, 56]) }]), at(30));
      expect(hides(shown)).toEqual([[9, OFF_ROUTE]]);
    },
  );

  it.skipIf(!WITH_ITEM_STATS)('hides it while the altar click is called off, until Graardor is back in place', () => {
    // A floor click a tick after the altar click calls it off: he steps off his anchor, then back.
    const shown = hiddenBy(false, edited([], [{ beforeTick: at(3), input: walkTo([54, 48]) }]), at(30));
    expect(hides(shown)).toEqual([
      [3, hidden('Graardor is on a different tile.')],
      [4, hidden('Graardor is on a different tile.')],
    ]);
  });

  it.skipIf(!WITH_ITEM_STATS)('hides it on a click on the wrong object, and on a skipped turnaround', () => {
    const wrong = hiddenBy(false, edited([2], [{ beforeTick: at(2), input: clickObject(BANDOS_DOOR_KEY) }]), at(8));
    expect(wrong.get(2)).toBe(hidden("You aren't targeting the altar."));
    expect(wrong.get(3)).toBe(hidden('Graardor is on a different tile.'));
    const skipped = hiddenBy(false, edited([14]), at(20));
    expect([...skipped].filter(([offset]) => offset < 14).every(([, reason]) => reason === null)).toBe(true);
    expect(skipped.get(14)).toBe(hidden("You aren't targeting the door."));
    // He gets his attack in, and from then on his attacks are not where the lap has them.
    expect(skipped.get(15)).toBe(REFERENCE);
  });

  it.skipIf(!WITH_ITEM_STATS)(
    'never moves the example to a late shot: once Graardor is out of step it is a reference only',
    () => {
      // The second A tile's shot and the click after it, a tick late each.
      const late = lapsThrough(at(48)).map((input) =>
        input.beforeTick === at(9) || input.beforeTick === at(10)
          ? { ...input, beforeTick: input.beforeTick + 1 }
          : input,
      );
      const shown = hiddenBy(false, late, at(48));
      // Up to the late shot it is the example's lap; the bow is then not ready for Shoot-Door's shot.
      expect([...shown].filter(([offset]) => offset < 12).every(([, reason]) => reason === null)).toBe(true);
      expect(shown.get(12)).toBe(hidden('Your bow is not ready for this shot.'));
      // Graardor's attacks never come back to the lap's: from then on the example is a reference only.
      expect([...shown].filter(([offset]) => offset >= 16).every(([, reason]) => reason === REFERENCE)).toBe(true);
    },
  );
});

interface GhostRow {
  /** Ticks since Graardor appeared. */
  readonly offset: number;
  readonly outOfSync: { readonly reason: string; readonly reference?: true } | null;
  readonly visible: boolean;
  readonly label: string;
  readonly speech: number;
  readonly footprints: number;
  /** The example's tick the ghost shows, while drawn. */
  readonly frame: number | null;
}

/**
 * A Drill of `lesson` with the ghost on, the learner clicking `script` by absolute tick, through tick
 * `through` or the attempt's verdict: per tick from Graardor's appearance what the ghost is given and
 * what the strip says, and every miss said.
 */
async function drill(lesson: Tech, script: readonly TickInput[], through: number) {
  const host = new FakeHost(engineFor(lesson, itemStats));
  for (const { beforeTick, input } of script) {
    host.learnerScript.set(beforeTick, [...(host.learnerScript.get(beforeTick) ?? []), input]);
  }
  const session = new TrainingSession<FakeFrame>(lesson, host, 'solo');
  const misses = new Set<string>();
  session.subscribe(() => {
    const missed = session.getSnapshot().missed;
    if (missed) misses.add(missed.reason);
  });
  await host.settle();
  session.setHelp('ghost', true);
  session.start();
  const ghost = new GhostInputSource('bandos');
  const rows: GhostRow[] = [];
  while (host.engine.currentTick < through && session.getSnapshot().phase === 'live') {
    host.tick();
    const tick = host.engine.currentTick;
    const track = session.getExampleTrack()!;
    const input = ghost.next(track, tick)!;
    if (tick < APPEARS_ON) continue;
    rows.push({
      offset: tick - APPEARS_ON,
      outOfSync: session.getSnapshot().outOfSync,
      visible: input.visible,
      label: input.label ?? GHOST_LABEL,
      speech: input.speech?.length ?? 0,
      footprints: input.footprints?.length ?? 0,
      frame: input.visible ? (exampleFrameAt(track, tick)?.tick ?? null) : null,
    });
  }
  return { rows, misses: [...misses], view: () => session.getSnapshot() };
}

const REFERENCE_VIEW = { reason: OUT_OF_STEP, reference: true };

/** Drawn as the clean example only: its body on the lap's own tick, no lines, no footprints. */
function asReference(row: GhostRow): void {
  expect(row, `offset ${row.offset}`).toMatchObject({
    outOfSync: REFERENCE_VIEW,
    visible: true,
    label: GHOST_REFERENCE_LABEL,
    speech: 0,
    footprints: 0,
  });
  // The lap's same tick, in whichever of the example's laps: never shifted, never a stale frame.
  expect((row.frame! - APPEARS_ON) % LAP_TICKS, `offset ${row.offset}`).toBe(row.offset % LAP_TICKS);
}

describe('the door-altar ghost in a Drill', () => {
  it.skipIf(!WITH_ITEM_STATS)(
    'after a skipped turnaround, plays the clean lap as a reference only, and the misses stand',
    async () => {
      const { rows, misses } = await drill(doorAltarLap, edited([14]), at(26));
      const by = (offset: number) => rows.find((row) => row.offset === offset)!;
      // Coached up to the turnaround: its lines and its next steps.
      expect(by(13)).toMatchObject({ outOfSync: null, visible: true, label: GHOST_LABEL });
      expect(by(13).speech).toBeGreaterThan(0);
      expect(by(14)).toMatchObject({
        outOfSync: { reason: "You aren't targeting the door." },
        visible: false,
      });
      // From his attack to the example's last frame (the next lap's first shot).
      const reference = rows.filter((row) => row.offset >= 15 && row.frame !== null);
      expect(reference.map((row) => row.offset)).toEqual(Array.from({ length: 11 }, (_, index) => 15 + index));
      for (const row of reference) asReference(row);
      expect(misses).toEqual(expect.arrayContaining(['You did not click the door.', 'Graardor got an attack in.']));
    },
    120_000,
  );

  it.skipIf(!WITH_ITEM_STATS)(
    'after a late shot, the same: a reference, never shifted to the late tick',
    async () => {
      const late = lapsThrough(at(26)).map((input) =>
        input.beforeTick === at(9) || input.beforeTick === at(10)
          ? { ...input, beforeTick: input.beforeTick + 1 }
          : input,
      );
      const { rows, misses } = await drill(doorAltarLap, late, at(26));
      for (const row of rows.filter((each) => each.offset >= 16 && each.frame !== null)) asReference(row);
      expect(misses.length).toBeGreaterThan(0);
    },
    120_000,
  );

  it.skipIf(!WITH_ITEM_STATS)(
    'coaches from the example again on the very tick the fight is back in step',
    async () => {
      // The altar click called off by a floor click: hidden while Graardor is off his hold tile.
      const { rows } = await drill(doorAltarLap, edited([], [{ beforeTick: at(3), input: walkTo([54, 48]) }]), at(8));
      const by = (offset: number) => rows.find((row) => row.offset === offset)!;
      expect(by(3)).toMatchObject({
        outOfSync: { reason: 'Graardor is on a different tile.' },
        visible: false,
      });
      expect(by(4)).toMatchObject({ visible: false });
      expect(by(5)).toMatchObject({ outOfSync: null, visible: true, label: GHOST_LABEL, frame: at(5) });
      expect(by(5).speech).toBeGreaterThan(0);
    },
    120_000,
  );

  it.skipIf(!WITH_ITEM_STATS)(
    'keeps the reference going into the next lap, and coaches again the tick Graardor is back in step',
    async () => {
      // The method with the door click skipped in the first lap only, and the lap played on after.
      const { rows } = await drill(doorAltar, edited([14], [], at(4 * LAP_TICKS)), at(3 * LAP_TICKS + 2));
      const by = (offset: number) => rows.find((row) => row.offset === offset)!;
      // A reference from his attack, across the second lap's start, on each lap's own tick.
      const reference = rows.filter((row) => row.offset >= 15 && row.offset < 40);
      expect(reference.map((row) => row.offset)).toContain(LAP_TICKS);
      for (const row of reference) asReference(row);
      // In this fight his next attack comes back to the lap's at the second turnaround (the sergeants
      // keep him busy); he is not on his hold tile yet on that tick, and is on the next.
      expect(by(40)).toMatchObject({
        outOfSync: { reason: 'Graardor is on a different tile.' },
        visible: false,
      });
      const coached = rows.filter((row) => row.offset >= 41);
      expect(coached.length).toBeGreaterThan(LAP_TICKS);
      for (const row of coached) {
        expect(row, `offset ${row.offset}`).toMatchObject({ outOfSync: null, visible: true, label: GHOST_LABEL });
        expect(row.speech).toBeGreaterThan(0);
        expect((row.frame! - APPEARS_ON) % LAP_TICKS, `offset ${row.offset}`).toBe(row.offset % LAP_TICKS);
      }
    },
    180_000,
  );
});

/** The sergeant first alive in the order, on the engine's own state: what `nextTarget` reads off a sample. */
function nextAlive(host: FakeHost): Sergeant | undefined {
  const { npcs } = host.engine.getState();
  return CLEANUP_ORDER.find((sergeant) => npcs.some((npc) => npc.id === SERGEANTS[sergeant].id && npc.alive));
}

function alive(host: FakeHost, sergeant: Sergeant): boolean {
  return host.engine.getState().npcs.some((npc) => npc.id === SERGEANTS[sergeant].id && npc.alive);
}

interface Shown {
  readonly tick: number;
  readonly next: Sergeant | undefined;
  readonly sectionId: string | null;
  /** The example's tick minus the learner's, while shown. */
  readonly shift: number | null;
  /** The learner's tick the part shown is counted from, while shown. */
  readonly from: number | null;
  readonly reason: string | null;
}

/**
 * The clean-up in Drill, the learner turning on each prayer and attacking each sergeant in `plan`'s
 * order, `late` ticks after Graardor's death or the planned sergeant before's: what the ghost shows on
 * every tick until the last sergeant dies, and the tick each died on.
 */
async function cleanup(
  plan: readonly Sergeant[],
  late: number,
): Promise<{ readonly shown: Shown[]; readonly died: Partial<Record<Sergeant, number>> }> {
  const host = new FakeHost(engineFor(sergeants, itemStats));
  const session = new TrainingSession<FakeFrame>(sergeants, host, 'solo');
  await host.settle();
  session.start();
  const shown: Shown[] = [];
  const died: Partial<Record<Sergeant, number>> = {};
  let step = 0;
  let due = GRAARDOR_DIES_ON + 1 + late;
  while (nextAlive(host) !== undefined && host.engine.currentTick < GRAARDOR_DIES_ON + 400) {
    if (step < plan.length && host.engine.currentTick + 1 === due) {
      host.learner(protectAgainst(plan[step]));
      host.learner(attackSergeant(plan[step]));
    }
    expect(host.tick(), 'the clock stopped').toBe(true);
    const tick = host.engine.currentTick;
    for (const sergeant of CLEANUP_ORDER)
      if (died[sergeant] === undefined && !alive(host, sergeant)) died[sergeant] = tick;
    if (step < plan.length && died[plan[step]] === tick) {
      step += 1;
      due = tick + 1 + late;
    }
    if (tick < GRAARDOR_DIES_ON) continue;
    const track = session.getExampleTrack()!;
    shown.push({
      tick,
      next: nextAlive(host),
      sectionId: track.comparable ? track.alignment.sectionId : null,
      shift: track.comparable ? track.alignment.exampleTick - track.alignment.learnerTick : null,
      from: track.comparable ? track.alignment.learnerTick : null,
      reason: track.reason,
    });
  }
  return { shown, died };
}

/**
 * On every tick: shown only as the part of the sergeant the order puts next, which is the one Guided
 * directs to (`cleanupApplies`, through the same `nextTarget`), or not at all.
 */
function followsTheOrder(shown: readonly Shown[]): void {
  for (const row of shown) {
    if (row.next === undefined) continue;
    if (row.sectionId !== null) expect(row.sectionId, `tick ${row.tick}`).toBe(row.next);
    else expect(row.reason, `tick ${row.tick}`).toBe(NO_EXAMPLE_MOMENT);
  }
}

describe('the clean-up ghost', () => {
  it.skipIf(!WITH_ITEM_STATS)(
    'follows a slow kill without running on into the next sergeant',
    async () => {
      const { shown, died } = await cleanup(CLEANUP_ORDER, 8);
      expect(Object.keys(died).sort()).toEqual([...CLEANUP_ORDER].sort());
      followsTheOrder(shown);
      // Steelwill's part shows from Graardor's death; each later part from the death that opened it.
      expect(shown.find((row) => row.tick === GRAARDOR_DIES_ON)).toMatchObject({ sectionId: 'steelwill' });
      expect(shown.find((row) => row.tick === died.steelwill)).toMatchObject({
        next: 'grimspike',
        sectionId: 'grimspike',
      });
      expect(shown.find((row) => row.tick === died.grimspike)).toMatchObject({
        next: 'strongstack',
        sectionId: 'strongstack',
      });
    },
    120_000,
  );

  it.skipIf(!WITH_ITEM_STATS)(
    'after a kill out of order, stays on the sergeant still first without starting him over',
    async () => {
      const { shown, died } = await cleanup(['grimspike', 'steelwill', 'strongstack'], 1);
      expect(died.grimspike!).toBeLessThan(died.steelwill!);
      followsTheOrder(shown);
      // Grimspike's death does not start Steelwill's part over: it still counts from Graardor's death,
      // whose frames have run out by then.
      expect(shown.find((row) => row.tick === died.grimspike)).toMatchObject({
        next: 'steelwill',
        sectionId: null,
        reason: NO_EXAMPLE_MOMENT,
      });
      const shifts = new Set(
        shown.filter((row) => row.next === 'steelwill' && row.shift !== null).map((row) => row.shift),
      );
      expect([...shifts]).toEqual([0]);
      // Steelwill's death makes Strongstack next: his part from its start.
      expect(shown.find((row) => row.tick === died.steelwill)).toMatchObject({
        next: 'strongstack',
        sectionId: 'strongstack',
      });
    },
    120_000,
  );

  it.skipIf(!WITH_ITEM_STATS)(
    'counts a part from the death that made its sergeant next, and a later death does not restart it',
    async () => {
      const { shown, died } = await cleanup(['steelwill', 'strongstack', 'grimspike'], 1);
      expect(died.strongstack!).toBeLessThan(died.grimspike!);
      followsTheOrder(shown);
      // Grimspike is next from Steelwill's death; Strongstack's leaves his part counted from there.
      expect(shown.find((row) => row.tick === died.steelwill)).toMatchObject({
        next: 'grimspike',
        sectionId: 'grimspike',
        from: died.steelwill,
      });
      const grimspike = shown.filter((row) => row.next === 'grimspike' && row.from !== null);
      expect(new Set(grimspike.map((row) => row.from))).toEqual(new Set([died.steelwill]));
      expect(shown.find((row) => row.tick === died.strongstack)).toMatchObject({ next: 'grimspike' });
    },
    120_000,
  );

  it.skipIf(!WITH_ITEM_STATS)(
    'starts the part of a sergeant made next by a death in a part not his own',
    async () => {
      // Strongstack first leaves Steelwill next; Steelwill's death then opens the third part and makes
      // Grimspike next on that very sample.
      const { shown, died } = await cleanup(['strongstack', 'steelwill', 'grimspike'], 1);
      expect(died.strongstack!).toBeLessThan(died.steelwill!);
      followsTheOrder(shown);
      expect(shown.find((row) => row.tick === died.steelwill)).toMatchObject({
        next: 'grimspike',
        sectionId: 'grimspike',
        from: died.steelwill,
      });
      // Kept from that death on, not restarted.
      const grimspike = shown.filter((row) => row.next === 'grimspike' && row.from !== null);
      expect(grimspike.length).toBeGreaterThan(1);
      expect(new Set(grimspike.map((row) => row.from))).toEqual(new Set([died.steelwill]));
    },
    120_000,
  );
});

/** The Shadow 5:0's setup and lap by absolute tick, through `laps` laps: the drop, the wait, then the route. */
function shadowInputs(laps: number): TickInput[] {
  const { prefix } = shadowSituation({ sergeants: false, ...SHADOW_SEEDS, throughTick: 2 });
  return [...prefix, ...Array.from({ length: laps }, (_, lap) => lapInputs(lap)).flat()];
}

/** Per tick from Graardor's appearance: what the Shadow lap shows of the example, as `kind: reason`, or null where aligned. */
function shadowShown(sergeantsIn: boolean, inputs: readonly TickInput[], through: number): Map<number, string | null> {
  const seeds = sergeantsIn ? SHADOW_SERGEANT_SEEDS : SHADOW_SEEDS;
  const situation = {
    ...shadowSituation({ sergeants: sergeantsIn, ...seeds, throughTick: 2 }),
    prefix: [],
    throughTick: 0,
  };
  const tech = { ...shadowLap, situation };
  const driver = new TrainingDriver(plainEngineFor(tech, itemStats));
  driver.applySituation(tech);
  const shown = new Map<number, string | null>();
  for (let tick = 1; tick <= through; tick++) {
    for (const input of inputs) if (input.beforeTick === tick) driver.apply(input.input);
    const sample = driver.advance();
    if (sample === null) break;
    const match = shadowMatch(sample);
    if (tick >= APPEARS_ON)
      shown.set(tick - APPEARS_ON, match.kind === 'aligned' ? null : `${match.kind}: ${match.reason}`);
  }
  return shown;
}

/** The Shadow lap's inputs with the one of `kind` on `offset` (from his appearance) moved to `to`, or dropped for null. */
function shadowEdited(
  offset: number,
  kind: 'walk' | 'action',
  to: number | null,
  extra: readonly TickInput[] = [],
  laps = 2,
): TickInput[] {
  return [
    ...shadowInputs(laps).flatMap((input) => {
      if (input.beforeTick !== at(offset) || input.input.kind !== kind) return [input];
      return to === null ? [] : [{ ...input, beforeTick: at(to) }];
    }),
    ...extra,
  ];
}

describe('the Shadow 5:0 ghost', () => {
  it('is the same policy in every Shadow lesson', () => {
    for (const lesson of [shadowCrossing, shadowLap, shadow]) expect(lesson.comparability).toBe(SHADOW_COMPARABILITY);
  });

  it.skipIf(!WITH_ITEM_STATS)(
    'shows the clean lap on every sample up to his death, with and without the sergeants',
    () => {
      for (const sergeantsIn of [false, true]) {
        const shown = shadowShown(sergeantsIn, shadowInputs(5), at(5 * SHADOW_LAP_TICKS));
        const dead = [...shown].find(([, reason]) => reason === hidden('Graardor is dead.'));
        // Each lesson's seed keeps him alive through two laps.
        expect(dead?.[0], `sergeants ${sergeantsIn}`).toBeGreaterThan(2 * SHADOW_LAP_TICKS);
        const before = [...shown].filter(([offset]) => offset < dead![0]);
        expect(
          before.filter(([, reason]) => reason !== null),
          `sergeants ${sergeantsIn}`,
        ).toEqual([]);
      }
    },
  );

  it.skipIf(!WITH_ITEM_STATS)(
    'hides it while the Take is not in force under him, then shows it as a reference once he attacks',
    () => {
      // A floor click onto the fish instead of the Take: he steps off the player and swings on T19.
      const shown = shadowShown(
        false,
        shadowEdited(17, 'action', null, [{ beforeTick: at(17), input: walkTo([59, 48]) }]),
        at(30),
      );
      expect([...shown].filter(([offset]) => offset < 17).every(([, reason]) => reason === null)).toBe(true);
      expect(shown.get(17)).toBe(hidden("You aren't taking the anglerfish."));
      expect(shown.get(18)).toBe(hidden("You aren't taking the anglerfish."));
      expect(
        [...shown].filter(([offset]) => offset >= 19).every(([, reason]) => reason === `reference: ${ATTACKED}`),
      ).toBe(true);
    },
  );

  it.skipIf(!WITH_ITEM_STATS)('shows it as a reference once the fish is picked up', () => {
    // The fifth attack a tick late: the Take still in force on the fifth tile picks the fish up.
    const shown = shadowShown(false, shadowEdited(21, 'action', 22), at(40));
    expect([...shown].filter(([offset]) => offset < 21).every(([, reason]) => reason === null)).toBe(true);
    expect(
      [...shown].filter(([offset]) => offset >= 21).every(([, reason]) => reason === `reference: ${FISH_GONE}`),
    ).toBe(true);
  });

  it.skipIf(!WITH_ITEM_STATS)(
    'hides it off the detour and while Graardor is not where the crossing needs him, then a reference once he attacks',
    () => {
      // Straight from the third tile to the fourth: on it two ticks early, and he swings on T17.
      const skipped = [
        ...shadowInputs(2).filter(
          (input) => !([12, 13, 14].map(at).includes(input.beforeTick) && input.input.kind === 'walk'),
        ),
        { beforeTick: at(12), input: walkTo([51, 40]) },
      ];
      const shown = shadowShown(false, skipped, at(30));
      expect([...shown].filter(([offset]) => offset < 13).every(([, reason]) => reason === null)).toBe(true);
      // Off the column on T13; on the fourth tile on T14 in reach of its attack; then, from the tell of
      // the attack whose line names the Take, Graardor is not where the crossing needs him.
      expect([13, 14, 15, 16].map((offset) => shown.get(offset))).toEqual([
        hidden("You're not on the detour tile."),
        null,
        hidden('Graardor is on a different tile.'),
        hidden('Graardor is on a different tile.'),
      ]);
      expect(
        [...shown].filter(([offset]) => offset >= 17).every(([, reason]) => reason === `reference: ${ATTACKED}`),
      ).toBe(true);
    },
  );

  it.skipIf(!WITH_ITEM_STATS)('keeps showing it through each proven detour tile, up to his death', () => {
    const variants: [string, readonly TickInput[]][] = [
      [
        'straight to (55,41) on T12',
        shadowInputs(5).flatMap((input) => {
          if (input.input.kind !== 'walk') return [input];
          const t = (input.beforeTick - APPEARS_ON) % SHADOW_LAP_TICKS;
          if (t === 13) return [];
          return t === 12 ? [{ ...input, input: walkTo([55, 41]) }] : [input];
        }),
      ],
      [
        'onto (55,40) on T13',
        shadowInputs(5).map((input) =>
          input.input.kind === 'walk' && (input.beforeTick - APPEARS_ON) % SHADOW_LAP_TICKS === 13
            ? { ...input, input: walkTo([55, 40]) }
            : input,
        ),
      ],
    ];
    for (const [name, inputs] of variants) {
      const shown = shadowShown(false, inputs, at(5 * SHADOW_LAP_TICKS));
      const dead = [...shown].find(([, reason]) => reason === hidden('Graardor is dead.'))![0];
      expect(
        [...shown].filter(([offset, reason]) => offset < dead && reason !== null),
        name,
      ).toEqual([]);
    }
  });

  it.skipIf(!WITH_ITEM_STATS)('hides it off the route, and keeps to a reference once he gets an attack in', () => {
    // East instead of to the second tile, into his reach, then back toward the third.
    const shown = shadowShown(
      false,
      shadowEdited(2, 'walk', null, [
        { beforeTick: at(2), input: walkTo([60, 54]) },
        { beforeTick: at(5), input: walkTo([54, 44]) },
      ]),
      at(12),
    );
    expect([shown.get(0), shown.get(1)]).toEqual([null, null]);
    expect([shown.get(2), shown.get(3)]).toEqual([
      hidden("You're too far from the tile for this attack."),
      hidden("You're too far from the tile for this attack."),
    ]);
    expect(
      [...shown].filter(([offset]) => offset >= 4).every(([, reason]) => reason === `reference: ${ATTACKED}`),
    ).toBe(true);
  });
});
