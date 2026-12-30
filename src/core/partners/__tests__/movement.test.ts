import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../constants';
import { type NpcBounds, playerMoveAutopath, playerMoveToNpc } from '../../movement';
import { LOOK_AHEAD_TICKS, MAX_PATHS, MovementChooser, type MovementPlan, type TileOutcome } from '../movement';
import type { PartnerSelf, Tile } from '../view';
import { BOSS, viewWith } from './partnerFixtures';

const arena = getArenaConfig();
const unbounded = getArenaAllowUnboundedFallback();
beforeEach(() => setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true));
afterEach(() => setArenaConfig(arena, unbounded));

const HIT: TileOutcome = { hits: 1, maxDamage: 20 };
const HOLD = { kind: 'hold' };

function choose(plan: Partial<MovementPlan>, self: Partial<PartnerSelf> = {}) {
  return new MovementChooser().choose(viewWith(self), BOSS, { outcome: () => null, distaste: () => 0, ...plan });
}

/** On tick 100, a hazard covering the partner's tile on `on` and nothing else. */
const underfoot = (on: number): MovementPlan['outcome'] => {
  return (tick, [x, y]) => (tick === on && x === 10 && y === 10 ? HIT : null);
};

describe('when a click can still answer a hazard', () => {
  it('cannot change the tile the next tick checks first, so it does not waste a step on it', () => {
    expect(choose({ outcome: underfoot(101) })).toEqual(HOLD);
  });

  it('changes the tile checked the tick after that', () => {
    expect(choose({ outcome: underfoot(102) }).kind).toBe('walk');
  });

  it('waits when a later step does as well and this one would cost an attack', () => {
    expect(choose({ outcome: underfoot(103) }, { nextAttackTick: 101 })).toEqual(HOLD);
  });

  it('does not click while a bind or stun holds it', () => {
    for (const attack of [true, false]) {
      const next = { move: false, attack, inputs: true };
      expect(choose({ outcome: underfoot(102) }, { next })).toEqual(HOLD);
    }
  });
});

describe('what it puts first', () => {
  it('surviving, over taking fewer hits', () => {
    // Where the partner stands after tick 101 decides it: west takes two small hits, east one of 99.
    const outcome: MovementPlan['outcome'] = (tick, _held, { heldAfter }) => {
      if (tick !== 104) return null;
      return heldAfter(101)[0] > 10 ? { hits: 1, maxDamage: 99 } : { hits: 2, maxDamage: 10 };
    };
    const plan = { outcome, aimedAfter: [101] };
    expect(choose(plan, { hp: 99 })).toEqual(HOLD);
    const step = choose(plan, { hp: 100 });
    expect(step.kind === 'walk' && step.to[0] > 10).toBe(true);
  });

  it('the lighter of two hits it cannot avoid, over attacking', () => {
    // Holding, and attacking, takes the heavier one.
    const outcome: MovementPlan['outcome'] = (tick, [, y]) =>
      tick === 102 ? { hits: 1, maxDamage: y === 10 ? 46 : 20 } : null;
    expect(choose({ outcome }, { nextAttackTick: 101 }).kind).toBe('walk');
  });

  it('attacking, over standing somewhere better', () => {
    const plan = { distaste: ([x]: readonly [number, number]) => Math.abs(x - 11) };
    // The attack is ready on the next tick: it goes first, and the step follows in the delay.
    expect(choose(plan, { nextAttackTick: 101 })).toEqual(HOLD);
    expect(choose(plan, { nextAttackTick: 105 }).kind).toBe('walk');
  });

  it('a tile that takes a tick off the attack delay, when it costs nothing', () => {
    const outcome: MovementPlan['outcome'] = (tick, [x, y]) =>
      tick === 102 && x === 10 && y === 11 ? { hits: 0, maxDamage: 0, attackSpeedup: 1 } : null;
    expect(choose({ outcome }, { nextAttackTick: 105 })).toEqual({ kind: 'walk', to: [10, 11] });
    expect(choose({ outcome }, { nextAttackTick: 101 })).toEqual(HOLD);
  });
});

describe('a hazard that follows it', () => {
  /** Every tile it starts a tick on burns from then on, and `also` whatever it does wherever it has been. */
  const trail = (also: (tick: number, held: readonly [number, number]) => TileOutcome | null) => {
    let asked = 0;
    const plan: Partial<MovementPlan> = {
      atLeast: (tick, held) => also(tick, held),
      outcome: (tick, held, { heldAfter }) => {
        asked += 1;
        const own = also(tick, held);
        for (let after = 101; after < tick - 1; after++) {
          const [x, y] = heldAfter(after);
          if (x === held[0] && y === held[1])
            return { hits: 1 + (own?.hits ?? 0), maxDamage: 5 + (own?.maxDamage ?? 0) };
        }
        return own;
      },
      aimedAfter: [101, 102, 103, 104, 105, 106, 107, 108],
    };
    return { plan, asked: () => asked };
  };

  it('is not run from for a hit that nothing avoids', () => {
    const { plan, asked } = trail((tick) => (tick === 106 ? HIT : null));
    const step = choose(plan, { nextAttackTick: 200 });
    const guided = asked();
    expect(choose({ ...plan, atLeast: undefined }, { nextAttackTick: 200 })).toEqual(step);
    // Looking everywhere asks about every path there is, a second search on top of the first; knowing better, almost none.
    expect(asked() - guided).toBeGreaterThan(5 * guided);
  });

  it('does not keep it from a way out, however far', () => {
    // Two steps a tick, begun at once: 14 tiles by the time it comes.
    const { plan } = trail((tick, [x]) => (tick === 108 && x < 24 ? HIT : null));
    expect(choose(plan, { nextAttackTick: 101 })).toEqual({ kind: 'walk', to: [12, expect.any(Number)] });
  });

  it('does not keep it from the way it lives, over the one with fewer hits', () => {
    const { plan } = trail((tick, [x]) => {
      if (tick === 102) return x > 10 ? null : { hits: 1, maxDamage: 10 };
      if (tick === 103) return x > 10 ? null : { hits: 1, maxDamage: 10 };
      return tick === 104 && x > 4 ? { hits: 1, maxDamage: 99 } : null;
    });
    const step = choose(plan, { nextAttackTick: 101, hp: 60 });
    expect(step.kind === 'walk' && step.to[0]).toBe(8);
  });
});

describe('a job of its own', () => {
  /** Meant to be on column 13 or further east as tick `on` begins. */
  const meantToBeEast =
    (on: number, also: MovementPlan['outcome'] = () => null): MovementPlan['outcome'] =>
    (tick, held, trail) =>
      tick === on && held[0] < 13 ? { hits: 0, maxDamage: 0, missed: 1 } : also(tick, held, trail);
  const eastward = (step: ReturnType<typeof choose>) => step.kind === 'walk' && step.to[0] > 10;

  it('is worth an attack, begun as late as it can be', () => {
    expect(eastward(choose({ outcome: meantToBeEast(103) }, { nextAttackTick: 101 }))).toBe(true);
    expect(choose({ outcome: meantToBeEast(106) }, { nextAttackTick: 101 })).toEqual(HOLD);
  });

  it('is found however many paths attack instead', () => {
    // Far enough that every path which attacks on the way is nearer the front of the search.
    const outcome: MovementPlan['outcome'] = (tick, [x]) =>
      tick === 108 && x < 24 ? { hits: 0, maxDamage: 0, missed: 1 } : null;
    const distaste = ([x]: readonly [number, number]) => Math.abs(x - 24);
    expect(eastward(choose({ outcome, distaste }, { nextAttackTick: 101 }))).toBe(true);
  });

  it('is never worth a hit', () => {
    const outcome = meantToBeEast(103, (tick, [x]) => (tick === 102 && x > 10 ? HIT : null));
    expect(eastward(choose({ outcome }, { nextAttackTick: 101 }))).toBe(false);
  });
});

it('may prefer a tile for some ticks and not others', () => {
  const awayUntil = (until: number) => ({
    distaste: ([x]: readonly [number, number], tick: number) => (tick < until ? Math.abs(x - 10) : Math.abs(x - 14)),
  });
  expect(choose(awayUntil(101), { nextAttackTick: 200 }).kind).toBe('walk');
  expect(choose(awayUntil(120), { nextAttackTick: 200 })).toEqual(HOLD);
});

describe('of the many paths a tick leads to', () => {
  const EVERY_TICK = [101, 102, 103, 104, 105, 106, 107, 108];

  it.each([
    ['meeting on the same tiles', undefined],
    ['each with a history of its own', EVERY_TICK],
  ])('takes the first tried of equally good ones, %s', (_how, aimedAfter) => {
    // Off this tile on the next tick, by any step at all: the one to the south-west is tried first.
    const plan = { outcome: underfoot(102), aimedAfter };
    expect(choose(plan, { nextAttackTick: 200 })).toEqual({ kind: 'walk', to: [9, 9] });
  });

  /** Far to the east: from the third tick on there are more ways to run there than the search goes on with. */
  const eastward = ([x]: Tile) => 3 * Math.abs(x - 40);

  it('asks about no more than it goes on with, when none is hurt', () => {
    let asked = 0;
    const outcome = () => {
      asked += 1;
      return null;
    };
    choose({ outcome, distaste: eastward, aimedAfter: EVERY_TICK }, { nextAttackTick: 200 });
    // The tile it is on, and then on each tick the best, with the one hurt least.
    expect(asked).toBeLessThanOrEqual(1 + LOOK_AHEAD_TICKS * (MAX_PATHS + 1));
  });

  it('looks among more of them for a tick off the attack delay, in a plan that has any', () => {
    // Three runs to the north, the last of them turning back west.
    const outcome = (tick: number, [x, y]: Tile): TileOutcome => {
      const spared = tick === 104 && x === 12 && y === 16;
      return { hits: 0, maxDamage: 0, attackSpeedup: spared ? 1 : 0 };
    };
    const step = choose({ outcome, distaste: eastward, aimedAfter: EVERY_TICK }, { nextAttackTick: 110 });
    expect(step).toEqual({ kind: 'walk', to: [12, 12] });
  });
});

describe('what the next tick allows', () => {
  it('does not approach the target while bound', () => {
    // Three tiles short of the boss with a melee weapon: which tiles does the search think it holds on 102?
    const heldOn102 = (move: boolean) => {
      const held = new Set<string>();
      const outcome: MovementPlan['outcome'] = (tick, tile) => {
        if (tick === 102) held.add(tile.join());
        return null;
      };
      choose({ outcome }, { tile: [10, 11], attackRange: 1, next: { move, attack: true, inputs: true } });
      return held;
    };
    expect([...heldOn102(false)]).toEqual(['10,11']);
    expect(heldOn102(true)).toContain('10,13');
  });

  it('does not count a swing it cannot make', () => {
    const plan = { distaste: ([x]: readonly [number, number]) => Math.abs(x - 11) };
    // The ready attack goes first and the step follows; with no attack to be had, the step costs nothing.
    expect(choose(plan, { nextAttackTick: 101 })).toEqual(HOLD);
    const next = { move: true, attack: false, inputs: true };
    expect(choose(plan, { nextAttackTick: 101, next }).kind).toBe('walk');
  });
});

describe("the partner's own reach and delay", () => {
  it('attacks diagonally with a weapon that reaches there', () => {
    // Off the boss's south-west corner, with the tiles a step to its side would take covered on 102.
    const outcome: MovementPlan['outcome'] = (tick, tile) =>
      tick === 102 && ['9,15', '10,14'].includes(tile.join()) ? HIT : null;
    const corner = { tile: [9, 14], attackRange: 1, nextAttackTick: 101 } as const;
    expect(choose({ outcome }, { ...corner, meleeReach: 'diagonal' })).toEqual(HOLD);
    expect(choose({ outcome }, { ...corner, meleeReach: 'cardinal' }).kind).toBe('walk');
  });

  it('expects nothing more from a speedup the running delay already had', () => {
    const outcome: MovementPlan['outcome'] = (tick, [x, y]) =>
      tick === 102 && x === 10 && y === 11 ? { hits: 0, maxDamage: 0, attackSpeedup: 1 } : null;
    expect(choose({ outcome }, { nextAttackTick: 105, attackSpeedup: 0 }).kind).toBe('walk');
    expect(choose({ outcome }, { nextAttackTick: 105, attackSpeedup: 1 })).toEqual(HOLD);
  });
});

describe('a cheap path that would not survive what comes later', () => {
  /**
   * East takes one hit of 60, west two of 10, and between them is lethal; then everyone takes 50. With
   * 99 HP only west lives, though until the last hit it looks the worse of the two.
   */
  const outcome: MovementPlan['outcome'] = (tick, [x]) => {
    if (tick === 102) return x >= 12 ? { hits: 1, maxDamage: 60 } : { hits: 1, maxDamage: x <= 8 ? 10 : 200 };
    if (tick === 103) return x <= 10 ? { hits: 1, maxDamage: 10 } : null;
    return tick === 109 ? { hits: 1, maxDamage: 50 } : null;
  };
  const choice = () => choose({ outcome }, { nextAttackTick: 200 });

  it('gives way when both lead to the same tiles', () => {
    // One row of five tiles: every tile either path can end on, the other can too.
    const walkableTiles = new Set(['8,10', '9,10', '10,10', '11,10', '12,10']);
    const bounds = { minX: 0, maxX: 63, minY: 0, maxY: 63, width: 64, height: 64 };
    setArenaConfig({ bounds, walkableTiles, collisionMap: null });
    expect(choice()).toEqual({ kind: 'walk', to: [8, 10] });
  });

  it('gives way when there are more cheap paths than the search keeps', () => {
    const step = choice();
    expect(step.kind === 'walk' && step.to[0]).toBe(8);
  });
});

describe('of paths that each click on the same tile', () => {
  const LETHAL = { hits: 1, maxDamage: 200 };
  /** One row of tiles, where all but some have to be left at once, and then everyone must be back on the first. */
  function chooseAndReturn(first: (x: number) => TileOutcome | null, also: Partial<MovementPlan>) {
    const walkableTiles = new Set(['8,10', '9,10', '10,10', '11,10', '12,10']);
    const bounds = { minX: 0, maxX: 63, minY: 0, maxY: 63, width: 64, height: 64 };
    setArenaConfig({ bounds, walkableTiles, collisionMap: null });
    const outcome: MovementPlan['outcome'] = (tick, [x]) => {
      if (tick === 102) return first(x);
      if (tick === 103) return x === 10 ? null : LETHAL;
      return tick === 109 ? { hits: 1, maxDamage: 50 } : null;
    };
    return choose({ outcome, ...also }, { nextAttackTick: 200 });
  }

  it('goes on with one that ranks lower but was hurt less', () => {
    // East takes one hit of 60, west two of 10: only west lives through the 50 at the end.
    const first = (x: number) =>
      x === 12 ? { hits: 1, maxDamage: 60 } : x === 8 ? { hits: 2, maxDamage: 20 } : LETHAL;
    expect(chooseAndReturn(first, {})).toEqual({ kind: 'walk', to: [8, 10] });
  });

  it('goes on with one that ranks lower but runs across nothing on the way', () => {
    // East is the better place, but the way back from there burns.
    const first = (x: number) => (x === 12 || x === 9 ? null : LETHAL);
    const crossing: MovementPlan['crossing'] = (tick, [x]) => (tick === 102 && x === 11 ? HIT : null);
    const distaste = ([x]: Tile) => (x === 9 ? 5 : 0);
    expect(chooseAndReturn(first, { distaste })).toEqual({ kind: 'walk', to: [12, 10] });
    expect(chooseAndReturn(first, { distaste, crossing })).toEqual({ kind: 'walk', to: [9, 10] });
  });
});

describe('a long run to safety', () => {
  it.each([
    2, 3, 4, 5, 6, 7,
  ])('is begun in time when it takes %i ticks, though every attack is lost on the way', (ticks) => {
    // The tile held as the hazard comes is the one the last of them leaves it on.
    const safe = 10 + 2 * ticks;
    const outcome: MovementPlan['outcome'] = (tick, [x]) =>
      tick === 101 + ticks && x < safe ? { hits: 1, maxDamage: 200 } : null;
    const step = choose({ outcome }, { nextAttackTick: 101 });
    expect(step.kind === 'walk' && step.to[0]).toBe(12);
  });
});

describe('a target out of reach', () => {
  const melee = { attackRange: 1, nextAttackTick: 101 };

  it('is not walked to from the only safe tile', () => {
    const outcome: MovementPlan['outcome'] = (tick, [x, y]) =>
      tick === 102 && !(x === 10 && y === 10) ? { hits: 1, maxDamage: 200 } : null;
    expect(choose({ outcome }, melee)).toEqual({ kind: 'walk', to: [10, 10] });
    expect(choose({}, melee)).toEqual(HOLD);
  });

  describe('when the way out begins by staying', () => {
    // Every tile but this one kills on 102, and this one with the rest of the west on 105.
    const lethal = { hits: 1, maxDamage: 200 };
    const outcome = (tick: number, [x, y]: Tile): TileOutcome | null =>
      (tick === 102 && !(x === 10 && y === 10)) || (tick === 105 && x < 16) ? lethal : null;

    it.each([
      ['looking everywhere', {}],
      ['knowing what no path is spared', { atLeast: outcome }],
    ])('stays, then runs, %s', (_how, also) => {
      let tile: Tile = [10, 10];
      const steps: string[] = [];
      for (let tick = 100; tick < 104; tick++) {
        expect(outcome(tick + 1, tile)).toBeNull();
        const view = { ...viewWith({ ...melee, tile }), tick };
        const step = new MovementChooser().choose(view, BOSS, { outcome, distaste: () => 0, ...also });
        // What a hold comes to: the attack walks into reach.
        tile = step.kind === 'walk' ? step.to : playerMoveToNpc([...tile], [...BOSS.tile], BOSS.size, true).position;
        steps.push(tile.join());
      }
      expect(steps[0]).toBe('10,10');
      expect(outcome(105, tile)).toBeNull();
    });

    it('goes on attacking from there with a weapon that reaches, or held where it is', () => {
      for (const also of [{}, { atLeast: outcome }]) {
        expect(choose({ outcome, ...also }, { ...melee, attackRange: 10 })).toEqual(HOLD);
        const next = { move: false, attack: true, inputs: true };
        expect(choose({ outcome, ...also }, { ...melee, next })).toEqual(HOLD);
      }
    });
  });

  it('is walked to around what stands in the way', () => {
    // Two tiles short of the boss's side, with only the straight way in burning on 102.
    const outcome: MovementPlan['outcome'] = (tick, [x, y]) => (tick === 102 && !(x === 10 && y === 14) ? HIT : null);
    const south = { ...melee, tile: [10, 12] } as const;
    expect(choose({ outcome }, south)).toEqual(HOLD);
    const obstacleAt = () => ({ minX: 9, minY: 13, maxX: 11, maxY: 13 });
    expect(playerMoveToNpc([10, 12], [10, 15], BOSS.size, true, obstacleAt()).position).not.toEqual([10, 14]);
    // Nothing gets there now, and the search does not take the attack to.
    const held = new Set<string>();
    const seen: MovementPlan['outcome'] = (tick, tile) => {
      if (tick === 102) held.add(tile.join());
      return null;
    };
    choose({ outcome: seen, obstacleAt }, south);
    expect(held).not.toContain('10,14');
  });

  it('is walked to where it will be, not where it is', () => {
    // Beside it now; once it has moved off, attacking it leads onto the hazard.
    const beside = { ...melee, tile: [10, 14] } as const;
    const outcome: MovementPlan['outcome'] = (tick, [, y]) => (tick === 102 && y > 14 ? HIT : null);
    expect(choose({ outcome }, beside)).toEqual(HOLD);
    expect(choose({ outcome, npcAt: () => [10, 20] }, beside).kind).toBe('walk');
  });
});

describe('an obstacle that is there for a while', () => {
  const block: NpcBounds = { minX: 11, minY: 8, maxX: 14, maxY: 12 };
  const TICKS = [101, 102, 103, 104, 105, 106, 107, 108];

  /** Every tick of moving the search considers: its start, the tile run through and its end. */
  function considered(plan: Partial<MovementPlan>, self: Partial<PartnerSelf>) {
    const moves = new Map<string, { tick: number; from: Tile; through: Tile | null; to: Tile }>();
    const outcome: MovementPlan['outcome'] = (tick, to, { heldAfter, passedOn }) => {
      if (tick === 101) return null;
      const move = { tick: tick - 1, from: heldAfter(tick - 2), through: passedOn(tick - 1), to };
      moves.set(JSON.stringify(move), move);
      return null;
    };
    choose({ outcome, aimedAfter: TICKS, ...plan }, self);
    return [...moves.values()];
  }

  it.each([
    ['comes', (tick: number) => tick >= 104],
    ['goes', (tick: number) => tick < 104],
    ['comes and goes', (tick: number) => tick >= 103 && tick < 106],
  ])('is walked around on just the ticks it is there when it %s', (_when, there) => {
    const obstacleAt = (tick: number) => (there(tick) ? block : undefined);
    // Beside it, at its corner, and where it appears around the character; at a target on its far side.
    for (const tile of [
      [10, 10],
      [10, 7],
      [12, 10],
      [14, 12],
    ] as const) {
      for (const attackRange of [1, 10]) {
        const moves = considered({ obstacleAt }, { tile, attackRange, nextAttackTick: 101 });
        expect(new Set(moves.map(({ tick }) => tick)).size).toBeGreaterThan(5);
        for (const { tick, from, through, to } of moves) {
          const routes = [
            playerMoveAutopath([...from], [...to], true, obstacleAt(tick)),
            playerMoveToNpc([...from], [...BOSS.tile], BOSS.size, true, obstacleAt(tick)),
          ].map(({ position, stepTiles }) => ({ to: position, through: stepTiles.length > 1 ? stepTiles[0] : null }));
          expect(routes, `${from} to ${to} on ${tick}`).toContainEqual({ to, through });
        }
      }
    }
  });

  it('is left in time, and gone through as soon as it is gone', () => {
    // Everything west of its far side burns on 104: five tiles off, so it takes all three ticks to get there.
    const outcome: MovementPlan['outcome'] = (tick, [x]) => (tick === 104 && x < 15 ? HIT : null);
    const from = { nextAttackTick: 101 };
    const wall = { ...block, minY: 0, maxY: 63 };
    const until = (last: number) => (tick: number) => (tick <= last ? wall : undefined);
    const hits: number[] = [];
    for (const last of [100, 101]) {
      let tile: Tile = [10, 10];
      for (let tick = 100; tick < 103; tick++) {
        const view = { ...viewWith({ ...from, tile }), tick };
        const step = new MovementChooser().choose(view, BOSS, { outcome, distaste: () => 0, obstacleAt: until(last) });
        if (step.kind === 'walk')
          tile = playerMoveAutopath([...tile], [...step.to], true, until(last)(tick + 1)).position;
      }
      if (outcome(104, tile, { heldAfter: () => tile, passedOn: () => null })) hits.push(last);
    }
    expect(hits).toEqual([101]);
  });

  it('is known by the tiles it covers, not by the object that says so', () => {
    const burning: MovementPlan['outcome'] = (tick, [x]) => (tick === 102 && x < 12 ? HIT : null);
    const said = { minX: 11, minY: 0, maxX: 11, maxY: 63 };
    const plan = { outcome: burning, obstacleAt: () => said };
    const from = { nextAttackTick: 200 };
    expect(choose(plan, from)).toEqual(HOLD);
    // The same object, moved off.
    said.minX = 20;
    said.maxX = 20;
    expect(choose(plan, from).kind).toBe('walk');
    said.minX = 11;
    said.maxX = 11;
    expect(choose(plan, from)).toEqual(HOLD);
    expect(choose({ outcome: burning }, from).kind).toBe('walk');
  });
});

describe('something that hurts whoever runs across it', () => {
  /** Everything west of column 12 burns on 102, two steps from here. */
  const outcome = (tick: number, [x]: Tile): TileOutcome | null => (tick === 102 && x < 12 ? HIT : null);
  const searches = [
    ['looking everywhere', {}],
    ['knowing what no path is spared', { atLeast: outcome }],
  ] as const;

  it.each(searches)('is run around, %s', (_how, also) => {
    const crossing: MovementPlan['crossing'] = (tick, [x, y]) => (tick === 101 && x === 11 && y !== 11 ? HIT : null);
    const step = choose({ outcome, crossing, ...also }, { nextAttackTick: 200 });
    if (step.kind !== 'walk') throw new Error('it stayed');
    expect(step.to[0]).toBe(12);
    expect(playerMoveAutopath([10, 10], [...step.to], true).stepTiles[0]).toEqual([11, 11]);
  });

  it.each(searches)('is run across to be spared worse, and not for as much, %s', (_how, also) => {
    const across = (maxDamage: number) => {
      const crossing: MovementPlan['crossing'] = (_tick, [x]) => (x === 11 ? { hits: 1, maxDamage } : null);
      return choose({ outcome, crossing, ...also }, { nextAttackTick: 200 });
    };
    expect(across(5)).toEqual({ kind: 'walk', to: [12, expect.any(Number)] });
    expect(across(20)).toEqual(HOLD);
  });

  it('counts on the way to the target as well', () => {
    const south = { attackRange: 1, nextAttackTick: 101, tile: [10, 12] } as const;
    const route = playerMoveToNpc([10, 12], [...BOSS.tile], BOSS.size, true).stepTiles;
    expect(route).toHaveLength(2);
    expect(choose({}, south)).toEqual(HOLD);
    const crossing: MovementPlan['crossing'] = (_tick, tile) => (tile.join() === route[0].join() ? HIT : null);
    expect(choose({ crossing }, south).kind).toBe('walk');
  });
});

describe('an attack that must not leave from where it stands', () => {
  const ready = { nextAttackTick: 101 };
  const here = { kind: 'walk', to: [10, 10] };

  it('is called off once it is ready, and not before', () => {
    const mayAttack = () => false;
    expect(choose({ mayAttack }, ready)).toEqual(here);
    expect(choose({ mayAttack }, { nextAttackTick: 102 })).toEqual(HOLD);
  });

  it('is made from the nearest tile it may be, or waited for', () => {
    const east = choose({ mayAttack: (_tick, [x]) => x > 11 }, ready);
    expect(east).toEqual({ kind: 'walk', to: [12, expect.any(Number)] });
    // Allowed here again before anywhere else can be reached.
    expect(choose({ mayAttack: (tick, [x]) => tick > 101 || x > 30 }, ready)).toEqual(here);
  });

  it('is not walked up to the target for either', () => {
    const south = { ...ready, attackRange: 1, tile: [10, 12] } as const;
    expect(choose({}, south)).toEqual(HOLD);
    expect(choose({ mayAttack: () => false }, south).kind).toBe('walk');
  });

  it('is called off as well where standing still is the way out of a hazard', () => {
    // Every tile but this one kills on 102, and this one with the rest of the west on 105.
    const outcome = (tick: number, [x, y]: Tile): TileOutcome | null =>
      (tick === 102 && !(x === 10 && y === 10)) || (tick === 105 && x < 16) ? { hits: 1, maxDamage: 200 } : null;
    for (const also of [{}, { atLeast: outcome }]) {
      expect(choose({ outcome, ...also }, ready)).toEqual(HOLD);
      expect(choose({ outcome, mayAttack: () => false, ...also }, ready)).toEqual(here);
    }
  });
});

it('sees that a hazard still to be aimed will follow it', () => {
  // Aimed at the tile held after tick 101, hitting that tile on 104: anywhere is as good on 101, and it must leave after.
  const outcome: MovementPlan['outcome'] = (tick, held, { heldAfter }) => {
    if (tick !== 104) return null;
    const [x, y] = heldAfter(101);
    return held[0] === x && held[1] === y ? HIT : null;
  };
  expect(choose({ outcome, aimedAfter: [101] }, { nextAttackTick: 200 })).toEqual(HOLD);
});

it('reads only ticks the path covers', () => {
  expect(() => choose({ outcome: (_tick, _held, { heldAfter }) => (heldAfter(99) ? null : null) })).toThrow(RangeError);
  // What it ran through to get where it starts is not the path's own.
  expect(() => choose({ outcome: (_tick, _held, { passedOn }) => (passedOn(100) ? null : null) })).toThrow(RangeError);
});

it('says which tile a run goes through, whether to a clicked tile or at the target', () => {
  /** The tiles run through on 101 by the tile held after it. */
  const passed = (self: Partial<PartnerSelf>) => {
    const through = new Map<string, Set<string>>();
    const outcome: MovementPlan['outcome'] = (tick, held, { heldAfter, passedOn }) => {
      if (tick === 102 && heldAfter(101) !== held) throw new Error('not the tile held');
      if (tick === 102) through.set(held.join(), (through.get(held.join()) ?? new Set()).add(String(passedOn(101))));
      return null;
    };
    choose({ outcome, aimedAfter: [101] }, self);
    return (tile: string) => [...(through.get(tile) ?? [])];
  };
  const inReach = passed({});
  expect(inReach('12,10')).toEqual(['11,10']);
  expect(inReach('8,8')).toEqual(['9,9']);
  expect(inReach('11,10')).toEqual(['null']);
  expect(inReach('10,10')).toEqual(['null']);
  // From here the way to the boss's side ends where a click could, by another tile.
  const route = playerMoveToNpc([13, 11], BOSS.tile as [number, number], BOSS.size, true);
  const atBoss = passed({ tile: [13, 11], attackRange: 1 });
  expect(route.stepTiles).toHaveLength(2);
  expect(atBoss(route.position.join())).toContain(route.stepTiles[0].join());
});

it('forgets where it could walk when the floor changes in place', () => {
  const walkableTiles = new Set(['9,10', '10,10', '11,10']);
  const bounds = { minX: 0, maxX: 63, minY: 0, maxY: 63, width: 64, height: 64 };
  setArenaConfig({ bounds, walkableTiles, collisionMap: null });
  const plan = { outcome: (tick: number, [x]: Tile) => (tick === 102 && x < 12 ? HIT : null) };
  expect(choose(plan, { nextAttackTick: 200 })).toEqual(HOLD);
  walkableTiles.add('12,10');
  expect(choose(plan, { nextAttackTick: 200 })).toEqual({ kind: 'walk', to: [12, 10] });
});
