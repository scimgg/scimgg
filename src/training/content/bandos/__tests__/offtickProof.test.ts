// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { isCoreEvent } from '../../../../core/events/types';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { PrayerType } from '../../../../types/simulation';
import { itemStatsAvailable, loadItemStats, plainEngineFor, saveArena } from '../../../__tests__/testEngine';
import { TrainingDriver } from '../../../driver';
import type { Sample, TakeInput, Tech, TickInput, Tile } from '../../../model';
import { protect, variationsOf, walkTo } from '../../../tech';
import { attackSergeant, bandos, GRAARDOR, protectAgainst, SERGEANTS } from '../binding';
import { lapsThrough } from '../doorAltar';
import offtick from '../offtick-prayers.tech';
import { CLEANUP_SEEDS, GRAARDOR_DIES_ON, STEELWILL_DIES_ON } from '../seeds';
import sergeants from '../sergeants.tech';

/**
 * The proof behind the off-tick prayer drill (`bandos-offtick-prayers`, whose worlds are these): the clean-up's quiet
 * Graardor kill, then ordinary inputs only (Protect from Magic and a click on Steelwill as Graardor dies,
 * one run north as Steelwill dies, Protect from Missiles) leave Grimspike and Strongstack alive, both in
 * reach, on separate attack ticks. Standing still from the seek, each keeps his own 5-tick clock, so the
 * separation `d` (Strongstack's launch, in ticks after Grimspike's) never changes. How far north the run
 * goes sets `d`: Strongstack is due to swing on the tick after the click, finds the player out of reach,
 * and follows one tile a tick, swinging on the tick he steps beside him; each tile of lead delays his
 * clock by a tick. Grimspike, two to seven tiles away with nothing in the way, never moves.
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

const GRIMSPIKE = SERGEANTS.grimspike.id;
const STRONGSTACK = SERGEANTS.strongstack.id;
const STEELWILL = SERGEANTS.steelwill.id;

/** The first input after his death: the reposition, and Protect from Missiles. */
const REPOSITION_BEFORE = STEELWILL_DIES_ON + 1;
/** Where the player stands as Steelwill dies; Strongstack is on the tile south, Grimspike at (52, 50). */
const STANDING: Tile = [54, 52];
/** The seek: Grimspike's next throw is the tick after it, every arrangement long settled. */
const SEEK = 100;
const FIRST_THROW = SEEK + 1;
const CYCLES = 12;

/** Tiles north the player runs, by the separation it leaves. 0 tiles: no reposition. */
const RUN_NORTH: Readonly<Record<number, number>> = { 2: 0, 3: 2, 4: 3, 0: 4, 1: 5 };

function prefixFor(d: number): TickInput[] {
  const north = RUN_NORTH[d];
  return [
    ...lapsThrough(GRAARDOR_DIES_ON - 1),
    { beforeTick: GRAARDOR_DIES_ON + 1, input: protectAgainst('steelwill') },
    { beforeTick: GRAARDOR_DIES_ON + 1, input: attackSergeant('steelwill') },
    { beforeTick: REPOSITION_BEFORE, input: protectAgainst('grimspike') },
    ...(north === 0 ? [] : [{ beforeTick: REPOSITION_BEFORE, input: walkTo([STANDING[0], STANDING[1] + north]) }]),
  ];
}

function drillFor(d: number): Tech {
  return {
    ...sergeants,
    situation: bandos.situation({ sergeants: true, ...CLEANUP_SEEDS, prefix: prefixFor(d), throughTick: SEEK }),
  };
}

interface Hit {
  readonly kind: string;
  readonly damage: number;
  readonly prayedCorrectly: boolean | null;
}

interface Row {
  readonly tick: number;
  readonly player: Tile;
  readonly grimspike: Tile | null;
  readonly strongstack: Tile | null;
  readonly living: readonly string[];
  readonly prayer: PrayerType | null;
  readonly target: string | null;
  /** Sources of the attacks started on the player this tick. */
  readonly attacks: readonly string[];
  readonly hits: readonly Hit[];
  readonly died: readonly string[];
}

function rowOf(sample: Sample): Row {
  const tile = (id: string): Tile | null => {
    const npc = sample.state.npcs.find((each) => each.id === id && each.alive);
    return npc === undefined ? null : [npc.position[0], npc.position[1]];
  };
  return {
    tick: sample.tick,
    player: [sample.state.playerPosition[0], sample.state.playerPosition[1]],
    grimspike: tile(GRIMSPIKE),
    strongstack: tile(STRONGSTACK),
    living: sample.state.npcs.filter((npc) => npc.alive).map((npc) => npc.id),
    prayer: sample.state.activePrayer,
    target: sample.state.attackTarget,
    attacks: sample.events.flatMap((event) =>
      event.type === 'attack_started' && event.targetId === 'player' ? [String(event.sourceId)] : [],
    ),
    hits: sample.events.flatMap((event) =>
      isCoreEvent(event, 'hit_applied') && event.targetId === 'player'
        ? [{ kind: event.attackKind, damage: event.damage, prayedCorrectly: event.prayedCorrectly }]
        : [],
    ),
    died: sample.events.flatMap((event) => (event.type === 'actor_died' ? [String(event.actorId)] : [])),
  };
}

/**
 * The drill's situation seeked as a lesson seeks it, then `ticks` more ticks standing still with only
 * `prayers` (by absolute tick) applied: the seek's own sample and one row per tick after it.
 */
function stand(d: number, prayers: ReadonlyMap<number, TakeInput> = new Map(), ticks = CYCLES * 5 + 4) {
  const drill = drillFor(d);
  const driver = new TrainingDriver(plainEngineFor(drill, itemStats));
  const { sample, walkTarget } = driver.applySituation(drill);
  const seek = rowOf(sample);
  const rows: Row[] = [];
  for (let tick = SEEK + 1; tick <= SEEK + ticks; tick++) {
    const prayer = prayers.get(tick);
    if (prayer !== undefined) driver.apply(prayer);
    rows.push(rowOf(driver.advance()!));
  }
  return { seek, walkTarget, rows };
}

/** The whole fight from tick one with the drill's prefix, for the prefix's own facts. */
function prefixRows(d: number): Row[] {
  const tech = { ...sergeants, situation: { ...drillFor(d).situation, prefix: [], throughTick: 0 } };
  const driver = new TrainingDriver(plainEngineFor(tech, itemStats));
  driver.applySituation(tech);
  const inputs = prefixFor(d);
  const rows: Row[] = [];
  for (let tick = 1; tick <= SEEK; tick++) {
    for (const input of inputs) if (input.beforeTick === tick) driver.apply(input.input);
    rows.push(rowOf(driver.advance()!));
  }
  return rows;
}

const launches = (rows: readonly Row[], id: string) =>
  rows.filter((row) => row.attacks.includes(id)).map((row) => row.tick);
const chebyshev = (a: Tile, b: Tile) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const cardinallyBeside = (a: Tile, b: Tile) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1;

const MELEE = protect('melee');
const MISSILES = protect('range');

/** Prayer switches by absolute tick over the stand, one entry per change. */
type Plan = (d: number) => Map<number, TakeInput>;
const throws = Array.from({ length: CYCLES + 1 }, (_, cycle) => FIRST_THROW + 5 * cycle);
const plans: Readonly<Record<string, Plan>> = {
  /** The example: Protect from Melee a tick after Grimspike's throw, Missiles a tick after Strongstack's swing. */
  example: (d) => new Map(throws.flatMap((g) => [[g + 1, MELEE] as const, [g + d + 1, MISSILES] as const])),
  /** Each switch one tick later than the example's. */
  late: (d) => new Map(throws.flatMap((g) => [[g + 2, MELEE] as const, [g + d + 2, MISSILES] as const])),
  /** The prayers the wrong way round: Missiles after Grimspike's throw, Melee after Strongstack's swing. */
  inverted: (d) => new Map(throws.flatMap((g) => [[g + 1, MISSILES] as const, [g + d + 1, MELEE] as const])),
  campMissiles: () => new Map(),
  campMelee: () => new Map([[FIRST_THROW, MELEE]]),
};

/** Each launch with the prayer on its sample and how its hit was judged, in order. */
function judged(rows: readonly Row[]) {
  const pending: Record<'range_arrow' | 'melee_crush', number[]> = { range_arrow: [], melee_crush: [] };
  const out: {
    tick: number;
    who: 'grimspike' | 'strongstack';
    prayer: PrayerType | null;
    hit: Hit | null;
    /** The prayer on the sample the hit landed on. */
    landedUnder: PrayerType | null;
  }[] = [];
  for (const row of rows) {
    for (const id of row.attacks) {
      const who = id === GRIMSPIKE ? 'grimspike' : 'strongstack';
      out.push({ tick: row.tick, who, prayer: row.prayer, hit: null, landedUnder: null });
      pending[who === 'grimspike' ? 'range_arrow' : 'melee_crush'].push(out.length - 1);
    }
    for (const hit of row.hits) {
      const index = pending[hit.kind as 'range_arrow' | 'melee_crush']?.shift();
      if (index === undefined) throw new Error(`unmatched ${hit.kind} hit on ${row.tick}`);
      out[index] = { ...out[index], hit, landedUnder: row.prayer };
    }
  }
  return out;
}

const OFFSETS = [1, 2, 3, 4] as const;

describe.skipIf(!WITH_ITEM_STATS)('an off-tick pair of sergeants, made by ordinary inputs', () => {
  it("is the drill's worlds: each one's situation is the prefix proved here for its separation", () => {
    const worlds = variationsOf(offtick);
    expect(worlds.map((world) => world.situation)).toEqual([2, 3, 1, 4].map((d) => drillFor(d).situation));
  });

  it("kills Steelwill on the pinned tick with the clean-up example's opening, whatever the run after", () => {
    for (const d of [...OFFSETS, 0]) {
      const rows = prefixRows(d);
      expect(rows.find((row) => row.tick === GRAARDOR_DIES_ON)!.living).not.toContain(GRAARDOR);
      expect(
        rows.filter((row) => row.died.length > 0).map((row) => [row.tick, row.died]),
        `d=${d}`,
      ).toEqual([
        [GRAARDOR_DIES_ON, [GRAARDOR]],
        [STEELWILL_DIES_ON, [STEELWILL]],
      ]);
      const before = rows.find((row) => row.tick === STEELWILL_DIES_ON)!;
      expect(before.player).toEqual(STANDING);
      expect(before.strongstack).toEqual([54, 51]);
      expect(before.grimspike).toEqual([52, 50]);
      // The kill drops the attack target itself: no click is needed to stand still.
      expect(before.target).toBeNull();
    }
  });

  it.each(OFFSETS)('d=%i: settles before the seek and stays separated for twelve cycles standing still', (d) => {
    const { seek, walkTarget, rows } = stand(d);
    const north = RUN_NORTH[d];
    const player: Tile = [STANDING[0], STANDING[1] + north];
    expect(seek.player).toEqual(player);
    expect(seek.prayer).toBe(PrayerType.ProtectRange);
    expect(seek.target).toBeNull();
    expect([...seek.living].sort()).toEqual([GRIMSPIKE, STRONGSTACK].sort());
    // Standing still is carrying on toward the tile already reached, or no click at all.
    expect(walkTarget).toEqual(north === 0 ? null : player);
    expect(seek.strongstack).toEqual([player[0], player[1] - 1]);
    expect(seek.grimspike).toEqual([52, 50]);

    const cycles = rows.slice(0, CYCLES * 5);
    expect(launches(cycles, GRIMSPIKE)).toEqual(throws.slice(0, CYCLES));
    expect(launches(cycles, STRONGSTACK)).toEqual(throws.slice(0, CYCLES).map((g) => g + d));
    for (const row of rows) {
      expect(
        row.attacks.every((id) => id === GRIMSPIKE || id === STRONGSTACK),
        `${row.tick}`,
      ).toBe(true);
      expect(row.attacks.length, `${row.tick}: never both on one tick`).toBeLessThanOrEqual(1);
      expect(row.player).toEqual(seek.player);
      expect(row.grimspike).toEqual(seek.grimspike);
      expect(row.strongstack).toEqual(seek.strongstack);
      expect(chebyshev(row.player, row.grimspike!)).toBeLessThanOrEqual(10);
      expect(cardinallyBeside(row.player, row.strongstack!)).toBe(true);
    }
  });

  it('the same run one tile shorter than d=1 puts both on one tick: the reposition is exact', () => {
    const { rows } = stand(0);
    expect(launches(rows.slice(0, CYCLES * 5), GRIMSPIKE)).toEqual(launches(rows.slice(0, CYCLES * 5), STRONGSTACK));
  });

  it("d=3: Strongstack swings on the tick he steps beside the player, a tick late; Grimspike's clock is untouched", () => {
    const rows = prefixRows(3).filter((row) => row.tick >= STEELWILL_DIES_ON && row.tick <= SEEK);
    // He was due to swing on 88, the tick after the run's click; the player was two tiles off by then.
    expect(rows.slice(0, 5).map((row) => [row.tick, row.player, row.strongstack, row.attacks])).toEqual([
      [86, [54, 52], [54, 51], [GRIMSPIKE]],
      [87, [54, 54], [54, 51], []],
      [88, [54, 54], [54, 52], []],
      [89, [54, 54], [54, 53], [STRONGSTACK]],
      [90, [54, 54], [54, 53], []],
    ]);
    expect(launches(rows, GRIMSPIKE)).toEqual([86, 91, 96]);
    expect(launches(rows, STRONGSTACK)).toEqual([89, 94, 99]);
  });

  describe.each(OFFSETS)('d=%i prayers', (d) => {
    const run = (plan: keyof typeof plans) => judged(stand(d, plans[plan](d)).rows).filter((each) => each.hit !== null);
    const protectedLaunch = (each: ReturnType<typeof run>[number]) =>
      each.hit!.prayedCorrectly === true &&
      each.prayer === (each.who === 'grimspike' ? PrayerType.ProtectRange : PrayerType.ProtectMelee);

    it('the example switches protect every launch, each judged on its launch tick', () => {
      const launched = run('example');
      expect(launched.length).toBeGreaterThanOrEqual(2 * CYCLES);
      expect(launched.filter((each) => !protectedLaunch(each))).toEqual([]);
      expect(launched.every((each) => each.hit!.damage === 0)).toBe(true);
      // Switching prayers moves nobody's clock.
      expect(launched.filter((each) => each.who === 'grimspike').map((each) => each.tick)).toEqual(
        throws.slice(0, launched.filter((each) => each.who === 'grimspike').length),
      );
      expect(launched.filter((each) => each.who === 'strongstack').map((each) => each.tick)).toEqual(
        throws.slice(0, launched.filter((each) => each.who === 'strongstack').length).map((g) => g + d),
      );
      // An axe still in the air as Protect from Melee goes up is judged by the prayer it was thrown into.
      // At d=1 the 7-tile throw lands two ticks on, after Missiles is back up.
      const axes = launched.filter((each) => each.who === 'grimspike');
      expect(new Set(axes.map((each) => each.landedUnder))).toEqual(
        new Set([d === 1 ? PrayerType.ProtectRange : PrayerType.ProtectMelee]),
      );
    });

    it('camping either prayer, or the inverted switches, leave the other sergeant unprotected', () => {
      const missiles = run('campMissiles');
      expect(missiles.filter((each) => each.who === 'strongstack').every((each) => !protectedLaunch(each))).toBe(true);
      expect(missiles.filter((each) => each.who === 'grimspike').every(protectedLaunch)).toBe(true);
      const melee = run('campMelee');
      expect(melee.filter((each) => each.who === 'grimspike').every((each) => !protectedLaunch(each))).toBe(true);
      expect(melee.filter((each) => each.who === 'strongstack').every(protectedLaunch)).toBe(true);
      // The first throw is under the seek's Missiles; every launch after is under the other prayer.
      const inverted = run('inverted');
      expect(inverted.slice(1).every((each) => !protectedLaunch(each))).toBe(true);
      for (const failing of [missiles, melee, inverted]) {
        expect(failing.reduce((sum, each) => sum + each.hit!.damage, 0)).toBeGreaterThan(0);
      }
    });

    it('a switch a tick late fails only across the one-tick gap', () => {
      const late = run('late');
      const failed = late.filter((each) => !protectedLaunch(each));
      if (d === 1) {
        // Every swing: Protect from Melee goes up the tick after it.
        expect(failed).toEqual(late.filter((each) => each.who === 'strongstack'));
      } else if (d === 4) {
        // Every throw but the first, which the seek's Missiles covers.
        expect(failed.map((each) => each.tick)).toEqual(
          late.filter((each) => each.who === 'grimspike' && each.tick > FIRST_THROW).map((each) => each.tick),
        );
      } else {
        expect(failed).toEqual([]);
      }
    });
  });
});
