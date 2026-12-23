import { describe, expect, it } from 'vitest';
import { doomArrivalTile, doomFloorTiles, doomSpawnTile, tileKey } from '../arena';
import { DOOM_STARTING_ACID } from '../constants';
import { buildDoomControls, DOOM_ATTACKS_KEY, DOOM_STARTING_ACID_KEY } from '../controls';
import type { DoomAttackRecord } from '../DoomEncounter';
import { doomStartingPools } from '../startingAcid';
import { attack, equip, DOOM_FIXTURE_ITEMS as ITEM, pray, startDoomRun, walk } from '../trace';
import { CLEAN, findRun, killDoom, QUIET, restoreArenaAfterEach, SAFE, toT0 } from './doomTestKit';
import { DOOM_OBSERVED as SEEN } from './fixtures/doomObservations';

restoreArenaAfterEach();

describe('delve 8 from its first tick', () => {
  it('opens on tick 1 as a practice start: the arrival tile, no rocks and no Demonic Charge', () => {
    const run = startDoomRun({ seed: 11, mechanics: CLEAN });
    expect(run.state()).toMatchObject({ stage: 'arrival', phase: 'normal', demonicCharge: 0, charge: null });
    expect(run.player.position).toEqual(doomArrivalTile());
    expect(run.visuals()).toMatchObject({ acid: [], rocks: [], hole: null, debris: [] });
    // Nothing is up before T0, and he is targetable on it with delve 8's hitpoints.
    const first = run.step();
    expect(first).toMatchObject({ engineTick: 1, tick: null, bossTile: null });
    const t0 = toT0(run);
    expect(t0).toMatchObject({
      engineTick: SEEN.appearAfterLanding,
      bossTile: doomSpawnTile(),
      bossHp: SEEN.hitpoints,
      bossForm: 14707,
    });
    // His first attack starts six ticks after he appears.
    const rows = run.stepUntil((row) => row.attacks.length > 0, 12);
    expect(rows[rows.length - 1]?.tick).toBe(SEEN.firstAttackAfterT0);
  });

  it('opens by default on the acid delves 6 and 7 left, before the first tick', () => {
    expect(buildDoomControls().defaultMechanicsConfig[DOOM_STARTING_ACID_KEY]).toBe('delve8');
    const run = startDoomRun({ seed: 11 });
    const pools = doomStartingPools('delve8', 11);
    const tiles = (list: readonly (readonly number[])[]) => list.map(([x, y]) => tileKey(x!, y!)).sort();
    expect(tiles(run.visuals().acid)).toEqual(tiles(pools.map((pool) => pool.tile)));
    expect(run.visuals().rocks).toEqual([]);
    // Each pool is drawn turned as the run's seed has it, as one laid in the fight is.
    const turned = new Map(pools.map((pool) => [tileKey(pool.tile[0], pool.tile[1]), pool.rotation]));
    run.visuals().acid.forEach(([x, y], index) => {
      expect(run.visuals().acidRotations?.[index]).toBe(turned.get(tileKey(x, y)));
    });
  });

  it('lays the starting acid from the run seed alone: 18 to 54 pools for delve 8, more for a deep delve, none when off', () => {
    const floor = new Set(doomFloorTiles());
    const [fewest, most] = DOOM_STARTING_ACID.earlier;
    for (let seed = 1; seed <= 200; seed++) {
      const delve8 = doomStartingPools('delve8', seed);
      const deep = doomStartingPools('deep', seed);
      expect(doomStartingPools('none', seed)).toEqual([]);
      expect(doomStartingPools('delve8', seed)).toEqual(delve8);
      for (const list of [delve8, deep]) {
        const keys = list.map(({ tile }) => tileKey(tile[0], tile[1]));
        expect(new Set(keys).size).toBe(keys.length);
        expect(keys.every((key) => floor.has(key))).toBe(true);
        expect(list.every(({ rotation }) => rotation >= 0 && rotation <= 3)).toBe(true);
      }
      expect(delve8.length).toBeLessThanOrEqual(2 * most);
      // A deep delve has delve 8's floor under it: the same two delves, then delve 8's rules four times over.
      expect(deep.slice(0, delve8.length)).toEqual(delve8);
      expect(deep.length).toBeGreaterThan(delve8.length);
    }
    // BL: delve 8 opened on 19, 34, 40 and 53 pools in the normal-mode recordings.
    const counts = Array.from({ length: 200 }, (_, index) => doomStartingPools('delve8', index + 1).length);
    expect(Math.min(...counts)).toBeGreaterThanOrEqual(2 * fewest - 4);
    const mean = counts.reduce((sum, count) => sum + count, 0) / counts.length;
    expect(mean).toBeGreaterThan(30);
    expect(mean).toBeLessThan(42);
  });

  it("takes the starting acid as the run's setup: an edit before the first tick lays it again, a later one does nothing", () => {
    const run = startDoomRun({ seed: 14, mechanics: CLEAN });
    expect(run.visuals().acid).toEqual([]);
    run.engine.setMechanicsConfig({ [DOOM_STARTING_ACID_KEY]: 'deep' });
    expect(run.visuals().acid).toHaveLength(doomStartingPools('deep', 14).length);
    run.engine.setMechanicsConfig({ [DOOM_STARTING_ACID_KEY]: 'delve8' });
    const opening = run.visuals().acid;
    expect(opening).toHaveLength(doomStartingPools('delve8', 14).length);
    run.step();
    run.engine.setMechanicsConfig({ [DOOM_STARTING_ACID_KEY]: 'none' });
    run.step();
    expect(run.visuals().acid).toEqual(opening);
  });

  it('keeps his rolls the same whatever acid the run opens with, and its pools burn as his sprays do', () => {
    const log = (mechanics: Record<string, unknown>) => {
      const run = startDoomRun({ seed: 21, mechanics: { ...SAFE, ...mechanics } });
      const rows = Array.from({ length: 80 }, () => run.step());
      return rows.flatMap((row) => row.attacks.map((entry) => `${row.engineTick}:${entry.name}:${entry.style}`));
    };
    const clean = log({});
    expect(clean.length).toBeGreaterThan(5);
    expect(log({ [DOOM_STARTING_ACID_KEY]: 'delve8' })).toEqual(clean);
    expect(log({ [DOOM_STARTING_ACID_KEY]: 'deep' })).toEqual(clean);

    // Stepping onto a starting pool once the fight is on burns, as a pool he sprayed does.
    let burned = false;
    for (let seed = 1; seed <= 40 && !burned; seed++) {
      const [from] = doomArrivalTile();
      const pool = doomStartingPools('delve8', seed).find(
        ({ tile }) => Math.abs(tile[0] - from) <= 6 && tile[1] <= 33 && tile[1] >= 27,
      );
      if (!pool) continue;
      const run = startDoomRun({
        seed,
        mechanics: { ...SAFE, [DOOM_STARTING_ACID_KEY]: 'delve8', [DOOM_ATTACKS_KEY]: false },
      });
      toT0(run);
      run.step([walk(pool.tile[0], pool.tile[1])]);
      const rows = run.stepUntil((row) => row.playerTile[0] === pool.tile[0] && row.playerTile[1] === pool.tile[1], 12);
      burned = [...rows, run.step()].some((row) => row.damage.some((entry) => entry.source === 'DoomAcidBlood'));
    }
    expect(burned).toBe(true);
  });

  it('attacks every four ticks with projectiles that fly five', () => {
    // Two standard attacks in a row, with larvae off so nothing else is in the log.
    const { rows } = findRun(
      { mechanics: QUIET },
      (_row, all) =>
        all.flatMap((row) => row.attacks).filter((entry) => entry.name === 'standard').length >= 2 &&
        all
          .flatMap((row) => row.attacks)
          .slice(0, 2)
          .every((entry) => entry.name === 'standard'),
      30,
    );
    const [first, second] = rows.flatMap((row) => row.attacks);
    // Compared with the recordings (fixtures/doomObservations.ts), not with the encounter's own constants.
    expect(second!.launchTick - first!.launchTick).toBe(SEEN.attackInterval);
    expect(first!.impactTick - first!.launchTick).toBe(SEEN.standardFlight);
  });

  it('sends melee-style projectiles as well as ranged and magic ones', () => {
    const { rows } = findRun(
      { mechanics: QUIET },
      (row) => row.attacks.some((entry) => entry.name === 'standard' && entry.style === 'melee'),
      40,
    );
    expect(rows[rows.length - 1]!.attacks.some((entry) => entry.style === 'melee')).toBe(true);
  });
});

describe('protection prayers', () => {
  it('the prayer up on the landing tick decides the hit, one tick late does not', () => {
    const scenario = () =>
      findRun(
        { mechanics: QUIET },
        (row) => row.attacks[0]?.name === 'standard' && row.attacks[0].style === 'magic',
        12,
      );
    // On time: Protect from Magic is clicked so that it is up as the projectile lands.
    const onTime = scenario();
    const impact = onTime.rows[onTime.rows.length - 1]!.attacks[0]!.impactTick;
    while (onTime.run.world.tick < impact - 1) onTime.run.step();
    const blocked = onTime.run.step([pray('magic')]);
    expect(blocked.engineTick).toBe(impact);
    expect(blocked.damage).toEqual([{ source: 'DoomOfMokhaiotl', damage: 0, prayedCorrectly: true }]);
    // One tick late: the same click a tick later meets a hit already taken.
    const late = scenario();
    expect(late.seed).toBe(onTime.seed);
    while (late.run.world.tick < impact - 1) late.run.step();
    const taken = late.run.step();
    expect(taken.damage).toHaveLength(1);
    expect(taken.damage[0]).toMatchObject({ source: 'DoomOfMokhaiotl', prayedCorrectly: false });
    // The wrong prayer is no better than none.
    const wrong = scenario();
    while (wrong.run.world.tick < impact - 1) wrong.run.step();
    expect(wrong.run.step([pray('missiles')]).damage[0]).toMatchObject({ prayedCorrectly: false });
  });
});

describe('the Rock Throw', () => {
  it('comes on about half his turns after a standard attack and about one in eleven after a Rock Throw', () => {
    // Forty fights' first 80 ticks: his opening turns, before any shield, with the player out of reach.
    let afterStandard = 0;
    let rocksAfterStandard = 0;
    let afterRock = 0;
    let rocksAfterRock = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const run = startDoomRun({ seed, mechanics: QUIET });
      toT0(run);
      const rows = Array.from({ length: 80 }, () => run.step());
      const turns = rows
        .flatMap((row) => row.attacks)
        .filter((entry) => entry.name === 'standard' || entry.name === 'rock')
        .map((entry) => entry.name);
      for (let index = 1; index < turns.length; index++) {
        if (turns[index - 1] === 'standard') {
          afterStandard += 1;
          if (turns[index] === 'rock') rocksAfterStandard += 1;
        } else {
          afterRock += 1;
          if (turns[index] === 'rock') rocksAfterRock += 1;
        }
      }
    }
    // The delve 8 recordings: 44 of 85 and 4 of 45.
    expect(rocksAfterStandard / afterStandard).toBeGreaterThan(0.38);
    expect(rocksAfterStandard / afterStandard).toBeLessThan(0.62);
    expect(rocksAfterRock).toBeGreaterThan(0);
    expect(rocksAfterRock / afterRock).toBeLessThan(0.3);
  });

  it('throws two rocks three ticks apart; each switches prayers off and lands where the player stood', () => {
    const { run, rows } = findRun(
      { mechanics: QUIET },
      (row, all) =>
        row.attacks[0]?.name === 'rock' && all.every((earlier) => earlier === row || earlier.attacks.length === 0),
      12,
    );
    const throwTick = rows[rows.length - 1]!.engineTick;
    const first = [...run.player.position] as [number, number];
    run.step([pray('magic')]);
    // The first rock shatters: prayers go off, and the player may pray again at once.
    const shatter = run.stepUntil((row) => row.engineTick === throwTick + SEEN.rockPrayerOff);
    expect(shatter[shatter.length - 2]!.playerPrayer).not.toBeNull();
    expect(shatter[shatter.length - 1]!.playerPrayer).toBeNull();
    // Step aside so the second rock has a tile of its own, praying again as you go.
    const second: [number, number] = [first[0] + 2, first[1]];
    run.step([walk(second[0], second[1]), pray('magic')]);
    const land = run.stepUntil((row) => row.engineTick === throwTick + SEEN.secondRockDelay + SEEN.rockLand + 1);
    expect(land.some((row) => row.playerPrayer === null)).toBe(true);
    expect(run.visuals().rocks).toEqual(expect.arrayContaining([first, second]));
    expect(run.visuals().rocks).toHaveLength(2);
    // Each rock fires its own projectiles as it lands.
    const fired = [...shatter, ...land]
      .flatMap((row) => row.attacks)
      .filter((entry) => entry.name === 'rock-projectile');
    expect(fired.length).toBe(2 * SEEN.rockProjectileImpacts.length);
    const firstImpacts = fired.slice(0, SEEN.rockProjectileImpacts.length).map((entry) => entry.impactTick - throwTick);
    expect(firstImpacts).toEqual([...SEEN.rockProjectileImpacts]);
  });

  it('takes three of his attack turns when no melee charge comes with it', () => {
    const { run, rows } = findRun(
      { mechanics: QUIET },
      (row, all) =>
        row.attacks[0]?.name === 'rock' &&
        row.charge === null &&
        all.every((earlier) => earlier === row || earlier.attacks.length === 0),
      12,
    );
    const throwTick = rows[rows.length - 1]!.engineTick;
    const next = run.stepUntil(
      (row) => row.attacks.some((entry) => entry.name !== 'rock-projectile' && entry.name !== 'rock'),
      20,
    );
    expect(run.state().charge).toBeNull();
    expect(next[next.length - 1]!.engineTick).toBe(throwTick + SEEN.rockThrowTurns * SEEN.attackInterval);
  });

  it("starts his next attack as the first rock's last projectile lands, its orb two ticks clear of the second rock's", () => {
    let checked = 0;
    for (let seed = 1; seed <= 80 && checked < 3; seed++) {
      const run = startDoomRun({ seed, mechanics: QUIET });
      toT0(run);
      const found = run.stepUntil((row) => row.attacks.some((entry) => entry.name === 'rock'), 40);
      const thrown = found[found.length - 1]!;
      if (!thrown.attacks.some((entry) => entry.name === 'rock')) continue;
      const throwTick = thrown.engineTick;
      const rows = [
        thrown,
        ...run.stepUntil((row) => row.engineTick === throwTick + SEEN.standardAfterPlainThrowLands, 30),
      ];
      const log = rows.flatMap((row) => row.attacks);
      const own = log.filter((entry) => entry.name === 'standard');
      // A throw with no charge, the player away from him, his next turn a standard attack.
      if (rows.some((row) => row.charge !== null) || own.length === 0) continue;
      if (log.some((entry) => entry.name === 'tongue' || (entry.name === 'rock' && entry.launchTick > throwTick)))
        continue;
      const projectiles = log
        .filter((entry) => entry.name === 'rock-projectile')
        .map((entry) => entry.impactTick - throwTick)
        .sort((a, b) => a - b);
      const perRock = SEEN.rockProjectileImpacts;
      expect(projectiles).toEqual([...perRock, ...perRock.map((tick) => tick + SEEN.secondRockDelay)]);
      // He attacks while the second rock's projectiles are still in the air (BL: 15 of 19; RSP-1168)...
      expect(own[0]!.launchTick - throwTick).toBe(perRock[perRock.length - 1]);
      // ...and his orb lands after the last of them, on a tick of its own.
      expect(own[0]!.impactTick - throwTick).toBe(SEEN.standardAfterPlainThrowLands);
      expect(own[0]!.impactTick - throwTick).toBe(projectiles[projectiles.length - 1]! + 2);
      checked++;
    }
    expect(checked).toBe(3);
  });

  it('misses a player who walks out of the marked tiles, and still leaves the rock behind', () => {
    const { run, rows } = findRun({ mechanics: QUIET }, (row) => row.attacks[0]?.name === 'rock', 12);
    const throwTick = rows[rows.length - 1]!.engineTick;
    run.stepUntil((row) => row.engineTick === throwTick + SEEN.rockPrayerOff);
    const marked = run.visuals().debris.map((mark) => mark.tile);
    const stood = [...run.player.position] as [number, number];
    expect(marked).toContainEqual(stood);
    // Five tiles clear of where it shattered: outside the nine-by-nine the debris falls in.
    const safe: [number, number] = [stood[0] - 5, stood[1]];
    expect(marked).not.toContainEqual(safe);
    run.step([walk(safe[0], safe[1])]);
    const land = run.stepUntil((row) => row.engineTick === throwTick + SEEN.rockLand);
    expect(land.flatMap((row) => row.damage).map((entry) => entry.source)).not.toContain('DoomRockfall');
    expect(run.visuals().rocks).toContainEqual(stood);
  });
});

describe('the melee charge', () => {
  const charging = () => findRun({ mechanics: QUIET }, (row) => row.charge?.kind === 'melee', 60);

  it('starts two ticks after its throw; a melee hit ends it, adds a fifth of the strength bonus, and delays his next attack', () => {
    const { run, rows } = charging();
    const throwTick = rows[rows.length - 1]!.engineTick;
    const charge = run.state().charge!;
    expect(charge.startTick - throwTick).toBe(SEEN.chargeAfterThrow);
    expect(charge.fireTick - charge.startTick).toBe(SEEN.meleeChargeTicks);
    while (run.world.tick < charge.startTick - 1) run.step();
    const hpBefore = run.boss()!.vitals.hp;
    run.step([equip(ITEM.crystalHalberd), attack()]);
    const punish = run.stepUntil((row) => row.charge === null, 8);
    const swing = punish.find(
      (row) => row.playerShot?.target === 'doom-boss' && row.playerWeapon === ITEM.crystalHalberd,
    );
    expect(swing).toBeDefined();
    const endTick = punish[punish.length - 1]!.engineTick;
    // Crystal halberd: +118 Strength, so 23 on top of the hit.
    expect(hpBefore - run.boss()!.vitals.hp).toBeGreaterThanOrEqual(23);
    // The charge ends as the hit lands, before the beam.
    expect(endTick).toBe(swing!.playerShot!.impactTick);
    expect(endTick).toBeLessThan(charge.fireTick);
    // His next attack is counted from the swing, as the recordings count it.
    const next = run.stepUntil((row) => row.attacks.some((entry) => entry.name !== 'rock-projectile'), 20);
    expect(next.flatMap((row) => row.attacks).map((entry) => entry.name)).not.toContain('beam');
    expect(next[next.length - 1]!.engineTick).toBe(swing!.engineTick + SEEN.punishDelay);
  });

  it('ranged hits do nothing while he charges, and the beam then lands for 99', () => {
    const { run } = charging();
    const charge = run.state().charge!;
    run.step([attack()]);
    const rows = run.stepUntil((row) => row.damage.some((entry) => entry.source === 'DoomBeam'), 30);
    const during = rows.filter((row) => row.engineTick >= charge.startTick && row.engineTick < charge.fireTick);
    expect(during.flatMap((row) => row.bossHitsplats).every((amount) => amount === 0)).toBe(true);
    expect(during.flatMap((row) => row.bossHitsplats).length).toBeGreaterThan(0);
    const beam = rows[rows.length - 1]!;
    expect(beam.engineTick).toBe(charge.fireTick + 1);
    expect(beam.damage.find((entry) => entry.source === 'DoomBeam')?.damage).toBe(SEEN.beamDamage);
    const next = run.stepUntil((row) => row.attacks.some((entry) => entry.name !== 'rock-projectile'), 20);
    expect(next[next.length - 1]!.engineTick).toBe(charge.fireTick + SEEN.attackAfterBeam);
  });
});

describe("his own attacks among a Rock Throw's projectiles (J-2025-08-20; BL; RSP)", () => {
  it('after a punish, whenever it comes, no orb of his lands with a rock projectile of another style', () => {
    let together = 0;
    for (let seed = 1; seed <= 10; seed++) {
      for (let delay = 0; delay <= 5; delay++) {
        const run = startDoomRun({ seed, mechanics: QUIET });
        toT0(run);
        const home = [...run.player.position] as [number, number];
        const log: DoomAttackRecord[] = [];
        const stepped = (inputs: Parameters<typeof run.step>[0] = []) => {
          log.push(...run.step(inputs).attacks);
        };
        for (let tick = 0; tick < 60 && run.state().charge?.kind !== 'melee'; tick++) stepped();
        if (run.state().charge?.kind !== 'melee') continue;
        for (let wait = 0; wait < delay; wait++) stepped();
        stepped([equip(ITEM.crystalHalberd), attack()]);
        for (let tick = 0; tick < 8 && run.state().charge !== null; tick++) stepped();
        // Back out of his reach, so that his next turn is an orb and not the tongue.
        stepped([walk(home[0], home[1])]);
        for (let tick = 0; tick < 22; tick++) stepped();
        for (const orb of log.filter((entry) => entry.name === 'standard')) {
          const rocks = log.filter((entry) => entry.name === 'rock-projectile' && entry.impactTick === orb.impactTick);
          for (const rock of rocks) {
            expect(orb.style).toBe(rock.style);
            together++;
          }
        }
      }
    }
    // The scenario is common: a quick punish puts his next orb among the projectiles (BL: 2 of 2 the same style).
    expect(together).toBeGreaterThan(5);
  });
});

describe('his turn with the player beside him (W-S; RSP)', () => {
  /** A tile from his five by five, diagonals included. */
  const beside = (player: readonly number[], boss: readonly number[]) => {
    const gap = (value: number, low: number) => (value < low ? low - value : value > low + 4 ? value - (low + 4) : 0);
    return Math.max(gap(player[0]!, boss[0]!), gap(player[1]!, boss[1]!)) <= 1;
  };
  const isTurn = (name: string) => name === 'standard' || name === 'rock' || name === 'tongue';

  it.each([
    ['unprayed', false, SEEN.tongueMaxHit],
    ['under Protect from Melee', true, SEEN.tongueMaxHit / 2],
  ] as const)('is the tongue, landing at once: %s', (_label, prayed, most) => {
    const hits: number[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const run = startDoomRun({ seed, mechanics: QUIET });
      const [bx, by] = toT0(run).bossTile!;
      // The tile beside him nearest the player.
      let to: [number, number] | null = null;
      let best = Number.POSITIVE_INFINITY;
      for (let x = bx - 1; x <= bx + 5; x++) {
        for (let y = by - 1; y <= by + 5; y++) {
          if (x >= bx && x <= bx + 4 && y >= by && y <= by + 4) continue;
          const far = Math.max(Math.abs(x - run.player.position[0]), Math.abs(y - run.player.position[1]));
          if (far < best) {
            best = far;
            to = [x, y];
          }
        }
      }
      run.step(prayed ? [walk(to![0], to![1]), pray('melee')] : [walk(to![0], to![1])]);
      const rows = Array.from({ length: 5 * SEEN.attackInterval + SEEN.firstAttackAfterT0 }, () => run.step());
      const turns = rows.filter((row) => row.attacks.some((entry) => isTurn(entry.name)));
      expect(turns.length).toBeGreaterThanOrEqual(5);
      for (const row of turns) {
        expect(beside(row.playerTile, row.bossTile!)).toBe(true);
        // RSP: 160 of his 161 turns with the player beside him.
        expect(row.attacks.filter((entry) => isTurn(entry.name))).toEqual([
          { name: 'tongue', style: 'melee', launchTick: row.engineTick, impactTick: row.engineTick },
        ]);
        const dealt = row.damage.filter((entry) => entry.source === 'DoomOfMokhaiotl');
        expect(dealt).toHaveLength(1);
        expect(dealt[0]!.prayedCorrectly).toBe(prayed);
        hits.push(dealt[0]!.damage);
      }
    }
    expect(Math.max(...hits)).toBeLessThanOrEqual(most);
    // Not halved twice, and not held under half its most unprayed.
    expect(Math.max(...hits)).toBeGreaterThan(most / 2);
  });

  it('is never the tongue with the player two or more tiles away', () => {
    const seen = { tongue: 0, other: 0 };
    for (let seed = 1; seed <= 8; seed++) {
      const run = startDoomRun({ seed, mechanics: QUIET });
      let last = toT0(run);
      for (let tick = 0; tick < 150; tick++) {
        const row = run.step();
        if (row.phase !== 'normal' || row.bossTile === null || last.bossTile === null) break;
        const turn = row.attacks.find((entry) => isTurn(entry.name));
        // A rock can push the player on the tick of his turn: judged where both ends of the tick agree.
        const was = beside(last.playerTile, last.bossTile);
        const is = beside(row.playerTile, row.bossTile);
        if (turn && was === is) {
          expect(turn.name === 'tongue').toBe(is);
          seen[turn.name === 'tongue' ? 'tongue' : 'other']++;
        }
        last = row;
      }
    }
    // RSP: none of his 338 turns with the player away was the tongue.
    expect(seen.other).toBeGreaterThan(100);
  });
});

describe('with his attacks switched off', () => {
  it('he appears and stands idle', () => {
    const run = startDoomRun({ seed: 5, mechanics: { [DOOM_ATTACKS_KEY]: false } });
    const rows = run.stepUntil((row) => row.engineTick === 60);
    expect(rows.flatMap((row) => row.attacks)).toEqual([]);
    expect(rows.flatMap((row) => row.damage)).toEqual([]);
    expect(run.boss()?.vitals.hp).toBe(SEEN.hitpoints);
  });
});

describe('clearing delve 8', () => {
  it('ends the run: the delve time in chat, the burrow hole five ticks on, and the victory', () => {
    const run = startDoomRun({ seed: 9 });
    toT0(run);
    const kill = killDoom(run);
    // The practice tool's kill is made between ticks, so it carries the tick before.
    const killTick = kill.engineTick - 1;
    expect(run.state()).toMatchObject({ stage: 'complete', killTick });
    expect(kill.messages).toEqual([expect.stringMatching(/^Delve level: 8 duration: \d+:\d\d\.\d\d$/)]);
    expect(run.encounter.getOutcome()).toMatchObject({ phase: 'resolving', decisiveTick: killTick });
    const opened = run.stepUntil(() => run.visuals().hole !== null, 12);
    expect(opened[opened.length - 1]!.engineTick).toBe(killTick + SEEN.holeAfterKill);
    expect(run.visuals().hole).toEqual(doomSpawnTile());
    const gone = run.stepUntil((row) => row.bossTile === null, 12);
    expect(gone[gone.length - 1]!.engineTick).toBe(killTick + SEEN.removedAfterKill);
  });
});
