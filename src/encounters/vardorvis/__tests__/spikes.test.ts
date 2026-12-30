import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { exactBearing } from '../../../core/coordinates';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { isPlayerUnderFootprint } from '../../../core/npcPursuit';
import { mulberry32 } from '../../../core/rng';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { getVardorvisState, VARDORVIS_ID, VARDORVIS_SIZE } from '../../../npcs/vardorvis/vardorvis';
import { deriveNpcRenderFacingIntent } from '../../../render/npc/npcFacingIntent';
import { type Coordinate, PrayerType } from '../../../types/simulation';
import { BESIDE_BOSS_TILE, isInnerFloorTile } from '../arena';
import { toLocal, VARDORVIS_SEQS, VARDORVIS_SPOTANIMS } from '../constants';
import { ATTACKS_BEFORE_DASH, ENRAGE_BELOW_HP } from '../specials';
import {
  catchUpCracks,
  catchUpDartLandings,
  DASH_CLIP,
  dashCount,
  dashLanding,
  dashSide,
  inPlaceCrack,
  inPlaceHop,
  randomCrackPool,
  SPIKE_DAMAGE_SOURCE,
  SPIKE_DELAY_TICKS,
  SPIKE_MAX_HIT,
  SPIKE_SPOTANIMS,
  type SpikeTile,
  spikeTiles,
  TWO_DASHES_BELOW_HP,
  UNDER_PLAYER_SIDE_ROWS,
  underPlayerDart,
} from '../spikes';
import { STRANGLE_CLIPS, STRANGLE_INTERFACE_ID } from '../strangle';
import { HEAD_DAMAGE_SOURCE, VardorvisEncounter } from '../VardorvisEncounter';
import {
  VARDORVIS_CATCH_UP_DARTS,
  VARDORVIS_DASH_ATTACKS,
  VARDORVIS_DASHES,
  VARDORVIS_DODGED_DARTS,
  VARDORVIS_EAST_WEST_DARTS,
  VARDORVIS_HEALS,
  VARDORVIS_IN_PLACE_DARTS,
  VARDORVIS_PLAYER_HITS,
  VARDORVIS_POST_STRANGLE_DARTS,
  VARDORVIS_RANDOM_CRACK_DARTS,
  VARDORVIS_SPIKES,
  VARDORVIS_UNDER_PLAYER_DARTS,
} from './fixtures/vardorvisCapture';

let arena = getArenaConfig();
let allowUnbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  arena = getArenaConfig();
  allowUnbounded = getArenaAllowUnboundedFallback();
});
afterEach(() => {
  setArenaConfig(arena, allowUnbounded);
});

const ATTEMPTS = ['A1', 'A2'] as const;
/** A roll that never replaces a cracked half X tile (`TAKEN_CRACK_REPLACE_CHANCE`). */
const NO_REPLACEMENT = () => 0.99;
const key = ([x, y]: readonly number[]) => `${x},${y}`;
/** The recorded boss tile is the north-east tile of his 2x2 (docs/encounters/vardorvis-policy.md#chase-speed). */
const southWest = (recorded: Coordinate): Coordinate => {
  const [x, y] = toLocal(recorded);
  return [x - 1, y - 1];
};
const recordedTiles = (tiles: readonly (readonly [number, number, number])[]): string[] =>
  tiles.map(([x, y, delay]) => `${key(toLocal([x, y]))}@${delay}`).sort();
const laidTiles = (tiles: readonly SpikeTile[]): string[] =>
  tiles.map(({ tile, delayCycles }) => `${key(tile)}@${delayCycles}`).sort();
const spikesAt = (attempt: 'A1' | 'A2', tick: number) => {
  const batch = VARDORVIS_SPIKES[attempt].find((entry) => entry.tick === tick);
  if (!batch) throw new Error(`${attempt} ${tick}: no spike record`);
  return batch;
};
const dashAt = (attempt: 'A1' | 'A2', tick: number) => {
  const dash = VARDORVIS_DASHES[attempt].find((entry) => entry.tick === tick);
  if (!dash) throw new Error(`${attempt} ${tick}: no dash record`);
  return dash;
};

// The first dashes that crossed a player standing in the open (the player off his footprint and the dash not by the wall).
const CROSSING_FIRST_DARTS = {
  A1: [46, 72, 122, 173, 208],
  A2: [39, 118, 144, 168, 194, 223],
} as const;
// Second dashes straight after a crossing one, with the player still on the first one's centre.
const CROSSING_SECOND_DARTS = { A2: [195, 224] } as const;
// Dashes with the player on the east edge tile beside him, which all stayed by the wall.
const EDGE_FIRST_DARTS = { A1: [148], A2: [66, 92, 248, 275] } as const;

describe('Darting Spikes: recorded layout', () => {
  it('lays the first dart as half an X, 3 wide and 5 tall, around the player in the open', () => {
    for (const attempt of ATTEMPTS) {
      for (const tick of CROSSING_FIRST_DARTS[attempt]) {
        const dash = dashAt(attempt, tick);
        const player = toLocal(dash.player);
        const side = dashSide(southWest(dash.from), VARDORVIS_SIZE, player);
        const laid = spikeTiles(player, side, mulberry32(tick));
        expect(laidTiles(laid), `${attempt} ${tick}`).toEqual(recordedTiles(spikesAt(attempt, tick).tiles));
      }
    }
  });

  it('lays the second dart as the other half, leaving out the centre the first one cracked', () => {
    for (const tick of CROSSING_SECOND_DARTS.A2) {
      const first = spikesAt('A2', tick - 1);
      const dash = dashAt('A2', tick);
      const player = toLocal(dash.player);
      const taken = first.tiles.map(([x, y]) => toLocal([x, y]));
      const side = dashSide(southWest(dash.from), VARDORVIS_SIZE, player);
      const laid = spikeTiles(player, side, NO_REPLACEMENT, taken);
      expect(laidTiles(laid), `A2 ${tick}`).toEqual(recordedTiles(spikesAt('A2', tick).tiles));
    }
  });

  it('lays a later dart around the tile the player stepped to, as the tick starts (A2 276), and chases a tick first for a player out of reach (A1 174)', () => {
    const dodged = VARDORVIS_DODGED_DARTS.A2;
    const dash = dashAt('A2', dodged.dash);
    const player = toLocal(dodged.playerTile);
    const from = southWest(dash.from);
    // He crossed the player on the tile they ran to, and laid the half X for his side there, less the in-place crack of the first dash.
    expect(dashLanding(from, VARDORVIS_SIZE, player)).toEqual(southWest(dash.to));
    const taken = spikesAt('A2', dodged.firstDash).tiles.map(([x, y]) => toLocal([x, y]));
    const laid = spikeTiles(player, dashSide(from, VARDORVIS_SIZE, player), NO_REPLACEMENT, taken);
    expect(laidTiles(laid)).toEqual(recordedTiles(spikesAt('A2', dodged.dash).tiles));
    expect(laidTiles(laid).map((tile) => tile.split('@')[0])).toContain(key(player));
    // A1: no dash or crack on the chase tick, then a dash beside the player, out of his reach as it started.
    const a1 = VARDORVIS_DODGED_DARTS.A1;
    for (const tick of a1.chaseTicks) {
      expect(VARDORVIS_DASHES.A1.some((entry) => entry.tick === tick)).toBe(false);
      expect(VARDORVIS_SPIKES.A1.some((entry) => entry.tick === tick)).toBe(false);
    }
    const late = dashAt('A1', a1.dash);
    expect(late.player).toEqual(a1.playerTile);
    const lateFrom = southWest(late.from);
    const lateTo = southWest(late.to);
    const beside = (sw: Coordinate, [x, y]: Coordinate) =>
      (x >= sw[0] && x < sw[0] + VARDORVIS_SIZE && (y === sw[1] - 1 || y === sw[1] + VARDORVIS_SIZE)) ||
      (y >= sw[1] && y < sw[1] + VARDORVIS_SIZE && (x === sw[0] - 1 || x === sw[0] + VARDORVIS_SIZE));
    expect(beside(lateFrom, toLocal(a1.playerTile))).toBe(false);
    expect(beside(lateTo, toLocal(a1.playerTile))).toBe(true);
    expect(Math.max(Math.abs(lateTo[0] - lateFrom[0]), Math.abs(lateTo[1] - lateFrom[1]))).toBeLessThanOrEqual(3);
  });

  it('dashes across the player to the tile the recordings land him on', () => {
    for (const attempt of ATTEMPTS) {
      const darts = [...CROSSING_FIRST_DARTS[attempt], ...(attempt === 'A2' ? CROSSING_SECOND_DARTS.A2 : [])];
      for (const tick of darts) {
        const dash = dashAt(attempt, tick);
        expect(dashLanding(southWest(dash.from), VARDORVIS_SIZE, toLocal(dash.player)), `${attempt} ${tick}`).toEqual(
          southWest(dash.to),
        );
      }
    }
  });

  it('takes the side of the player he dashes from on the axis with the larger distance from his footprint centre', () => {
    // A1 and A2: every dart is from the north or the south.
    for (const attempt of ATTEMPTS) {
      for (const tick of CROSSING_FIRST_DARTS[attempt]) {
        const dash = dashAt(attempt, tick);
        expect(dashSide(southWest(dash.from), VARDORVIS_SIZE, toLocal(dash.player)), `${attempt} ${tick}`).toBe(
          dash.from[1] > dash.player[1] ? 'north' : 'south',
        );
      }
    }
    // P0: beside his east or west edge, from the west or the east.
    for (const dart of VARDORVIS_EAST_WEST_DARTS) {
      expect(dashSide(southWest(dart.from), VARDORVIS_SIZE, toLocal(dart.player)), `${dart.tick}`).toBe(
        dart.from[0] > dart.player[0] ? 'east' : 'west',
      );
    }
    // A tie (the player under his south-west tile, A1 98) is north or south.
    expect(dashSide([10, 10], VARDORVIS_SIZE, [10, 10])).toBe('north');
    expect(dashSide([10, 10], VARDORVIS_SIZE, [11, 11])).toBe('south');
  });

  it('crosses a player beside his east or west edge and lays the half X along the dash axis (P0 245, 309, 310, 341, 375, 376)', () => {
    let previous: SpikeTile[] = [];
    for (const dart of VARDORVIS_EAST_WEST_DARTS) {
      const from = southWest(dart.from);
      const player = toLocal(dart.player);
      expect(dashLanding(from, VARDORVIS_SIZE, player), `${dart.tick}`).toEqual(southWest(dart.to));
      const taken = dart.dart === 2 ? previous.map(({ tile }) => tile) : [];
      const laid = spikeTiles(player, dashSide(from, VARDORVIS_SIZE, player), NO_REPLACEMENT, taken);
      expect(laidTiles(laid), `${dart.tick}`).toEqual(recordedTiles(dart.tiles));
      previous = laid;
    }
  });

  it('leaps a player under him to beside them, cracking the rows he sweeps, as A1 98 and K 40', () => {
    for (const dart of VARDORVIS_UNDER_PLAYER_DARTS) {
      const label = `${dart.recording} ${dart.tick}`;
      const from = southWest(dart.from);
      const player = toLocal(dart.player);
      expect(isPlayerUnderFootprint(from, VARDORVIS_SIZE, player), label).toBe(true);
      const off = underPlayerDart(from, VARDORVIS_SIZE, player);
      expect(off?.landing, label).toEqual(southWest(dart.to));
      if (!off) continue;
      const laid = spikeTiles(player, off.side, mulberry32(dart.tick), [], UNDER_PLAYER_SIDE_ROWS);
      expect(laidTiles(laid), label).toEqual(recordedTiles(dart.tiles));
      expect(
        laidTiles(laid).map((tile) => tile.split('@')[0]),
        label,
      ).not.toContain(key(player));
      // He faced the leap, as every leap does.
      const bearing = exactBearing(dart.to[0] - dart.from[0], dart.to[1] - dart.from[1]);
      expect(Math.abs(bearing - dart.ori), label).toBeLessThanOrEqual(1);
    }
    // A1 98 is the far side, mirrored (`dashLanding`); K 40's far side is the wall, so he takes the nearest landing beside them.
    const [a1, k] = VARDORVIS_UNDER_PLAYER_DARTS;
    expect(dashLanding(southWest(a1.from), VARDORVIS_SIZE, toLocal(a1.player))).toEqual(southWest(a1.to));
    expect(dashLanding(southWest(k.from), VARDORVIS_SIZE, toLocal(k.player))).toBeNull();
  });

  it('by the east wall, leaps a player under any of his tiles to beside them, never cracking their tile', () => {
    // His recorded spot by the east wall, north-east tile 1133, 3422.
    const from = southWest([1133, 3422]);
    const cases = {
      // K 40: a tile west, with the player beside his east edge.
      'north-east': { player: [1133, 3422], landing: southWest([1132, 3422]), side: 'east' },
      // The far side is the wall and the west side meets the pillar at 1131, 3423: a tile east, the player beside his west edge.
      'north-west': { player: [1132, 3422], landing: southWest([1134, 3422]), side: 'west' },
      // The far side meets the wall's notch at 1134, 3420: a tile west, as K 40, the player beside his east edge.
      'south-east': { player: [1133, 3421], landing: southWest([1132, 3422]), side: 'east' },
      // A1 98's own geometry, a row up: (-1, -2) to the far side.
      'south-west': { player: [1132, 3421], landing: southWest([1132, 3420]), side: 'north' },
    } as const;
    for (const [tile, expected] of Object.entries(cases)) {
      const player = toLocal([expected.player[0], expected.player[1]]);
      expect(isPlayerUnderFootprint(from, VARDORVIS_SIZE, player), tile).toBe(true);
      const off = underPlayerDart(from, VARDORVIS_SIZE, player);
      expect(off, tile).toEqual({ landing: expected.landing, side: expected.side });
      if (!off) continue;
      expect(isPlayerUnderFootprint(off.landing, VARDORVIS_SIZE, player), tile).toBe(false);
      for (let i = 0; i < VARDORVIS_SIZE * VARDORVIS_SIZE; i++) {
        expect(isInnerFloorTile([off.landing[0] + (i % 2), off.landing[1] + Math.floor(i / 2)]), tile).toBe(true);
      }
      const laid = spikeTiles(player, off.side, mulberry32(0), [], UNDER_PLAYER_SIDE_ROWS);
      expect(laid.length, tile).toBeGreaterThan(0);
      expect(
        laid.map(({ tile: cracked }) => key(cracked)),
        tile,
      ).not.toContain(key(player));
    }
    // With no landing beside them on the floor he has nowhere to leap: the encounter then dashes in place with no crack.
    expect(underPlayerDart([0, 0], VARDORVIS_SIZE, [0, 0])).toBeNull();
  });

  it('faces the exact bearing of each leap on its tick, every hop and crossing recorded (A1, A2 and P0)', () => {
    const darts = [...VARDORVIS_DASHES.A1, ...VARDORVIS_DASHES.A2, ...VARDORVIS_EAST_WEST_DARTS];
    let leaps = 0;
    for (const dart of darts) {
      const [dx, dy] = [dart.to[0] - dart.from[0], dart.to[1] - dart.from[1]];
      if (dx === 0 && dy === 0) continue;
      leaps++;
      const off = Math.abs(((exactBearing(dx, dy) - dart.ori + 3072) % 2048) - 1024);
      // The client's own arctangent rounds a unit either way (104 for 104.9, 1176 for 1175.1).
      expect(off, `${dart.tick}: ${exactBearing(dx, dy)} against ${dart.ori}`).toBeLessThanOrEqual(1);
    }
    expect(leaps).toBe(28);
  });

  it('dashes in place by the wall, with one crack under himself and none under the player', () => {
    for (const attempt of ATTEMPTS) {
      for (const tick of EDGE_FIRST_DARTS[attempt]) {
        const dash = dashAt(attempt, tick);
        const from = southWest(dash.from);
        const player = toLocal(dash.player);
        expect(dashLanding(from, VARDORVIS_SIZE, player), `${attempt} ${tick}`).toBeNull();
        const crack = inPlaceCrack(from, VARDORVIS_SIZE, player);
        expect(laidTiles([crack])).toEqual(recordedTiles(spikesAt(attempt, tick).tiles));
        expect(key(crack.tile)).not.toBe(key(player));
      }
    }
    // A second dash by the wall makes no crack at all (A1 149, A2 249).
    expect(VARDORVIS_SPIKES.A1.some((batch) => batch.tick === 149)).toBe(false);
    expect(VARDORVIS_SPIKES.A2.some((batch) => batch.tick === 249)).toBe(false);
  });

  it('hops one tile along the wall on a dash in place, facing the hop, and back on the next dart (A1 148, A2 66, 92, 248, K 173 to 175)', () => {
    // The facing of a one-tile step, in OSRS angles (0 south, 1024 north).
    const stepFacing = ([dx, dy]: Coordinate) => (dy > 0 ? 1024 : dy < 0 ? 0 : dx > 0 ? 1536 : 512);
    let hops = 0;
    for (const darts of Object.values(VARDORVIS_IN_PLACE_DARTS)) {
      for (const dart of darts) {
        const label = `${dart.tick}`;
        const from = southWest(dart.from);
        const player = toLocal(dart.player);
        expect(dashLanding(from, VARDORVIS_SIZE, player), label).toBeNull();
        const hop = inPlaceHop(from, VARDORVIS_SIZE, player);
        expect(hop, label).not.toBeNull();
        if (!hop) continue;
        // He faced the hop's way on every in-place dart, the ones where the player ran off too.
        expect(stepFacing([hop[0] - from[0], hop[1] - from[1]]), label).toBe(dart.ori);
        // A player who ran off on the dart's tick left him on his tile (A2 275, K 71).
        expect(dart.playerRan ? from : hop, label).toEqual(southWest(dart.to));
        if (!dart.playerRan) hops++;
        // One tile, the player still beside him and never under him.
        expect(Math.abs(hop[0] - from[0]) + Math.abs(hop[1] - from[1]), label).toBe(1);
        expect(inPlaceCrack(hop, VARDORVIS_SIZE, player).tile, label).not.toEqual(player);
        for (let i = 0; i < VARDORVIS_SIZE * VARDORVIS_SIZE; i++) {
          const tile: Coordinate = [hop[0] + (i % VARDORVIS_SIZE), hop[1] + Math.floor(i / VARDORVIS_SIZE)];
          expect(isInnerFloorTile(tile), label).toBe(true);
          expect(key(tile), label).not.toBe(key(player));
        }
      }
    }
    expect(hops).toBe(14);
  });

  it('never hops onto the player, a pillar or off the floor inside the wall, and only for a player beside him', () => {
    let hops = 0;
    for (let x = 30; x <= 52; x++) {
      for (let y = 15; y <= 37; y++) {
        const from: Coordinate = [x, y];
        for (let px = x - 2; px <= x + VARDORVIS_SIZE + 1; px++) {
          for (let py = y - 2; py <= y + VARDORVIS_SIZE + 1; py++) {
            const player: Coordinate = [px, py];
            const hop = inPlaceHop(from, VARDORVIS_SIZE, player);
            if (!hop) continue;
            hops++;
            const columns = px >= x && px < x + VARDORVIS_SIZE;
            const rows = py >= y && py < y + VARDORVIS_SIZE;
            // Beside him on one side: east or west in his rows, or north or south in his columns.
            const beside =
              (rows && (px === x - 1 || px === x + VARDORVIS_SIZE)) ||
              (columns && (py === y - 1 || py === y + VARDORVIS_SIZE));
            expect(beside, `${key(from)} ${key(player)}`).toBe(true);
            expect(Math.abs(hop[0] - x) + Math.abs(hop[1] - y), `${key(from)} ${key(player)}`).toBe(1);
            for (let i = 0; i < VARDORVIS_SIZE * VARDORVIS_SIZE; i++) {
              const tile: Coordinate = [hop[0] + (i % VARDORVIS_SIZE), hop[1] + Math.floor(i / VARDORVIS_SIZE)];
              expect(isInnerFloorTile(tile)).toBe(true);
              expect(key(tile)).not.toBe(key(player));
            }
          }
        }
      }
    }
    expect(hops).toBeGreaterThan(0);
  });

  it('lands every spike 3 ticks after its warning, for up to 40, which heals him half the next tick (A2 279)', () => {
    expect(SPIKE_DELAY_TICKS).toBe(3);
    const hit = VARDORVIS_PLAYER_HITS.A2.find((entry) => entry.cause === 'spike');
    expect(hit?.tick).toBe(276 + SPIKE_DELAY_TICKS);
    expect(hit?.amount).toBe(SPIKE_MAX_HIT);
    expect(VARDORVIS_HEALS.A2.find((heal) => heal.tick === 280)?.amount).toBe(Math.floor(SPIKE_MAX_HIT / 2));
    expect(SPIKE_SPOTANIMS.warning).toBe(VARDORVIS_SPOTANIMS.spikes[2]);
    expect(SPIKE_SPOTANIMS.spike).toBe(VARDORVIS_SPOTANIMS.spikes[4]);
    expect(DASH_CLIP).toBe('dash');
    expect(VARDORVIS_SEQS.dash).toBe(10341);
  });

  it('dashes once down to 933 health and twice below it, as every recorded attack, and three times in his enrage', () => {
    for (const attempt of ATTEMPTS) {
      for (const attack of VARDORVIS_DASH_ATTACKS[attempt]) {
        expect(dashCount(attack.bossHp, false), `${attempt} ${attack.tick}`).toBe(attack.darts);
      }
    }
    expect(dashCount(TWO_DASHES_BELOW_HP, false)).toBe(1);
    expect(dashCount(TWO_DASHES_BELOW_HP - 1, false)).toBe(2);
    // P2 282: two darts at 259, the attack that set his enrage off.
    expect(dashCount(259, false)).toBe(2);
    expect(dashCount(TWO_DASHES_BELOW_HP - 1, true)).toBe(3);
  });

  it('replaces a half X tile his attack already cracked, now and then, by a random crack of the 5 by 5, as every recorded added tile (P1 235, 262 and 325, P2 314, N2 106, P0 408, A1 209)', () => {
    const a1 = spikesAt('A1', 209);
    const cases = [
      ...VARDORVIS_RANDOM_CRACK_DARTS.map((dart) => ({
        label: `${dart.log} ${dart.tick}`,
        from: toLocal(dart.from),
        player: toLocal(dart.player),
        taken: dart.taken.map(toLocal),
        tiles: dart.tiles,
        random: dart.random.map((tile) => key(toLocal(tile))),
      })),
      {
        label: 'A1 209',
        from: southWest(dashAt('A1', 208).to),
        player: toLocal(a1.player),
        taken: spikesAt('A1', 208).tiles.map(([x, y]) => toLocal([x, y])),
        tiles: a1.tiles,
        random: [key(toLocal([1133, 3419]))],
      },
    ];
    for (const { label, from, player, taken, tiles, random } of cases) {
      const side = dashSide(from, VARDORVIS_SIZE, player);
      const halfX = spikeTiles(player, side, NO_REPLACEMENT, taken);
      const recorded = recordedTiles(tiles);
      const added = recorded.filter((tile) => random.includes(tile.split('@')[0]));
      // The rest is his half X for the side, less what the attack cracked.
      expect(
        recorded.filter((tile) => !added.includes(tile)),
        label,
      ).toEqual(laidTiles(halfX));
      // Each added tile is a free tile of the 5 by 5 with its row's delay, at most one for each half X tile left out.
      const pool = laidTiles(randomCrackPool(player, side, [...taken, ...halfX.map(({ tile }) => tile)]));
      expect(added.length, label).toBe(random.length);
      for (const tile of added) expect(pool, label).toContain(tile);
      // Each lies beside a half X tile the attack had already cracked (diagonals included), never elsewhere in the 5 by 5.
      const replaceable = spikeTiles(player, side, NO_REPLACEMENT)
        .map(({ tile }) => tile)
        .filter((tile) => taken.some((other) => key(other) === key(tile)));
      for (const tile of random) {
        const [x, y] = tile.split(',').map(Number);
        expect(
          replaceable.some(([ox, oy]) => Math.max(Math.abs(ox - x), Math.abs(oy - y)) === 1),
          `${label} ${tile}`,
        ).toBe(true);
      }
      const left = spikeTiles(player, side, () => 0, taken).length;
      expect(left, label).toBeGreaterThanOrEqual(halfX.length + added.length);
    }
  });

  it('replaces each cracked half X tile at the fitted rate, so a third dart over a player who stood still lays only random cracks', () => {
    const player: Coordinate = toLocal([1131, 3421]);
    const taken = VARDORVIS_RANDOM_CRACK_DARTS.find((dart) => dart.dart === 3)?.taken.map(toLocal) ?? [];
    expect(taken).toHaveLength(9);
    // A first dart has nothing cracked: no roll at all.
    let rolls = 0;
    spikeTiles(player, 'east', () => {
      rolls++;
      return 0;
    });
    expect(rolls).toBe(0);
    expect(spikeTiles(player, 'east', NO_REPLACEMENT, taken)).toEqual([]);
    const all = spikeTiles(player, 'east', () => 0, taken);
    expect(new Set(all.map(({ tile }) => key(tile))).size).toBe(5);
    // Each of the five on a roll of its own, under 1 in 5.
    for (let at = 0; at < 5; at++) {
      const laidOn = (own: number) => {
        let roll = 0;
        return spikeTiles(player, 'east', () => (roll++ === at ? own : 0.99), taken).length;
      };
      expect([laidOn(0.2 - 1e-9), laidOn(0.2)], `tile ${at + 1}`).toEqual([1, 0]);
    }
    const random = mulberry32(11);
    const landed = new Map<string, Coordinate>();
    const halfX = spikeTiles(player, 'east', NO_REPLACEMENT).map(({ tile }) => tile);
    for (let run = 0; run < 1000; run++) {
      for (const { tile } of spikeTiles(player, 'east', random, taken)) landed.set(key(tile), tile);
    }
    for (const tile of landed.values()) {
      expect(taken.some((other) => key(other) === key(tile))).toBe(false);
      expect(Math.max(Math.abs(tile[0] - player[0]), Math.abs(tile[1] - player[1]))).toBeLessThanOrEqual(2);
      // Beside a half X tile it replaces, diagonals included.
      expect(halfX.some(([x, y]) => Math.max(Math.abs(x - tile[0]), Math.abs(y - tile[1])) === 1)).toBe(true);
    }
  });

  it('lands a dart after his chase tick against the tile his attack began on, with 0 to 2 random cracks (P2 202, N1 105, A1 175)', () => {
    for (const dart of VARDORVIS_CATCH_UP_DARTS) {
      const label = `${dart.log} ${dart.tick}`;
      const origin = toLocal(dart.origin);
      const from = toLocal(dart.from);
      const player = toLocal(dart.player);
      expect(catchUpDartLandings(origin, from, VARDORVIS_SIZE, player)[0], label).toEqual(toLocal(dart.to));
      const side = dashSide(origin, VARDORVIS_SIZE, player);
      const pool = randomCrackPool(player, side, dart.taken.map(toLocal));
      expect(dart.tiles.length, label).toBeLessThanOrEqual(2);
      for (const [x, y, delay] of dart.tiles) {
        const crack = pool.find(({ tile }) => key(tile) === key(toLocal([x, y])));
        expect(crack, label).toBeDefined();
        // A1 175's (−2, 0) came at 6 cycles where its row gives 3: the one recorded delay the rule misses.
        if (!(dart.log === 'A1' && x === 1132)) expect(crack?.delayCycles, label).toBe(delay);
      }
    }
    // After a hop he stands off `from`: a landing on the tile he stands on is no landing (no dash in place with catch-up cracks), and the next best is taken.
    // A recorded case has one landing, so with it as his tile there is none and he dashes as any later dart; in the open, the next best is taken.
    const open = toLocal([1129, 3418]);
    const openCase: [Coordinate, Coordinate, Coordinate] = [
      [open[0] - 1, open[1] + 1],
      [open[0] - 3, open[1] + 1],
      open,
    ];
    expect(catchUpDartLandings(openCase[0], openCase[1], VARDORVIS_SIZE, open)).toHaveLength(4);
    const cases = [
      ...VARDORVIS_CATCH_UP_DARTS.map((dart): [Coordinate, Coordinate, Coordinate] => [
        toLocal(dart.origin),
        toLocal(dart.from),
        toLocal(dart.player),
      ]),
      openCase,
    ];
    for (const [origin, from, player] of cases) {
      const all = catchUpDartLandings(origin, from, VARDORVIS_SIZE, player);
      for (const at of all) {
        expect(catchUpDartLandings(origin, from, VARDORVIS_SIZE, player, at)).toEqual(
          all.filter((l) => key(l) !== key(at)),
        );
      }
    }
    // Before: the sim hopped him in place by the player at P2 202, with no crack.
    const p2 = VARDORVIS_CATCH_UP_DARTS[0];
    expect(inPlaceHop(toLocal(p2.from), VARDORVIS_SIZE, toLocal(p2.player))).not.toEqual(toLocal(p2.to));
    const counts = new Map<number, number>();
    const random = mulberry32(5);
    for (let run = 0; run < 3000; run++) {
      const n = catchUpCracks(toLocal(p2.player), 'south', random, p2.taken.map(toLocal)).length;
      counts.set(n, (counts.get(n) ?? 0) + 1);
    }
    expect([...counts.keys()].sort()).toEqual([0, 1, 2]);
    for (const n of [0, 1, 2]) expect((counts.get(n) ?? 0) / 3000).toBeCloseTo(1 / 3, 1);
  });

  it('never lays a spike off the floor inside the wall', () => {
    const random = mulberry32(3);
    for (let x = 31; x <= 51; x++) {
      for (let y = 16; y <= 36; y++) {
        const taken: Coordinate[] = [[x, y]];
        for (const { tile } of spikeTiles([x, y], 'north', random, taken)) expect(isInnerFloorTile(tile)).toBe(true);
        for (const { tile } of catchUpCracks([x, y], 'north', random)) expect(isInnerFloorTile(tile)).toBe(true);
      }
    }
  });

  it("never draws a random crack on the player's own tile, for a replacement under him or a catch-up dart", () => {
    // Scripted draws: `first` in order, then `then` for every later draw.
    const scripted = (first: readonly number[], then: number) => {
      let i = 0;
      return () => (i < first.length ? first[i++] : then);
    };
    const player: Coordinate = toLocal([1129, 3418]);
    for (const side of ['north', 'south', 'east', 'west'] as const) {
      for (const sideRows of [UNDER_PLAYER_SIDE_ROWS, 2]) {
        const pool = randomCrackPool(player, side, [], sideRows);
        expect(pool.length).toBeGreaterThan(0);
        expect(pool.map(({ tile }) => key(tile))).not.toContain(key(player));
      }
      // An under-player dart whose half X is all taken replaces every tile, and a catch-up dart lays 2: sweep the pick over every pool index.
      const halfX = spikeTiles(player, side, NO_REPLACEMENT, [], UNDER_PLAYER_SIDE_ROWS).map(({ tile }) => tile);
      for (let pick = 0; pick < 25; pick++) {
        const draw = (pick + 0.5) / 25;
        const cracks = [
          ...spikeTiles(
            player,
            side,
            scripted(
              halfX.map(() => 0),
              draw,
            ),
            halfX,
            UNDER_PLAYER_SIDE_ROWS,
          ),
          ...catchUpCracks(player, side, scripted([0.99], draw)),
        ];
        expect(cracks.length).toBeGreaterThan(0);
        expect(cracks.map(({ tile }) => key(tile))).not.toContain(key(player));
      }
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// In the fight

function createRun(seed: number): SimulationEngine {
  const engine = new SimulationEngine({
    encounter: new VardorvisEncounter(seed),
    mechanics: { infiniteHealth: true },
    combatSeed: 42,
    startPos: BESIDE_BOSS_TILE,
  });
  engine.setEquipment({ weapon: 22325 }); // Scythe of vitur
  return engine;
}

function world(engine: SimulationEngine) {
  return engine['worldState'];
}

function boss(engine: SimulationEngine) {
  const actor = world(engine).getNpc(VARDORVIS_ID);
  if (!actor) throw new TypeError('missing Vardorvis');
  return actor;
}

/** Puts the player on `tile` with no walk queued: a test stand-in for a player who ended up there, for example outside the wall when it rose. */
function placePlayer(engine: SimulationEngine, tile: Coordinate): void {
  const player = world(engine).getPlayer();
  if (!player) throw new TypeError('missing player');
  player.position = [...tile];
  player.previousPosition = [...tile];
  player.movementPath = [];
}

/** Attacks from the start tile until he wakes, then stops. Returns the tick of his first swing. */
function wakeAt(engine: SimulationEngine, hp: number): number {
  engine.setAttackTarget(VARDORVIS_ID);
  for (let guard = 0; guard < 40; guard++) {
    engine.advanceTick(BESIDE_BOSS_TILE);
    const first = getVardorvisState(boss(engine))?.firstActionTick;
    if (first !== null && first !== undefined) {
      engine.setAttackTarget(null);
      engine.setBossHp(hp);
      return first;
    }
  }
  throw new Error('Vardorvis never woke');
}

interface Seen {
  /** Ticks his attack timer fired on: a swing, a Strangle's entangle or hidden swing. */
  attacks: number[];
  /** Ticks of his dash clip. */
  dashes: number[];
  /** Ticks of his melee clip. */
  swings: number[];
  warnings: { tick: number; tiles: string[] }[];
  spikes: { tick: number; tiles: string[] }[];
}

/** Steps to `endTick` toward `tile`, pinning his health to `hp` when given, and records his attacks and spikes. */
function watch(engine: SimulationEngine, endTick: number, tile: Coordinate, hp?: number): Seen {
  const seen: Seen = { attacks: [], dashes: [], swings: [], warnings: [], spikes: [] };
  while (engine.currentTick < endTick) {
    if (hp !== undefined) engine.setBossHp(hp);
    engine.advanceTick(tile);
    const tick = engine.currentTick;
    if (boss(engine).combat.lastAttackTick === tick) seen.attacks.push(tick);
    for (const event of engine.getLastTickEvents()) {
      if (!isEncounterVisualEvent(event)) continue;
      for (const cue of event.animations) {
        if (cue.actorId !== VARDORVIS_ID) continue;
        if (cue.clipId === DASH_CLIP) seen.dashes.push(tick);
        if (cue.clipId === 'attack') seen.swings.push(tick);
      }
      for (const [id, list] of [
        [SPIKE_SPOTANIMS.warning, seen.warnings],
        [SPIKE_SPOTANIMS.spike, seen.spikes],
      ] as const) {
        const tiles = event.graphics
          .filter((cue) => cue.spotAnimId === id && cue.target.kind === 'tile')
          .map((cue) => key((cue.target as { position: Coordinate }).position));
        if (tiles.length > 0) list.push({ tick, tiles });
      }
    }
  }
  return seen;
}

const spikeHits = (engine: SimulationEngine) =>
  engine.getDamageHistory().filter((hit) => hit.targetId === 'player' && hit.source === SPIKE_DAMAGE_SOURCE);

describe('Darting Spikes: in the fight', () => {
  it('delays his next swing by one tick for each dash', () => {
    for (const [hp, darts] of [
      [1200, 1],
      [900, 2],
      [200, 3],
    ] as const) {
      const engine = createRun(5);
      const first = wakeAt(engine, hp);
      const seen = watch(engine, first + 70, BESIDE_BOSS_TILE, hp);
      expect(seen.dashes.length, `${hp}`).toBeGreaterThanOrEqual(darts);
      const start = seen.dashes[0];
      expect(seen.dashes.slice(0, darts)).toEqual(Array.from({ length: darts }, (_, i) => start + i));
      const before = Math.max(...seen.attacks.filter((tick) => tick < start));
      const after = Math.min(...seen.attacks.filter((tick) => tick > start));
      expect(after, `${hp}`).toBe(start + darts);
      // The dashes take the place of a swing, so the gap is his 5 ticks plus one per dash.
      expect(after - before, `${hp}`).toBe(5 + darts);
    }
  });

  it('leaps straight on the dash tick, facing the exact bearing of the leap, and turns to the player on the next (P0 309: 1641)', () => {
    const engine = createRun(5);
    engine.setAttackTarget(VARDORVIS_ID);
    wakeAt(engine, 1200);
    engine.setAttackTarget(VARDORVIS_ID);
    let dashTick = -1;
    while (dashTick < 0 && engine.currentTick < 200) {
      engine.setBossHp(1200);
      engine.advanceTick(BESIDE_BOSS_TILE);
      const dashed = engine
        .getLastTickEvents()
        .some((event) => isEncounterVisualEvent(event) && event.animations.some((cue) => cue.clipId === DASH_CLIP));
      if (dashed) dashTick = engine.currentTick;
    }
    expect(dashTick).toBeGreaterThan(0);
    const leap = engine.getState().npcs.find((npc) => npc.id === VARDORVIS_ID);
    if (!leap) throw new TypeError('missing Vardorvis');
    const [dx, dy] = [leap.position[0] - leap.previousPosition[0], leap.position[1] - leap.previousPosition[1]];
    expect(Math.max(Math.abs(dx), Math.abs(dy))).toBeGreaterThan(1);
    // One straight move, not a run through tiles: no step path, and the leap's own segment for the renderer.
    expect(leap.movementPath).toBeUndefined();
    expect(leap.leapMovement).toEqual({ from: leap.previousPosition, to: leap.position, startTick: dashTick });
    expect(leap.facingAngle).toBe(exactBearing(dx, dy));
    expect(deriveNpcRenderFacingIntent(leap)).toEqual({ kind: 'turn-to-angle', angle: exactBearing(dx, dy) });
    // A recorded leap with the same geometry, his start against the player's tile, faced the same (P0 309, 341 and 375: 1641).
    const player = world(engine).getPlayer()?.position ?? [0, 0];
    const offset = (dart: { from: Coordinate; to: Coordinate; player: Coordinate }) =>
      `${key([dart.player[0] - dart.from[0], dart.player[1] - dart.from[1]])} ${key([dart.to[0] - dart.from[0], dart.to[1] - dart.from[1]])}`;
    const recorded = [...VARDORVIS_DASHES.A1, ...VARDORVIS_DASHES.A2, ...VARDORVIS_EAST_WEST_DARTS].filter(
      (dart) =>
        offset(dart) ===
        offset({
          from: [leap.previousPosition[0] + 1, leap.previousPosition[1] + 1],
          to: [leap.position[0] + 1, leap.position[1] + 1],
          player,
        }),
    );
    expect(recorded.length, `${key(leap.previousPosition)} -> ${key(leap.position)}`).toBeGreaterThan(0);
    for (const dart of recorded) expect(Math.abs(leap.facingAngle - dart.ori), `${dart.tick}`).toBeLessThanOrEqual(1);
    engine.setBossHp(1200);
    engine.advanceTick(BESIDE_BOSS_TILE);
    const after = engine.getState().npcs.find((npc) => npc.id === VARDORVIS_ID);
    expect(after?.leapMovement).toBeUndefined();
    expect(after && deriveNpcRenderFacingIntent(after)).toEqual({ kind: 'track-actor', targetId: 'player' });
  });

  it('warns on the dash tick and lands the spikes on the same tiles 3 ticks later', () => {
    const engine = createRun(5);
    const first = wakeAt(engine, 1200);
    const seen = watch(engine, first + 70, BESIDE_BOSS_TILE, 1200);
    expect(seen.warnings.length).toBeGreaterThan(0);
    for (const warning of seen.warnings) {
      expect(seen.dashes).toContain(warning.tick);
      const spike = seen.spikes.find((entry) => entry.tick === warning.tick + SPIKE_DELAY_TICKS);
      expect(spike?.tiles.sort()).toEqual([...warning.tiles].sort());
    }
  });

  it('hits a player who stands on a spike for up to 40 and heals him half of it, rounded down, a tick later', () => {
    let hits = 0;
    for (const seed of [5, 6, 7, 8]) {
      const engine = createRun(seed);
      const first = wakeAt(engine, 1200);
      engine.setBossHp(1200);
      const start = engine.currentTick;
      let previous = boss(engine).vitals.hp;
      while (engine.currentTick < first + 70) {
        engine.advanceTick(BESIDE_BOSS_TILE);
        const tick = engine.currentTick;
        const history = engine.getDamageHistory().filter((hit) => hit.targetId === 'player');
        const melee = history
          .filter((hit) => hit.tick === tick && hit.sourceNpcTypeId === 12223)
          .reduce((sum, hit) => sum + hit.effectiveDamage, 0);
        const spiked = history
          .filter((hit) => hit.tick === tick - 1 && hit.source === SPIKE_DAMAGE_SOURCE)
          .reduce((sum, hit) => sum + hit.effectiveDamage, 0);
        const hp = boss(engine).vitals.hp;
        expect(hp - previous, `seed ${seed} tick ${tick}`).toBe(Math.floor(melee / 2) + Math.floor(spiked / 2));
        engine.setBossHp(1200);
        previous = boss(engine).vitals.hp;
      }
      for (const hit of spikeHits(engine)) {
        expect(hit.tick).toBeGreaterThan(start);
        expect(hit.effectiveDamage).toBeLessThanOrEqual(SPIKE_MAX_HIT);
        hits++;
      }
    }
    expect(hits).toBeGreaterThan(0);
  });

  it('misses a player who steps off the cracks before they land', () => {
    const engine = createRun(5);
    const first = wakeAt(engine, 1200);
    let warned: { tick: number; tiles: string[] } | null = null;
    const away: Coordinate = toLocal([1126, 3414]);
    while (engine.currentTick < first + 70) {
      engine.setBossHp(1200);
      engine.advanceTick(warned ? away : BESIDE_BOSS_TILE);
      for (const event of engine.getLastTickEvents()) {
        if (!isEncounterVisualEvent(event) || warned) continue;
        const tiles = event.graphics.filter((cue) => cue.spotAnimId === SPIKE_SPOTANIMS.warning);
        if (tiles.length > 0) warned = { tick: engine.currentTick, tiles: [] };
      }
    }
    expect(warned).not.toBeNull();
    const landed = (warned as { tick: number } | null)?.tick ?? 0;
    expect(spikeHits(engine).filter((hit) => hit.tick === landed + SPIKE_DELAY_TICKS)).toEqual([]);
  });

  it('dashes in place by the wall and cracks under himself, never under a player on the edge', () => {
    // The player on the east edge tile beside him, as in A1 148 and A2 66, 92, 248 and 275.
    const edge: Coordinate = toLocal([1134, 3422]);
    const engine = createRun(5);
    engine.setAttackTarget(VARDORVIS_ID);
    wakeAt(engine, 1200);
    const seen = watch(engine, engine.currentTick + 120, edge, 1200);
    const firsts = seen.warnings.filter((warning) => seen.dashes.includes(warning.tick));
    expect(firsts.length).toBeGreaterThan(0);
    for (const warning of firsts) {
      expect(warning.tiles).not.toContain(key(edge));
      expect(warning.tiles.length).toBe(1);
    }
  });

  it('hops along the wall and back on each in-place dart for a cornered player, facing each hop, and swings a tick after the last', () => {
    // The player on the east edge tile beside his north-east tile, as every recorded dash in place (VARDORVIS_IN_PLACE_DARTS): one dart at 1,200 (A2 66 and 92), two at 900 (A1 148 and 149, A2 248 and 249), three at 200 (K 173 to 175).
    const edge: Coordinate = toLocal([1134, 3422]);
    const base = southWest([1133, 3422]);
    const hopped = southWest([1133, 3423]);
    for (const [hp, darts] of [
      [1200, 1],
      [900, 2],
      [200, 3],
    ] as const) {
      const engine = createRun(5);
      wakeAt(engine, hp);
      const ticks: { tick: number; at: string; facing: number; clips: string[]; cracks: number }[] = [];
      const end = engine.currentTick + 120;
      while (engine.currentTick < end) {
        engine.setBossHp(hp);
        engine.advanceTick(edge);
        const clips: string[] = [];
        let cracks = 0;
        for (const event of engine.getLastTickEvents()) {
          if (!isEncounterVisualEvent(event)) continue;
          for (const cue of event.animations) if (cue.actorId === VARDORVIS_ID) clips.push(cue.clipId);
          cracks += event.graphics.filter((cue) => cue.spotAnimId === SPIKE_SPOTANIMS.warning).length;
        }
        ticks.push({
          tick: engine.currentTick,
          at: key(boss(engine).position),
          facing: boss(engine).facing,
          clips,
          cracks,
        });
      }
      const first = ticks.findIndex((entry, i) => entry.clips.includes(DASH_CLIP) && ticks[i - 1]?.at === key(base));
      const label = `${hp}: ${JSON.stringify(ticks.slice(Math.max(0, first - 2), first + darts + 2))}`;
      expect(first, label).toBeGreaterThan(0);
      for (let dart = 0; dart < darts; dart++) {
        const entry = ticks[first + dart];
        // The first in place cracks once under him (A1 148, A2 66, 92, 248), the later ones none (A1 149, A2 249, K 174 and 175).
        expect(entry.clips, label).toContain(DASH_CLIP);
        expect(entry.cracks, label).toBe(dart === 0 ? 1 : 0);
        // North off his tile, back south on the next dart, and north again on a third, facing each hop (ori 1024, then 0).
        const north = dart % 2 === 0;
        expect(entry.at, label).toBe(key(north ? hopped : base));
        expect(entry.facing, label).toBe(north ? 1024 : 0);
      }
      // The swing comes a tick after the last dart, from the tile that dart left him on: a lone dart's hop stays (A2 67 and 93 swing from the north tile).
      const swing = ticks[first + darts];
      expect(swing.clips, label).toContain('attack');
      expect(swing.at, label).toBe(key(darts % 2 === 1 ? hopped : base));
    }
  });

  it('crosses a player who ran off an in-place dart on its tick from the tile he hopped off, as if he had not hopped (A2 275 and 276, K 71 and 72)', () => {
    const edge: Coordinate = toLocal([1134, 3422]);
    const base = southWest([1133, 3422]);
    const ran = toLocal(VARDORVIS_DODGED_DARTS.A2.playerTile);
    // A first run finds the in-place first dart; a second, identical up to it, runs off on its tick (the player moves after his turn).
    const find = createRun(5);
    wakeAt(find, 900);
    let dashTick = -1;
    let before = '';
    while (dashTick < 0 && find.currentTick < 400) {
      find.setBossHp(900);
      before = key(boss(find).position);
      find.advanceTick(edge);
      const dashed = find
        .getLastTickEvents()
        .some((event) => isEncounterVisualEvent(event) && event.animations.some((cue) => cue.clipId === DASH_CLIP));
      if (dashed && before === key(base)) dashTick = find.currentTick;
    }
    expect(dashTick).toBeGreaterThan(0);
    const engine = createRun(5);
    wakeAt(engine, 900);
    while (engine.currentTick < dashTick - 1) {
      engine.setBossHp(900);
      engine.advanceTick(edge);
    }
    engine.setBossHp(900);
    engine.advanceTick(ran);
    const firstTiles = spikesAt('A2', VARDORVIS_DODGED_DARTS.A2.firstDash).tiles.map(([x, y]) => key(toLocal([x, y])));
    expect(world(engine).getPlayer()?.position).toEqual(ran);
    engine.setBossHp(900);
    engine.advanceTick(ran);
    const tiles = engine
      .getLastTickEvents()
      .flatMap((event) => (isEncounterVisualEvent(event) ? event.graphics : []))
      .filter((cue) => cue.spotAnimId === SPIKE_SPOTANIMS.warning && cue.target.kind === 'tile')
      .map((cue) => key((cue.target as { position: Coordinate }).position));
    // The landing and half X of A2 276, less the first dart's crack, the player's own tile included, and now and then a random crack for it.
    expect(key(boss(engine).position)).toBe(key(southWest(dashAt('A2', VARDORVIS_DODGED_DARTS.A2.dash).to)));
    const recorded = spikesAt('A2', VARDORVIS_DODGED_DARTS.A2.dash).tiles.map(([x, y]) => key(toLocal([x, y])));
    expect(tiles.filter((tile) => recorded.includes(tile)).sort()).toEqual([...recorded].sort());
    expect(tiles.length - recorded.length).toBeLessThanOrEqual(1);
    expect(tiles).toContain(key(ran));
    expect(tiles.filter((tile) => firstTiles.includes(tile))).toEqual([]);
  });

  it('stays on the hop tile for a player who stepped under the tile he hopped off on the hop tick, never moving onto them', () => {
    const edge: Coordinate = toLocal([1134, 3422]);
    const base = southWest([1133, 3422]);
    const hopped = southWest([1133, 3423]);
    // Diagonally south-west from the edge: under his footprint before the hop, beside it after.
    const under = toLocal([1133, 3421]);
    const find = createRun(5);
    wakeAt(find, 900);
    let dashTick = -1;
    while (dashTick < 0 && find.currentTick < 400) {
      find.setBossHp(900);
      const before = key(boss(find).position);
      find.advanceTick(edge);
      const dashed = find
        .getLastTickEvents()
        .some((event) => isEncounterVisualEvent(event) && event.animations.some((cue) => cue.clipId === DASH_CLIP));
      if (dashed && before === key(base)) dashTick = find.currentTick;
    }
    expect(dashTick).toBeGreaterThan(0);
    const engine = createRun(5);
    wakeAt(engine, 900);
    while (engine.currentTick < dashTick - 1) {
      engine.setBossHp(900);
      engine.advanceTick(edge);
    }
    const holds = (sw: Coordinate, tile: Coordinate) =>
      tile[0] >= sw[0] && tile[0] < sw[0] + VARDORVIS_SIZE && tile[1] >= sw[1] && tile[1] < sw[1] + VARDORVIS_SIZE;
    const trail: string[] = [];
    for (let step = 0; step < 4; step++) {
      engine.setBossHp(900);
      const from = key(boss(engine).position);
      const playerBefore: Coordinate = [...(world(engine).getPlayer()?.position ?? under)];
      engine.advanceTick(under);
      const to: Coordinate = [...boss(engine).position];
      trail.push(`${engine.currentTick}: ${from} -> ${key(to)}, player ${key(playerBefore)}`);
      if (engine.currentTick === dashTick) {
        expect(key(to), trail.join('; ')).toBe(key(hopped));
        expect(world(engine).getPlayer()?.position).toEqual(under);
      }
      // The second dart: the player under the tile he hopped off, so he stays on the hop tile.
      if (engine.currentTick === dashTick + 1) expect(key(to), trail.join('; ')).toBe(key(hopped));
      if (key(to) !== from) expect(holds(to, playerBefore), trail.join('; ')).toBe(false);
    }
  });

  it('never lands a dash on the player: a later dash after a player who ran off leaps beside them, at most 3 tiles', () => {
    // Seed 5 at 900 health: a two-dash attack. A first run finds the first dash and where it lands him; a second, identical up to that tick, then sends the player into that landing, or far away.
    const find = createRun(5);
    const first = wakeAt(find, 900);
    let dashTick = -1;
    let landing: Coordinate = [0, 0];
    while (find.currentTick < first + 70 && dashTick < 0) {
      find.setBossHp(900);
      find.advanceTick(BESIDE_BOSS_TILE);
      const dashed = find
        .getLastTickEvents()
        .some((event) => isEncounterVisualEvent(event) && event.animations.some((cue) => cue.clipId === DASH_CLIP));
      if (dashed) {
        dashTick = find.currentTick;
        landing = [...boss(find).position];
      }
    }
    expect(dashTick).toBeGreaterThan(0);
    const under = (sw: Coordinate, tile: Coordinate) =>
      tile[0] >= sw[0] && tile[0] < sw[0] + VARDORVIS_SIZE && tile[1] >= sw[1] && tile[1] < sw[1] + VARDORVIS_SIZE;
    for (const target of [landing, toLocal([1125, 3414])] as Coordinate[]) {
      const engine = createRun(5);
      wakeAt(engine, 900);
      while (engine.currentTick < dashTick - 1) {
        engine.setBossHp(900);
        engine.advanceTick(BESIDE_BOSS_TILE);
      }
      const dashes: { tick: number; moved: boolean }[] = [];
      for (let step = 0; step < 6; step++) {
        engine.setBossHp(900);
        const from: Coordinate = [...boss(engine).position];
        const playerBefore: Coordinate = [...(world(engine).getPlayer()?.position ?? BESIDE_BOSS_TILE)];
        engine.advanceTick(engine.currentTick + 1 >= dashTick ? target : BESIDE_BOSS_TILE);
        const dashed = engine
          .getLastTickEvents()
          .some((event) => isEncounterVisualEvent(event) && event.animations.some((cue) => cue.clipId === DASH_CLIP));
        if (!dashed) continue;
        const to = boss(engine).position;
        const moved = to[0] !== from[0] || to[1] !== from[1];
        // A dash in place leaves a player who ran under him where they stood.
        if (moved) expect(under(to, playerBefore), `tick ${engine.currentTick}: landed on the player`).toBe(false);
        dashes.push({ tick: engine.currentTick, moved });
        // A dash crosses a player beside him, so it never takes him more than 3 tiles.
        expect(
          Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1])),
          `tick ${engine.currentTick}`,
        ).toBeLessThanOrEqual(3);
      }
      // The first dash crosses the player at the start tile. The second, after his chase tick, leaps beside the running player within 3 tiles, never onto them.
      expect(dashes[0]?.moved, JSON.stringify(dashes)).toBe(true);
      expect(dashes, JSON.stringify(dashes)).toHaveLength(2);
    }
  });

  it('follows a player who steps off between darts: the next dart lays its half X around the tile they stepped to', () => {
    // Seed 5 at 900 health: a two-dash attack crossing the player on the start tile. A first run finds the first dash; the others, identical up to it, step on its tick (the player moves after his turn) to each free tile beside them and then stand.
    const find = createRun(5);
    const first = wakeAt(find, 900);
    let dashTick = -1;
    let firstTiles: string[] = [];
    let player: Coordinate = [...BESIDE_BOSS_TILE];
    while (find.currentTick < first + 70 && dashTick < 0) {
      find.setBossHp(900);
      player = [...(world(find).getPlayer()?.position ?? BESIDE_BOSS_TILE)];
      find.advanceTick(BESIDE_BOSS_TILE);
      for (const event of find.getLastTickEvents()) {
        if (!isEncounterVisualEvent(event) || !event.animations.some((cue) => cue.clipId === DASH_CLIP)) continue;
        dashTick = find.currentTick;
        firstTiles = event.graphics
          .filter((cue) => cue.spotAnimId === SPIKE_SPOTANIMS.warning && cue.target.kind === 'tile')
          .map((cue) => key((cue.target as { position: Coordinate }).position));
      }
    }
    expect(dashTick).toBeGreaterThan(0);
    expect(firstTiles).toContain(key(player));
    const steps = [-1, 0, 1]
      .flatMap((dx) => [-1, 0, 1].map((dy): Coordinate => [player[0] + dx, player[1] + dy]))
      .filter((tile) => isInnerFloorTile(tile) && !firstTiles.includes(key(tile)));
    expect(steps.length).toBeGreaterThan(2);
    let outOfReach = 0;
    let inReach = 0;
    let under = 0;
    for (const step of steps) {
      const engine = createRun(5);
      wakeAt(engine, 900);
      while (engine.currentTick < dashTick - 1) {
        engine.setBossHp(900);
        engine.advanceTick(BESIDE_BOSS_TILE);
      }
      const darts: {
        tick: number;
        player: string;
        tiles: string[];
        moved: boolean;
        under: boolean;
        from: Coordinate;
        to: Coordinate;
      }[] = [];
      for (let tick = 0; tick < 4; tick++) {
        engine.setBossHp(900);
        const tile: Coordinate = [...(world(engine).getPlayer()?.position ?? BESIDE_BOSS_TILE)];
        const at = key(tile);
        const start: Coordinate = [...boss(engine).position];
        const from = key(start);
        const under = isPlayerUnderFootprint(start, VARDORVIS_SIZE, tile);
        engine.advanceTick(step);
        for (const event of engine.getLastTickEvents()) {
          if (!isEncounterVisualEvent(event) || !event.animations.some((cue) => cue.clipId === DASH_CLIP)) continue;
          darts.push({
            tick: engine.currentTick,
            player: at,
            moved: key(boss(engine).position) !== from,
            under,
            from: start,
            to: [...boss(engine).position],
            tiles: event.graphics
              .filter((cue) => cue.spotAnimId === SPIKE_SPOTANIMS.warning && cue.target.kind === 'tile')
              .map((cue) => key((cue.target as { position: Coordinate }).position)),
          });
        }
      }
      const label = `step to ${key(step)}: ${JSON.stringify(darts)}`;
      expect(darts[0]?.tick, label).toBe(dashTick);
      const second = darts[1];
      expect(second, label).toBeDefined();
      if (!second) continue;
      expect(second.player, label).toBe(key(step));
      // Beside him, he dashes on the next tick; out of his reach, he spends that tick chasing and dashes on the one after (A1 173 to 175).
      expect([dashTick + 1, dashTick + 2], label).toContain(second.tick);
      // A second dash in place, where the wall or a pillar blocks the leap, cracks nothing, as A1 149 and A2 249.
      if (!second.moved) {
        expect(second.tiles, label).toEqual([]);
        continue;
      }
      // A player who stepped under his landing gets the leap to beside them (`underPlayerDart`) and the A1 98 rows for its side, less the first dart's tiles, their own tile left out.
      if (second.under) {
        const off = underPlayerDart(second.from, VARDORVIS_SIZE, step);
        expect(off?.landing, label).toEqual(second.to);
        const taken = firstTiles.map((tile): Coordinate => {
          const [x, y] = tile.split(',').map(Number);
          return [x, y];
        });
        const expected = off ? spikeTiles(step, off.side, NO_REPLACEMENT, taken, UNDER_PLAYER_SIDE_ROWS) : [];
        const halfX = expected.map(({ tile }) => key(tile));
        expect(second.tiles.filter((tile) => halfX.includes(tile)).sort(), label).toEqual([...halfX].sort());
        if (off) {
          const pool = randomCrackPool(
            step,
            off.side,
            [...taken, ...expected.map(({ tile }) => tile)],
            UNDER_PLAYER_SIDE_ROWS,
          );
          for (const tile of second.tiles.filter((tile) => !halfX.includes(tile))) {
            expect(
              pool.map((crack) => key(crack.tile)),
              label,
            ).toContain(tile);
          }
        }
        expect(second.tiles, label).not.toContain(key(step));
        under++;
        continue;
      }
      // Out of his reach, after his chase tick, he lands against the tile his attack began on and lays 0 to 2 random cracks (P2 202, N1 105, A1 175).
      if (second.tick === dashTick + 2) {
        const origin = darts[0].from;
        expect(catchUpDartLandings(origin, second.from, VARDORVIS_SIZE, step), label).toContainEqual(second.to);
        const taken = firstTiles.map((tile): Coordinate => {
          const [x, y] = tile.split(',').map(Number);
          return [x, y];
        });
        const pool = randomCrackPool(step, dashSide(origin, VARDORVIS_SIZE, step), taken).map(({ tile }) => key(tile));
        expect(second.tiles.length, label).toBeLessThanOrEqual(2);
        for (const tile of second.tiles) expect(pool, label).toContain(tile);
        outOfReach++;
        continue;
      }
      // Otherwise his second set comes under the player's new tile, so they have to step again.
      expect(second.tiles, label).toContain(key(step));
      inReach++;
    }
    expect(outOfReach).toBeGreaterThan(0);
    expect(inReach).toBeGreaterThan(0);
    expect(under).toBeGreaterThan(0);
  });

  it('after his chase tick, leaps beside a player in reach against the tile his attack began on, not in place (P2 202)', () => {
    const p2 = VARDORVIS_CATCH_UP_DARTS.find((dart) => dart.log === 'P2');
    if (!p2) throw new Error('no P2 202');
    const origin = toLocal(p2.origin);
    const stance = toLocal([1131, 3421]);
    const ranTo = toLocal([1133, 3423]);
    const player = toLocal(p2.player);
    const engine = createRun(5);
    wakeAt(engine, 900);
    while (boss(engine).combat.lastAttackTick !== engine.currentTick) {
      engine.setBossHp(900);
      engine.advanceTick(BESIDE_BOSS_TILE);
    }
    // His dash is due on the next slot, with him on P2's tile and the player beside his west edge.
    const encounter = engine['encounter'] as unknown as Record<string, unknown>;
    encounter.attacksSinceDash = ATTACKS_BEFORE_DASH;
    const slot = boss(engine).combat.nextActionTick;
    while (engine.currentTick < slot - 1) {
      engine.setBossHp(900);
      const actor = boss(engine);
      actor.position = [...origin];
      actor.previousPosition = [...origin];
      placePlayer(engine, stance);
      engine.advanceTick(stance);
    }
    const dashed = () =>
      engine
        .getLastTickEvents()
        .some((event) => isEncounterVisualEvent(event) && event.animations.some((cue) => cue.clipId === DASH_CLIP));
    const warned = () =>
      engine
        .getLastTickEvents()
        .flatMap((event) => (isEncounterVisualEvent(event) ? event.graphics : []))
        .filter((cue) => cue.spotAnimId === SPIKE_SPOTANIMS.warning && cue.target.kind === 'tile')
        .map((cue) => key((cue.target as { position: Coordinate }).position));
    // The first dart crosses the player, who runs off it on its tick.
    engine.setBossHp(900);
    engine.advanceTick(ranTo);
    expect(dashed()).toBe(true);
    expect(boss(engine).position).toEqual(toLocal([1129, 3420]));
    const first = warned();
    // The chase tick: no dash; the player steps to the tile north of where he will stand.
    placePlayer(engine, ranTo);
    engine.setBossHp(900);
    engine.advanceTick(player);
    expect(dashed()).toBe(false);
    placePlayer(engine, player);
    const from: Coordinate = [...boss(engine).position];
    engine.setBossHp(900);
    engine.advanceTick(player);
    expect(dashed()).toBe(true);
    expect(boss(engine).position, `from ${key(from)}`).toEqual(toLocal(p2.to));
    const tiles = warned();
    expect(tiles.length).toBeLessThanOrEqual(2);
    const pool = randomCrackPool(
      player,
      dashSide(origin, VARDORVIS_SIZE, player),
      first.map((tile): Coordinate => {
        const [x, y] = tile.split(',').map(Number);
        return [x, y];
      }),
    ).map(({ tile }) => key(tile));
    for (const tile of tiles) expect(pool).toContain(tile);
  });

  it('lays only random cracks on a third dart over a player who stood through all three, never on a tile already cracked (P2 314, P1 325)', () => {
    const counts: number[] = [];
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const engine = createRun(seed);
      const first = wakeAt(engine, 200);
      const seen = watch(engine, first + 70, BESIDE_BOSS_TILE, 200);
      const [one, two, three] = seen.warnings;
      if (!three || three.tick !== one.tick + 2 || two.tick !== one.tick + 1) continue;
      const cracked = [...one.tiles, ...two.tiles];
      expect(
        three.tiles.filter((tile) => cracked.includes(tile)),
        `seed ${seed}`,
      ).toEqual([]);
      counts.push(three.tiles.length);
    }
    expect(counts.length).toBeGreaterThan(0);
    for (const count of counts) expect(count).toBeLessThanOrEqual(5);
  });

  it('lays the other half of the X, less the centre, for a player who stands through both darts (A2 195 and 224)', () => {
    const engine = createRun(5);
    const first = wakeAt(engine, 900);
    const seen = watch(engine, first + 70, BESIDE_BOSS_TILE, 900);
    const [one, two] = seen.warnings;
    expect(two.tick).toBe(one.tick + 1);
    const player = world(engine).getPlayer()?.position ?? BESIDE_BOSS_TILE;
    expect(one.tiles).toContain(key(player));
    expect(two.tiles).not.toContain(key(player));
    expect(two.tiles.filter((tile) => one.tiles.includes(tile))).toEqual([]);
    // The half X less the centre, and at times a random crack for the centre (P1 235).
    expect([4, 5]).toContain(two.tiles.length);
  });

  it('lets a due dash wait for the player in reach without holding his swing: a kiting player still takes his melee', () => {
    const engine = createRun(5);
    const first = wakeAt(engine, 1200);
    // His sixth attack slot is the dash; from his fifth swing on, the player keeps running.
    let attacks = 0;
    while (attacks < 5) {
      engine.setBossHp(1200);
      engine.advanceTick(BESIDE_BOSS_TILE);
      if (boss(engine).combat.lastAttackTick === engine.currentTick) attacks++;
      expect(engine.currentTick).toBeLessThan(first + 60);
    }
    // Laps of the inner floor's corners, never stopping.
    const corners: Coordinate[] = [
      toLocal([1125, 3414]),
      toLocal([1133, 3414]),
      toLocal([1133, 3422]),
      toLocal([1125, 3422]),
    ];
    let corner = 0;
    const start = engine.currentTick;
    let later = 0;
    for (let step = 0; step < 40; step++) {
      engine.setBossHp(1200);
      const at = world(engine).getPlayer()?.position;
      if (at && at[0] === corners[corner][0] && at[1] === corners[corner][1]) corner = (corner + 1) % corners.length;
      engine.advanceTick(corners[corner]);
      if (boss(engine).combat.lastAttackTick === engine.currentTick) later++;
    }
    expect(later, `attacks from tick ${start}`).toBeGreaterThan(0);
  });

  it('hits for the same through Protect from Melee, as the recorded 40 (A2 279)', () => {
    let hits = 0;
    for (const seed of [5, 6, 7, 8]) {
      const engine = createRun(seed);
      engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMelee });
      const first = wakeAt(engine, 1200);
      watch(engine, first + 70, BESIDE_BOSS_TILE, 1200);
      for (const hit of spikeHits(engine)) {
        expect(hit.activePrayer).toBe(PrayerType.ProtectMelee);
        expect(hit.effectiveDamage).toBe(hit.baseDamage);
        hits++;
      }
    }
    expect(hits).toBeGreaterThan(0);
  });

  it('gives a player he cannot reach no safespot: outside the wall they are hit within 10 ticks of standing still', () => {
    // West of the wall once it has risen, out of his reach: where a player who hit him first from range would stand.
    const outside: Coordinate = toLocal([1121, 3418]);
    const engine = createRun(5);
    const first = wakeAt(engine, 1200);
    placePlayer(engine, outside);
    const seen = watch(engine, first + 40, outside, 1200);
    const hits = spikeHits(engine).filter((hit) => hit.tick > first);
    const reached = seen.attacks.some((tick) => tick > first);
    expect(hits.length > 0 || reached).toBe(true);
    expect(Math.min(...hits.map((hit) => hit.tick))).toBeLessThanOrEqual(first + 10);
    // Each crack under the player is a spike on their tile, warned 3 ticks before it lands.
    for (const warning of seen.warnings) expect(warning.tiles).toEqual([key(outside)]);
  });

  it('keeps the enrage melee hold: no swing while a head flies, and no two styles landing on one tick', () => {
    for (const seed of [71, 72, 73]) {
      const engine = createRun(seed);
      const first = wakeAt(engine, ENRAGE_BELOW_HP - 1);
      const seen = watch(engine, first + 150, BESIDE_BOSS_TILE, ENRAGE_BELOW_HP - 1);
      expect(seen.dashes.length).toBeGreaterThan(0);
      const history = engine.getDamageHistory().filter((hit) => hit.targetId === 'player' && hit.tick > first);
      const styles = new Map<number, Set<string>>();
      for (const hit of history) {
        const style =
          hit.sourceNpcTypeId === 12223
            ? 'melee'
            : hit.source === HEAD_DAMAGE_SOURCE
              ? `head-${hit.attackType}`
              : hit.source === SPIKE_DAMAGE_SOURCE
                ? 'spike'
                : null;
        if (!style) continue;
        const set = styles.get(hit.tick) ?? new Set<string>();
        set.add(style);
        styles.set(hit.tick, set);
      }
      for (const [tick, set] of styles) {
        const prayerStyles = [...set].filter((style) => style !== 'spike');
        expect(prayerStyles.length, `seed ${seed} tick ${tick}: ${[...set]}`).toBeLessThanOrEqual(1);
        // A spike is avoided by moving, never by prayer, but it never lands with a head either.
        if (set.has('spike')) expect([...set].some((style) => style.startsWith('head'))).toBe(false);
      }
      // Every swing after a dash still carries its pair and keeps the hold: 5 ticks from the dash's swing to the next.
      for (const dash of seen.dashes) {
        const swing = seen.swings.find((tick) => tick > dash);
        const next = seen.swings.find((tick) => swing !== undefined && tick > swing);
        if (swing !== undefined && next !== undefined && !seen.dashes.some((d) => d > swing && d < next)) {
          expect(next - swing, `seed ${seed} dash ${dash}`).toBeGreaterThanOrEqual(5);
        }
      }
    }
  });

  it('dashes after a Strangle 8 ticks after the entangle, crossing a player in the open as every recorded post-Strangle dash did (P1 147, 199, 234, 323, P2 173, 312)', () => {
    for (const recorded of VARDORVIS_POST_STRANGLE_DARTS) {
      const label = `${recorded.log} ${recorded.entangle}`;
      const { entangle, darts } = strangleThenDash(
        toLocal(recorded.darts[0].from),
        toLocal(recorded.darts[0].player),
        recorded.hp,
      );
      expect(
        darts.map((dart) => dart.tick - entangle),
        label,
      ).toEqual(recorded.darts.map((dart) => dart.tick - recorded.entangle));
      const cracked: string[] = [];
      recorded.darts.forEach((dart, index) => {
        const seen = darts[index];
        const player = toLocal(dart.player);
        expect(seen.from, `${label} dart ${index + 1}`).toEqual(toLocal(dart.from));
        expect(seen.to, `${label} dart ${index + 1}`).toEqual(toLocal(dart.to));
        const random = new Set(dart.random.map((tile) => key(toLocal(tile))));
        const halfX = recordedTiles(dart.tiles.filter(([x, y]) => !random.has(key(toLocal([x, y])))));
        const laid = seen.tiles;
        for (const tile of halfX) expect(laid, `${label} dart ${index + 1}`).toContain(tile);
        // Anything else is a random crack of the 5 by 5 around the player, never their tile or a tile already cracked.
        for (const tile of laid.filter((tile) => !halfX.includes(tile))) {
          const [x, y] = tile.split('@')[0].split(',').map(Number);
          expect(Math.max(Math.abs(x - player[0]), Math.abs(y - player[1])), `${label} ${tile}`).toBeLessThanOrEqual(2);
          expect(key([x, y]), `${label} ${tile}`).not.toBe(key(player));
          expect(cracked, `${label} ${tile}`).not.toContain(key([x, y]));
        }
        cracked.push(...laid.map((tile) => tile.split('@')[0]));
      });
    }
  });

  it('crosses a player in the open after a Strangle when a pillar stands where the mirror would land him, laying the whole half X', () => {
    // The player on 1131, 3421 with him south of them: the mirror through their tile, 1131, 3422, covers the pillar at 1131, 3423, with floor all around.
    const origin = toLocal([1130, 3419]);
    const stance = toLocal([1131, 3421]);
    expect(dashLanding(origin, VARDORVIS_SIZE, stance)).toBeNull();
    const { entangle, darts } = strangleThenDash(origin, stance, 1000);
    expect(darts[0].tick).toBe(entangle + 8);
    // Not the hop in place along the wall: the nearest landing beside the player off his own side, as for a player under him where a pillar blocks the far side (`crossingLanding`).
    expect(darts[0].to).toEqual(toLocal([1129, 3420]));
    expect(isPlayerUnderFootprint(darts[0].to, VARDORVIS_SIZE, stance)).toBe(false);
    expect(laidTiles(spikeTiles(stance, 'south', NO_REPLACEMENT))).toEqual(darts[0].tiles);
    expect(darts[0].tiles).toHaveLength(5);
  });
});

/** Puts him on `origin` and the player on `stance` with a Strangle due and his dash due after it, clicks every spore, and records his darts after the Strangle (the player standing still) with their cracks. */
function strangleThenDash(origin: Coordinate, stance: Coordinate, hp: number) {
  const engine = createRun(5);
  wakeAt(engine, hp);
  while (boss(engine).combat.lastAttackTick !== engine.currentTick) {
    engine.setBossHp(hp);
    engine.advanceTick(BESIDE_BOSS_TILE);
  }
  const encounter = engine['encounter'] as unknown as Record<string, unknown>;
  encounter.strangleDue = true;
  encounter.lastWaveWasStrangle = true;
  encounter.attacksSinceDash = ATTACKS_BEFORE_DASH - 2;
  const slot = boss(engine).combat.nextActionTick;
  while (engine.currentTick < slot - 1) {
    engine.setBossHp(hp);
    const actor = boss(engine);
    actor.position = [...origin];
    actor.previousPosition = [...origin];
    placePlayer(engine, stance);
    engine.advanceTick(stance);
  }
  let entangle = -1;
  let last = -1;
  const darts: { tick: number; from: Coordinate; to: Coordinate; tiles: string[] }[] = [];
  while (engine.currentTick < slot + 30 && (last < 0 || engine.currentTick < last + 2)) {
    engine.setBossHp(hp);
    for (let component = 0; component < 6; component++) {
      const input = { kind: 'interfaceClick', interfaceId: STRANGLE_INTERFACE_ID, component } as const;
      if (engine.acceptsEncounterInput(input)) engine.queueInterfaceClick(STRANGLE_INTERFACE_ID, component);
    }
    const from: Coordinate = [...boss(engine).position];
    engine.advanceTick(stance);
    const visuals = engine.getLastTickEvents().filter(isEncounterVisualEvent);
    const clips = visuals.flatMap((event) => event.animations.filter((cue) => cue.actorId === VARDORVIS_ID));
    if (clips.some((cue) => cue.clipId === STRANGLE_CLIPS.start)) entangle = engine.currentTick;
    if (!clips.some((cue) => cue.clipId === DASH_CLIP)) continue;
    last = engine.currentTick;
    darts.push({
      tick: engine.currentTick,
      from,
      to: [...boss(engine).position],
      tiles: visuals
        .flatMap((event) => event.graphics)
        .filter((cue) => cue.spotAnimId === SPIKE_SPOTANIMS.warning && cue.target.kind === 'tile')
        .map((cue) => `${key((cue.target as { position: Coordinate }).position)}@${cue.delayCycles}`)
        .sort(),
    });
  }
  expect(entangle).toBeGreaterThan(0);
  expect(darts.length).toBeGreaterThan(0);
  return { entangle, darts };
}
