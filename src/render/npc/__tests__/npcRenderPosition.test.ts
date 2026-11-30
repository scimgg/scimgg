import { describe, expect, it } from 'vitest';
import type { Coordinate } from '../../../types/simulation';
import {
  heldNpcPosition,
  interpolateNpcPosition,
  type NpcMove,
  npcCrawlProgress,
  npcMovementHoldSettledCycle,
} from '../npcRenderPosition';

const npc = (previousPosition: Coordinate, position: Coordinate, movementPath?: Coordinate[]) => ({
  previousPosition,
  position,
  ...(movementPath ? { movementPath } : {}),
});

describe('interpolateNpcPosition', () => {
  const crawl = {
    ...npc([5, 6], [5, 6]),
    crawlMovement: { from: [5, 5] as Coordinate, to: [5, 6] as Coordinate, startTick: 10 },
  };

  it.each([
    { tick: 10, fraction: 0, y: 5 },
    { tick: 10, fraction: 0.5, y: 5.25 },
    { tick: 11, fraction: 0, y: 5.5 },
    { tick: 11, fraction: 0.5, y: 5.75 },
    { tick: 12, fraction: 0, y: 6 },
    { tick: 20, fraction: 1, y: 6 },
    { tick: 9, fraction: 0, y: 5 },
  ])('samples crawl statelessly at $tick + $fraction', ({ tick, fraction, y }) => {
    expect(interpolateNpcPosition(crawl, fraction, tick)).toEqual([5, y]);
    expect(npcCrawlProgress(crawl, fraction, tick)).toBe(y - 5);
  });

  it('ignores relocated crawl metadata and preserves no-clock compatibility', () => {
    expect(interpolateNpcPosition({ ...crawl, position: [8, 8], previousPosition: [8, 8] }, 0.5, 11)).toEqual([8, 8]);
    expect(interpolateNpcPosition(crawl, 0.5)).toEqual([5, 6]);
    expect(npcCrawlProgress({ ...crawl, position: [8, 8] }, 0, 11)).toBeNull();
  });

  // B:2364 sim tiles: a warband archer runs (27,37) west to (26,37), then north-west to (25,38).
  it.each([
    { fraction: 0, expected: [27, 37] },
    { fraction: 0.5, expected: [26, 37] },
    { fraction: 0.75, expected: [25.5, 37.5] },
    { fraction: 1, expected: [25, 38] },
  ])('follows each step of a run at fraction $fraction', ({ fraction, expected }) => {
    const run = npc(
      [27, 37],
      [25, 38],
      [
        [26, 37],
        [25, 38],
      ],
    );
    expect(interpolateNpcPosition(run, fraction)).toEqual(expected);
  });

  it.each([
    { reason: 'no movementPath', path: undefined },
    { reason: 'a one-step path', path: [[25, 38]] as Coordinate[] },
    {
      reason: 'a path that does not end on the position',
      path: [
        [26, 37],
        [25, 37],
      ] as Coordinate[],
    },
  ])('slides straight from the previous tile with $reason', ({ path }) => {
    expect(interpolateNpcPosition(npc([27, 37], [25, 38], path), 0.5)).toEqual([26, 37.5]);
  });

  it('keeps a stationary NPC on its tile', () => {
    expect(interpolateNpcPosition(npc([5, 5], [5, 5]), 0.5)).toEqual([5, 5]);
  });
});

describe('heldNpcPosition', () => {
  // The Minotaur's spawn clip (seq 10845) runs 150 cycles from its add tick; the server walks it
  // one tile east a tick from add+1.
  const spawnTick = 100;
  const hold = { spawnTick, endCycle: spawnTick * 30 + 150 };
  function walkingEast(throughTick: number): Map<number, NpcMove> {
    const route = new Map<number, NpcMove>([[spawnTick, npc([10, 10], [10, 10])]]);
    for (let tick = spawnTick + 1; tick <= throughTick; tick++) {
      route.set(tick, npc([10 + tick - spawnTick - 1, 10], [10 + tick - spawnTick, 10]));
    }
    return route;
  }
  const at = (cycle: number) => {
    const tick = Math.floor(cycle / 30);
    return heldNpcPosition(hold, walkingEast(tick), cycle, tick);
  };

  it('holds the NPC on its spawn tile from its first step until the clip ends', () => {
    expect(at(3029)).toBeNull();
    for (let cycle = 3030; cycle < 3150; cycle++) expect(at(cycle)).toEqual({ position: [10, 10], moving: false });
  });

  it('then replays the route at catch-up speed, a tile every 16 cycles', () => {
    expect(at(3158)).toEqual({ position: [10.5, 10], moving: true });
    expect(at(3166)).toEqual({ position: [11, 10], moving: true });
    expect(at(3182)).toEqual({ position: [12, 10], moving: true });
    expect(at(3278)?.position).toEqual([18, 10]);
  });

  it('hands back to the server route once it catches up, and is never ahead of it', () => {
    // 3030 + (c - 3150) * 1.875 = c at c = 3287 1/7.
    expect(at(3287)).not.toBeNull();
    expect(at(3288)).toBeNull();
    for (let cycle = 3000; cycle < 3400; cycle++) {
      const held = at(cycle);
      if (held) expect(held.position[0]).toBeLessThanOrEqual(cycle / 30 - 91);
    }
    expect(npcMovementHoldSettledCycle(hold)).toBeGreaterThan(3287);
    expect(at(Math.ceil(npcMovementHoldSettledCycle(hold)))).toBeNull();
  });

  it('changes nothing for a clip that ends before the first step (the shaman, 30 cycles)', () => {
    const short = { spawnTick, endCycle: spawnTick * 30 + 30 };
    for (let cycle = 3000; cycle < 3200; cycle++) {
      const tick = Math.floor(cycle / 30);
      expect(heldNpcPosition(short, walkingEast(tick), cycle, tick)).toBeNull();
    }
  });

  it('freezes where the route first moves when that is later than the spawn tick', () => {
    // Stands still on 101 and only sets off on 102.
    const route = new Map<number, NpcMove>([
      [spawnTick, npc([10, 10], [10, 10])],
      [101, npc([10, 10], [10, 10])],
    ]);
    for (let tick = 102; tick <= 105; tick++) route.set(tick, npc([10 + tick - 102, 10], [11 + tick - 102, 10]));
    expect(heldNpcPosition(hold, route, 3100, 103)).toEqual({ position: [10, 10], moving: false });
    // Route cycle 3060 + 16 * 1.875 = 3090: the end of tick 102's step.
    expect(heldNpcPosition(hold, route, 3166, 105)?.position).toEqual([11, 10]);
  });

  it.each([
    { reason: 'a missing tick (first seen mid-hold)', edit: (route: Map<number, NpcMove>) => route.delete(101) },
    {
      reason: 'a discontinuous tick',
      edit: (route: Map<number, NpcMove>) => route.set(103, npc([20, 20], [21, 20])),
    },
    { reason: 'a relocation', edit: (route: Map<number, NpcMove>) => route.set(104, npc([13, 10], [16, 10])) },
  ])('leaves the NPC on the server route after $reason', ({ edit }) => {
    const route = walkingEast(104);
    edit(route);
    expect(heldNpcPosition(hold, route, 3140, 104)).toBeNull();
  });

  it('spends no catch-up time on ticks the NPC stood still', () => {
    // One step on 101, standing 102-105, the next step on 106 (queued at cycle 3180).
    const route = new Map<number, NpcMove>([
      [spawnTick, npc([10, 10], [10, 10])],
      [101, npc([10, 10], [11, 10])],
    ]);
    for (let tick = 102; tick <= 105; tick++) route.set(tick, npc([11, 10], [11, 10]));
    route.set(106, npc([11, 10], [12, 10]));
    expect(heldNpcPosition(hold, route, 3158, 105)).toEqual({ position: [10.5, 10], moving: true });
    expect(heldNpcPosition(hold, route, 3166, 105)).toBeNull();
    expect(heldNpcPosition(hold, route, 3195, 106)).toBeNull();
  });

  it('follows a run through its corner tile', () => {
    const route = new Map<number, NpcMove>([
      [spawnTick, npc([10, 10], [10, 10])],
      [
        101,
        npc(
          [10, 10],
          [11, 11],
          [
            [11, 10],
            [11, 11],
          ],
        ),
      ],
    ]);
    for (let tick = 102; tick <= 105; tick++) route.set(tick, npc([11, 11], [11, 11]));
    // Route cycle 3045 is halfway through tick 101's two steps: on the corner tile.
    expect(heldNpcPosition(hold, route, 3158, 105)?.position).toEqual([11, 10]);
  });
});
