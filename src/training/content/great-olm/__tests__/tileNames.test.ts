// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { shownText } from '../../../__tests__/floorLabels';
import { itemStatsAvailable, loadItemStats, plainEngineFor, saveArena } from '../../../__tests__/testEngine';
import { TECHS } from '../../../catalog';
import { controlWorlds, guidedAnswerOf, type TechControls } from '../../../controls';
import { runAttempt, scriptedPerformer } from '../../../driver';
import type { Tech } from '../../../model';
import { variationsOf } from '../../../tech';
import acidControls from '../acid.controls';
import type { OlmWall } from '../binding';
import flameWallControls from '../flame-wall.controls';
import mageCycleControls from '../mage-cycle.controls';
import mageDragControls from '../mage-drag.controls';
import mageRecoverControls from '../mage-recover.controls';
import mageRepeatControls from '../mage-repeat.controls';
import mageRepeat from '../mage-repeat.tech';
import mageSplashControls from '../mage-splash.controls';
import { CYCLE_ROUTE, type MageRoute, READ_ROUTES } from '../mageCycle';
import meleeCycleControls from '../melee-cycle.controls';
import meleeRecoverControls from '../melee-recover.controls';
import meleeSetupControls from '../melee-setup.controls';
import meleeSpecialControls from '../melee-special.controls';
import meleeTurnControls from '../melee-turn.controls';
import { type OlmMethod, SPECIAL_TILE_KEYS, STANDARD_LABELS, specialTileName, tileName } from '../standardTiles';
import { floorNameAt } from './olmProof';

/**
 * What a learner reads of the methods' tiles: each named for its job in the method being taught, the
 * same on the floor and in every line, on both walls. The tile packs' own names stay keys in code and
 * search aliases, and never reach the learner. That a line names only tiles on its floor is checked for
 * every lesson (`floorLabels.test.ts`, `contract.test.ts`).
 */

const METHOD_CONTROLS: readonly TechControls[] = [
  mageDragControls,
  mageCycleControls,
  mageSplashControls,
  mageRecoverControls,
  mageRepeatControls,
  meleeTurnControls,
  meleeSpecialControls,
  meleeCycleControls,
  meleeSetupControls,
  meleeRecoverControls,
  acidControls,
  flameWallControls,
];
const METHODS = METHOD_CONTROLS.map((set) => set.tech);
const methodOf = (lesson: Tech): OlmMethod => (lesson.topic === '3:0 mage hand' ? 'mage' : 'melee');

const PACK_NAMES = /pinky|thumb|mage (back|mid|far)|mid \/ turn/i;

describe('the Olm method tiles, as a learner reads them', () => {
  it('are named for what each is for, once in a method', () => {
    const names = (method: OlmMethod) =>
      Object.fromEntries(
        STANDARD_LABELS.flatMap((tile) => (tileName(method, tile) ? [[tile, tileName(method, tile)]] : [])),
      );
    expect(names('mage')).toEqual({
      Pinky: 'Start',
      'Mage Mid / Turn': 'Second cast',
      'Mage Far': 'After a miss',
      'Third cast': 'Third cast',
    });
    expect(names('melee')).toEqual({ Pinky: 'Start', Thumb: 'Swing here', 'Mage Mid / Turn': 'Turn Olm' });
    // Tiles of one lesson each, in no pack.
    expect(SPECIAL_TILE_KEYS.map(specialTileName)).toEqual(['Step out', 'No wall here', 'Step off']);
  });

  it('are where the example makes those casts, whichever way the first cast went', () => {
    // Each cast's tile is the last one the example ran to; the splash lesson's second cast is from its prefix's.
    const castTiles = (route: MageRoute, from: string) => {
      let on = from;
      return route.steps.flatMap((step) => {
        if (step.kind === 'cast') return [on];
        on = step.to;
        return [];
      });
    };
    expect(castTiles(CYCLE_ROUTE, 'Pinky')).toEqual(['Pinky', 'Mage Mid / Turn', 'Third cast', 'Pinky']);
    for (const branch of ['across', 'middle'] as const) {
      expect(castTiles(READ_ROUTES[branch], 'Mage Mid / Turn')[0], branch).toBe('Third cast');
    }
    // Only a missed first cast goes by Mage Far.
    const onto = (route: MageRoute) => route.steps.flatMap((step) => (step.kind === 'move' ? [step.to] : []));
    expect(onto(READ_ROUTES.middle)).toContain('Mage Far');
    for (const route of [CYCLE_ROUTE, READ_ROUTES.across]) expect(onto(route)).not.toContain('Mage Far');
  });

  // The 5-tick mage hand's keep their own pack's labels, which are what it teaches (`standardTiles.test.ts`).
  it('show the pack names in no string of any other Olm lesson', () => {
    const lessons = TECHS.filter((lesson) => lesson.situation.encounter === 'great_olm');
    expect(lessons).toEqual(expect.arrayContaining(METHODS));
    for (const lesson of lessons.filter(({ id }) => !id.startsWith('olm-shadow-'))) {
      const strings = variationsOf(lesson).flatMap((world) => shownText({ ...lesson, ...world }));
      expect(strings).toContain(lesson.title);
      expect(
        strings.filter((text) => PACK_NAMES.test(text)),
        lesson.id,
      ).toEqual([]);
    }
  });

  it('are the same on the floor and in the text, on both walls', () => {
    for (const lesson of METHODS) {
      const method = methodOf(lesson);
      const worlds = variationsOf(lesson);
      expect(new Set(worlds.map((world) => world.setup))).toEqual(new Set(['east', 'west']));
      for (const world of worlds) {
        const wall = world.setup as OlmWall;
        const at = `${lesson.id}, ${wall}`;
        const floor = world.placeLabels ?? [];
        const under = new Map(world.places?.map((tile, index) => [`${tile}`, floor[index]]));
        for (const tile of world.places ?? []) expect(under.get(`${tile}`), at).toBe(floorNameAt(method, wall, tile));
        // Every run names the tile it goes to, but for the third cast's: any tile on that way does.
        for (const { input, decision } of world.sections.flatMap((section) => section.example)) {
          if (input.kind !== 'walk') continue;
          const name = under.get(`${input.to}`);
          expect(name, at).toBeDefined();
          expect(decision, at).toContain(
            name === 'Start'
              ? 'back to the start'
              : name === 'Third cast'
                ? 'back toward the start'
                : `the ${name} tile`,
          );
        }
      }
    }
  });

  it('mark the same tiles whether the first cast hits or splashes', () => {
    for (const wall of ['east', 'west']) {
      const markers = variationsOf(mageRepeat)
        .filter((world) => world.setup === wall)
        .map(({ places, placeLabels }) => ({ places, placeLabels }));
      expect(markers).toHaveLength(2);
      expect(markers[1]).toEqual(markers[0]);
      expect(markers[0].placeLabels).toContain('After a miss');
    }
  });
});

const WITH_ITEM_STATS = itemStatsAvailable();

describe.skipIf(!WITH_ITEM_STATS)('what a miss or a refused click says, on the engine with the game item stats', () => {
  let itemStats: ObjTypeLoader | null = null;
  beforeAll(async () => {
    itemStats = await loadItemStats();
  }, REAL_CACHE_TEST_TIMEOUT_MS);
  let restoreArena = () => {};
  beforeEach(() => {
    restoreArena = saveArena();
  });
  afterEach(() => restoreArena());

  for (const set of METHOD_CONTROLS) {
    it(
      `${set.tech.id}: never says a pack name`,
      () => {
        const said: string[] = [];
        const runs = set.controls.flatMap((control) =>
          controlWorlds(set, control).map((world) => ({ control, world })),
        );
        for (const { control, world } of runs) {
          const engine = plainEngineFor(world, itemStats);
          if ('guidedAnswer' in control) {
            const answer = guidedAnswerOf(engine, world, control.guidedAnswer, control.take);
            if (answer.kind === 'refused') said.push(answer.explanation);
            if (answer.kind === 'not-held') said.push(answer.reason);
            continue;
          }
          const attempt = runAttempt(engine, world, scriptedPerformer(control.take, world));
          if (!attempt.verdict.passed) said.push(attempt.verdict.evidence, attempt.verdict.reason);
          said.push(...attempt.cycles.flatMap((cycle) => shownText(cycle.report?.missed ?? [])));
        }
        expect(said.length).toBeGreaterThan(0);
        expect(said.filter((text) => PACK_NAMES.test(text))).toEqual([]);
      },
      REAL_CACHE_TEST_TIMEOUT_MS,
    );
  }
});
