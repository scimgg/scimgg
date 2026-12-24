import { describe, expect, it } from 'vitest';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import type { Coordinate } from '../../../types/simulation';
import { doomFloorTiles, isCoveredByRock, tileKey } from '../arena';
import { attack, type DoomRun, type DoomTraceRow, spec, startDoomRun, walk } from '../trace';
import { QUIET, restoreArenaAfterEach, setDoomHp, toBurrow, toShield, toSurface } from './doomTestKit';
import { DOOM_OBSERVED as SEEN } from './fixtures/doomObservations';

restoreArenaAfterEach();

const apart = (a: Coordinate, b: Coordinate) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

/** A run taken to the tick he burrows, and the rocks that fell as he did. */
function burrowed(seed: number): { run: DoomRun; burrowTick: number; fell: number } {
  const run = startDoomRun({ seed, mechanics: QUIET });
  toShield(run);
  // Any rock thrown before the shield lands within ten ticks; the count after that is the burrow's.
  for (let tick = 0; tick < 10; tick++) run.step();
  const before = run.visuals().rocks.length;
  const burrowTick = toBurrow(run).engineTick;
  // The fallen rocks stand the tick after his burrowed form appears.
  expect(run.visuals().rocks.length).toBe(before);
  run.step();
  return { run, burrowTick, fell: run.visuals().rocks.length - before };
}

/** The ticks his tile changes, from the rows given. */
function moves(rows: readonly DoomTraceRow[]): { tick: number; from: Coordinate; to: Coordinate }[] {
  const out: { tick: number; from: Coordinate; to: Coordinate }[] = [];
  for (let index = 1; index < rows.length; index++) {
    const before = rows[index - 1]!.bossTile;
    const after = rows[index]!.bossTile;
    if (before && after && (before[0] !== after[0] || before[1] !== after[1])) {
      out.push({ tick: rows[index]!.engineTick, from: before, to: after });
    }
  }
  return out;
}

describe('the burrow', () => {
  it('drops 15 or 16 rocks, then runs three times at up to eight tiles a tick, a slam after each', () => {
    const { run, burrowTick, fell } = burrowed(9);
    expect(fell).toBeGreaterThanOrEqual(SEEN.burrowRocks[0]);
    expect(fell).toBeLessThanOrEqual(SEEN.burrowRocks[1]);
    const rows = run.stepUntil((row) => row.phase === 'normal', 120);
    const shots = rows.filter((row) => row.attacks.some((entry) => entry.name === 'dash')).map((row) => row.engineTick);
    const slams = rows.filter((row) => row.attacks.some((entry) => entry.name === 'slam')).map((row) => row.engineTick);
    expect(slams).toHaveLength(SEEN.runsPerBurrow);
    // Each run starts with a step: the first after he burrows, then the first after each slam.
    const moveTicks = moves(rows).map((step) => step.tick);
    const runStarts = [moveTicks[0]!, ...slams.slice(0, -1).map((slam) => moveTicks.find((tick) => tick > slam)!)];
    expect(runStarts[0]! - burrowTick).toBe(SEEN.burrowToFirstRun);
    // He fires as he runs, each shot logged as a 'dash': every second tick on one clock for the whole burrow,
    // on the ticks he moves and the tick after each run's last step, so no such tick on the clock goes unfired.
    const shotTicks = new Set<number>();
    for (const [index, start] of runStarts.entries()) {
      const end = slams[index]!;
      const ran = moveTicks.filter((tick) => tick >= start && tick < end);
      for (const tick of [...ran, ran[ran.length - 1]! + 1]) shotTicks.add(tick);
    }
    expect(shots.length).toBeGreaterThan(0);
    expect(new Set(shots.map((tick) => tick % 2)).size).toBe(1);
    const parity = shots[0]! % 2;
    expect(shots).toEqual([...shotTicks].filter((tick) => tick % 2 === parity).sort((a, b) => a - b));
    for (let index = 1; index < runStarts.length; index++) {
      expect(runStarts[index]! - slams[index - 1]!).toBe(SEEN.slamToNextRun);
    }
    // Eight tiles a tick: a long run covers eight in its first tick, and no tick covers more.
    expect(Math.max(0, ...moves(rows).map((step) => apart(step.from, step.to)))).toBe(SEEN.dashSpeed);
    const flights = rows.flatMap((row) => row.attacks).filter((entry) => entry.name === 'dash');
    expect(flights.every((entry) => entry.impactTick - entry.launchTick === 3)).toBe(true);
  });

  it('tramples a player who stays in his way, once a run, and resets its charge on any hit', () => {
    let checked = false;
    for (let seed = 30; seed <= 60 && !checked; seed++) {
      const { run, burrowTick } = burrowed(seed);
      const rows = run.stepUntil((row) => row.engineTick === burrowTick + SEEN.burrowToFirstRun + 2, 12);
      const trample = rows.flatMap((row) => row.damage).filter((entry) => entry.source === 'DoomTrample');
      if (trample.length === 0) continue;
      checked = true;
      expect(trample).toEqual([{ source: 'DoomTrample', damage: 40, prayedCorrectly: null }]);
      const boss = run.boss()!;
      const [px, py] = run.player.position;
      expect(
        px >= boss.position[0] && px < boss.position[0] + 5 && py >= boss.position[1] && py < boss.position[1] + 5,
      ).toBe(false);
      expect(run.state().charge?.kind).toBe('burrow');
      const hit = run.stepUntil(
        (row) => row.bossHitsplats.length > 0,
        20,
        (last) => (last?.playerShot ? [] : [attack()]),
      );
      expect(run.state().charge?.fireTick).toBe(hit[hit.length - 1]!.engineTick + 20);
    }
    expect(checked).toBe(true);
  });
});

describe('the rocks that fall as he burrows', () => {
  it('shove a player they land on to a tile none of them stands on', () => {
    let shoved = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const run = startDoomRun({ seed, mechanics: QUIET });
      toShield(run);
      setDoomHp(run, 2);
      run.stepUntil(
        (row) => row.phase === 'burrow',
        12,
        (last) => (last?.playerShot ? [] : [attack()]),
      );
      const { fallingRocks } = Reflect.get(run.encounter, 'burrow') as { fallingRocks: Coordinate[] };
      // One with another beside it that falls later in the batch, in a few ticks' reach.
      const under = fallingRocks.find(
        (rock, index) =>
          apart(rock, run.player.position) <= 6 &&
          fallingRocks.slice(index + 1).some((other) => apart(rock, other) === 1),
      );
      if (!under) continue;
      run.step([walk(under[0], under[1])]);
      while (run.boss()!.npcTypeId !== 14709) run.step();
      if (String(run.player.position) !== String(under)) continue;
      shoved += 1;
      const { playerTile } = run.step();
      const rocks = run.visuals().rocks.map(String);
      expect(rocks).toContain(String(under));
      expect(apart(playerTile, under)).toBe(1);
      expect(rocks, `seed ${seed}`).not.toContain(String(playerTile));
    }
    expect(shoved).toBeGreaterThan(3);
  });
});

describe('the shots of a run (RSP)', () => {
  it('start from his centre as the tick began, not from where the tick left him', () => {
    // RSP: 51 of 51 shots on ticks he moved left the centre he had before the move; 26 of 26 on ticks he stood, his centre.
    const run = startDoomRun({ seed: 9, mechanics: QUIET });
    let before = toBurrow(run);
    const seen = { moving: 0, standing: 0 };
    for (let tick = 0; tick < 120 && run.state().phase === 'burrow'; tick++) {
      const row = run.step();
      const shots = run.engine
        .getLastTickEvents()
        .filter(isEncounterVisualEvent)
        .flatMap((event) => event.projectiles);
      if (row.attacks.some((entry) => entry.name === 'dash')) {
        expect(shots).toHaveLength(1);
        const from = before.bossTile!;
        expect(shots[0]!.sourcePosition).toEqual([from[0] + 2.5, from[1] + 2.5]);
        if (apart(from, row.bossTile!) > 0) seen.moving += 1;
        else seen.standing += 1;
      }
      before = row;
    }
    expect(seen.moving).toBeGreaterThan(0);
    expect(seen.standing).toBeGreaterThan(0);
  });
});

describe('a bind on him (W-D; BL-A)', () => {
  const FAR = 500;
  /** His tile on each tick of a whole burrow, bound for all of it from his own form or from his burrowed one. */
  const burrowTiles = (boundIn: 'never' | 'own form' | 'burrowed form') => {
    const run = startDoomRun({ seed: 9, mechanics: QUIET });
    const bind = () => {
      const boss = run.boss()!;
      const tick = run.engine.currentTick;
      boss.debuffs = { ...boss.debuffs, boundFromTick: tick, boundUntilTick: tick + FAR };
    };
    toShield(run);
    if (boundIn === 'own form') bind();
    toBurrow(run);
    if (boundIn === 'burrowed form') bind();
    return toSurface(run).map((row) => row.bossTile);
  };

  it('does not hold his burrowed runs, laid on his own form or on his burrowed one', () => {
    // W-D: his burrowed form's freeze resistance is 100. BL-A: two Scorching bow specials on his burrowed form at
    // delve 7, and he ran 9 tiles 9 to 14 ticks later, inside the 21 ticks either would hold a demon for.
    const free = burrowTiles('never');
    expect(new Set(free.map(String)).size).toBeGreaterThan(3);
    expect(burrowTiles('own form')).toEqual(free);
    expect(burrowTiles('burrowed form')).toEqual(free);
  });

  it('is what Scorching shackles lays, and he still runs inside its 21 ticks', () => {
    const run = startDoomRun({ seed: 9, mechanics: QUIET });
    const formed = toBurrow(run);
    const energy = run.player.specialAttack.energy;
    run.step([spec(), attack()]);
    run.stepUntil(() => run.player.specialAttack.energy < energy, 8);
    expect(run.player.specialAttack.energy).toBe(energy - 25);
    const fired = run.engine.currentTick;
    // The engine binds from two ticks after the special for 21: his first run falls inside that.
    const rows = run.stepUntil((row) => row.engineTick === fired + 22, 30);
    const tiles = new Set([formed, ...rows].map((row) => String(row.bossTile)));
    expect(rows.some((row) => row.attacks.some((entry) => entry.name === 'dash'))).toBe(true);
    expect(tiles.size).toBeGreaterThan(1);
  });
});

describe('his eye', () => {
  it('is placed three ticks before the run, the way the player stood as that tick began, whatever the player does next', () => {
    const { run, burrowTick } = burrowed(9);
    const runTick = burrowTick + SEEN.burrowToFirstRun;
    const before = [...run.boss()!.position] as Coordinate;
    const [cx, cy] = [before[0] + 2, before[1] + 2];
    // Stood due west of his centre as the eye's tick begins, then due north from the next tick on.
    const stand = (tile: Coordinate) => {
      (run.player as unknown as { position: Coordinate }).position = [...tile] as Coordinate;
      return [walk(tile[0], tile[1])];
    };
    const west: Coordinate = [cx - 6, cy];
    const north: Coordinate = [cx, cy + 6];
    run.stepUntil((row) => row.engineTick === runTick - SEEN.eyeBeforeRun - 1, 10);
    run.step(stand(west));
    run.step(stand(north));
    const ran = run.stepUntil(
      (row) => row.engineTick === runTick,
      6,
      () => stand(north),
    );
    const moved = ran[ran.length - 1]!.bossTile!;
    // West, though the player had stood north of him for the two ticks before he ran.
    expect(moved[1]).toBe(before[1]);
    expect(moved[0]).toBeLessThan(before[0]);
  });

  it('sends him to the edge of the arena square, over its cut corner tiles', () => {
    const run = startDoomRun({ seed: 9, mechanics: QUIET });
    const encounter = run.encounter as unknown as Record<string, unknown>;
    const place = Reflect.get(run.encounter, 'placeEye') as (
      boss: unknown,
      player: unknown,
      burrow: unknown,
      ctx: unknown,
    ) => void;
    const burrow = { path: [] as Coordinate[], destination: null as Coordinate | null, eye: null as Coordinate | null };
    // He stands in the south-west corner's column; the player is due south, past the cut tiles (19,25), (19,26).
    const boss = { position: [19, 32] as Coordinate };
    const player = { position: [21, 27] as Coordinate };
    place.call(encounter, boss, player, burrow, { tickEvents: { emit: () => undefined } });
    expect(burrow.destination).toEqual([19, 25]);
  });
});

describe('where he looks while burrowed (RSP)', () => {
  /** The game's angle from one point to another: 0 south, 512 west, 1024 north, 1536 east. */
  const angle = (from: readonly [number, number], to: readonly [number, number]): number =>
    (Math.round(Math.atan2(-(to[0] - from[0]), -(to[1] - from[1])) * (2048 / (2 * Math.PI))) + 2048) % 2048;
  const centreOf = (tile: Coordinate): [number, number] => [tile[0] + 2.5, tile[1] + 2.5];
  const tileCentre = (tile: Coordinate): [number, number] => [tile[0] + 0.5, tile[1] + 0.5];

  it('holds an angle instead of following the player: his run as the eye appears, along it as he runs, the player the tick after', () => {
    const { run } = burrowed(9);
    // The player keeps moving, so an angle that followed them would change every tick.
    const spots: Coordinate[] = [
      [24, 30],
      [38, 30],
      [38, 44],
      [24, 44],
    ];
    let held = run.boss()!.actionFacing;
    expect(held).toBeDefined();
    let lastTile = [...run.boss()!.position] as Coordinate;
    let lastEye = run.visuals().eye;
    let ranLastTick = false;
    const seen = { eye: 0, run: 0, after: 0, held: 0 };
    for (let tick = 0; tick < 120 && run.state().phase === 'burrow'; tick++) {
      const stood = [...run.player.position] as Coordinate;
      const spot = spots[Math.floor(tick / 3) % spots.length]!;
      run.step([walk(spot[0], spot[1])]);
      if (run.state().phase !== 'burrow') break;
      const boss = run.boss()!;
      const tile = [...boss.position] as Coordinate;
      const eye = run.visuals().eye;
      const moved = tile[0] !== lastTile[0] || tile[1] !== lastTile[1];
      if (moved) {
        // Along his run: the forced move's own angle, one of the eight compass ways.
        expect(boss.actionFacing, `tick ${tick} running`).toBe(
          angle([0, 0], [Math.sign(tile[0] - lastTile[0]), Math.sign(tile[1] - lastTile[1])]),
        );
        seen.run += 1;
      } else if (eye && !lastEye) {
        // As the eye appears: toward the tile his south-west corner will stop on, read from his centre.
        expect(boss.actionFacing, `tick ${tick} eye`).toBe(angle(centreOf(tile), tileCentre([eye[0] - 2, eye[1] - 2])));
        seen.eye += 1;
      } else if (ranLastTick) {
        // The tick after his last step: where the player stood as that tick began.
        expect(boss.actionFacing, `tick ${tick} after the run`).toBe(angle(centreOf(tile), tileCentre(stood)));
        seen.after += 1;
      } else {
        expect(boss.actionFacing, `tick ${tick} held`).toBe(held);
        seen.held += 1;
      }
      // What is drawn turns from the same angle.
      expect(boss.facing).toBe(boss.actionFacing);
      held = boss.actionFacing;
      lastTile = tile;
      lastEye = eye;
      ranLastTick = moved;
    }
    expect(seen.eye).toBe(SEEN.runsPerBurrow);
    expect(seen.after).toBe(SEEN.runsPerBurrow);
    expect(seen.run).toBeGreaterThanOrEqual(SEEN.runsPerBurrow);
    expect(seen.held).toBeGreaterThan(10);
    // Up again, he follows the player as before.
    expect(run.state().phase).toBe('normal');
    expect(run.boss()!.actionFacing).toBeUndefined();
  });

  it('looks two tiles off the line of a run that is not north-east or south-west, as the eye appears', () => {
    // RSP: from (3421, 6435) with the eye due south, ten tiles on, he was sent 53: the angle from his centre to
    // the south-west corner of where he would stop, not the 0 of the run itself.
    const run = startDoomRun({ seed: 9, mechanics: QUIET });
    const place = Reflect.get(run.encounter, 'placeEye') as (
      boss: unknown,
      player: unknown,
      burrow: unknown,
      ctx: unknown,
    ) => void;
    const ctx = { tickEvents: { emit: () => undefined } };
    const south = { position: [29, 37] as Coordinate, facing: 0, actionFacing: undefined as number | undefined };
    const burrow = { path: [] as Coordinate[], destination: null as Coordinate | null, eye: null as Coordinate | null };
    // The player six tiles due south of his centre: the eye four past them, ten tiles from where he stands.
    place.call(run.encounter, south, { position: [31, 33] as Coordinate }, burrow, ctx);
    expect(burrow.destination).toEqual([29, 27]);
    // Within a unit of the angle the game sent: its own rounding is not known (open question 28).
    expect(Math.abs(south.actionFacing! - 53)).toBeLessThanOrEqual(1);
    // South-west, the offset lies along the run: the run's own angle.
    const diagonal = { position: [33, 37] as Coordinate, facing: 0, actionFacing: undefined as number | undefined };
    place.call(run.encounter, diagonal, { position: [31, 35] as Coordinate }, { ...burrow, path: [] }, ctx);
    expect(diagonal.actionFacing).toBe(256);
  });
});

describe('the Car Slam', () => {
  /** The same run to the end of his first run, then one choice: where to stand for its slam. */
  function toFirstSlam(seed: number) {
    const { run } = burrowed(seed);
    const rows = run.stepUntil(
      (row) => moves([row]).length === 0 && row.attacks.some((entry) => entry.name === 'dash'),
      40,
    );
    let last = rows[rows.length - 1]!;
    for (let guard = 0; guard < 12; guard++) {
      const next = run.step();
      const still = next.bossTile?.[0] === last.bossTile?.[0] && next.bossTile?.[1] === last.bossTile?.[1];
      last = next;
      if (still) break;
    }
    return { run, end: last };
  }

  /** Floor tiles near the player, free of rocks and of his footprint, and whether a rock covers each. */
  function standings(run: DoomRun, end: DoomTraceRow) {
    const boss = end.bossTile!;
    const centre: Coordinate = [boss[0] + 2, boss[1] + 2];
    const rocks = new Set(run.visuals().rocks.map(([x, y]) => tileKey(x, y)));
    const under = (x: number, y: number) => x >= boss[0] && x < boss[0] + 5 && y >= boss[1] && y < boss[1] + 5;
    return doomFloorTiles()
      .map((key) => key.split(',').map(Number) as Coordinate)
      .filter(([x, y]) => !rocks.has(tileKey(x, y)) && !under(x, y) && apart([x, y], run.player.position) <= 5)
      .map((tile) => ({ tile, covered: isCoveredByRock(centre, tile, rocks) }))
      .sort((a, b) => apart(a.tile, run.player.position) - apart(b.tile, run.player.position));
  }

  it('hits a player in the open and not one standing behind a rock, from the same run', () => {
    let tested = false;
    for (let seed = 1; seed <= 40 && !tested; seed++) {
      const first = toFirstSlam(seed);
      const options = standings(first.run, first.end);
      const behind = options.find((option) => option.covered);
      const open = options.find((option) => !option.covered);
      if (!behind || !open) continue;
      tested = true;
      const slam = (run: DoomRun, tile: Coordinate) => {
        run.step([walk(tile[0], tile[1])]);
        const rows = run.stepUntil((row) => row.attacks.some((entry) => entry.name === 'slam'), 10);
        const landing = run.step();
        return { rows: [...rows, landing], slamTick: rows[rows.length - 1]!.engineTick };
      };
      const covered = slam(first.run, behind.tile);
      const again = toFirstSlam(seed);
      expect(again.end.engineTick).toBe(first.end.engineTick);
      const exposed = slam(again.run, open.tile);
      expect(exposed.slamTick).toBe(covered.slamTick);
      expect(covered.slamTick).toBe(first.end.engineTick - 1 + SEEN.runEndToSlam);
      const slamDamage = (rows: readonly DoomTraceRow[]) =>
        rows.flatMap((row) => row.damage).filter((entry) => entry.source === 'DoomCarSlam');
      expect(slamDamage(covered.rows)).toEqual([]);
      // RSP-1164, RSP-1168: 25 to 39 on a player with no damage reduction.
      expect(slamDamage(exposed.rows)[0]?.damage).toBeGreaterThanOrEqual(25);
      expect(slamDamage(exposed.rows)[0]?.damage).toBeLessThanOrEqual(39);
    }
    expect(tested).toBe(true);
  });

  it('crumbles the rocks in reach that no other rock shields, and a rock on his centre stops the whole slam', () => {
    const { run, end } = toFirstSlam(3);
    const boss = end.bossTile!;
    const centre: Coordinate = [boss[0] + 2, boss[1] + 2];
    const before = run.visuals().rocks;
    const rocks = new Set(before.map(([x, y]) => tileKey(x, y)));
    const blocked = rocks.has(tileKey(centre[0], centre[1]));
    run.stepUntil((row) => row.attacks.some((entry) => entry.name === 'slam'), 10);
    expect(run.visuals().rocks).toEqual(before);
    run.step();
    const after = new Set(run.visuals().rocks.map(([x, y]) => tileKey(x, y)));
    for (const [x, y] of before) {
      const key = tileKey(x, y);
      const doomed = blocked
        ? x === centre[0] && y === centre[1]
        : apart([x, y], centre) <= 15 && !isCoveredByRock(centre, [x, y], rocks);
      expect(after.has(key), key).toBe(!doomed);
    }
  });
});

describe('Rockblock', () => {
  it('a rock where his centre stops survives his run, even one long enough to pass over it, and stops the slam', () => {
    let tested = false;
    for (let seed = 1; seed <= 40 && !tested; seed++) {
      const { run } = burrowed(seed);
      // Step to the tick the eye is placed, before he moves.
      const placed = run.stepUntil(() => run.visuals().eye !== null, 20);
      if (run.visuals().eye === null || moves(placed).length > 0) continue;
      const burrow = Reflect.get(run.encounter, 'burrow') as { path: Coordinate[] };
      // Only a run of more than one tick passes his footprint over the eye before he stops on it.
      if (burrow.path.length <= SEEN.dashSpeed) continue;
      const eye = run.visuals().eye!;
      const addRock = Reflect.get(run.encounter, 'addRock') as (tile: Coordinate) => void;
      addRock.call(run.encounter, eye);
      const rows = run.stepUntil((row) => row.attacks.some((entry) => entry.name === 'slam'), 20);
      expect(moves(rows).length).toBeGreaterThan(1);
      const end = rows[rows.length - 1]!.bossTile!;
      expect([end[0] + 2, end[1] + 2]).toEqual(eye);
      expect(run.visuals().rocks).toContainEqual(eye);
      const landing = run.step();
      tested = true;
      // W-S "Rockblock": no hit, and only that rock crumbles.
      expect([...rows, landing].flatMap((row) => row.damage).filter((entry) => entry.source === 'DoomCarSlam')).toEqual(
        [],
      );
      expect(run.visuals().rocks).not.toContainEqual(eye);
    }
    expect(tested).toBe(true);
  });
});
