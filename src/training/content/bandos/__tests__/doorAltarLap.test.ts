// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getPresetById } from '../../../../data/tilePackPresets';
import { BandosEncounter } from '../../../../encounters/bandos/BandosEncounter';
import { BANDOS_MIDDLE_ROW } from '../../../../encounters/bandos/constants';
import { BANDOS_APPEARANCE_KEY } from '../../../../encounters/bandos/controls';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { placesOf } from '../../../__tests__/floorLabels';
import { itemStatsAvailable, loadItemStats, saveArena } from '../../../__tests__/testEngine';
import { TECHS } from '../../../catalog';
import type { TickInput } from '../../../model';
import { clickObject } from '../../../tech';
import { bandos } from '../binding';
import doorAltarLap from '../door-altar-lap.tech';
import { APPEARS_ON, LAP, LAP_TICKS, lapsThrough, ROW_TILES, rowLabels, SHOT_TICKS, STOPS } from '../doorAltar';
import { LAP_SEEDS } from '../seeds';
import { playInputs, type Row } from './bandosRun';

/**
 * The route every door-altar lesson teaches, proved on the engine with the game's item stats: the
 * floor clicks between the objects play exactly the lap the encounter's own tests pin with altar
 * clicks northbound (`src/encounters/bandos/__tests__/fixtures/bandosScenarios.ts`, the clean lap):
 * the same tile and the same Graardor every tick, a shot every four ticks from the six marked tiles,
 * held under both crossings, and no attack from him.
 */

const WITH_ITEM_STATS = itemStatsAvailable();
let itemStats: ObjTypeLoader | null = null;
beforeAll(async () => {
  if (WITH_ITEM_STATS) itemStats = await loadItemStats();
}, REAL_CACHE_TEST_TIMEOUT_MS);
let restoreArena = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => restoreArena());

/** Two laps and the first shot of the third. */
const THROUGH = APPEARS_ON + 2 * LAP_TICKS + 1;
const ALTAR = clickObject('bandos-altar');

/** The encounter tests' reference lap: the altar clicked from both A tiles too. */
function altarNorthbound(inputs: readonly TickInput[]): TickInput[] {
  const northbound = new Set([LAP[1].moveOffset, LAP[2].moveOffset]);
  return inputs.map((input) =>
    northbound.has((input.beforeTick - APPEARS_ON) % LAP_TICKS) ? { ...input, input: ALTAR } : input,
  );
}

const at = (rows: readonly Row[], since: number) => rows.find((row) => row.tick === APPEARS_ON + since)!;
const shots = (rows: readonly Row[]) =>
  rows.filter((row) => row.shot).map((row) => ({ since: row.tick - APPEARS_ON, tile: row.player }));

describe('the door-altar route', () => {
  it("is the Wiki's middle row in lap order, as the tile pack marks it: up the A tiles, down the D tiles", () => {
    const pack = getPresetById('bandos_altar_door_middle_row');
    expect(pack?.markers.map((marker) => [marker.x, marker.y])).toEqual(ROW_TILES);
    expect(STOPS.map((stop) => stop.tile)).toEqual([0, 2, 4, 5, 3, 1].map((index) => BANDOS_MIDDLE_ROW[index].tile));
    expect(STOPS.map((stop) => stop.shot)).toEqual([
      'opening shot',
      'second shot',
      'third shot',
      'fourth shot',
      'fifth shot',
      'sixth shot',
    ]);
    expect(STOPS.map((_, index) => BANDOS_MIDDLE_ROW[[0, 2, 4, 5, 3, 1][index]].label)).toEqual([
      'Shoot-Altar',
      'A',
      'A',
      'Shoot-Door',
      'D',
      'D',
    ]);
  });

  it('labels each lesson’s places with what the player does after the shot there, every lap', () => {
    expect(rowLabels(ROW_TILES)).toEqual(['Click altar', 'To altar', 'To door', 'To altar', 'To door', 'Click door']);
    // The route's own move from each tile: the object it clicks, or the end of the row it runs toward.
    for (const step of LAP) {
      const [label] = rowLabels([step.stop.tile]);
      if (step.move.kind === 'object') expect(label).toBe(`Click ${step.move.object}`);
      else expect(label).toBe(step.to.tile[1] > step.stop.tile[1] ? 'To door' : 'To altar');
    }
    for (const id of ['bandos-run-under', 'bandos-door-altar-lap', 'bandos-door-altar']) {
      const lesson = TECHS.find((candidate) => candidate.id === id)!;
      const { places, placeLabels } = placesOf(lesson);
      expect(places.length, id).toBeGreaterThan(0);
      expect(placeLabels, id).toEqual(rowLabels(places));
    }
    expect(() => rowLabels([[53, 42]])).toThrow('[53, 42] is not a tile of the altar-door middle row');
  });

  it('clicks the objects at the ends and the next marked tile in between, a tick after each shot', () => {
    expect(LAP.map((step) => (step.move.kind === 'object' ? step.move.object : 'floor'))).toEqual([
      'altar',
      'floor',
      'floor',
      'door',
      'floor',
      'floor',
    ]);
    expect(LAP.map((step) => [step.shotOffset, step.moveOffset])).toEqual(
      [0, 1, 2, 3, 4, 5].map((index) => [1 + SHOT_TICKS * index, 2 + SHOT_TICKS * index]),
    );
    for (const step of LAP) {
      if (step.move.kind === 'floor') expect(step.input).toEqual({ kind: 'walk', to: step.to.tile });
    }
  });
});

describe.skipIf(!WITH_ITEM_STATS)('the floor-first lap on the engine, with the game item stats', () => {
  for (const sergeants of [false, true]) {
    const room = sergeants ? 'with the sergeants' : 'with Graardor alone';
    const situation = bandos.situation({ sergeants, ...LAP_SEEDS });

    it(`plays the reference lap tick for tick, ${room}`, () => {
      const floorFirst = playInputs(doorAltarLap, situation, lapsThrough(THROUGH), THROUGH, itemStats!);
      const reference = playInputs(doorAltarLap, situation, altarNorthbound(lapsThrough(THROUGH)), THROUGH, itemStats!);
      expect(floorFirst).toHaveLength(THROUGH);
      for (const [index, row] of floorFirst.entries()) {
        const other = reference[index];
        expect({ tick: row.tick, player: row.player, graardor: row.graardor, shot: row.shot }).toEqual({
          tick: other.tick,
          player: other.player,
          graardor: other.graardor,
          shot: other.shot,
        });
      }
    });

    it(`shoots every four ticks from the six marked tiles and takes no attack, ${room}`, () => {
      const rows = playInputs(doorAltarLap, situation, lapsThrough(THROUGH), THROUGH, itemStats!);
      const expected = Array.from({ length: 2 * 6 + 1 }, (_, shot) => ({
        since: 1 + SHOT_TICKS * shot,
        tile: STOPS[shot % 6].tile,
      }));
      expect(shots(rows.filter((row) => row.tick >= APPEARS_ON))).toEqual(expected);
      expect(rows.filter((row) => row.bossAttack)).toEqual([]);
      expect(rows.every((row) => row.graardorAlive || row.tick < APPEARS_ON)).toBe(true);
    });

    it(`holds him in place under both crossings, the object click in force, ${room}`, () => {
      const rows = playInputs(doorAltarLap, situation, lapsThrough(THROUGH), THROUGH, itemStats!);
      for (const lap of [0, 1]) {
        const since = (offset: number) => at(rows, lap * LAP_TICKS + offset);
        // K12's and the video's anchors (facts spec, The clean lap on video).
        for (const offset of [2, 3, 4, 5, 6]) expect(since(offset).graardor).toEqual([54, 44]);
        for (const offset of [14, 15, 16, 17, 18]) expect(since(offset).graardor).toEqual([54, 52]);
        expect([since(2).pending, since(3).pending]).toEqual(['bandos-altar', 'bandos-altar']);
        expect([since(14).pending, since(15).pending]).toEqual(['bandos-door', 'bandos-door']);
        // The floor in between holds nothing: no object click is in force there.
        for (const offset of [6, 7, 8, 10, 11, 18, 19, 20, 22, 23]) expect(since(offset).pending).toBeNull();
      }
    });

    it(`lands each move on its tile before the next shot, where the lesson's checks look for it, ${room}`, () => {
      const rows = playInputs(doorAltarLap, situation, lapsThrough(THROUGH), THROUGH, itemStats!);
      const arrivals = LAP.map((step) => {
        const first = rows.find(
          (row) =>
            row.tick > APPEARS_ON + step.moveOffset - 1 &&
            row.player[0] === step.to.tile[0] &&
            row.player[1] === step.to.tile[1],
        );
        return first === undefined ? null : first.tick - APPEARS_ON;
      });
      // Six tiles at a run are three ticks, three tiles two: each before the shot four ticks after the last.
      expect(arrivals).toEqual([4, 8, 11, 16, 20, 23]);
      for (const [index, step] of LAP.entries()) expect(arrivals[index]).toBeLessThan(step.shotOffset + SHOT_TICKS);
    });
  }

  it('holds whichever tick the sergeants arrive on, zero to four ticks after him (policy 6)', () => {
    const offsets = new Map<number, number>();
    for (let seed = 1; offsets.size < 5 && seed < 200; seed++) {
      const encounter = new BandosEncounter(undefined, seed);
      const offset = encounter.sergeantSpawnTick - encounter.bossSpawnTick;
      if (!offsets.has(offset)) offsets.set(offset, seed);
    }
    expect([...offsets.keys()].sort()).toEqual([0, 1, 2, 3, 4]);
    for (const [offset, seed] of offsets) {
      const situation = bandos.situation({ sergeants: true, encounterSeed: seed, combatSeed: seed });
      const rows = playInputs(doorAltarLap, situation, lapsThrough(THROUGH), THROUGH, itemStats!);
      expect(rows.find((row) => row.sergeantSpawnTick !== null)?.sergeantSpawnTick, `seed ${seed}`).toBe(
        APPEARS_ON + offset,
      );
      const alive = rows.filter((row) => row.graardorAlive);
      expect(
        alive.filter((row) => row.bossAttack),
        `seed ${seed}`,
      ).toEqual([]);
      expect(
        shots(alive).map((shot) => shot.since),
        `seed ${seed}`,
      ).toEqual(shots(alive).map((_, shot) => 1 + SHOT_TICKS * shot));
    }
  });

  it("leaves Graardor alive through the lessons' two laps with the sergeants, and he dies in the fourth", () => {
    const situation = bandos.situation({ sergeants: true, ...LAP_SEEDS });
    const through = APPEARS_ON + 4 * LAP_TICKS;
    const rows = playInputs(doorAltarLap, situation, lapsThrough(through), through, itemStats!);
    const death = rows.find((row) => row.died.includes('bandos-graardor'))!.tick - APPEARS_ON;
    expect(death).toBeGreaterThan(2 * LAP_TICKS + 1);
    expect(Math.floor(death / LAP_TICKS)).toBe(3);
    expect(rows.find((row) => row.sergeantSpawnTick !== null)?.sergeantSpawnTick).toBe(APPEARS_ON + 4);
  });
});

describe("the no-attack promise's reach", () => {
  it('is made only for his usual spawn tile, which every Graardor lesson pins', () => {
    const lessons = TECHS.filter((tech) => tech.situation.encounter === 'bandos');
    expect(lessons.length).toBeGreaterThan(0);
    for (const lesson of lessons) {
      expect(lesson.situation.baseline.mechanics?.[BANDOS_APPEARANCE_KEY], lesson.id).toBe('spawn');
    }
    // Every line a learner reads before or while playing that promises he cannot attack names the tile.
    const menu = bandos.trainingMenu;
    const texts = [
      // A payoff is read with its intro under it, which holds its condition.
      ...Object.values(menu.topics).map(({ payoff, intro }) => `${payoff} ${intro}`),
      menu.summary,
      menu.intro,
      ...lessons.flatMap((lesson) => [
        lesson.about ?? '',
        ...(lesson.tips ?? []).map((tip) => tip.text),
        ...lesson.sections.flatMap(({ example }) => example.map(({ say }) => say ?? '')),
      ]),
    ];
    const promises = texts.filter((text) =>
      /can't attack|cannot attack|never attacks|no attack|without (letting|giving) \w+ (an )?attack/i.test(text),
    );
    expect(promises.length).toBeGreaterThan(0);
    for (const text of promises) expect(text).toMatch(/usual tile/);
  });
});
