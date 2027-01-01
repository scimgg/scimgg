import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { PrayerType } from '../../../../types/simulation';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { memoryStorage } from '../../../__tests__/memoryStorage';
import { engineFor, itemStatsAvailable, plainEngineFor, saveArena } from '../../../__tests__/testEngine';
import { TECHS } from '../../../catalog';
import { exampleTake, runAttempt, scriptedPerformer } from '../../../driver';
import type { TakeInput, Tech } from '../../../model';
import { PerformanceCache } from '../../../performance';
import { pointerCues } from '../../../pointer';
import { TrainingSession } from '../../../session';
import { beforeTick, variationsOf, walkTo } from '../../../tech';
import { tipForCheck } from '../../../tips';
import pogwebs from '../p3-pogwebs.tech';
import { clicksTaken, followGuided, loadRoom } from './room';

const LESSONS = TECHS.filter((tech) => tech.situation.encounter === 'verzik');

const OPENING_SWING = "Click Verzik now. You'll swing before her first attack.";
const UNDER = 'From the corner, click two tiles straight under her.';
const SWING = 'Click her right after stepping under. That keeps her still.';

/** How a prompt can name a marker by its label. */
const SPOKEN: Readonly<Record<string, string>> = {
  NE: 'northeast',
  SE: 'southeast',
  SW: 'southwest',
  NW: 'northwest',
};

it('names no marker in a ground click prompt but the one it asks for', () => {
  let named = 0;
  for (const world of LESSONS.flatMap(variationsOf)) {
    const placeLabels = world.markers.pack ? undefined : world.markers.placeLabels;
    const markers = world.markers.pack
      ? world.markers.pack.markers.map(({ x, y, label }) => ({ tile: [x, y], label }))
      : world.markers.places.map((tile, index) => ({ tile, label: placeLabels?.[index] }));
    for (const { decision: prompt, input } of Object.values(exampleTake(world)).flat()) {
      if (prompt === undefined || input.kind !== 'walk') continue;
      for (const { tile, label } of markers) {
        if (!label || !new RegExp(`\\b(${label}|${SPOKEN[label] ?? label})\\b`, 'i').test(prompt)) continue;
        expect(tile, `${world.id}: "${prompt}" names ${label}`).toEqual(input.to);
        named += 1;
      }
    }
  }
  expect(named).toBeGreaterThan(0);
});

let restore: () => void;
beforeEach(() => {
  restore = saveArena();
  vi.stubGlobal('localStorage', memoryStorage());
});
afterEach(() => {
  restore();
  vi.unstubAllGlobals();
});

it(
  'passes a learner who does only what the holds ask, then pauses',
  async () => {
    if (!itemStatsAvailable()) return;
    const stats = await loadRoom();
    expect(LESSONS).not.toHaveLength(0);
    for (const lesson of LESSONS) {
      for (const [index, world] of variationsOf(lesson).entries()) {
        const host = new FakeHost(engineFor(world, stats));
        const session = new TrainingSession<FakeFrame>(lesson, host, 'guided', { pickVariation: () => index });
        await host.settle();
        const misses = new Set<string>();
        session.subscribe(() => {
          const note = session.getSnapshot().note;
          if (note && note.kind !== 'reminder') misses.add(note.text);
        });
        session.start();
        const tips = new Map<number, string | null>();
        const view = () => session.getSnapshot();
        for (let i = 0; i < 60 && view().receipts.length === 0; i++) {
          host.tickUntil(() => view().guided?.state !== 'between' || view().receipts.length > 0, 80);
          const hold = view().guided?.hold;
          if (!hold) break;
          tips.set(hold.tick, hold.tip ?? null);
          const mark = view().stepMarks?.[0];
          for (const input of session.getHeldInputs() ?? []) {
            // Prayers and the claw special are left to the learner.
            const type = input.input.kind === 'action' ? input.input.action.type : null;
            expect(type).not.toBe('protectionPrayer');
            if (type === 'specialAttackToggle') continue;
            host.learner(input.aim && mark ? walkTo(mark.step) : input.input);
          }
          expect(view().phase, hold.prompt).not.toBe('holding');
        }
        expect(view().guided?.state, lesson.id).toBe('done');
        expect([...misses], lesson.id).toEqual([]);
        expect(view().attemptEnd, lesson.id).toMatchObject({ passed: true, fight: 'paused' });
        if (lesson === pogwebs) {
          // She first attacks with the loop's second swing, so the first one has lines of its own.
          expect([39, 40, 44, 45, 59, 60].map((tick) => tips.get(tick))).toEqual([
            'Click two tiles straight under her from NE.',
            OPENING_SWING,
            UNDER,
            SWING,
            UNDER,
            SWING,
          ]);
        }
        session.exit();
      }
    }
    expect(['Scythe swing 1', 'Scythe swing 2'].map((check) => tipForCheck(pogwebs, check)?.text)).toEqual([
      OPENING_SWING,
      SWING,
    ]);
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);

it(
  'passes a learner who makes any clicks Guided takes, and goes on guiding them',
  async () => {
    if (!itemStatsAvailable()) return;
    const stats = await loadRoom();
    for (const world of LESSONS.flatMap(variationsOf)) {
      for (let turn = 1; turn <= 6; turn++) {
        const made: string[] = [];
        let elsewhere = 0;
        const { verdict, skipped } = followGuided(world, stats, (hold) => {
          const taken = clicksTaken(hold);
          // A different spread of them on each turn: 7 and 13 share no factor with most of the counts.
          const click = taken[(turn * 7 + hold.tick * 13) % taken.length];
          made.push(`${hold.tick}: ${click}`);
          if (String(click) !== String(hold.marked)) elsewhere += 1;
          return click;
        });
        const label = `${world.id}, ${world.situation.baseline.combatSeed}, clicks ${made.join('; ')}`;
        expect(verdict, label).toMatchObject({ passed: true });
        expect(skipped, label).toEqual([]);
        expect(elsewhere, label).toBeGreaterThan(0);
      }
    }
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);

it(
  'says every line of the example, each up long enough to read, with none pushed out by another',
  async () => {
    if (!itemStatsAvailable()) return;
    const stats = await loadRoom();
    for (const lesson of LESSONS) {
      const builtOn = LESSONS.find(({ id }) => id === lesson.buildsOn) ?? null;
      for (const world of variationsOf(lesson)) {
        const performance = new PerformanceCache().get(plainEngineFor(world, stats), world);
        const end = performance.frames.at(-1)!.tick;
        const said = pointerCues(world, performance, builtOn).filter(({ say }) => say);
        expect(said, world.id).not.toHaveLength(0);
        for (const { say, spoken, tellTick } of said) {
          expect(spoken, `${world.id}, tick ${tellTick}: "${say}"`).toBeTruthy();
          expect(spoken!.tick + spoken!.ticks - 1, `${world.id}: "${say}" outlasts the example`).toBeLessThanOrEqual(
            end,
          );
        }
      }
    }
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);

const PIETY: TakeInput = { kind: 'action', action: { type: 'offensivePrayer', prayer: PrayerType.Piety } };
const DIVINE_SUPER_COMBAT = 23685;

it(
  'passes every example with Piety and a divine super combat from the first tick',
  async () => {
    if (!itemStatsAvailable()) return;
    const stats = await loadRoom();
    for (const world of LESSONS.flatMap(variationsOf)) {
      const { inventory } = world.situation.baseline;
      const inventoryIndex = inventory.findIndex((item) => item?.id === DIVINE_SUPER_COMBAT);
      expect(inventoryIndex).toBeGreaterThanOrEqual(0);
      const drink: TakeInput = {
        kind: 'action',
        action: { type: 'itemAction', inventoryIndex },
      };
      for (const boosts of [[PIETY], [PIETY, drink]]) {
        const { situation } = world;
        // A lesson that opens on the fight's first tick has no lead-in to boost in.
        const leadIn = situation.throughTick > 0;
        const boosted: Tech = leadIn
          ? {
              ...world,
              situation: {
                ...situation,
                prefix: [...boosts.map((input) => beforeTick(1, input)), ...situation.prefix],
              },
            }
          : world;
        const example = scriptedPerformer(exampleTake(world), world);
        const engine = plainEngineFor(boosted, stats);
        const { verdict } = runAttempt(engine, boosted, (context) => [
          ...(!leadIn && context.nextTick === 1 ? boosts : []),
          ...example(context),
        ]);
        const label = `${world.id}, ${world.situation.baseline.combatSeed}, ${boosts.length} boosts`;
        expect(verdict, label).toMatchObject({ passed: true });
        const { prayerState, stats: levels } = engine.getState();
        expect(prayerState.activePrayers, label).toContain(PrayerType.Piety);
        expect(levels.strength.current > levels.strength.max, label).toBe(boosts.includes(drink));
      }
    }
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);
