import type { EnvironmentalDamage } from '../../../core/encounters/types';
import type { Coordinate } from '../../../types/simulation';

/**
 * `colosseum_molten_pool_1` (RuneLite gameval ObjectID1, runelite 31bc644). Capture A adds it, shape
 * 10, for every Volatility III pool (9/9, wave 11). The Reentry pools use it too here; the cache also
 * has `_2` and `_3` (50744/50745), but no capture shows which one Reentry II/III place (POLICY).
 */
export const COLOSSEUM_MOLTEN_POOL_LOC_ID = 50743;

export const COLOSSEUM_MOLTEN_POOL_SOURCE = 'ColosseumMoltenPool';

/**
 * Wiki /w/Molten_Sand oldid=15329726: the Reentry and Volatility III sand deals "up to 15 damage every
 * other tick" (W-Strat oldid=15414089: "up to 15 damage every two ticks"). No capture has the player on
 * a pool. POLICY: typeless, uniform 1-15, at most one hit per two ticks.
 */
export const COLOSSEUM_MOLTEN_POOL_MIN_DAMAGE = 1;
export const COLOSSEUM_MOLTEN_POOL_MAX_DAMAGE = 15;
export const COLOSSEUM_MOLTEN_POOL_HIT_INTERVAL_TICKS = 2;

/**
 * Third-party encounter recordings (not redistributed, used by maintainer decision): Reentry II's extra
 * pool is added one tick after the javelin's (17/17 on the south-west tile, 1/1 fallback). POLICY:
 * Reentry III's third tile one tick after the second.
 */
export const REENTRY_EXTRA_POOL_DELAY_TICKS = 1;

const NEIGHBOURS: readonly Coordinate[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

const tileKey = ([x, y]: Readonly<Coordinate>): string => `${x},${y}`;

/** What a pool may land on: walkable floor, and no other sand. */
export interface MoltenPoolPlacement {
  readonly isFloor: (tile: Readonly<Coordinate>) => boolean;
  /** Another sand kind on the tile (Sol's), which a pool leaves alone. */
  readonly isCoveredElsewhere?: (tile: Readonly<Coordinate>) => boolean;
}

interface PendingExtraPool {
  readonly tick: number;
  readonly preferred: Coordinate;
  readonly anchor: Coordinate;
  /** Reentry III: the west tile of this one follows. */
  readonly thenWest: boolean;
}

/**
 * The Fortis Colosseum's modifier sand (Volatility III, Reentry): one run's pools, from wave to wave
 * and into Sol's fight. Plain run state: it draws only from the stream its owner passes for a
 * fallback tile, so the ordinary path draws nothing.
 *
 * - A pool on a tile that already has one, of either kind, adds nothing (W-Mod: Sol's sand "has no
 *   additional effect" on a covered tile; POLICY for the reverse).
 * - Damage is checked against the player's start-of-tick tile, from the tick after a pool appears
 *   (POLICY), and never between waves (Wiki /w/Molten_Sand oldid=15329726, 17 April 2024).
 * - Without Reentry II/III every pool goes at the wave's completion (capture A: replaced over Tc and
 *   Tc+1, A:4868-4869; the third-party recordings delete them on the wave's last tick). POLICY: all at
 *   Tc. With Reentry II/III they stay for the rest of the run (W-Mod rev 15163385).
 */
export class ColosseumMoltenPools {
  /** In the order they were added. */
  private readonly pools = new Map<string, Coordinate>();
  private pending: PendingExtraPool[] = [];
  private lastHitTick: number | null = null;

  isCovered(tile: Readonly<Coordinate>): boolean {
    return this.pools.has(tileKey(tile));
  }

  /** The pools on the floor, for the snapshot's LOCs. */
  tiles(): Coordinate[] {
    return [...this.pools.values()].map(([x, y]): Coordinate => [x, y]);
  }

  /** A pool on `tile` unless one, or other sand, is there already. True if it was added. */
  add(tile: Readonly<Coordinate>, placement: Pick<MoltenPoolPlacement, 'isCoveredElsewhere'> = {}): boolean {
    if (this.isCovered(tile) || placement.isCoveredElsewhere?.(tile)) return false;
    this.pools.set(tileKey(tile), [tile[0], tile[1]]);
    return true;
  }

  /**
   * A javelin's artillery landing with Reentry owned (W-Mod rev 15163385, W-Strat rev 15414089): a pool
   * on its tile, then for tier II its south-west tile a tick later, and for tier III the tile west of
   * that one a tick after (W-Strat, stated twice; W-Mod says west of the targeted tile, open question
   * B7). The third-party recordings put the javelin's pool on the blast tick: 165 landings, and the 11
   * casts without one had their colossus dead by T+3.
   */
  landArtillery(target: Readonly<Coordinate>, tick: number, tier: number, placement: MoltenPoolPlacement): void {
    this.add(target, placement);
    if (tier < 2) return;
    this.pending.push({
      tick: tick + REENTRY_EXTRA_POOL_DELAY_TICKS,
      preferred: [target[0] - 1, target[1] - 1],
      anchor: [target[0], target[1]],
      thenWest: tier >= 3,
    });
  }

  /**
   * Reentry's extra pools now due. A preferred tile that is not floor or already has sand moves to a
   * random free floor tile beside its anchor (the target for the second tile, the second for the
   * third): W-Strat's "or a random tile if that tile is blocked/covered". POLICY: uniform over the
   * eight neighbours, one `random()` per fallback and none otherwise; with none free, no pool. The one
   * recorded fallback (a pillar) went to the west tile.
   */
  advance(tick: number, random: () => number, placement: MoltenPoolPlacement): void {
    const due = this.pending.filter((entry) => entry.tick <= tick);
    if (due.length === 0) return;
    this.pending = this.pending.filter((entry) => entry.tick > tick);
    for (const entry of due) {
      const tile = this.extraTile(entry, random, placement);
      if (!tile) continue;
      this.add(tile, placement);
      if (entry.thenWest)
        this.pending.push({
          tick: tick + REENTRY_EXTRA_POOL_DELAY_TICKS,
          preferred: [tile[0] - 1, tile[1]],
          anchor: tile,
          thenWest: false,
        });
    }
  }

  private extraTile(entry: PendingExtraPool, random: () => number, placement: MoltenPoolPlacement): Coordinate | null {
    const free = (tile: Readonly<Coordinate>) =>
      placement.isFloor(tile) && !this.isCovered(tile) && !placement.isCoveredElsewhere?.(tile);
    if (free(entry.preferred)) return entry.preferred;
    const candidates = NEIGHBOURS.map(([dx, dy]): Coordinate => [entry.anchor[0] + dx, entry.anchor[1] + dy]).filter(
      free,
    );
    if (candidates.length === 0) return null;
    return candidates[Math.floor(random() * candidates.length)]!;
  }

  /** The player's start-of-tick tile on a pool, at most once per two ticks. Only while a wave is fought. */
  resolve(playerStartTile: Readonly<Coordinate>, tick: number): EnvironmentalDamage[] {
    if (!this.isCovered(playerStartTile)) return [];
    if (this.lastHitTick !== null && tick - this.lastHitTick < COLOSSEUM_MOLTEN_POOL_HIT_INTERVAL_TICKS) return [];
    this.lastHitTick = tick;
    return [
      {
        baseDamage: [COLOSSEUM_MOLTEN_POOL_MIN_DAMAGE, COLOSSEUM_MOLTEN_POOL_MAX_DAMAGE],
        attackType: 'typeless',
        source: COLOSSEUM_MOLTEN_POOL_SOURCE,
        playerPosition: [playerStartTile[0], playerStartTile[1]],
      },
    ];
  }

  /** Tc: the pools go unless Reentry II or III is owned. Extra pools still due land after it. */
  completeWave(reentryTier: number): void {
    if (reentryTier < 2) this.pools.clear();
  }

  /** Pools under the tiles a new loc takes (Sol's fence at C) are replaced by it. */
  removeTiles(tiles: Iterable<Readonly<Coordinate>>): void {
    for (const tile of tiles) this.pools.delete(tileKey(tile));
  }
}
