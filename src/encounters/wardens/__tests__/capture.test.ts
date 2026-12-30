import { describe, expect, it } from 'vitest';
import {
  BABA_ROCK_ROLL,
  WARDEN_BASE_HP,
  WARDENS_PHANTOM_SPOTANIMS,
  ZEBAK_BASE_MAX_HIT,
  ZEBAK_STYLE_CHANGE_CHANCES,
} from '../../../npcs/wardens/constants';
import { scaleRaidDamage, wardenMaxHp } from '../../../npcs/wardens/raidScaling';
import { FALLING_TILE_PUSH_SEQ, FALLING_TILE_ROLL, LIGHTNING_ROLL } from '../constants';
import { type FallenTiles, fallenTilesAt, floorTileLocs, pushedOffTile, WARDENS_FLOOR_ROWS } from '../floor';
import { lightningTiles } from '../lightning';
import { firstPhantomAttacks, rowFallStart } from '../timeline';
import {
  WARDENS_BOLT_HITS,
  WARDENS_FALL_BEATS,
  WARDENS_FALLEN_TILE_OBJECTS,
  WARDENS_FALLING_TILE_PUSH_CLIP,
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
  WARDENS_PATH_ROCK_HITS,
  WARDENS_PATH_ZEBAK_SHOTS,
  WARDENS_ROCK_HITS,
  WARDENS_SECOND_INSANITY_SHADOW_COUNTS,
  WARDENS_SHADOW_COUNTS,
  WARDENS_ZEBAK_HITS,
  WARDENS_ZEBAK_STYLE_CHANGES,
} from './fixtures/wardensCapture';

/**
 * The simulator's own code against the recordings. `fixtures.test.ts` checks the same numbers against the
 * facts spec, written out on its own.
 */

/** The shadows on each tick of the wave from `start`, for each of `runs` seeds. */
function shadowsOf(start: number, insanity: boolean, runs: number): number[][] {
  return Array.from({ length: runs }, (_, seed) => {
    const used = new Set<string>();
    return [0, 1, 2].map((beat) => {
      const clock = start + beat;
      const fallen = fallenTilesAt(clock - 1, insanity, seed);
      const tiles = lightningTiles({ seed, clock, insanity, fallen, used });
      for (const [x, y] of tiles) used.add(`${x},${y}`);
      return tiles.length;
    });
  });
}

const average = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** Mean shadows on each tick of the wave from `start`, over `runs` seeds. */
function meanShadows(start: number, insanity: boolean, runs: number): number[] {
  const waves = shadowsOf(start, insanity, runs);
  return [0, 1, 2].map((beat) => average(waves.map((wave) => wave[beat]!)));
}

const rolls = ([min, max]: readonly [number, number]) => Array.from({ length: max - min + 1 }, (_, i) => min + i);

describe("Tumeken's Warden against the recordings", () => {
  it('has the recorded solo Hitpoints', () => {
    const solo = WARDENS_KILLS.filter(({ party, raidLevel }) => party === 1 && raidLevel !== null);
    expect(solo.length).toBeGreaterThan(5);
    for (const { raidLevel, heal, when } of solo) expect(wardenMaxHp(raidLevel!) / 5, when).toBe(heal);
    expect(wardenMaxHp(0)).toBe(WARDEN_BASE_HP);
  });

  it('casts the recorded number of shadows', () => {
    let recorded = 0;
    let simulated = 0;
    for (const { start, ticks } of WARDENS_SHADOW_COUNTS) {
      const mean = meanShadows(start, false, 400);
      ticks.forEach(([kills, total], beat) => {
        recorded += total;
        simulated += mean[beat]! * kills;
        if (kills >= 10) expect(Math.abs(mean[beat]! - total / kills), `H+${start + beat}`).toBeLessThan(1.2);
      });
    }
    expect(Math.abs(simulated / recorded - 1)).toBeLessThan(0.02);
  });

  it.each([
    ['first', WARDENS_INSANITY_SHADOW_COUNTS],
    ['second', WARDENS_SECOND_INSANITY_SHADOW_COUNTS],
  ])('casts the %s Insanity kill its shadows', (_, kill) => {
    let recorded = 0;
    let simulated = 0;
    for (const { start, counts } of kill) {
      const mean = meanShadows(start, true, 400);
      counts.forEach((count, beat) => {
        recorded += count;
        simulated += mean[beat]!;
      });
    }
    expect(Math.abs(simulated / recorded - 1)).toBeLessThan(0.05);
  });

  it('casts the held-out kill its shadows', () => {
    let recorded = 0;
    let simulated = 0;
    for (const { start, counts } of WARDENS_HELD_OUT_SHADOW_COUNTS) {
      const mean = meanShadows(start, false, 300);
      counts.forEach((count, beat) => {
        recorded += count;
        simulated += mean[beat]!;
      });
    }
    expect(recorded).toBe(631);
    expect(Math.abs(simulated / recorded - 1)).toBeLessThan(0.04);
  });

  it('strays from the mean no more than the recorded waves do', () => {
    for (const [cycle, count, spread] of WARDENS_FIRST_TICK_SPREAD) {
      const variances = [0, 6, 12].map((wave) => {
        const first = shadowsOf(5 + cycle * 18 + wave, false, 300).map(([shadows]) => shadows!);
        const mean = average(first);
        return average(first.map((shadows) => (shadows - mean) ** 2));
      });
      const simulated = Math.sqrt(average(variances));
      // Two and a half standard errors of the recorded figure, about spread / sqrt(2 x count).
      expect(Math.abs(simulated - spread), `cycle ${cycle}`).toBeLessThan(
        (2.5 * simulated) / Math.sqrt(2 * count) + 0.03,
      );
    }
  });

  it('pushes a player off a falling tile to where the game did, for damage it can deal', () => {
    const damage = rolls(FALLING_TILE_ROLL).map((roll) => scaleRaidDamage(roll, 170));
    for (const push of WARDENS_FALLING_TILE_PUSHES) {
      // Only the row under the player has gone, whole, with those behind it.
      const fallen: FallenTiles = WARDENS_FLOOR_ROWS.map(({ y, minX, maxX }) =>
        y < push.from[1] ? 0 : 2 ** (maxX - minX + 1) - 1,
      );
      expect(pushedOffTile(fallen, push.from), `H+${push.tick}`).toEqual(push.to);
      expect(damage).toContain(push.damage);
    }
    expect(FALLING_TILE_PUSH_SEQ).toBe(WARDENS_FALLING_TILE_PUSH_CLIP);
  });

  it("gives Zebak's phantom the projectiles recorded at path level 4", () => {
    const { zebakMagicSecond: magic, zebakRangedSecond: ranged } = WARDENS_PHANTOM_SPOTANIMS;
    expect({ magic, ranged }).toEqual(WARDENS_PATH_ZEBAK_SHOTS);
  });

  it('can deal every recorded bolt, rock and unprayed Zebak hit', () => {
    const can = (roll: readonly [number, number], level: number, pathLevel = 0) =>
      rolls(roll).map((n) => scaleRaidDamage(n, level, pathLevel));
    for (const [level, hits] of Object.entries(WARDENS_BOLT_HITS)) {
      for (const hit of hits) expect(can(LIGHTNING_ROLL, Number(level)), `bolt at ${level}`).toContain(hit);
    }
    for (const [level, hits] of Object.entries(WARDENS_ROCK_HITS)) {
      for (const hit of hits) expect(can(BABA_ROCK_ROLL, Number(level)), `rock at ${level}`).toContain(hit);
    }
    for (const { raidLevel, pathLevel, damage } of WARDENS_PATH_ROCK_HITS) {
      expect(can(BABA_ROCK_ROLL, raidLevel, pathLevel), `rock at ${raidLevel}, path ${pathLevel}`).toContain(damage);
    }
    for (const [level, , , hit] of WARDENS_ZEBAK_HITS) {
      expect(hit, `Zebak at ${level}`).toBeLessThanOrEqual(scaleRaidDamage(ZEBAK_BASE_MAX_HIT, level));
    }
  });

  it("changes Zebak's style at the recorded rates", () => {
    WARDENS_ZEBAK_STYLE_CHANGES.forEach(([changes, chances], index) => {
      expect(Math.abs(ZEBAK_STYLE_CHANGE_CHANCES[index]! - changes / chances), `run of ${index + 1}`).toBeLessThan(
        0.01,
      );
    });
  });

  it('opens each phantom on a recorded first attack', () => {
    const { zebak, baba } = WARDENS_INSANITY_FIRST_PHANTOM_ATTACKS;
    const recorded = new Set<number>(WARDENS_FIRST_PHANTOM_ATTACKS.zebak.map(([, first]) => first));
    // The draw also allows an attack 7 ticks before H, and so one on H + 1: no kill happened to have it.
    recorded.add(1);
    const seen = Array.from({ length: 80 }, (_, index) => firstPhantomAttacks(false, [index / 80, 0]));
    expect(new Set(seen.map((first) => first.zebak))).toEqual(recorded);
    expect(seen.every((first) => first.zebak === first.baba)).toBe(true);
    for (const [last, first] of WARDENS_FIRST_PHANTOM_ATTACKS.zebak) {
      expect(firstPhantomAttacks(false, [(-last + 0.5) / 8, 0]).zebak, `last on H${last}`).toBe(first);
    }
    expect(firstPhantomAttacks(true, [(-zebak[0]! + 0.5) / 7, (-baba[0]! + 0.5) / 6])).toEqual({
      zebak: zebak[1],
      baba: baba[1],
    });
  });

  it('strikes only the recorded tiles in the first three waves, and all of them', () => {
    const struck = new Set<string>();
    for (let seed = 0; seed < 400; seed++) {
      for (const start of [5, 11, 17]) {
        const used = new Set<string>();
        for (const clock of [start, start + 1, start + 2]) {
          const fallen = fallenTilesAt(clock - 1, false, seed);
          const tiles = lightningTiles({ seed, clock, insanity: false, fallen, used }).map(String);
          for (const tile of tiles) used.add(tile);
        }
        for (const tile of used) struck.add(tile);
      }
    }
    expect([...struck].sort()).toEqual(Object.keys(WARDENS_FIRST_WAVES_SHADOWS).sort());
  });

  it('strikes the last row by the same walk, which can give the recorded four and four', () => {
    const waves = 400;
    const totals = [0, 0, 0];
    const seen = new Set<string>();
    for (let seed = 0; seed < waves; seed++) {
      const used = new Set<string>();
      const counts = [137, 138, 139].map((clock, beat) => {
        const fallen = fallenTilesAt(clock - 1, false, seed);
        const tiles = lightningTiles({ seed, clock, insanity: false, fallen, used }).map(String);
        for (const tile of tiles) used.add(tile);
        totals[beat]! += tiles.length;
        return tiles.length;
      });
      expect(used.size).toBe(counts.reduce((sum, count) => sum + count, 0));
      seen.add(counts.slice(0, 2).join());
    }
    for (const { xs } of WARDENS_LAST_ROW_SHADOWS) expect(seen).toContain(xs.map((tick) => tick.length).join());
    // Worked out from the rule on its own: 5.3, 1.9 and 0.8 of the nine tiles.
    [5.3, 1.9, 0.8].forEach((mean, beat) => {
      expect(Math.abs(totals[beat]! / waves - mean), `tick ${beat}`).toBeLessThan(0.25);
    });
  });

  it('drops the tiles of a row in the recorded proportions, the middle one first', () => {
    const beats = [0, 0, 0, 0];
    let neighbors = 0;
    let together = 0;
    for (let seed = 0; seed < 200; seed++) {
      WARDENS_FLOOR_ROWS.slice(1).forEach(({ minX, maxX }, index) => {
        const start = rowFallStart(7 - index, false);
        let before = 0;
        const fellOn: number[] = [];
        for (let beat = 0; beat < 4; beat++) {
          const mask = fallenTilesAt(start + beat, false, seed)[index + 1]!;
          if (beat === 0) expect((mask >> (32 - minX)) & 1).toBe(1);
          const count = Array.from({ length: maxX - minX + 1 }, (_, x) => (mask >> x) & 1).filter(Boolean).length;
          beats[beat]! += count - before;
          before = count;
          for (let x = minX; x <= maxX; x++) if ((mask >> (x - minX)) & 1) fellOn[x] ??= beat;
        }
        for (let x = minX; x <= maxX; x++) {
          if (x === 32) continue;
          neighbors++;
          if (fellOn[x] === fellOn[x - Math.sign(x - 32)]) together++;
        }
      });
    }
    const total = beats.reduce((sum, count) => sum + count, 0);
    const recorded = WARDENS_FALL_BEATS.all.reduce((sum, count) => sum + count, 0);
    beats.forEach((count, beat) => {
      expect(Math.abs(count / total - WARDENS_FALL_BEATS.all[beat]! / recorded), `tick ${beat}`).toBeLessThan(0.03);
    });
    // Recorded: 98 of 2,672 tiles went with their neighbor nearer the middle.
    expect(Math.abs(together / neighbors - 98 / 2672)).toBeLessThan(0.015);
  });

  it('leaves the recorded object on every fallen tile, and opens it as the tile south of it falls', () => {
    const full = WARDENS_FLOOR_ROWS.map(({ minX, maxX }) => 2 ** (maxX - minX + 1) - 1);
    for (const [index, { y, minX }] of WARDENS_FLOOR_ROWS.entries()) {
      if (index === 0) continue;
      const drawn = floorTileLocs(full.map((mask, row) => (row >= index ? mask : 0)));
      const edge = drawn.filter((loc) => loc.y === y).map(({ locId, rotation }) => [locId, rotation]);
      expect(edge, `row ${y} from ${minX}`).toEqual(WARDENS_FALLEN_TILE_OBJECTS[y]);
    }
    const collapsed = new Map(
      floorTileLocs(full.map((mask, row) => (row === 0 ? 0 : mask))).map((loc) => [`${loc.x},${loc.y}`, loc]),
    );
    for (const [tile, [locId, rotation]] of Object.entries(WARDENS_OPEN_VOID_OBJECTS)) {
      expect(collapsed.get(tile), tile).toMatchObject({ locId, rotation });
    }
  });
});
