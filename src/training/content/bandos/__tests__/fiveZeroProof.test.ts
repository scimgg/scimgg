// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EQUIPMENT_PRESETS } from '../../../../data/playerPresets';
import { BandosEncounter } from '../../../../encounters/bandos/BandosEncounter';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { itemStatsAvailable, loadItemStats, plainEngineFor, saveArena } from '../../../__tests__/testEngine';
import { TrainingDriver } from '../../../driver';
import type { Situation, TakeInput, TickInput, Tile } from '../../../model';
import { walkTo } from '../../../tech';
import { bandosState, GRAARDOR, SHOOT } from '../binding';
import { SHADOW_SEEDS, SHADOW_SERGEANT_SEEDS } from '../seeds';
import shadowCrossing from '../shadow-crossing.tech';
import { ANGLERFISH, lapInputs, PILE, shadowAttack, shadowSituation, TAKE } from '../shadowLap';

/**
 * Proof of GeChallengeM's "No Tickloss 5:0" with Tumeken's shadow on the engine, with the game's item
 * stats: the Shadow lessons' own setup (`shadowSituation`: the Magic preset on the respawn preset,
 * pinned seeds, no constructor options, started on C) and the lessons' driver.
 *
 * Sources: GeChallengeM, "Solo Bandos GWD with the Shadow/Crossbows (No Tickloss 5:0)",
 * https://www.youtube.com/watch?v=6pnQRZi5LMg (2022-09-09; its markers, https://pastebin.com/tpEPmgqr,
 * are the tiles below), read frame by frame against the client's tick counter (0:10 to 0:36);
 * Momo Flip, "OSRS Tumeken's Shadow - General Graardor 5:0 Method" (O0F-Yb_lPaU), whose description
 * and markers (1 on B, 2 on A, 5 on C with an anglerfish) give the same route; OSRS Wiki, General
 * Graardor/Strategies ("5:0 kiting", which Zorya's tome is too fast for). Facts spec, Shadow 5:0.
 *
 * The lap, by tick since Graardor appears (T0, the tick he is clicked; the video's counter 2490), five
 * attacks and a lap every 25 ticks:
 * - T1 attack from B (56,54), where the player waits; click A (49,51). On A from T5.
 * - T6 attack from A; click D (54,44). On D from T10.
 * - T11 attack from D; click (56,42), then (55,41) on T13 (the video's blue column, "required ... 2
 *   ticks after having attacked"), then E (51,40). On E from T15.
 * - T16 attack from E; click Take on the item dropped on C (59,48) ("Red-X on item on this tile"; the
 *   video's is a shark, "Take Shark", Momo Flip's an anglerfish, the lessons' the Magic preset's
 *   anglerfish): the run to it passes under Graardor, and the Take in hand holds him there (the red-X
 *   hold). On C on T20.
 * - T21 attack from C; click the orange tile (57,53), then B on T24 (0:25.08). On B on T25.
 * - T26 attack from B: the next lap.
 * The item is never picked up: the attack clicked on the tick the player reaches C replaces the Take.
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

const SHADOW = EQUIPMENT_PRESETS.bandos.shadow;
const A: Tile = [49, 51];
const B: Tile = [56, 54];
const C: Tile = [59, 48];
const D: Tile = [54, 44];
const E: Tile = [51, 40];
/** The respawn preset's appearance tick (policy 4): T0. */
const APPEARS = 10;
const LAP = 25;
/** The ticks into a lap of the five attacks, and the tile each is made from. */
const ATTACKS: readonly (readonly [number, Tile])[] = [
  [1, B],
  [6, A],
  [11, D],
  [16, E],
  [21, C],
];

type Step = TakeInput | 'drop angler' | 'take angler';

/** The lessons' setup, with the sergeants or not, on one seed for both rolls; `magic` lowers the level. */
function situation(options: { sergeants: boolean; seed: number; magic?: number }): Situation {
  const base = shadowSituation({
    sergeants: options.sergeants,
    encounterSeed: options.seed,
    combatSeed: options.seed,
    throughTick: 0,
  });
  const { stats } = base.baseline;
  return {
    ...base,
    prefix: [],
    baseline: {
      ...base.baseline,
      stats: options.magic === undefined ? stats : { ...stats, magic: { current: options.magic, max: options.magic } },
    },
  };
}

/** The video's inputs, by the tick they are processed on, for `laps` laps. */
function videoLap(laps: number, options: { readonly take?: boolean } = {}): Map<number, Step[]> {
  const inputs = new Map<number, Step[]>();
  const add = (tick: number, step: Step) => inputs.set(tick, [...(inputs.get(tick) ?? []), step]);
  add(1, 'drop angler');
  add(2, walkTo(B));
  for (let lap = 0; lap < laps; lap++) {
    const t0 = APPEARS + LAP * lap;
    for (const [offset] of ATTACKS) add(t0 + offset, SHOOT);
    add(t0 + 2, walkTo(A));
    add(t0 + 7, walkTo(D));
    add(t0 + 12, walkTo([56, 42]));
    add(t0 + 13, walkTo([55, 41]));
    add(t0 + 14, walkTo(E));
    add(t0 + 17, options.take === false ? walkTo(C) : 'take angler');
    add(t0 + 22, walkTo([57, 53]));
    add(t0 + 25, walkTo(B));
  }
  return inputs;
}

/** Laps 0 to `laps - 1` of the video, each changed by `edit(inputs, t0)` (inputs by absolute tick). */
function editedLaps(laps: number, edit: (inputs: Map<number, Step[]>, t0: number) => void): Map<number, Step[]> {
  const inputs = videoLap(laps);
  for (let lap = 0; lap < laps; lap++) edit(inputs, APPEARS + LAP * lap);
  return inputs;
}

const isWalk = (step: Step) => typeof step !== 'string' && step.kind === 'walk';
/** The walk on `tick` replaced by `to`, or dropped for null; the tick's other inputs kept, after it. */
function setWalk(inputs: Map<number, Step[]>, tick: number, to: Tile | null) {
  const rest = (inputs.get(tick) ?? []).filter((step) => !isWalk(step));
  inputs.set(tick, to === null ? rest : [walkTo(to), ...rest]);
}
/** The inputs on `tick` that `pick` chooses moved `by` ticks later, after what is there. */
function delay(inputs: Map<number, Step[]>, tick: number, pick: (step: Step) => boolean, by = 1) {
  const steps = inputs.get(tick) ?? [];
  inputs.set(
    tick,
    steps.filter((step) => !pick(step)),
  );
  inputs.set(tick + by, [...(inputs.get(tick + by) ?? []), ...steps.filter(pick)]);
}

interface Row {
  readonly tick: number;
  readonly player: Tile;
  readonly graardor: Tile | null;
  readonly alive: boolean;
  readonly attack: boolean;
  /** The attack was Tumeken's shadow's own spell. */
  readonly shadow: boolean;
  readonly splash: boolean;
  readonly bossAttack: boolean;
  readonly anglerOnC: boolean;
  readonly pendingTake: string | null;
}

function play(sit: Situation, inputs: ReadonlyMap<number, Step[]>, through: number): Row[] {
  const tech = { ...shadowCrossing, situation: { ...sit, prefix: [], throughTick: 0 } };
  const engine = plainEngineFor(tech, itemStats);
  const driver = new TrainingDriver(engine);
  driver.applySituation(tech);
  const rows: Row[] = [];
  for (let tick = 1; tick <= through; tick++) {
    for (const step of inputs.get(tick) ?? []) {
      if (step === 'drop angler') {
        const inventoryIndex = engine.getState().inventory.findIndex((slot) => slot?.id === ANGLERFISH);
        driver.apply({ kind: 'action', action: { type: 'dropItem', inventoryIndex } });
      } else if (step === 'take angler') {
        const pile = engine.getState().groundItems.find((item) => item.itemId === ANGLERFISH);
        if (pile === undefined) throw new Error(`no angler to take on tick ${tick}`);
        driver.apply({ kind: 'action', action: { type: 'pickupGroundItem', groundItemId: pile.id } });
      } else driver.apply(step);
    }
    const sample = driver.advance();
    if (sample === null) break;
    const graardor = sample.state.npcs.find((npc) => npc.id === GRAARDOR);
    const attack = shadowAttack(sample);
    rows.push({
      tick: sample.tick,
      player: [sample.state.playerPosition[0], sample.state.playerPosition[1]],
      graardor: graardor === undefined ? null : [graardor.position[0], graardor.position[1]],
      alive: graardor?.alive === true,
      attack: attack !== null,
      shadow: attack === 'shadow',
      splash: sample.events.some(
        (event) => event.type === 'hit_applied' && event.targetId === GRAARDOR && event.accurate === false,
      ),
      bossAttack: bandosState(sample)?.lastBossAttack?.launchTick === sample.tick,
      anglerOnC: sample.state.groundItems.some(
        (item) => item.itemId === ANGLERFISH && item.position[0] === C[0] && item.position[1] === C[1],
      ),
      pendingTake: sample.pendingItemPickup,
    });
  }
  return rows;
}

const at = (rows: readonly Row[], t: number) => rows[APPEARS + t - 1];
const living = (rows: readonly Row[]) => rows.filter((row) => row.tick >= APPEARS && row.alive);
const attackTicks = (rows: readonly Row[]) =>
  living(rows)
    .filter((row) => row.attack)
    .map((row) => row.tick);
const swingsOf = (rows: readonly Row[]) =>
  living(rows)
    .filter((row) => row.bossAttack)
    .map((row) => row.tick - APPEARS);
const under = (p: Tile, g: Tile) => p[0] >= g[0] && p[0] <= g[0] + 3 && p[1] >= g[1] && p[1] <= g[1] + 3;
/** Melee reach, which both his attacks need (policy 7): cardinally beside his 4x4 footprint. */
const inReach = (p: Tile, g: Tile) =>
  (p[0] >= g[0] && p[0] <= g[0] + 3 && (p[1] === g[1] - 1 || p[1] === g[1] + 4)) ||
  (p[1] >= g[1] && p[1] <= g[1] + 3 && (p[0] === g[0] - 1 || p[0] === g[0] + 4));

/**
 * Graardor's south-west tile on the two ticks before the Take (T15 and T16) of every lap he is alive
 * for, as `T15 x,y T16 x,y`: what the ghost checks.
 */
const crossingAnchors = (rows: readonly Row[]) =>
  Array.from({ length: 5 }, (_, lap) => [at(rows, LAP * lap + 15), at(rows, LAP * lap + 16)]).flatMap(([t15, t16]) =>
    t15?.alive && t16?.alive ? [`T15 ${t15.graardor} T16 ${t16.graardor}`] : [],
  );
const CROSSING_ANCHORS = 'T15 54,43 T16 53,42';

/** One seed for each tick the sergeants can arrive on after him, zero to four (policy 6). */
function sergeantOffsetSeeds(): Map<number, number> {
  const offsets = new Map<number, number>();
  for (let seed = 1; offsets.size < 5 && seed < 200; seed++) {
    const encounter = new BandosEncounter(undefined, seed);
    const offset = encounter.sergeantSpawnTick - encounter.bossSpawnTick;
    if (!offsets.has(offset)) offsets.set(offset, seed);
  }
  return offsets;
}

/** Every world the rules are claimed for: alone on two seeds, and with the sergeants on each arrival offset. */
function everyWorld(): [string, Situation][] {
  return [
    ['alone, seed 1', situation({ sergeants: false, seed: 1 })],
    ['alone, seed 16', situation({ sergeants: false, seed: 16 })],
    ...[...sergeantOffsetSeeds()].map(([offset, seed]): [string, Situation] => [
      `sergeants ${offset} ticks after him, seed ${seed}`,
      situation({ sergeants: true, seed }),
    ]),
  ];
}

/** The inputs as the lessons write them: the video's, with its Take on the pile by name. */
function asLessonInputs(inputs: ReadonlyMap<number, Step[]>): TickInput[] {
  return [...inputs]
    .sort(([a], [b]) => a - b)
    .flatMap(([tick, steps]) =>
      steps.flatMap((step): TickInput[] =>
        step === 'drop angler' ? [] : [{ beforeTick: tick, input: step === 'take angler' ? TAKE : step }],
      ),
    );
}

describe('the Shadow lessons declare the video', () => {
  it("as the lessons' route, lap for lap, and their setup as its drop and wait", () => {
    const video = asLessonInputs(videoLap(2));
    expect([...lapInputs(0), ...lapInputs(1)]).toEqual(video.filter((input) => input.beforeTick > 2));
    const { prefix } = shadowSituation({ sergeants: false, ...SHADOW_SEEDS, throughTick: 6 });
    const fish = SHADOW.inventory.findIndex((slot) => slot?.id === ANGLERFISH);
    expect(prefix).toEqual([
      { beforeTick: 1, input: { kind: 'action', action: { type: 'dropItem', inventoryIndex: fish } } },
      { beforeTick: 2, input: walkTo(B) },
    ]);
  });
});

describe.skipIf(!WITH_ITEM_STATS)("GeChallengeM's no-tickloss 5:0 on the engine, with the game item stats", () => {
  it("drops the anglerfish as the first pile, the one the lessons' Take names", () => {
    const lesson = shadowCrossing;
    const sit = shadowSituation({ sergeants: false, ...SHADOW_SEEDS, throughTick: 6 });
    const driver = new TrainingDriver(plainEngineFor({ ...lesson, situation: sit }, itemStats));
    const { sample } = driver.applySituation({ ...lesson, situation: sit });
    expect(sample.state.groundItems.map(({ id, itemId, position }) => ({ id, itemId, position }))).toEqual([
      { id: PILE, itemId: ANGLERFISH, position: [C[0], C[1]] },
    ]);
  });

  it("plays the video's lap: the Shadow's own attacks from B, A, D, E and C, and the tiles between", () => {
    const rows = play(situation({ sergeants: false, seed: 1 }), videoLap(2), APPEARS + 2 * LAP);
    for (const [offset, tile] of ATTACKS) {
      expect(at(rows, offset).attack, `T${offset}`).toBe(true);
      expect(at(rows, offset).shadow, `T${offset}: the Shadow's own spell`).toBe(true);
      expect(at(rows, offset).player, `T${offset}`).toEqual(tile);
      // Standing on the tile the tick before: no tick lost waiting or arriving.
      expect(at(rows, offset - 1).player, `T${offset - 1}`).toEqual(tile);
    }
    expect([5, 10, 12, 13, 15, 20, 24, 25].map((t) => at(rows, t).player)).toEqual([
      A,
      D,
      [56, 42],
      [55, 41],
      E,
      C,
      [57, 53],
      B,
    ]);
    // Arriving exactly the tick before each attack: never standing still on a red tile any longer.
    expect([4, 9, 14, 19, 24].map((t) => at(rows, t).player)).toEqual([
      [50, 52],
      [53, 45],
      [53, 41],
      [57, 46],
      [57, 53],
    ]);
    // The Take is in force from T17 to T20, and the attack on T21 replaces it.
    expect([16, 17, 18, 19, 20, 21].map((t) => at(rows, t).pendingTake)).toEqual([null, PILE, PILE, PILE, PILE, null]);
    // The run to C passes under him, and the Take holds him on one tile while it does.
    expect([17, 18, 19].map((t) => under(at(rows, t - 1).player, at(rows, t).graardor as Tile))).toEqual([
      false,
      true,
      true,
    ]);
    expect(new Set([17, 18, 19].map((t) => String(at(rows, t).graardor))).size).toBe(1);
    // The angler stays on C, lap after lap.
    expect(rows.filter((row) => row.tick >= 1).every((row) => row.anglerOnC)).toBe(true);
    // The player's tiles repeat every lap.
    for (let t = 1; t <= LAP; t++) expect(at(rows, t + LAP).player, `T${t + LAP}`).toEqual(at(rows, t).player);
  });

  it('takes no attack from Graardor and loses no attack tick until he dies, alone and with the sergeants on every offset', () => {
    const runs = everyWorld();
    expect(runs).toHaveLength(7);
    for (const [name, sit] of runs) {
      const rows = play(sit, videoLap(5), APPEARS + 5 * LAP);
      const attacks = attackTicks(rows);
      expect(swingsOf(rows), name).toEqual([]);
      expect(attacks, name).toEqual(attacks.map((_, k) => APPEARS + 1 + 5 * k));
      expect(attacks.length, name).toBeGreaterThanOrEqual(6);
      expect(new Set(crossingAnchors(rows)), name).toEqual(new Set([CROSSING_ANCHORS]));
      // He dies to the lap: the item stats kill him in two to three laps.
      expect(
        rows.some((row) => row.tick > APPEARS && !row.alive),
        name,
      ).toBe(true);
    }
  });

  it('keeps him alive through what each lesson plays, on its seeds', () => {
    const death = (sit: Situation) =>
      play(sit, videoLap(5), APPEARS + 5 * LAP).find((row) => row.tick > APPEARS && !row.alive)?.tick;
    // One lap and the next lap's first attack alone, and two whole laps with the sergeants.
    expect(death(situation({ sergeants: false, seed: SHADOW_SEEDS.encounterSeed }))).toBeGreaterThan(APPEARS + LAP + 1);
    expect(death(situation({ sergeants: true, seed: SHADOW_SERGEANT_SEEDS.encounterSeed }))).toBeGreaterThan(
      APPEARS + 2 * LAP,
    );
  });

  it('holds five whole laps with the sergeants where the Shadow mostly splashes: it does not rely on flinching', () => {
    for (const [magic, seed] of [
      [1, 1],
      [40, 3],
    ] as const) {
      const rows = play(situation({ sergeants: true, seed, magic }), videoLap(5), APPEARS + 5 * LAP + 1);
      const name = `Magic ${magic}, seed ${seed}`;
      expect(
        rows.every((row) => row.tick < APPEARS || row.alive),
        name,
      ).toBe(true);
      expect(
        rows.filter((row) => row.bossAttack),
        name,
      ).toEqual([]);
      expect(attackTicks(rows), name).toEqual(Array.from({ length: 25 }, (_, k) => APPEARS + 1 + 5 * k));
      expect(crossingAnchors(rows), name).toEqual(Array.from({ length: 5 }, () => CROSSING_ANCHORS));
      // From the second lap on, his tiles repeat every lap too: the lap is a cycle, not a lucky run.
      for (let t = LAP + 1; t <= 4 * LAP; t++) {
        expect(at(rows, t + LAP).graardor, `${name} T${t + LAP}`).toEqual(at(rows, t).graardor);
      }
      expect(rows.filter((row) => row.splash).length, name).toBeGreaterThanOrEqual(10);
      // Never in his reach at all, so his readiness never matters: no tick of five laps.
      for (const row of rows.filter((r) => r.tick > APPEARS)) {
        const before = rows[row.tick - 2].player;
        const g = row.graardor as Tile;
        expect(!under(before, g) && inReach(before, g), `${name} tick ${row.tick}`).toBe(false);
      }
    }
  });

  /**
   * Changes the lessons pass (and Guided takes): each holds the lap in every world, every lap, from his
   * appearance until he dies, on the game's stats (two to three laps).
   */
  const EQUIVALENT: readonly [string, (inputs: Map<number, Step[]>, t0: number) => void][] = [
    [
      'straight to (55,41) on T12',
      (inputs, t0) => {
        setWalk(inputs, t0 + 12, [55, 41]);
        setWalk(inputs, t0 + 13, null);
      },
    ],
    ['onto (55,40) on T13', (inputs, t0) => setWalk(inputs, t0 + 13, [55, 40])],
    [
      'straight to (55,40) on T12',
      (inputs, t0) => {
        setWalk(inputs, t0 + 12, [55, 40]);
        setWalk(inputs, t0 + 13, null);
      },
    ],
    [
      'straight to (55,42) on T12, then E on T14',
      (inputs, t0) => {
        setWalk(inputs, t0 + 12, [55, 42]);
        setWalk(inputs, t0 + 13, null);
      },
    ],
    [
      'straight back to B on T22',
      (inputs, t0) => {
        setWalk(inputs, t0 + 22, B);
        setWalk(inputs, t0 + 25, null);
      },
    ],
  ];

  for (const [change, edit] of EQUIVALENT) {
    it(`holds the lap ${change}, in every world, until he dies`, () => {
      for (const [name, sit] of everyWorld()) {
        const rows = play(sit, editedLaps(5, edit), APPEARS + 5 * LAP);
        const attacks = attackTicks(rows);
        expect(swingsOf(rows), name).toEqual([]);
        expect(attacks, name).toEqual(attacks.map((_, k) => APPEARS + 1 + 5 * k));
        // Where the crossing needs him as the Take is clicked, every lap (`shadowLap.ts`, the ghost).
        expect(new Set(crossingAnchors(rows)), name).toEqual(new Set([CROSSING_ANCHORS]));
        // A whole lap and more, to his death: the change is played, not just begun.
        expect(attacks.length, name).toBeGreaterThanOrEqual(6);
        expect(
          rows.some((row) => row.tick > APPEARS && !row.alive),
          name,
        ).toBe(true);
        expect(
          living(rows).every((row) => row.anglerOnC),
          name,
        ).toBe(true);
      }
    });
  }

  /** Mistakes the lessons fail, each in the first lap: what Graardor then does, alone on the lessons' seed. */
  const MISTAKES: readonly [string, (inputs: Map<number, Step[]>) => void, number][] = [
    [
      'straight from D to E, without the detour',
      (inputs) => {
        setWalk(inputs, APPEARS + 12, E);
        setWalk(inputs, APPEARS + 13, null);
        setWalk(inputs, APPEARS + 14, null);
      },
      17,
    ],
    ['a floor click on C instead of the Take', (inputs) => inputs.set(APPEARS + 17, [walkTo(C)]), 19],
    ['the Take canceled by a floor click on T18', (inputs) => setWalk(inputs, APPEARS + 18, C), 19],
    ['the Take a tick late', (inputs) => delay(inputs, APPEARS + 17, (step) => step === 'take angler'), 18],
  ];

  for (const [mistake, edit, swing] of MISTAKES) {
    it(`lets him attack on T${swing} after ${mistake}`, () => {
      const inputs = videoLap(1);
      edit(inputs);
      const rows = play(situation({ sergeants: false, seed: SHADOW_SEEDS.encounterSeed }), inputs, APPEARS + LAP + 5);
      expect(swingsOf(rows)[0]).toBe(swing);
    });
  }

  it('lets him attack on T27 after attacking from (57,53) instead of returning to B', () => {
    // The return clicked a tick late with the attack on the same tick: the attack replaces the walk.
    const inputs = videoLap(1);
    setWalk(inputs, APPEARS + 25, null);
    inputs.set(APPEARS + 26, [walkTo(B), SHOOT]);
    const rows = play(situation({ sergeants: false, seed: SHADOW_SEEDS.encounterSeed }), inputs, APPEARS + LAP + 5);
    expect(at(rows, 26)).toMatchObject({ player: [57, 53], attack: true });
    expect(swingsOf(rows)[0]).toBe(27);
  });

  it('lets him attack on T17 in six worlds of seven after going straight from D to E, without the detour', () => {
    const swings = everyWorld().map(([name, sit]) => {
      const inputs = videoLap(1);
      setWalk(inputs, APPEARS + 12, E);
      setWalk(inputs, APPEARS + 13, null);
      setWalk(inputs, APPEARS + 14, null);
      const rows = play(sit, inputs, APPEARS + 20);
      // Not where the crossing needs him on the two ticks before the Take.
      expect([at(rows, 15).graardor, at(rows, 16).graardor], name).toEqual([
        [51, 43],
        [51, 42],
      ]);
      return [name, swingsOf(rows)[0] ?? null] as const;
    });
    // Alone on seed 16 he is not ready on T17: the video calls the detour required, and the lessons do.
    expect(swings.filter(([, swing]) => swing !== 17)).toEqual([['alone, seed 16', null]]);
  });

  it('picks the fish up when the fifth attack is a tick late: the Take is still in force on C', () => {
    const inputs = videoLap(1);
    delay(inputs, APPEARS + 21, (step) => step === SHOOT);
    const rows = play(situation({ sergeants: false, seed: SHADOW_SEEDS.encounterSeed }), inputs, APPEARS + LAP);
    expect(at(rows, 20).anglerOnC).toBe(true);
    expect(at(rows, 21).anglerOnC).toBe(false);
  });

  it('needs the Take: a floor click on C instead lets him step off the player under him and swing', () => {
    const rows = play(situation({ sergeants: false, seed: 1 }), videoLap(4, { take: false }), APPEARS + 4 * LAP);
    expect(swingsOf(rows)[0]).toBe(19);
    expect(at(rows, 18).graardor).not.toEqual(at(rows, 17).graardor);
  });
});
