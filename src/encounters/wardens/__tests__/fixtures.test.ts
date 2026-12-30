import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../../core/rng';
import {
  TOA_AMBROSIA_USES,
  TOA_KERIS_SUN_USES,
  WARDENS_BOLT_HITS,
  WARDENS_BOLT_REPEATS,
  WARDENS_EDGE_CORNER_SHADOWS,
  WARDENS_FALL_BEATS,
  WARDENS_FALLEN_TILE_OBJECTS,
  WARDENS_FALLING_TILE_PUSHES,
  WARDENS_FIRST_PHANTOM_ATTACKS,
  WARDENS_FIRST_TICK_SPREAD,
  WARDENS_FIRST_WAVES_SHADOWS,
  WARDENS_HELD_OUT_SHADOW_COUNTS,
  WARDENS_INSANITY_FIRST_PHANTOM_ATTACKS,
  WARDENS_INSANITY_SHADOW_COUNTS,
  WARDENS_KILLS,
  WARDENS_LAST_ROW_SHADOWS,
  WARDENS_OPEN_VOID_OBJECTS,
  WARDENS_ORDERED_SHADOWS,
  WARDENS_PATH_ROCK_HITS,
  WARDENS_ROCK_HITS,
  WARDENS_SECOND_INSANITY_FIRST_PHANTOM_ATTACKS,
  WARDENS_SECOND_INSANITY_SHADOW_COUNTS,
  WARDENS_SHADOW_COUNTS,
  WARDENS_ZEBAK_HITS,
  WARDENS_ZEBAK_STYLE_CHANGES,
} from './fixtures/wardensCapture';

/**
 * The rules of docs/encounters/wardens-facts-spec.md, written out here on their own so that the recorded
 * numbers test the document and not the simulator's code.
 */

/** The nine rows by y: the first and last x of each. */
const ROWS: Readonly<Record<number, readonly [number, number]>> = {
  37: [28, 36],
  38: [27, 37],
  39: [26, 38],
  40: [25, 39],
  41: [24, 40],
  42: [23, 41],
  43: [22, 42],
  44: [22, 42],
  45: [22, 42],
};
const isFloor = (x: number, y: number) => ROWS[y] !== undefined && x >= ROWS[y][0] && x <= ROWS[y][1];

/** One object for a tile, whichever zones it is in: the simulated waves compare tiles by identity. */
const TILES = new Map<number, [number, number]>();
function tileAt(x: number, y: number): [number, number] {
  const tile = TILES.get(100 * y + x) ?? [x, y];
  TILES.set(100 * y + x, tile);
  return tile;
}

/**
 * The 38 zones in the order they are walked, each the floor tiles of a 3x3 square. The six on the floor's
 * sloping edges leave out their outer corner, the tile of the top row with no floor south of it.
 */
const ZONES = (
  [
    [43, 22, 40],
    [41, 22, 40],
    [39, 24, 38],
    [37, 26, 36],
    [36, 28, 34],
  ] as const
).flatMap(([y, first, last]) =>
  Array.from({ length: (last - first) / 2 + 1 }, (_, i) => {
    const tiles: [number, number][] = [];
    for (let dx = 0; dx < 3; dx++) {
      for (let dy = 0; dy < 3; dy++) {
        const [x, tileY] = [first + 2 * i + dx, y + dy];
        if (isFloor(x, tileY) && (dy < 2 || isFloor(x, tileY - 1))) tiles.push(tileAt(x, tileY));
      }
    }
    return tiles;
  }),
);

/** One kill's shadows a tick over one wave, keyed by the tick. Rows fall as recorded, by `beatOf`. */
function simulateWave(
  random: () => number,
  start: number,
  interval: number,
  fallTick: (x: number, y: number) => number,
) {
  const used = new Set<readonly [number, number]>();
  const cycle = Math.floor((start - 5) / interval);
  return [0, 1, 2].map((beat) => {
    const before = used.size;
    let struck = 0;
    let passed = 0;
    for (const zone of ZONES) {
      const strikes = passed === 3 || (struck < 3 && random() < cycle / (cycle + 1));
      struck = strikes ? struck + 1 : 0;
      passed = strikes ? 0 : passed + 1;
      const standing = zone.filter(([x, y]) => fallTick(x, y) >= start + beat);
      if (strikes && standing.length) used.add(standing[Math.floor(random() * standing.length)]);
    }
    return used.size - before;
  });
}

/** Shadows on each tick of `kills` simulated waves. */
function waves(start: number, interval: number, kills: number): number[][] {
  const random = mulberry32(start * 31 + interval);
  return Array.from({ length: kills }, () => {
    const falls = new Map<number, number>();
    const fallTick = (x: number, y: number) => {
      if (y === 37) return Number.POSITIVE_INFINITY;
      const key = 100 * y + x;
      const tick = falls.get(key) ?? 6 + (45 - y) * interval + (x === 32 ? 0 : Math.floor(random() * 4));
      falls.set(key, tick);
      return tick;
    };
    return simulateWave(random, start, interval, fallTick);
  });
}

const average = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** Mean shadows a tick over `kills` simulated waves. */
function meanWave(start: number, interval: number, kills: number): number[] {
  const simulated = waves(start, interval, kills);
  return [0, 1, 2].map((beat) => average(simulated.map((wave) => wave[beat])));
}

/** Whether some walk with no streak over `longest` strikes `blocks` in the order each block was sent in. */
function canWalk(blocks: readonly (readonly (readonly [number, number])[])[], topRow: number, longest: number) {
  const seen = new Set<string>();
  const walk = (zone: number, sent: readonly number[], struck: number, passed: number): boolean => {
    if (zone === ZONES.length) return sent.every((count, block) => count === blocks[block].length);
    const key = [zone, ...sent, struck, passed].join();
    if (seen.has(key)) return false;
    seen.add(key);
    if (passed < longest && walk(zone + 1, sent, 0, passed + 1)) return true;
    if (struck === longest) return false;
    const standing = ZONES[zone].filter(([, y]) => y <= topRow).map(String);
    const taken = blocks.some((block, index) =>
      block.slice(0, sent[index]).some((tile) => standing.includes(String(tile))),
    );
    // A zone with nothing standing, or whose pick was already struck, adds no shadow.
    if ((standing.length === 0 || taken) && walk(zone + 1, sent, struck + 1, 0)) return true;
    return blocks.some(
      (block, index) =>
        standing.includes(String(block[sent[index]])) &&
        walk(
          zone + 1,
          sent.map((count, other) => (other === index ? count + 1 : count)),
          struck + 1,
          0,
        ),
    );
  };
  return walk(
    0,
    blocks.map(() => 0),
    0,
    0,
  );
}

const raidMultiplier = (raidLevel: number) => Math.min(1 + (0.4 * raidLevel) / 100, 2.5);
const scaled = (rolls: readonly number[], raidLevel: number) =>
  rolls.map((roll) => Math.floor(roll * raidMultiplier(raidLevel) + 1e-9));

describe("Tumeken's Warden recorded facts", () => {
  it('heals 20% of 880 Hitpoints scaled by raid level and party', () => {
    const party = [0, 1, 1.9, 2.8, 3.4];
    for (const kill of WARDENS_KILLS) {
      if (kill.raidLevel === null) continue;
      const max = Math.round((880 * (1 + (0.4 * kill.raidLevel) / 100) * party[kill.party]) / 10) * 10;
      expect(kill.heal, kill.when).toBe(max / 5);
    }
    expect(WARDENS_KILLS).toHaveLength(27);
  });

  it('puts every shadow of the first three waves in a fourth zone', () => {
    const zones = ZONES.filter((_, index) => index % 4 === 3);
    expect(ZONES).toHaveLength(38);
    expect(zones).toHaveLength(9);
    const tiles = new Set(zones.flat().map(String));
    expect([...tiles].filter((tile) => !(tile in WARDENS_FIRST_WAVES_SHADOWS))).toEqual([]);
    for (const tile of Object.keys(WARDENS_FIRST_WAVES_SHADOWS)) {
      // The back row stands only for the first wave, and only partly by its second tick.
      expect(tiles.has(tile), tile).toBe(true);
    }
    const inTable = Object.values(WARDENS_FIRST_WAVES_SHADOWS).reduce((sum, count) => sum + count, 0);
    const inCounts = WARDENS_SHADOW_COUNTS.filter(({ start }) => start < 23)
      .flatMap(({ ticks }) => ticks)
      .reduce((sum, [, total]) => sum + total, 0);
    expect(inTable).toBe(inCounts);
  });

  it('gives the recorded number of shadows a tick from the zone walk', () => {
    let recorded = 0;
    let expected = 0;
    for (const { start, ticks } of WARDENS_SHADOW_COUNTS) {
      const mean = meanWave(start, 18, 400);
      ticks.forEach(([kills, total], beat) => {
        recorded += total;
        expected += mean[beat] * kills;
        if (kills >= 10) expect(Math.abs(mean[beat] - total / kills), `H+${start + beat}`).toBeLessThan(1.2);
      });
    }
    expect(Math.abs(expected / recorded - 1)).toBeLessThan(0.02);
  });

  it('gives the held-out kill its shadows', () => {
    let recorded = 0;
    let expected = 0;
    for (const { start, counts } of WARDENS_HELD_OUT_SHADOW_COUNTS) {
      const mean = meanWave(start, 18, 200);
      counts.forEach((count, beat) => {
        recorded += count;
        expected += mean[beat];
      });
    }
    expect(recorded).toBe(631);
    expect(Math.abs(expected / recorded - 1)).toBeLessThan(0.04);
  });

  it('strays from the mean no more than the recorded waves do', () => {
    for (const [cycle, count, spread] of WARDENS_FIRST_TICK_SPREAD) {
      const variances = [0, 6, 12].map((wave) => {
        const first = waves(5 + cycle * 18 + wave, 18, 300).map(([shadows]) => shadows);
        return average(first.map((shadows) => (shadows - average(first)) ** 2));
      });
      const simulated = Math.sqrt(average(variances));
      // Two and a half standard errors of the recorded figure, about spread / sqrt(2 x count).
      expect(Math.abs(simulated - spread), `cycle ${cycle}`).toBeLessThan(
        (2.5 * simulated) / Math.sqrt(2 * count) + 0.03,
      );
    }
  });

  it('sends each block of shadows in the order of a walk with no streak over three', () => {
    const topRow = (tick: number) => 45 - Math.floor((tick - 5) / 18) - ((tick - 5) % 18 === 0 ? 0 : 1);
    const fits = (longest: number) =>
      WARDENS_ORDERED_SHADOWS.filter(({ tick, blocks }) => canWalk(blocks, topRow(tick), longest)).length;
    expect(fits(3)).toBe(WARDENS_ORDERED_SHADOWS.length);
    expect(fits(2)).toBeLessThan(WARDENS_ORDERED_SHADOWS.length);
  });

  it('strikes the outer corners of the edge zones only from the zones beside them', () => {
    const corners = Object.keys(WARDENS_EDGE_CORNER_SHADOWS);
    const zonesWith = (tile: string) =>
      ZONES.flatMap((zone, index) => (zone.some((t) => String(t) === tile) ? [index] : []));
    expect(corners.map(zonesWith)).toEqual([[0], [9], [10, 11], [18, 19], [20, 21], [26, 27]]);
  });

  it.each([
    ['first', WARDENS_INSANITY_SHADOW_COUNTS],
    ['second', WARDENS_SECOND_INSANITY_SHADOW_COUNTS],
  ])('gives the %s Insanity kill its shadows from the same walk on 12-tick cycles', (_, kill) => {
    let recorded = 0;
    let expected = 0;
    for (const { start, counts } of kill) {
      const mean = meanWave(start, 12, 400);
      counts.forEach((count, beat) => {
        recorded += count;
        expected += mean[beat];
      });
    }
    expect(Math.abs(expected / recorded - 1)).toBeLessThan(0.05);
  });

  it('hurts and pushes a player off a falling tile, south-west where that is floor and south where not', () => {
    for (const { tick, from, to, damage } of WARDENS_FALLING_TILE_PUSHES) {
      const [x, y] = from;
      const sinceRow = tick - (6 + (45 - y) * 12);
      expect(sinceRow, `row ${y}`).toBeGreaterThanOrEqual(0);
      expect(sinceRow, `row ${y}`).toBeLessThan(4);
      expect(to).toEqual(isFloor(x - 1, y - 1) ? [x - 1, y - 1] : [x, y - 1]);
      expect(scaled([12, 13, 14, 15], 170)).toContain(damage);
    }
  });

  it('allows the four and then four other tiles recorded in both waves of the last row', () => {
    for (const { xs, start, rowGone } of WARDENS_LAST_ROW_SHADOWS) {
      expect(start).toBeGreaterThan(rowGone);
      expect(xs.map((tick) => tick.length)).toEqual([4, 4]);
      const struck = new Set(xs.flat());
      expect(struck.size).toBe(8);
      for (const x of struck) expect(isFloor(x, 37)).toBe(true);
    }
  });

  it('rolls a bolt evenly from 7 to 11 before the raid level', () => {
    const rolls = new Map<number, number>();
    for (const [level, hits] of Object.entries(WARDENS_BOLT_HITS)) {
      const values = scaled([7, 8, 9, 10, 11], Number(level));
      for (const hit of hits) {
        expect(values, `raid level ${level}`).toContain(hit);
        rolls.set(values.indexOf(hit) + 7, (rolls.get(values.indexOf(hit) + 7) ?? 0) + 1);
      }
    }
    expect([7, 8, 9, 10, 11].map((roll) => rolls.get(roll))).toEqual([27, 23, 24, 27, 28]);
    // Raid level 440 would give 19 for the lowest roll without the +150% cap.
    expect(WARDENS_BOLT_HITS[440]).toEqual([17]);
  });

  it('never strikes a player twice within two ticks and always strikes from four', () => {
    for (const [ticks, hit, missed] of WARDENS_BOLT_REPEATS) {
      if (ticks <= 2) expect(hit).toBe(0);
      else expect(missed).toBe(0);
    }
  });

  it("rolls Ba-Ba's rock from 13 to 17 before the raid level", () => {
    for (const [level, hits] of Object.entries(WARDENS_ROCK_HITS)) {
      for (const hit of hits) expect(scaled([13, 14, 15, 16, 17], Number(level))).toContain(hit);
    }
  });

  it('adds 8% to a rock for the first path level and 5% for each after, on top of the raid level', () => {
    const [atLevel2, atLevel4] = WARDENS_PATH_ROCK_HITS;
    expect(atLevel2.damage).toBe(Math.floor(15 * raidMultiplier(atLevel2.raidLevel) * 1.13));
    expect(atLevel4.damage).toBe(Math.floor(16 * raidMultiplier(atLevel4.raidLevel) * 1.23));
    // Out of reach at path level 0, with the two increases added together, or with the raid level's part rounded first.
    expect(scaled([17], atLevel4.raidLevel)[0]).toBeLessThan(atLevel4.damage);
    expect(Math.floor(17 * (raidMultiplier(atLevel4.raidLevel) + 0.23))).toBeLessThan(atLevel4.damage);
    const roundedFirst = scaled([13, 14, 15, 16, 17], atLevel4.raidLevel).map((hit) => Math.floor(hit * 1.23));
    expect(roundedFirst).not.toContain(atLevel4.damage);
  });

  it('keeps every unprayed Zebak hit within 16 before the raid level', () => {
    for (const [level, , , hit] of WARDENS_ZEBAK_HITS) {
      expect(hit).toBeLessThanOrEqual(scaled([16], level)[0]);
    }
    expect(WARDENS_ZEBAK_HITS.some(([level, , , hit]) => hit === scaled([16], level)[0])).toBe(true);
  });

  it('changes Zebak style more readily the longer a run lasts', () => {
    const rates = WARDENS_ZEBAK_STYLE_CHANGES.map(([changes, chances]) => changes / chances);
    expect(rates).toEqual([...rates].sort((a, b) => a - b));
  });

  it('keeps the attack already due when the enrage starts', () => {
    for (const attacks of Object.values(WARDENS_FIRST_PHANTOM_ATTACKS)) {
      for (const [last, first] of attacks) {
        if (last < 0) expect(first - last).toBe(8);
        else expect([5, 8]).toContain(first);
      }
    }
    for (const { zebak, baba } of [
      WARDENS_INSANITY_FIRST_PHANTOM_ATTACKS,
      WARDENS_SECOND_INSANITY_FIRST_PHANTOM_ATTACKS,
    ]) {
      expect([zebak[1] - zebak[0], baba[1] - baba[0]]).toEqual([7, 6]);
    }
  });

  it('leaves an object on every fallen tile and opens it as the tile to the south falls', () => {
    for (const [y, objects] of Object.entries(WARDENS_FALLEN_TILE_OBJECTS)) {
      expect(objects).toHaveLength(ROWS[Number(y)][1] - ROWS[Number(y)][0] + 1);
    }
    for (const tile of Object.keys(WARDENS_OPEN_VOID_OBJECTS)) {
      const [x, y] = tile.split(',').map(Number);
      expect(isFloor(x, y - 1), tile).toBe(true);
    }
    expect(WARDENS_FALL_BEATS.all.reduce((sum, count) => sum + count, 0)).toBe(2819);
  });
});

describe('Tombs of Amascut items as recorded', () => {
  it('ambrosia fills and boosts Hitpoints and Prayer', () => {
    for (const [hitpoints, prayer, hitpointsAfter, prayerAfter] of TOA_AMBROSIA_USES) {
      const full = hitpoints + Math.floor(hitpoints / 4) + 2;
      // One use shows a point less than full.
      expect([full, full - 1]).toContain(hitpointsAfter);
      expect(prayerAfter).toBe(prayer + Math.floor(prayer / 5) + 5);
    }
  });

  it("Tumeken's Light overheals by a fifth for 50 prayer and 75% energy, half that with adrenaline", () => {
    for (const { hitpointsLevel, hitpoints, prayer, energy, adrenaline } of TOA_KERIS_SUN_USES) {
      const full = hitpointsLevel + Math.floor(hitpointsLevel / 5);
      expect(hitpoints[1]).toBe(Math.max(full, hitpoints[0]));
      // Two uses fell on a tick that also drained a point.
      expect([50, 51]).toContain(prayer[0] - prayer[1]);
      expect(energy[0] - energy[1]).toBe(adrenaline ? 375 : 750);
    }
  });
});
