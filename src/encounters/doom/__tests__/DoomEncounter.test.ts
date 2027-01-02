import { describe, expect, it, vi } from 'vitest';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { DOOM_FLOOR_TILES, doomArrivalTile, doomSpawnTile, tileKey } from '../arena';
import { DOOM_SPOTANIMS, DOOM_STARTING_ACID } from '../constants';
import {
  buildDoomControls,
  DOOM_ATTACKS_KEY,
  DOOM_PHASE_JUMPS,
  DOOM_START_PHASE_KEY,
  DOOM_STARTING_ACID_KEY,
  type DoomJumpPhase,
} from '../controls';
import { DOOM_CLIPS, type DoomAttackRecord } from '../DoomEncounter';
import { doomStartingPools } from '../startingAcid';
import {
  attack,
  type DoomRun,
  type DoomRunOptions,
  type DoomTraceRow,
  equip,
  DOOM_FIXTURE_ITEMS as ITEM,
  pray,
  spec,
  startDoomRun,
  use,
  walk,
} from '../trace';
import {
  CLEAN,
  findRun,
  killDoom,
  QUIET,
  restoreArenaAfterEach,
  SAFE,
  setDoomHp,
  toBurrow,
  toShield,
  toSurface,
  toT0,
} from './doomTestKit';
import { DOOM_OBSERVED as SEEN } from './fixtures/doomObservations';

restoreArenaAfterEach();

/** What the kit's shield phases leave him: 70% of his health. */
const OWN_HP = Math.floor(SEEN.hitpoints * 0.7);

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
    const floor = new Set(DOOM_FLOOR_TILES.map(([x, y]) => tileKey(x, y)));
    const [fewest, most] = DOOM_STARTING_ACID.earlier;
    expect([fewest, most]).toEqual([9, 27]);
    const counts: number[] = [];
    for (let seed = 1; seed <= 200; seed++) {
      const delve8 = doomStartingPools('delve8', seed);
      counts.push(delve8.length);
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
  it('comes on half the rolls after a standard attack and 9 in 100 after a Rock Throw', () => {
    // Fitted to the delve 8 recordings: 44 of 85 turns and 4 of 45.
    const rolling = (roll: number) => {
      const run = startDoomRun({ seed: 1, mechanics: QUIET });
      toT0(run);
      expect(Reflect.get(run.encounter, 'random')).toBeTypeOf('function');
      Reflect.set(run.encounter, 'random', () => roll);
      return run;
    };
    const turnsOf = (rows: readonly DoomTraceRow[]) =>
      rows
        .flatMap((row) => row.attacks.map(({ name }) => name))
        .filter((name) => name === 'standard' || name === 'rock');
    for (const [afterRock, chance] of [
      [false, 0.5],
      [true, 0.09],
    ] as const) {
      for (const [roll, name] of [
        [chance - 1e-9, 'rock'],
        [chance, 'standard'],
      ] as const) {
        const run = rolling(roll);
        expect(Reflect.get(run.encounter, 'lastTurnWasRock')).toBe(false);
        Reflect.set(run.encounter, 'lastTurnWasRock', afterRock);
        const rows = run.stepUntil((row) => turnsOf([row]).length > 0, 12);
        expect(turnsOf(rows), `${roll} after ${afterRock ? 'a Rock Throw' : 'a standard attack'}`).toEqual([name]);
      }
    }
    // His own turns tell him which it was: on a roll between the two they alternate.
    const run = rolling(0.3);
    const turns = turnsOf(Array.from({ length: 120 }, () => run.step()));
    expect(turns.length).toBeGreaterThan(5);
    expect(turns).toEqual(turns.map((_, index) => (index % 2 === 0 ? 'rock' : 'standard')));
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

  it('leaves a shot its damage in the projection when it would land as the beam fires or later', () => {
    const { run } = charging();
    const charge = run.state().charge!;
    while (run.world.tick < charge.startTick) run.step();
    const projected: Record<number, boolean> = {};
    for (; run.world.tick < charge.fireTick; run.step())
      projected[run.world.tick - charge.fireTick] = (run.engine.getAdjustedTheoreticalDps()?.maxHit ?? 0) > 0;
    const flight = Object.values(projected).filter(Boolean).length;
    expect(flight).toBeGreaterThan(0);
    // Only the last ticks, when a live shot too lands with the beam or after it.
    for (const [left, hurts] of Object.entries(projected)) expect(hurts, left).toBe(-Number(left) <= flight);

    const landing = (launchTick: number) => {
      const late = charging().run;
      while (late.world.tick < launchTick - 1) late.step();
      const rows = [late.step([attack()]), ...late.stepUntil((row) => row.bossHitsplats.length > 0, 12)];
      return rows.find((row) => row.bossHitsplats.length > 0)!.engineTick;
    };
    expect(landing(charge.fireTick - flight)).toBe(charge.fireTick);
    expect(landing(charge.fireTick - flight - 1)).toBe(charge.fireTick - 1);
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

/** A run with the player standing on `stand` as a melee charge is up, nothing attacked yet: the next tick is free. */
function chargedFrom(
  stand: readonly [number, number],
  mechanics: DoomRunOptions['mechanics'] = QUIET,
  skip = 0,
): DoomRun {
  let left = skip;
  for (let seed = 1; seed <= 200; seed++) {
    const run = startDoomRun({ seed, mechanics });
    toT0(run);
    for (let tick = 0; tick < 40 && run.state().charge?.kind !== 'melee'; tick++) run.step();
    const { charge } = run.state();
    if (charge?.kind !== 'melee') continue;
    let row = run.step([walk(stand[0], stand[1])]);
    while (row.engineTick < charge.startTick || String(row.playerTile) !== String(stand)) {
      row = run.step();
      if (row.engineTick > charge.startTick + 3) break;
    }
    if (String(row.playerTile) !== String(stand) || run.state().charge?.kind !== 'melee') continue;
    if (left-- === 0) return run;
  }
  throw new Error(`No melee charge met on ${stand}`);
}
/** In a halberd's reach of him, and beside him. */
const HALBERD_TILE = [31, 33] as const;
const BESIDE_TILE = [31, 34] as const;
const shotAt = (row: DoomTraceRow) => row.playerShot?.target ?? null;
const BOSS = 'doom-boss';

describe('the punish on cooldown (W-S: "can be done whilst on attack cooldown")', () => {
  const punish = [equip(ITEM.crystalHalberd), attack()];
  const nextAttack = (run: DoomRun) => run.engine.getPlayerNextAttackTick(run.player.id);

  it('goes at once inside the delay of a shot at him and food eaten since, and its own delay then stands', () => {
    const run = chargedFrom(HALBERD_TILE);
    expect(shotAt(run.step([attack()]))).toBe(BOSS);
    const ready = nextAttack(run);
    run.step([use(ITEM.anglerfish)]);
    expect(nextAttack(run)).toBe(ready + 3);
    const swing = run.step(punish);
    expect(shotAt(swing)).toBe(BOSS);
    // The halberd's seven ticks, from the swing, in place of what was left.
    expect(nextAttack(run)).toBe(swing.engineTick + 7);
  });

  it.each(['range', 'magic'])('goes at once after a shot at him and a demonbane arrow at a %s larva', (style) => {
    for (let skip = 0; skip < 60; skip++) {
      const run = chargedFrom(HALBERD_TILE, SAFE, skip);
      if (shotAt(run.step([attack()])) !== BOSS) continue;
      const row = run.step([attack('larva')]);
      if (!row.larvae.some((larva) => larva.id === shotAt(row) && larva.style === style)) continue;
      expect(nextAttack(run)).toBeGreaterThan(run.engine.currentTick + 1);
      const swing = run.step(punish);
      expect(shotAt(swing)).toBe(BOSS);
      expect(nextAttack(run)).toBe(swing.engineTick + 7);
      return;
    }
    throw new Error(`No charge with a ${style} larva in reach`);
  });

  it('is not spent by a click or the walk in, and lets nothing but the melee attack through', () => {
    const run = chargedFrom([31, 31]);
    expect(shotAt(run.step([attack()]))).toBe(BOSS);
    const ready = nextAttack(run);
    // Emberlight reaches a tile: the player is still walking to him as the tick ends.
    expect(shotAt(run.step([equip(ITEM.emberlight), attack()]))).toBeNull();
    // The bow again, still inside its own delay.
    const bow = run.step([equip(ITEM.scorchingBow), attack()]);
    expect(bow.engineTick).toBeLessThan(ready);
    expect(shotAt(bow)).toBeNull();
    const swing = run.step(punish);
    expect(swing.engineTick).toBeLessThan(ready);
    expect(shotAt(swing)).toBe(BOSS);
  });

  it.each([
    ['inside a delay', true],
    ['with the weapon ready', false],
  ])('goes once a charge, a special that lands late or not, launched %s', (_label, onCooldown) => {
    const run = chargedFrom(BESIDE_TILE);
    if (onCooldown) expect(shotAt(run.step([attack()]))).toBe(BOSS);
    const first = run.step([equip(ITEM.elderMaul), spec(), attack()]);
    expect(first.playerShot).toEqual({ target: BOSS, impactTick: first.engineTick + 2 });
    // The charge is still up on the next tick, and the halberd waits for the maul's delay all the same.
    const second = run.step(punish);
    expect(second.charge?.kind).toBe('melee');
    expect(shotAt(second)).toBeNull();
    expect(nextAttack(run)).toBe(first.engineTick + 6);
  });

  it('is not for a special that deals magic damage or a spell cast from a melee weapon', () => {
    const special = chargedFrom(BESIDE_TILE);
    special.step([attack()]);
    const ready = nextAttack(special);
    const energy = special.player.specialAttack.energy;
    expect(shotAt(special.step([equip(ITEM.voidwaker), spec(), attack()]))).toBeNull();
    expect(special.player.specialAttack).toMatchObject({ energy });
    expect(special.player.isSpecialAttackActive).toBe(true);
    const fired = special.stepUntil((row) => row.playerShot !== null, 10).at(-1)!;
    expect(fired.engineTick).toBe(ready);
    expect(special.player.specialAttack.energy).toBe(energy - 50);

    const spell = chargedFrom(BESIDE_TILE);
    spell.step([attack()]);
    spell.engine.applyAction({ type: 'manualCast', spellName: 'Superior Demonbane', targetId: BOSS });
    const cast = spell.step([equip(ITEM.emberlight)]);
    expect(cast.engineTick).toBeLessThan(nextAttack(spell));
    expect(shotAt(cast)).toBeNull();
  });
});

describe("the punish's Strength bonus (W-S: a fifth, once per hitsplat; policy 34)", () => {
  /** The special of `weapon` at him from a full charge: what each hit rolled, and the splats by tick from the swing. */
  function punishWith(weapon: number, afterSwing: Parameters<DoomRun['step']>[0] = []) {
    const run = chargedFrom(BESIDE_TILE);
    const started = vi.spyOn(run.encounter, 'onPlayerAttackStarted');
    const swing = run.step([equip(weapon), spec(), attack()]);
    const info = started.mock.calls[0]![0];
    const rolls = [info, ...(info.additionalHits ?? [])].map((hit) =>
      hit.accurate ? Math.max(1, hit.rolledDamage) : 0,
    );
    const cancels = () =>
      run.engine
        .getLastTickEvents()
        .filter(isEncounterVisualEvent)
        .flatMap((event) => event.animations)
        .filter((clip) => clip.clipId === DOOM_CLIPS.chargeCancel).length;
    const rows: DoomTraceRow[] = [];
    let cancelled = 0;
    for (let tick = 0; tick < 3; tick++) {
      // Dropped after the swing, so that nothing else of the player's lands.
      rows.push(run.step(tick === 0 ? [...afterSwing, walk(...BESIDE_TILE)] : []));
      cancelled += cancels();
    }
    return { run, swing, rolls, cancelled, splats: rows.map((row) => row.bossHitsplats) };
  }

  it('adds the fifth to every hitsplat of the punish, not only the first', () => {
    const { run, swing, rolls, splats, cancelled } = punishWith(ITEM.crystalHalberd);
    expect(rolls).toHaveLength(2);
    // The halberd's 118 Strength: 23 on each of the two.
    expect(splats).toEqual([rolls.map((roll) => roll + 23), [], []]);
    expect(cancelled).toBe(1);
    const next = run.stepUntil((row) => row.attacks.some((entry) => entry.name !== 'rock-projectile'), 10).at(-1)!;
    expect(next.engineTick).toBe(swing.engineTick + SEEN.punishDelay);
  });

  it('adds it to the hitsplats that land a tick after the charge has ended, which end nothing more', () => {
    const { run, swing, rolls, splats, cancelled } = punishWith(ITEM.dragonClaws);
    expect(rolls).toHaveLength(4);
    // The claws' 56 Strength: 11 on each of the four, two a tick.
    const dealt = rolls.map((roll) => roll + 11);
    expect(splats).toEqual([dealt.slice(0, 2), dealt.slice(2), []]);
    expect(cancelled).toBe(1);
    const next = run.stepUntil((row) => row.attacks.some((entry) => entry.name !== 'rock-projectile'), 10).at(-1)!;
    expect(next.engineTick).toBe(swing.engineTick + SEEN.punishDelay);
  });

  it('is the bonus worn at the swing, whatever is worn as the hits land', () => {
    const { run, rolls, splats } = punishWith(ITEM.crystalHalberd, [equip(ITEM.scorchingBow)]);
    expect(run.player.equipmentStats.meleeStrength).toBe(0);
    expect(splats[0]).toEqual(rolls.map((roll) => roll + 23));
  });
});

describe('a punish that lands as he fires or as he dies', () => {
  /** A charge met on the halberd's tile with the weapon ready, stepped to two ticks before he fires. */
  function beforeFire(skip: number): { run: DoomRun; fires: number } {
    const run = chargedFrom(HALBERD_TILE, QUIET, skip);
    const fires = run.state().charge!.fireTick;
    run.step([equip(ITEM.crystalHalberd)]);
    run.stepUntil((row) => row.engineTick === fires - 2, 16);
    return { run, fires };
  }
  /** The swing on the tick before he fires, so that it lands on the tick he does. */
  function swing(prepare: (run: DoomRun) => void = () => undefined) {
    for (let skip = 0; skip < 20; skip++) {
      const { run, fires } = beforeFire(skip);
      prepare(run);
      const started = vi.spyOn(run.encounter, 'onPlayerAttackStarted');
      const row = run.step([attack()]);
      // A rock may have shoved the player off as the swing was due.
      if (row.playerShot?.impactTick === fires) return { run, fires, rolled: started.mock.calls[0]![0].rolledDamage };
    }
    throw new Error('No swing lands as he fires');
  }
  const waters = (run: DoomRun) => (Reflect.get(run.encounter, 'pendingSplashes') as unknown[]).length;

  it('on the tick he fires still has its Strength bonus, and changes nothing of his beam (policy 36)', () => {
    const { run, fires, rolled } = swing();
    const row = run.step();
    expect(row).toMatchObject({ engineTick: fires, charge: null });
    expect(row.attacks.map((entry) => entry.name)).toContain('beam');
    expect(row.bossHitsplats).toEqual([Math.max(1, rolled) + 23]);
    const clips = run.engine
      .getLastTickEvents()
      .filter(isEncounterVisualEvent)
      .flatMap((event) => event.animations)
      .map((clip) => clip.clipId);
    expect(clips).not.toContain(DOOM_CLIPS.chargeCancel);
    expect(run.step([walk(...HALBERD_TILE)]).damage.map((hit) => hit.source)).toContain('DoomBeam');
    const next = run.stepUntil((entry) => entry.attacks.some(({ name }) => name !== 'rock-projectile'), 20).at(-1)!;
    expect(next.engineTick).toBe(fires + SEEN.attackAfterBeam);
  });

  it('on the tick he fires throws the holy water if it kills him (W-S: "regardless whether the player was hit or not")', () => {
    const { run, fires } = swing((target) => setDoomHp(target, 1));
    const row = run.step();
    expect(row).toMatchObject({ engineTick: fires, stage: 'complete', bossHp: 0 });
    expect(waters(run)).toBe(7);
  });

  it('on a Doom already dead is a splat of 0 to be heard, and throws no water', () => {
    const run = chargedFrom(HALBERD_TILE);
    expect(run.step([equip(ITEM.crystalHalberd), attack()]).playerShot?.target).toBe(BOSS);
    const row = killDoom(run);
    expect(row).toMatchObject({ stage: 'complete', bossHitsplats: [0] });
    expect(run.engine.getLastTickEvents().filter((event) => event.type === 'doom_struck')).toHaveLength(1);
    expect(waters(run)).toBe(0);
  });
});

describe("his own attacks among a Rock Throw's projectiles (J-2025-08-20; BL; RSP)", () => {
  it('after a punish, whenever it comes, no orb of his lands with a rock projectile of another style', () => {
    let together = 0;
    for (let seed = 1; seed <= 4; seed++) {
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

describe('his attacks switched off with him up (policy 37)', () => {
  const doomAttacks = (run: DoomRun, on: boolean) =>
    run.engine.setMechanicsConfig({ ...QUIET, [DOOM_ATTACKS_KEY]: on });
  /** To `ticks` into the volley, counted from the earth's appearance. */
  const toVolley = (run: DoomRun, ticks: number) => {
    toSurface(run);
    const seen = run.stepUntil((row) => row.earth > 0, 20).at(-1)!.engineTick;
    run.stepUntil((row) => row.engineTick === seen + ticks, 40);
  };

  it.each<[string, number, (run: DoomRun) => void]>([
    [
      'as a Rock Throw flies',
      SEEN.hitpoints,
      (run) => {
        toT0(run);
        run.stepUntil((row) => row.attacks.some((entry) => entry.name === 'rock'), 60);
        run.step();
      },
    ],
    [
      'through a melee charge',
      SEEN.hitpoints,
      (run) => {
        toT0(run);
        run.stepUntil((row) => row.charge?.kind === 'melee' && row.engineTick > row.charge.startTick + 4, 200);
      },
    ],
    [
      'with the shield about to rise',
      OWN_HP,
      (run) => {
        toT0(run);
        const turn = (row: DoomTraceRow) => row.attacks.some(({ name }) => name === 'standard' || name === 'rock');
        run.stepUntil(turn, 40);
        run.stepUntil(turn, 40);
        setDoomHp(run, OWN_HP);
        run.stepUntil(() => Reflect.get(run.encounter, 'shieldDueTick') !== null, 40);
      },
    ],
    [
      'with the shield up',
      OWN_HP,
      (run) => {
        toShield(run);
        for (let tick = 0; tick < 8; tick++) run.step();
      },
    ],
    [
      'after his beam',
      OWN_HP,
      (run) => {
        toShield(run);
        run.stepUntil((row) => row.attacks.some((entry) => entry.name === 'beam'), 30);
      },
    ],
    [
      'after the shield breaks',
      OWN_HP,
      (run) => {
        toShield(run);
        setDoomHp(run, 2);
        run.stepUntil(
          (row) => row.phase === 'burrow',
          12,
          (last) => (last?.playerShot ? [] : [attack()]),
        );
      },
    ],
    [
      'through a run',
      OWN_HP,
      (run) => {
        const formed = toBurrow(run);
        run.stepUntil(
          (row) => row.engineTick > formed.engineTick && String(row.bossTile) !== String(formed.bossTile),
          20,
        );
      },
    ],
    ['with the volley to come', OWN_HP, (run) => toVolley(run, 4)],
    ['between its waves', OWN_HP, (run) => toVolley(run, SEEN.shockwaveAfterEarth + 1)],
  ])('%s: he drops it all, stands idle in his own form and health, and starts again once they are back on', (_label, health, to) => {
    const run = startDoomRun({ seed: 12, mechanics: QUIET });
    to(run);
    const rocks = run.visuals().rocks.length;
    // What the broken shield cost him, or an arrow, may have come off before.
    const before = run.state().shieldHp === null ? run.boss()!.vitals.hp : OWN_HP;
    expect(before).toBeLessThanOrEqual(health);
    doomAttacks(run, false);
    const tile = [...run.boss()!.position];
    const rows = Array.from({ length: 60 }, () => run.step());
    for (const row of rows) {
      expect(row).toMatchObject({ phase: 'normal', bossForm: 14707, bossHp: before, bossTile: tile, charge: null });
      expect(row).toMatchObject({ attacks: [], damage: [], bossHitsplats: [], earthenShield: null });
    }
    expect(rows.at(-1)!.earth).toBe(0);
    expect(run.visuals().rocks.length).toBeLessThanOrEqual(rocks);
    expect(run.visuals()).toMatchObject({ debris: [], eye: null });
    expect(run.state().shieldHp).toBeNull();
    const boss = run.boss()!;
    expect(boss.vitals.maxHp).toBe(SEEN.hitpoints);
    for (const key of [
      'chargeBar',
      'headIcon',
      'hudShieldBar',
      'incomingHitCap',
      'attackBlockedUntilTick',
      'actionFacing',
    ])
      expect(boss, key).not.toHaveProperty(key);
    // He can be shot again at once.
    doomAttacks(run, true);
    const on = run.world.tick + 1;
    const next = run.stepUntil((row) => row.attacks.length > 0, 12).at(-1)!;
    expect(next.engineTick).toBe(on + SEEN.attackInterval);
    // And his shield comes, for the first time or again.
    setDoomHp(run, OWN_HP);
    run.stepUntil((row) => row.phase === 'shield', 80);
  });

  it.each<[string, (run: DoomRun) => void]>([
    [
      'a Rock Throw',
      (run) => {
        toT0(run);
        run.stepUntil((row) => row.attacks.some((entry) => entry.name === 'rock'), 60);
      },
    ],
    [
      'the beam of a melee charge',
      (run) => {
        toT0(run);
        run.stepUntil((row) => row.attacks.some((entry) => entry.name === 'beam'), 200);
      },
    ],
  ])('off for one tick after %s: his next turn is an attack interval after they are back on, not when it would have been', (_label, to) => {
    const run = startDoomRun({ seed: 12, mechanics: QUIET });
    to(run);
    doomAttacks(run, false);
    run.step();
    doomAttacks(run, true);
    const on = run.step().engineTick;
    const next = run.stepUntil((row) => row.attacks.length > 0, 30).at(-1)!;
    expect(next.engineTick).toBe(on + SEEN.attackInterval);
  });

  it('off for one tick as he appears: his first attack comes no sooner for it', () => {
    const run = startDoomRun({ seed: 12, mechanics: QUIET });
    const t0 = toT0(run).engineTick;
    doomAttacks(run, false);
    run.step();
    doomAttacks(run, true);
    const next = run.stepUntil((row) => row.attacks.length > 0, 30).at(-1)!;
    expect(next.engineTick).toBeGreaterThanOrEqual(t0 + SEEN.firstAttackAfterT0);
  });

  it("leaves what the player caused: a killed larva's blast still reaches him", () => {
    const run = startDoomRun({ seed: 12, mechanics: QUIET });
    toShield(run);
    const { tick } = run.world;
    (Reflect.get(run.encounter, 'hazards') as unknown[]).push({
      kind: 'blast',
      tick: tick + 1,
      min: [29, 34],
      max: [32, 37],
    });
    doomAttacks(run, false);
    const [blast, hit] = [run.step(), run.step()];
    expect(blast.bossHp).toBe(OWN_HP);
    expect(hit.bossHitsplats).toHaveLength(1);
    expect(hit.bossHp).toBe(OWN_HP - hit.bossHitsplats[0]!);
  });
});

describe('his health set to nothing between ticks (the practice tool)', () => {
  const RISKY = { ...QUIET, infiniteHealth: false };

  it.each([
    ['with his attacks on', true],
    ['with them switched off as well', false],
  ])('lands nothing of his on the next tick, %s', (_label, on) => {
    const kill = (run: DoomRun) => {
      run.engine.setMechanicsConfig({ ...RISKY, [DOOM_ATTACKS_KEY]: on });
      const row = killDoom(run);
      expect(row).toMatchObject({ stage: 'complete', damage: [], playerHp: 99 });
      for (let tick = 0; tick < 6; tick++) expect(run.step().damage).toEqual([]);
    };
    // His beam, a tick from its 99.
    const beam = startDoomRun({ seed: 12, mechanics: QUIET });
    toShield(beam);
    beam.stepUntil((row) => row.attacks.some((entry) => entry.name === 'beam'), 30);
    beam.player.vitals.hp = 99;
    kill(beam);
    // A rock a tick from landing on the player, and his orb the tick before one lands.
    for (const before of ['debris', 'orb'] as const) {
      const run = startDoomRun({ seed: 12, mechanics: QUIET });
      toT0(run);
      run.stepUntil(
        (row) =>
          before === 'debris'
            ? run.visuals().debris.some(({ landTick }) => landTick === row.engineTick + 1)
            : run.world.pendingHits.some((hit) => hit.sourceId === BOSS && hit.impactTick === row.engineTick + 1),
        80,
      );
      run.player.vitals.hp = 99;
      kill(run);
    }
  });

  it('nor does the pool the player stands on burn, though it did the tick before', () => {
    const run = startDoomRun({ seed: 12, mechanics: RISKY });
    toT0(run);
    const [px, py] = run.player.position;
    (Reflect.get(run.encounter, 'acid') as Set<string>).add(`${px},${py}`);
    expect(run.step().damage.map((hit) => hit.source)).toEqual(['DoomAcidBlood']);
    run.player.vitals.hp = 3;
    expect(killDoom(run)).toMatchObject({ stage: 'complete', damage: [], playerHp: 3 });
  });

  it('splits a thrown rock on its tick, harmlessly, and leaves the blast of a larva killed before', () => {
    const run = startDoomRun({ seed: 12, mechanics: QUIET });
    toT0(run);
    const thrown = run.stepUntil((row) => row.attacks.some((entry) => entry.name === 'rock'), 60).at(-1)!;
    run.stepUntil((row) => row.engineTick === thrown.engineTick + SEEN.rockPrayerOff - 1, 8);
    const [x, y] = run.player.position;
    const blast = { kind: 'blast', tick: run.world.tick + 1, min: [x, y], max: [x, y] };
    (Reflect.get(run.encounter, 'hazards') as unknown[]).push(blast);
    const rocks = run.visuals().rocks.length;
    const row = killDoom(run);
    const graphics = run.engine
      .getLastTickEvents()
      .filter(isEncounterVisualEvent)
      .flatMap((event) => event.graphics)
      .map((graphic) => graphic.spotAnimId);
    const splits: number[] = [DOOM_SPOTANIMS.rockSplitRange, DOOM_SPOTANIMS.rockSplitMagic];
    expect(graphics.filter((id) => splits.includes(id))).toHaveLength(1);
    expect(row.damage.map((hit) => hit.source)).toEqual(['DoomLarvaExplosion']);
    for (let tick = 0; tick < 6; tick++) run.step();
    expect(run.visuals()).toMatchObject({ debris: [] });
    expect(run.visuals().rocks.length).toBe(rocks);
  });
});

describe('the phase chips (policy 38)', () => {
  /** Picks a chip as Practice does: its health capped by the bar he has up. */
  function pick(run: DoomRun, phase: DoomJumpPhase): void {
    const { hp } = DOOM_PHASE_JUMPS.find((entry) => entry.phase === phase)!;
    const capped = Math.min(hp, run.boss()?.vitals.maxHp ?? hp);
    run.engine.applyAction({ type: 'applyBossHpPreset', hp: capped, phase });
  }
  const QUARTER_DOWN = Math.floor(SEEN.hitpoints * 0.75);
  const attacksIn = (rows: readonly DoomTraceRow[], name: string) =>
    rows.filter((row) => row.attacks.some((entry) => entry.name === name)).map((row) => row.engineTick);

  /** Where a chip may find him. */
  const FROM: readonly (readonly [string, (run: DoomRun) => void])[] = [
    ['his opening', (run) => void toT0(run)],
    [
      'a melee charge',
      (run) => {
        toT0(run);
        run.stepUntil((row) => row.charge?.kind === 'melee' && row.engineTick > row.charge.startTick, 200);
      },
    ],
    ['his shield', (run) => void toShield(run)],
    [
      'a burrowed run',
      (run) => {
        const formed = toBurrow(run);
        run.stepUntil((row) => String(row.bossTile) !== String(formed.bossTile), 20);
      },
    ],
    [
      'a volley',
      (run) => {
        toSurface(run);
        run.stepUntil((row) => row.attacks.some((entry) => entry.name === 'shockwave'), 60);
      },
    ],
  ];

  it('are the four named phases in fight order', () => {
    expect(buildDoomControls().bossHpPresets?.map(({ label, hp }) => [label, hp])).toEqual([
      ['Opening', SEEN.hitpoints],
      ['Shield', QUARTER_DOWN],
      ['Burrow', QUARTER_DOWN],
      ['Shockwaves', QUARTER_DOWN],
    ]);
    expect(DOOM_PHASE_JUMPS.map(({ phase }) => phase)).toEqual(['opening', 'shield', 'burrow', 'shockwaves']);
  });

  it.each(FROM)('start each phase the same from %s, and leave the player and the floor alone', (_label, to) => {
    const starts: Record<DoomJumpPhase, object> = {
      opening: { phase: 'normal', bossForm: 14707, bossHp: SEEN.hitpoints, charge: null },
      shield: { phase: 'shield', bossForm: 14708, bossHp: 500 },
      burrow: { phase: 'burrow', bossForm: 14708, bossHp: 500, charge: null },
      shockwaves: { phase: 'normal', bossForm: 14707, bossHp: QUARTER_DOWN, charge: null },
    };
    for (const { phase } of DOOM_PHASE_JUMPS) {
      const run = startDoomRun({ seed: 12, mechanics: QUIET });
      to(run);
      const { playerTile, playerHp } = run.step();
      const tile = [...run.boss()!.position];
      const under = ([x, y]: readonly number[]) =>
        x! >= tile[0]! && x! <= tile[0]! + 4 && y! >= tile[1]! && y! <= tile[1]! + 4;
      const rocks = run.visuals().rocks.filter((rock) => !under(rock));
      const acid = run.visuals().acid.length;
      pick(run, phase);
      const row = run.step();
      expect(row, phase).toMatchObject({ ...starts[phase], bossTile: tile, playerTile, playerHp, damage: [] });
      if (phase === 'shield')
        expect(row.charge).toEqual({
          kind: 'shield',
          startTick: row.engineTick,
          fireTick: row.engineTick + 17,
        });
      expect(row.earthenShield).toBeNull();
      expect(run.visuals()).toMatchObject({ rocks, debris: [], eye: null });
      expect(run.visuals().acid.length).toBeGreaterThanOrEqual(acid);
      // The volley's nodes, if any were up, are gone two ticks on.
      run.step();
      expect(run.step().earth, phase).toBe(0);
    }
  });

  it('Opening is his first turns again: an attack six ticks on, and his first shield when he is low enough', () => {
    const run = startDoomRun({ seed: 12, mechanics: QUIET });
    toSurface(run);
    pick(run, 'opening');
    const picked = run.step().engineTick;
    const first = run.stepUntil((row) => row.attacks.length > 0, 12).at(-1)!;
    expect(first.engineTick).toBe(picked + SEEN.firstAttackAfterT0);
    // Over three quarters health no shield comes, though he has had one before; then it does.
    const rows = Array.from({ length: 60 }, () => run.step());
    expect(rows.every((row) => row.phase === 'normal')).toBe(true);
    setDoomHp(run, OWN_HP);
    run.stepUntil((row) => row.phase === 'shield', 40);
  });

  it('Shield, Burrow and Shockwaves go on as the fight does: burrow, volley, turns and the next shield', () => {
    for (const phase of ['shield', 'burrow', 'shockwaves'] as const) {
      const run = startDoomRun({ seed: 12, mechanics: QUIET });
      toT0(run);
      pick(run, phase);
      const picked = run.step().engineTick;
      let surfaced = picked;
      if (phase !== 'shockwaves') {
        const formed = run.stepUntil((row) => row.bossForm === 14709, 40).at(-1)!;
        const beam = phase === 'shield' ? picked + 17 : picked;
        // Into the burrow as after his beam, and out of the shield with his own health.
        expect(formed.engineTick).toBe(beam + SEEN.burrowAfterShieldBeam + SEEN.burrowedForm);
        expect(formed.bossHp).toBe(QUARTER_DOWN);
        surfaced = run.stepUntil((row) => row.phase === 'normal', 120).at(-1)!.engineTick;
      }
      const seen = surfaced + SEEN.earthAfterSurfacing;
      const rows = run.stepUntil((row) => row.phase === 'shield', 120);
      expect(rows.find((row) => row.attacks.length > 0)!.engineTick).toBe(surfaced + SEEN.attackAfterSurfacing);
      expect(rows.find((row) => row.earth > 0)!.engineTick).toBe(seen);
      expect(attacksIn(rows, 'shockwave')).toEqual(
        Array.from({ length: SEEN.shockwaves }, (_, wave) => seen + SEEN.shockwaveAfterEarth + wave * 2),
      );
    }
  });

  it('picked twice, on one tick or on the next, is that phase once, from its start', () => {
    const run = startDoomRun({ seed: 12, mechanics: QUIET });
    toShield(run);
    pick(run, 'shield');
    pick(run, 'shield');
    expect(run.step().charge?.startTick).toBe(run.world.tick);
    pick(run, 'shield');
    expect(run.step()).toMatchObject({ phase: 'shield', bossHp: 500 });
    expect(run.state().charge?.startTick).toBe(run.world.tick);
    // His own health is the chip's, not the 500 his bar held as it was picked.
    expect(run.stepUntil((row) => row.bossForm === 14709, 40).at(-1)!.bossHp).toBe(QUARTER_DOWN);
    // The last of two different ones counts.
    pick(run, 'shockwaves');
    pick(run, 'opening');
    expect(run.step()).toMatchObject({ phase: 'normal', bossHp: SEEN.hitpoints });
  });

  it('takes the health set after it and before the next tick, and nothing at all from a kill', () => {
    const run = startDoomRun({ seed: 12, mechanics: QUIET });
    toT0(run);
    pick(run, 'shockwaves');
    setDoomHp(run, 200);
    expect(run.step()).toMatchObject({ phase: 'normal', bossHp: 200 });
    pick(run, 'shield');
    expect(killDoom(run)).toMatchObject({ stage: 'complete', phase: 'normal', bossHp: 0 });
  });

  it('does nothing before he appears or once he is dead', () => {
    const run = startDoomRun({ seed: 12, mechanics: QUIET });
    pick(run, 'shield');
    expect(toT0(run)).toMatchObject({ phase: 'normal', bossForm: 14707, bossHp: SEEN.hitpoints });
    expect(run.step()).toMatchObject({ phase: 'normal' });
    killDoom(run);
    pick(run, 'shield');
    expect(run.step()).toMatchObject({ stage: 'complete', phase: 'normal', bossForm: 14707, bossHp: 0 });
  });

  it('with his attacks off sets his health and starts nothing', () => {
    for (const { phase, hp } of DOOM_PHASE_JUMPS) {
      const run = startDoomRun({ seed: 12, mechanics: QUIET });
      toShield(run);
      run.engine.setMechanicsConfig({ ...QUIET, [DOOM_ATTACKS_KEY]: false });
      // On the very tick they go off, and again once he stands idle.
      for (let turn = 0; turn < 2; turn++) {
        pick(run, phase);
        const rows = Array.from({ length: 20 }, () => run.step());
        for (const row of rows)
          expect(row).toMatchObject({ phase: 'normal', bossForm: 14707, bossHp: hp, charge: null, attacks: [] });
      }
    }
  });

  it('Burrow with the player under him drops no rock on them, and the player can walk away', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const run = startDoomRun({ seed, mechanics: QUIET });
      toT0(run);
      run.step([walk(31, 37)]);
      run.stepUntil((row) => String(row.playerTile) === '31,37', 8);
      pick(run, 'burrow');
      const rows = run.stepUntil((row) => row.bossForm === 14709, 12);
      expect(rows.every((row) => String(row.playerTile) === '31,37')).toBe(true);
      const { playerTile } = run.step([walk(31, 30)]);
      expect(run.visuals().rocks.map(String)).not.toContain(String(playerTile));
      expect(playerTile).not.toEqual([31, 37]);
    }
  });
});

describe('the starting phase (policy 39)', () => {
  const HIS_OWN = Math.floor(SEEN.hitpoints * 0.75);
  const LATER = ['shield', 'burrow', 'shockwaves'] as const;
  const startAt = (phase: unknown, mechanics: Record<string, unknown> = QUIET, seed = 12) =>
    startDoomRun({ seed, mechanics: { ...mechanics, [DOOM_START_PHASE_KEY]: phase } as DoomRunOptions['mechanics'] });
  /** His own clips sent on the tick just run. */
  const clips = (run: DoomRun) =>
    run.engine
      .getLastTickEvents()
      .filter(isEncounterVisualEvent)
      .flatMap((event) => event.animations)
      .filter(({ actorId }) => actorId === BOSS)
      .map(({ clipId }) => clipId);
  /** What a tick is, with everything sent on it. */
  const rowsOf = (run: DoomRun, ticks: number) =>
    Array.from({ length: ticks }, () => [run.step(), run.engine.getLastTickEvents(), run.visuals()]);

  it("is a setup choice of the chips' phases, listed first, the opening by default", () => {
    const { mechanicsToggles, defaultMechanicsConfig } = buildDoomControls();
    expect(DOOM_START_PHASE_KEY).toBe('doomStartPhase');
    expect(defaultMechanicsConfig[DOOM_START_PHASE_KEY]).toBe('opening');
    const [first, second] = mechanicsToggles;
    expect(first).toMatchObject({ key: DOOM_START_PHASE_KEY, label: 'Start at', setup: true });
    expect(first?.choices).toEqual(DOOM_PHASE_JUMPS.map(({ phase, label }) => ({ value: phase, label })));
    expect(second?.key).toBe(DOOM_STARTING_ACID_KEY);
    for (const toggle of [first, second]) expect(toggle?.visibleInPractice?.({} as never)).toBe(false);
  });

  it('opens at the opening on its default or anything unreadable, tick for tick as a run without the setting', () => {
    const plain = rowsOf(startDoomRun({ seed: 12, mechanics: SAFE }), 120);
    for (const phase of ['opening', undefined, 'enrage', 3])
      expect(rowsOf(startAt(phase, SAFE), 120), String(phase)).toEqual(plain);
  });

  it('starts each phase on the tick he appears, sending the clip he comes up with once', () => {
    const starts = {
      shield: { phase: 'shield', bossForm: 14708, bossHp: 500 },
      burrow: { phase: 'burrow', bossForm: 14708, bossHp: 500, charge: null },
      shockwaves: { phase: 'normal', bossForm: 14707, bossHp: HIS_OWN, charge: null },
    };
    for (const phase of LATER) {
      const run = startAt(phase);
      // The arrival is any run's.
      expect(run.step(), phase).toMatchObject({ stage: 'arrival', bossTile: null, messages: ['Delve level: 8'] });
      const t0 = toT0(run);
      expect(t0, phase).toMatchObject({
        engineTick: SEEN.appearAfterLanding,
        bossTile: doomSpawnTile(),
        ...starts[phase],
      });
      expect(clips(run), phase).toEqual([DOOM_CLIPS.emerge]);
      if (phase === 'shield')
        expect(t0.charge).toEqual({ kind: 'shield', startTick: t0.engineTick, fireTick: t0.engineTick + 17 });
      // Then the phase's own: the shield's charge at once, the burrow two ticks on.
      run.step();
      expect(clips(run), phase).toEqual(phase === 'shield' ? [DOOM_CLIPS.chargeLoop] : []);
      run.step();
      expect(clips(run), phase).toEqual(
        { shield: [DOOM_CLIPS.chargeLoop], burrow: [DOOM_CLIPS.burrow], shockwaves: [] }[phase],
      );
    }
  });

  it('goes on as the fight does: burrow, volley, turns and the next shield', () => {
    for (const phase of LATER) {
      const run = startAt(phase);
      const t0 = toT0(run).engineTick;
      let surfaced = t0;
      if (phase !== 'shockwaves') {
        const formed = run.stepUntil((row) => row.bossForm === 14709, 40).at(-1)!;
        const beam = phase === 'shield' ? t0 + 17 : t0;
        expect(formed.engineTick).toBe(beam + SEEN.burrowAfterShieldBeam + SEEN.burrowedForm);
        expect(formed.bossHp).toBe(HIS_OWN);
        surfaced = run.stepUntil((row) => row.phase === 'normal', 120).at(-1)!.engineTick;
      }
      const rows = run.stepUntil((row) => row.phase === 'shield', 120);
      const tickOf = (found: (row: DoomTraceRow) => boolean) => rows.find(found)!.engineTick;
      expect(tickOf((row) => row.attacks.length > 0)).toBe(surfaced + SEEN.attackAfterSurfacing);
      expect(tickOf((row) => row.earth > 0)).toBe(surfaced + SEEN.earthAfterSurfacing);
      expect(tickOf((row) => row.attacks.some(({ name }) => name === 'shockwave'))).toBe(
        surfaced + SEEN.earthAfterSurfacing + SEEN.shockwaveAfterEarth,
      );
    }
  });

  it('leaves the floor to the Starting acid setup, whichever it is', () => {
    for (const { phase } of DOOM_PHASE_JUMPS)
      for (const level of ['none', 'delve8', 'deep'] as const) {
        const run = startAt(phase, { ...QUIET, [DOOM_STARTING_ACID_KEY]: level });
        const laid = doomStartingPools(level, 12).map(({ tile }) => String(tile));
        expect(run.visuals().acid.map(String)).toEqual(laid);
        toT0(run);
        expect(run.visuals().acid.map(String), `${phase} on ${level}`).toEqual(laid);
      }
  });

  it('with his attacks off sets his health and starts nothing, and he still comes up', () => {
    for (const { phase, hp } of DOOM_PHASE_JUMPS) {
      const run = startAt(phase, { ...QUIET, [DOOM_ATTACKS_KEY]: false });
      const t0 = toT0(run);
      expect(clips(run), phase).toEqual([DOOM_CLIPS.emerge]);
      for (const row of [t0, ...Array.from({ length: 20 }, () => run.step())])
        expect(row, phase).toMatchObject({
          phase: 'normal',
          bossForm: 14707,
          bossHp: hp,
          charge: null,
          attacks: [],
          earth: 0,
        });
    }
  });

  it('follows an edit before the first tick, of the phase, the acid or both, and none after it', () => {
    const edits = [
      { [DOOM_START_PHASE_KEY]: 'burrow' },
      { [DOOM_STARTING_ACID_KEY]: 'deep' },
      { [DOOM_START_PHASE_KEY]: 'burrow', [DOOM_STARTING_ACID_KEY]: 'deep' },
    ];
    for (const edit of edits) {
      const setup = { ...QUIET, [DOOM_START_PHASE_KEY]: 'shield', [DOOM_STARTING_ACID_KEY]: 'delve8', ...edit };
      const run = startAt('shield', { ...QUIET, [DOOM_STARTING_ACID_KEY]: 'delve8' });
      run.engine.setMechanicsConfig(setup);
      const rows = rowsOf(run, 40);
      expect(rows).toEqual(rowsOf(startDoomRun({ seed: 12, mechanics: setup }), 40));
      expect(rows[SEEN.appearAfterLanding - 1]![0]).toMatchObject({ tick: 0, phase: setup[DOOM_START_PHASE_KEY] });
    }
    const started = startAt('shield');
    started.step();
    started.engine.setMechanicsConfig({ ...QUIET, [DOOM_START_PHASE_KEY]: 'opening' });
    expect(toT0(started)).toMatchObject({ phase: 'shield' });
  });

  it('is not changed by a chip picked before he appears', () => {
    const run = startAt('burrow');
    run.step();
    run.engine.applyAction({ type: 'applyBossHpPreset', hp: SEEN.hitpoints, phase: 'opening' });
    expect(toT0(run)).toMatchObject({ phase: 'burrow' });
    expect(run.step()).toMatchObject({ phase: 'burrow' });
  });
});

describe('clearing delve 8', () => {
  it('with a change of form due leaves him dead as he was, with no health', () => {
    for (const due of ['shield', 'burrow'] as const) {
      const run = startDoomRun({ seed: 4, mechanics: QUIET });
      const last = (due === 'shield' ? toShield(run) : toBurrow(run)).engineTick - 1;
      const again = startDoomRun({ seed: 4, mechanics: QUIET });
      // The same run, stopped the tick before the form.
      if (due === 'shield') {
        toT0(again);
        const turn = (row: DoomTraceRow) => row.attacks.some(({ name }) => name === 'standard' || name === 'rock');
        again.stepUntil(turn, 40);
        again.stepUntil(turn, 40);
        setDoomHp(again, OWN_HP);
      } else {
        toShield(again);
        setDoomHp(again, 2);
        again.stepUntil(
          (row) => row.phase === 'burrow',
          12,
          (row) => (row?.playerShot ? [] : [attack()]),
        );
      }
      while (again.world.tick < last) again.step();
      const form = again.boss()!.npcTypeId;
      const rows = [killDoom(again), again.step(), again.step()];
      for (const row of rows) expect(row, due).toMatchObject({ stage: 'complete', bossForm: form, bossHp: 0 });
    }
  });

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
