import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../../core/rng';
import type { Coordinate } from '../../../types/simulation';
import {
  clearSolAttacks,
  createSolAttackState,
  launchSolAttack,
  launchSolSpecial,
  type SolAttackPhase,
  specialChance,
} from '../attackScheduler';
import { SPECIAL_MIN_REGULARS } from '../constants';
import { octantToward, solAimToward } from '../solAttacks';

describe('Sol footprint-aware spear aim', () => {
  const position: Coordinate = [10, 20];
  const centre: Coordinate = [12, 22];

  it.each([
    {
      direction: 'north',
      targets: [
        [10, 25],
        [14, 25],
        [10, 26],
        [14, 26],
        [10, 30],
        [14, 30],
      ],
    },
    {
      direction: 'south',
      targets: [
        [10, 19],
        [14, 19],
        [10, 18],
        [14, 18],
        [10, 14],
        [14, 14],
      ],
    },
    {
      direction: 'east',
      targets: [
        [15, 20],
        [15, 24],
        [16, 20],
        [16, 24],
        [20, 20],
        [20, 24],
      ],
    },
    {
      direction: 'west',
      targets: [
        [9, 20],
        [9, 24],
        [8, 20],
        [8, 24],
        [4, 20],
        [4, 24],
      ],
    },
  ] satisfies {
    direction: string;
    targets: Coordinate[];
  }[])('aims $direction at both inclusive face ends, adjacent and further away', ({ direction, targets }) => {
    for (const target of targets) expect(solAimToward(position, target), `target ${target}`).toBe(direction);
  });

  it.each([
    { target: [15, 25], direction: 'north-east' },
    { target: [9, 25], direction: 'north-west' },
    { target: [15, 19], direction: 'south-east' },
    { target: [9, 19], direction: 'south-west' },
  ] satisfies { target: Coordinate; direction: string }[])('keeps the true corner diagonal $direction at $target', ({
    target,
    direction,
  }) => expect(solAimToward(position, target)).toBe(direction));

  it('preserves center/inside behavior and the octant fallback outside both axes', () => {
    for (let x = 10; x <= 14; x++) {
      for (let y = 20; y <= 24; y++) {
        expect(solAimToward(position, [x, y])).toBe(octantToward(centre, [x, y]));
      }
    }
    expect(solAimToward(position, centre)).toBe('south');
    for (const target of [
      [15, 30],
      [9, 14],
      [20, 25],
      [4, 19],
    ] satisfies Coordinate[]) {
      expect(solAimToward(position, target)).toBe(octantToward(centre, target));
    }
  });

  it.each([
    { target: [12, 22], direction: 'south' },
    { target: [8, 20], direction: 'west' },
    { target: [16, 24], direction: 'east' },
    { target: [14, 26], direction: 'north' },
    { target: [10, 18], direction: 'south' },
    { target: [14, 25], direction: 'north-east' },
    { target: [10, 25], direction: 'north-west' },
    { target: [14, 19], direction: 'south-east' },
    { target: [10, 19], direction: 'south-west' },
  ] satisfies {
    target: Coordinate;
    direction: string;
  }[])('leaves generic octant aim $direction at $target unchanged', ({ target, direction }) =>
    expect(octantToward(centre, target)).toBe(direction));
});

describe('triple cooldown', () => {
  it.each([
    { phase: 0, long: false, cooldown: 12 },
    { phase: 1, long: false, cooldown: 12 },
    { phase: 2, long: false, cooldown: 11 },
    { phase: 3, long: true, cooldown: 12 },
    { phase: 5, long: true, cooldown: 12 },
  ] as const)('acts again $cooldown ticks after a phase $phase triple', ({ phase, long, cooldown }) => {
    const state = createSolAttackState(0);
    expect(launchSolSpecial(state, 'triple', { tick: 100, phase })).toMatchObject({ kind: 'triple', long });
    expect(state.nextAttackTick).toBe(100 + cooldown);
  });
});

describe('special selection', () => {
  it.each([
    { phase: 1, chances: [0, 0, 0, 0, 0.18, 0.23, 0.28, 0.32, 0.32] },
    { phase: 2, chances: [0, 0, 0, 0, 0.18, 0.23, 0.28, 0.32, 0.32] },
    { phase: 3, chances: [0, 0, 0, 0.18, 0.23, 0.28, 0.32, 0.32, 0.32] },
    { phase: 4, chances: [0, 0, 0.18, 0.23, 0.28, 0.32, 0.32, 0.32, 0.32] },
    { phase: 5, chances: [0, 0, 0.18, 0.23, 0.28, 0.32, 0.32, 0.32, 0.32] },
  ] as const)('ramps the phase $phase special chance from its minimum spacing', ({ phase, chances }) => {
    expect(specialChance(null, phase)).toBe(0);
    expect(chances.map((_, g) => specialChance(g, phase))).toEqual(chances.map((x) => expect.closeTo(x, 10)));
  });

  /** Seeded slot stream through the production launcher, recording each slot's spacing and kind. */
  function simulate(phase: SolAttackPhase, slots: number, seed: number) {
    const state = createSolAttackState(0);
    state.forceSpearNext = false;
    const random = mulberry32(seed);
    const records: { readonly g: number | null; readonly kind: string }[] = [];
    for (let slot = 0; slot < slots; slot++) {
      const g = state.regularsSinceSpecial;
      records.push({
        g,
        kind: launchSolAttack(state, { tick: slot * 20, phase, random, grappleAvailable: true }).kind,
      });
      clearSolAttacks(state);
    }
    return records;
  }

  const isSpecial = (kind: string) => kind !== 'regular';
  const rate = (records: readonly { readonly kind: string }[]) =>
    records.filter(({ kind }) => isSpecial(kind)).length / records.length;

  it.each([1, 2, 3, 4, 5] as const)('reaches but never undercuts the minimum spacing in phase %i', (phase) => {
    const specials = simulate(phase, 4_000, 0x5011 + phase).filter(({ kind }) => isSpecial(kind));
    expect(Math.min(...specials.map(({ g }) => g ?? -1))).toBe(SPECIAL_MIN_REGULARS[phase]);
  });

  it('splits specials evenly between grapples and triples below 75%', () => {
    const specials = simulate(2, 40_000, 0x5011).filter(({ kind }) => isSpecial(kind));
    const grappleShare = specials.filter(({ kind }) => kind === 'grapple').length / specials.length;
    expect(grappleShare).toBeGreaterThan(0.47);
    expect(grappleShare).toBeLessThan(0.53);
  });

  it('uses no specials above 90% HP and only triples above 75%', () => {
    expect(simulate(0, 2_000, 1).filter(({ kind }) => isSpecial(kind))).toEqual([]);
    const above75 = simulate(1, 4_000, 2);
    expect(rate(above75)).toBeGreaterThan(0.12);
    expect(above75.some(({ kind }) => kind === 'grapple')).toBe(false);
  });
});
