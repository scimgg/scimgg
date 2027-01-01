import { afterEach, beforeEach, expect, it } from 'vitest';
import { isCoreEvent } from '../../../../core/events/types';
import { PLAYER_ACTOR_ID } from '../../../../core/players/playerIds';
import { VERZIK_PHASE_THREE_ID, VERZIK_TORNADO_NPC_ID } from '../../../../encounters/verzik/constants';
import { footprintDistance } from '../../../../npcs/verzik/actors';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { itemStatsAvailable, plainEngineFor, saveArena } from '../../../__tests__/testEngine';
import { guidedAnswerOf } from '../../../controls';
import { exampleTake, runAttempt, scriptedPerformer } from '../../../driver';
import type { Sample, TakeInput, Tile } from '../../../model';
import { beforeOffset, variationsOf, walkTo } from '../../../tech';
import { sameTile, swung } from '../binding';
import pogtank from '../p3-pogtank.tech';
import pogwebs from '../p3-pogwebs.tech';
import { boss, meleeRisk, tornado } from '../phase3';
import { attackTicks, loadRoom, playExample, roomClicks, shownCounts } from './room';

let restore: () => void;
beforeEach(() => {
  restore = saveArena();
});
afterEach(() => restore());

it(
  'swings every five ticks as she attacks and holds her still, from the enrage and out of the webs',
  async () => {
    if (!itemStatsAvailable()) return;
    const stats = await loadRoom();
    // The attack takes the player out on the next side, clockwise.
    const exits = [
      [7, 5],
      [5, -1],
      [-1, 1],
      [1, 7],
    ];
    for (const { lesson, at, swings } of [
      { lesson: pogtank, at: [30, 24], swings: [10, 15, 20, 25, 30, 35, 40, 45] },
      { lesson: pogwebs, at: [29, 21], swings: [41, 46, 51, 56, 61] },
    ]) {
      for (const world of variationsOf(lesson)) {
        const seen: number[] = [];
        const { verdict } = runAttempt(
          plainEngineFor(world, stats),
          world,
          scriptedPerformer(exampleTake(world), world),
          ({ sample: { tick, state, events, ...sample } }) => {
            if (tick < swings[0]) return;
            const verzik = state.npcs.find(({ id }) => id === VERZIK_PHASE_THREE_ID)!;
            expect(verzik.position, `${lesson.id}, tick ${tick}`).toEqual(at);
            if (!swung({ tick, state, events, ...sample }, VERZIK_PHASE_THREE_ID)) return;
            const [x, y] = exits[seen.length % exits.length];
            expect(state.playerPosition, `${lesson.id}, tick ${tick}`).toEqual([at[0] + x, at[1] + y]);
            seen.push(tick);
          },
        );
        expect(verdict, lesson.id).toMatchObject({ passed: true });
        expect(seen, lesson.id).toEqual(swings);
      }
    }
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);

it(
  'takes in Guided the steps under that keep the loop going on the engine, and refuses the ones the tornado follows out',
  async () => {
    if (!itemStatsAvailable()) return;
    const stats = await loadRoom();
    const [world] = variationsOf(pogtank);
    const { start, loop } = exampleTake(world);
    /** The loop's first tick, which its offsets count from. */
    const began = 6;
    const [bx, by] = [30, 24];
    const under = ([x, y]: Tile) => x >= bx && x <= bx + 6 && y >= by && y <= by + 6;
    const farEnd = (value: number, low: number) => (2 * (value - low) > 6 ? low : low + 6);
    const refused: string[] = [];
    for (const offset of [3, 8, 13, 18]) {
      const before = loop.filter((input) => input.beforeOffset < offset);
      const attack = loop.find((input) => input.beforeOffset === offset + 1)!;
      for (let x = bx; x < bx + 7; x++) {
        for (let y = by; y < by + 7; y++) {
          const click = walkTo([x, y]);
          const take = { start, loop: [...before, beforeOffset(offset, click), attack] };
          const engine = plainEngineFor(world, stats);
          const play = scriptedPerformer(take, world);
          let lands: Tile | null = null;
          let swings = false;
          // The rest of the side is run from wherever the attack comes out, as the lesson teaches.
          runAttempt(
            engine,
            world,
            (context): readonly TakeInput[] => {
              if (context.nextTick !== began + offset + 2) return play(context);
              const [px, py] = context.sample.state.playerPosition;
              return [walkTo(px < bx || px > bx + 6 ? [px, farEnd(py, by)] : [farEnd(px, bx), py])];
            },
            ({ sample }) => {
              const { tick } = sample;
              if (tick === began + offset) lands = [...sample.state.playerPosition] as [number, number];
              if (tick === began + offset + 1) swings = swung(sample, VERZIK_PHASE_THREE_ID);
            },
          );
          if (!lands || !sameTile(lands, [x, y]) || !under(lands)) continue;
          const caught = engine
            .getDamageHistory()
            .some(
              ({ source, tick }) => source === 'Verzik tornado' && tick > began + offset && tick <= began + offset + 5,
            );
          const answer = guidedAnswerOf(engine, world, { sectionId: 'loop', offset, click, expect: 'accepted' });
          const label = `offset ${offset}, ${x},${y}`;
          expect(answer.kind, label).toBe(swings && !caught ? 'accepted' : 'refused');
          if (answer.kind === 'refused') refused.push(answer.explanation);
        }
      }
    }
    expect(new Set(refused)).toEqual(new Set(["You'd come out beside the tornado. Click two tiles straight in."]));
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);

it(
  'opens on her first attack, which cannot be a melee, then goes under on 4, clicks her on 5 and runs on 1',
  async () => {
    if (!itemStatsAvailable()) return;
    const stats = await loadRoom();
    for (const world of variationsOf(pogtank)) {
      const { frames } = playExample(world, stats);
      const [run, ...clicks] = roomClicks(frames);
      const attacks = attackTicks(frames, VERZIK_PHASE_THREE_ID);
      const inRoom = ({ sample }: { sample: Sample }, npcTypeId: number) =>
        sample.state.npcs.find((npc) => npc.npcTypeId === npcTypeId)!;
      // The ticks before it are drawn, with the tornado after a player she cannot reach.
      expect([frames[0].tick, attacks[0], run.tick], world.id).toEqual([0, 5, 5]);
      expect(run.on).toEqual(pogtank.markers.places![0]);
      for (const { sample } of frames.slice(0, 5)) {
        expect(footprintDistance(boss(sample)!, sample.state.playerPosition), world.id).toBe(2);
      }

      const counts = shownCounts(world, frames);
      expect([...counts].flatMap(([tick, count]) => (count === 1 ? [tick] : []))).toEqual(attacks);
      expect(counts.get(run.tick)).toBe(1);
      expect(clicks).toHaveLength(8 * 3 - 1);
      for (const [index, { tick }] of clicks.entries()) {
        expect(counts.get(tick), `${world.id}, tick ${tick}`).toBe([4, 5, 1][index % 3]);
      }
      // The example says the tornado stays behind on one of these runs.
      for (const [index, { tick, sample }] of frames.entries()) {
        if (tick <= run.tick) continue;
        const [x, y] = sample.state.playerPosition;
        const [fromX, fromY] = frames[index - 1].sample.state.playerPosition;
        const [tornadoX, tornadoY] = inRoom({ sample }, VERZIK_TORNADO_NPC_ID).position;
        const ahead = (tornadoX - x) * (x - fromX) + (tornadoY - y) * (y - fromY);
        expect(ahead, `${world.id}, tick ${tick}`).toBeLessThan(0);
      }
    }
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);

it(
  'gets back on rhythm with one extra tick at the next corner, from a tick early on any side, but the early lap is a miss',
  async () => {
    if (!itemStatsAvailable()) return;
    const stats = await loadRoom();
    for (const world of variationsOf(pogtank)) {
      const take = exampleTake(world);
      const clicks = take.loop.filter(({ decision }) => decision !== undefined);
      // The last lap has no corner after it to wait at.
      for (let lap = 0; lap < 7; lap++) {
        const early = clicks.slice(3 * lap, 3 * lap + 3);
        const loop = take.loop
          .map((input) => (early.includes(input) ? { ...input, beforeOffset: input.beforeOffset - 1 } : input))
          .sort((a, b) => a.beforeOffset - b.beforeOffset);
        const label = `${world.situation.baseline.combatSeed}, lap ${lap + 1}`;
        const recovers = 10 + 5 * lap;
        const seen: number[] = [];
        const { verdict } = runAttempt(
          plainEngineFor(world, stats),
          world,
          scriptedPerformer({ ...take, loop }, world),
          ({ sample }) => {
            if (sample.tick <= recovers) return;
            for (const { observe, name } of [meleeRisk, tornado]) {
              expect(observe(sample, {} as never), `${label}, ${name}, tick ${sample.tick}`).toBeNull();
            }
            if (swung(sample, VERZIK_PHASE_THREE_ID)) seen.push(sample.tick);
          },
        );
        expect(seen, label).toEqual([15, 20, 25, 30, 35, 40, 45].slice(lap));
        expect(verdict, label).toMatchObject({ passed: false, evidence: meleeRisk.name, tick: recovers });
      }
    }
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);

it(
  'swings west, claws north and is back on the Scythe a swing before her first attack, as its lines say',
  async () => {
    if (!itemStatsAvailable()) return;
    const stats = await loadRoom();
    const weapons = new Map<unknown, string>([
      [pogwebs.situation.baseline.equipment.weapon, 'Scythe'],
      [13652, 'Claws'],
    ]);
    for (const world of variationsOf(pogwebs)) {
      const { frames } = playExample(world, stats);
      const swings = frames.flatMap(({ tick, sample }) => {
        const attack = sample.events.find(
          (event) => isCoreEvent(event, 'attack_started') && event.sourceId === PLAYER_ACTOR_ID,
        );
        if (!attack || !isCoreEvent(attack, 'attack_started')) return [];
        const { position, size } = sample.state.npcs.find(({ id }) => id === VERZIK_PHASE_THREE_ID)!;
        const [x, y] = sample.state.playerPosition;
        const side = x < position[0] ? 'West' : x >= position[0] + size ? 'East' : y < position[1] ? 'South' : 'North';
        return [{ tick, weapon: weapons.get(attack.weaponId), side }];
      });
      expect(swings.slice(0, 4), world.id).toEqual([
        { tick: 32, weapon: 'Scythe', side: 'West' },
        { tick: 37, weapon: 'Claws', side: 'North' },
        { tick: 41, weapon: 'Scythe', side: 'East' },
        { tick: 46, weapon: 'Scythe', side: 'South' },
      ]);
      expect(attackTicks(frames, VERZIK_PHASE_THREE_ID)[0], world.id).toBe(46);
      // No count until that attack, and Pogtank's from it on.
      const counts = shownCounts(world, frames);
      expect(Math.min(...counts.keys()), world.id).toBe(46);
      const counted = roomClicks(frames).flatMap(({ tick }) => counts.get(tick) ?? []);
      expect(counted, world.id).toEqual([1, 4, 5, 1, 4, 5, 1, 4, 5]);
    }
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);
