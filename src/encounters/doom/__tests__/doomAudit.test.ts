/**
 * What the game's packets show of delve 8 beyond the recordings the other suites follow (`doom-facts-spec.md`,
 * "From the packets"): when each hit lands, how acid behaves, and the graphics, bars, icons and camera shake
 * the server sends.
 */
import { describe, expect, it } from 'vitest';
import { type EncounterVisualEvent, isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { VENOM_THRESHOLD } from '../../../core/poison';
import { npcDisplayName } from '../../../data/npcDisplayName';
import {
  DOOM_BURROWED_NPC_ID,
  DOOM_EARTHEN_SHIELD_NPC_ID,
  DOOM_GIANT_MAGIC_LARVA_NPC_ID,
  DOOM_GIANT_RANGE_LARVA_NPC_ID,
  DOOM_MAGIC_LARVA_NPC_ID,
  DOOM_MELEE_LARVA_NPC_ID,
  DOOM_NPC_ID,
  DOOM_RANGE_LARVA_NPC_ID,
  DOOM_SHIELDED_NPC_ID,
  DOOM_VOLATILE_EARTH_NPC_ID,
} from '../../../npcs/doom/actors';
import type { Coordinate } from '../../../types/simulation';
import { DOOM_FLOOR_TILES, doomSprayTiles, isCoveredByRock, tileKey } from '../arena';
import { doomCameraShake } from '../cameraShake';
import {
  DOOM_ACID_MAX_HIT,
  DOOM_ACID_MIN_HIT,
  DOOM_BLOOD_SPLAT_SPOTANIMS,
  DOOM_CAR_SLAM_MAX_HIT,
  DOOM_CAR_SLAM_MIN_HIT,
  DOOM_DEBRIS_SPOTANIMS,
  DOOM_ORB_EVENT,
  DOOM_ORB_IMPACT_EVENT,
  DOOM_RIPPLE_REACH_SQUARED,
  DOOM_RIPPLE_SPOTANIMS,
  DOOM_SEQS,
  DOOM_SHAKE,
  DOOM_SLAM_RADIUS,
  DOOM_SPOTANIMS,
  DOOM_STRUCK_EVENT,
  DOOM_VICTORY_DELAY_TICKS,
} from '../constants';
import { DOOM_CLIPS, type DoomEncounter } from '../DoomEncounter';
import { DOOM_RENDER_CONFIG } from '../renderConfig';
import {
  attack,
  type DoomRun,
  type DoomTraceRow,
  equip,
  DOOM_FIXTURE_ITEMS as ITEM,
  pray,
  spec,
  startDoomRun,
  walk,
} from '../trace';
import {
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

const apart = (a: Coordinate, b: Coordinate) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const visualsOf = (run: DoomRun): EncounterVisualEvent[] =>
  run.engine.getLastTickEvents().filter(isEncounterVisualEvent);
const graphicsOf = (run: DoomRun) => visualsOf(run).flatMap((event) => event.graphics);
const projectilesOf = (run: DoomRun) => visualsOf(run).flatMap((event) => event.projectiles);
const clipsOf = (run: DoomRun) => visualsOf(run).flatMap((event) => event.animations.map((clip) => clip.clipId));
const tileOf = (graphic: { readonly target: { readonly kind: string } }): Coordinate | null =>
  'position' in graphic.target && graphic.target.kind === 'tile'
    ? ((graphic.target as { readonly position: Coordinate }).position as Coordinate)
    : null;
const priv = <T>(run: DoomRun, key: string): T => Reflect.get(run.encounter, key) as T;
const centreOf = (row: DoomTraceRow): Coordinate => [row.bossTile![0] + 2, row.bossTile![1] + 2];
/** Where his being struck sounded this tick (`DOOM_STRUCK_EVENT`). */
const struckOf = (run: DoomRun): Coordinate[] =>
  run.engine
    .getLastTickEvents()
    .filter((event) => event.type === DOOM_STRUCK_EVENT)
    .map((event) => (event as unknown as { position: Coordinate }).position);

describe('when his hits land (RSP)', () => {
  /**
   * A burrowed run stepped, the player standing still, until the first Car Slam, with that slam's row.
   * `roll` is what every hit on the player rolls, in place of the seed's.
   */
  function firstSlam(seed: number, roll?: number) {
    const run = startDoomRun({ seed, mechanics: SAFE });
    toBurrow(run);
    if (roll !== undefined) {
      expect(Reflect.get(run.engine, 'combatRandom')).toBeTypeOf('function');
      Reflect.set(run.engine, 'combatRandom', () => roll);
    }
    const rows = run.stepUntil((row) => row.attacks.some((entry) => entry.name === 'slam'), 60);
    return { run, row: rows[rows.length - 1]!, rows };
  }

  it('the Car Slam hits a player in the open on its own tick, 25 to 39, with the ground thrown up and the camera shaking', () => {
    let hit: { damage: number } | undefined;
    for (let seed = 1; seed <= 30 && !hit; seed++) {
      const { run, row } = firstSlam(seed);
      const rocks = new Set(run.visuals().rocks.map(([x, y]) => tileKey(x, y)));
      const centre = centreOf(row);
      // The rocks the slam judges by are the ones standing as it lands; they go a tick later.
      const exposed = !isCoveredByRock(centre, row.playerTile, rocks);
      const slamHits = row.damage.filter((entry) => entry.source === 'DoomCarSlam');
      expect(slamHits.length).toBe(exposed ? 1 : 0);
      if (rocks.has(tileKey(centre[0], centre[1]))) continue;
      // The ground: every floor tile in reach that no rock covers, each delayed by its distance less 2.
      const ground = graphicsOf(run).filter((graphic) => DOOM_RIPPLE_SPOTANIMS.includes(graphic.spotAnimId));
      const expected = DOOM_FLOOR_TILES.filter(([x, y]) => {
        const dx = x - centre[0];
        const dy = y - centre[1];
        const reach = Math.max(Math.abs(dx), Math.abs(dy));
        if (reach < 2 || reach > DOOM_SLAM_RADIUS || dx * dx + dy * dy > DOOM_RIPPLE_REACH_SQUARED) return false;
        return !rocks.has(tileKey(x, y)) && !isCoveredByRock(centre, [x, y], rocks);
      });
      expect(ground.length).toBe(expected.length);
      for (const graphic of ground) expect(graphic.delayCycles).toBe(apart(tileOf(graphic)!, centre) - 2);
      expect(run.visuals().shake).toEqual({ from: row.engineTick, until: row.engineTick + 3 });
      if (exposed) hit = slamHits[0];
      // And nothing of it the tick after.
      expect(run.step().damage.filter((entry) => entry.source === 'DoomCarSlam')).toEqual([]);
    }
    expect(hit).toBeDefined();
    expect(hit!.damage).toBeGreaterThanOrEqual(DOOM_CAR_SLAM_MIN_HIT);
    expect(hit!.damage).toBeLessThanOrEqual(DOOM_CAR_SLAM_MAX_HIT);
  });

  it('rolls the Car Slam from 25 to 39', () => {
    const slams = (seed: number, roll: number) =>
      firstSlam(seed, roll)
        .row.damage.filter(({ source }) => source === 'DoomCarSlam')
        .map(({ damage }) => damage);
    // The first fight whose slam finds the player in the open.
    let seed = 1;
    while (seed < 30 && slams(seed, 0).length === 0) seed++;
    expect([slams(seed, 0), slams(seed, 1 - Number.EPSILON)]).toEqual([[25], [39]]);
  });

  it('a run tramples the player on the tick it crosses them', () => {
    let checked = false;
    for (let seed = 1; seed <= 40 && !checked; seed++) {
      const run = startDoomRun({ seed, mechanics: SAFE });
      toBurrow(run);
      let previous: DoomTraceRow | null = null;
      for (let tick = 0; tick < 60 && !checked; tick++) {
        const row = run.step();
        const trampled = row.damage.some((entry) => entry.source === 'DoomTrample');
        if (trampled) {
          // He moved on this very tick, over the tile the player stood on as it began.
          expect(previous).not.toBeNull();
          expect(row.bossTile).not.toEqual(previous!.bossTile);
          checked = true;
        }
        previous = row;
      }
    }
    expect(checked).toBe(true);
  });

  it('a killed larva blasts the tick after it dies, on each of its tiles', () => {
    const found = findRun({ mechanics: SAFE }, (row) => row.larvae.some((larva) => larva.style === 'range'), 200);
    const { run } = found;
    const larva = found.rows[found.rows.length - 1]!.larvae.find((entry) => entry.style === 'range')!;
    run.step([attack({ id: larva.id })]);
    let tile: Coordinate = larva.tile;
    const rows = run.stepUntil(() => {
      const npc = run.world.getNpc(larva.id);
      if (npc?.alive) tile = [...npc.position] as Coordinate;
      return !npc?.alive;
    }, 30);
    const death = rows[rows.length - 1]!;
    expect(graphicsOf(run).filter((graphic) => graphic.spotAnimId === DOOM_SPOTANIMS.burrowedExplosionAoe)).toEqual([]);
    const after = run.step();
    expect(after.engineTick).toBe(death.engineTick + 1);
    const blast = graphicsOf(run).filter((graphic) => graphic.spotAnimId === DOOM_SPOTANIMS.burrowedExplosionAoe);
    // A giant's blast: 4 by 4 from a tile south-west of it.
    expect(blast.length).toBe(16);
    expect(blast.map(tileOf)).toContainEqual([tile[0] - 1, tile[1] - 1]);
    expect(blast.map(tileOf)).toContainEqual([tile[0] + 2, tile[1] + 2]);
  });

  it('a blast that reaches him burrowed takes 5 to 10, and his charge runs on', () => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    toBurrow(run);
    // Past the hit the broken shield costs him, two ticks after his burrowed form.
    for (let tick = 0; tick < 3; tick++) run.step();
    const charge = run.state().charge!;
    const before = run.boss()!.vitals.hp;
    priv<{ kind: string; tick: number }[]>(run, 'hazards').push({
      kind: 'blastDoom',
      tick: run.engine.currentTick + 1,
    });
    run.step();
    const taken = before - run.boss()!.vitals.hp;
    expect(taken).toBeGreaterThanOrEqual(5);
    expect(taken).toBeLessThanOrEqual(10);
    expect(run.state().charge).toEqual(charge);
    const boss = run.boss()!;
    expect(struckOf(run)).toEqual([[boss.position[0] + 2, boss.position[1] + 2]]);
  });
});

describe('acid blood (RSP)', () => {
  it('sprays four tiles a hit as a chain: the first just outside his edge, each next around the tile one further out', () => {
    const STEP = { north: [0, 1], east: [1, 0], south: [0, -1], west: [-1, 0] } as const;
    const sides = new Set<string>();
    let sprays = 0;
    const offsets = new Set<string>();
    // Every one of the 24 tiles round the next tile out is drawn, given enough sprays.
    const everyTile = (2 * SEEN.acidChainReach + 1) ** 2 - 1;
    for (let seed = 1; seed <= 40 && !(sprays > 60 && sides.size === 4 && offsets.size >= everyTile); seed++) {
      const run = startDoomRun({ seed, mechanics: QUIET });
      toT0(run);
      const [sx, sy] = STEP[run.state().acidDirection!];
      sides.add(run.state().acidDirection!);
      let previous = run.step([attack()]);
      for (let tick = 0; tick < 60; tick++) {
        const row = run.step(previous.playerShot ? [] : [attack()]);
        previous = row;
        if (row.phase !== 'normal' || row.rocks > 0) break;
        const landed = projectilesOf(run)
          .filter((cue) => cue.spotAnimId === DOOM_SPOTANIMS.acidProjectile)
          .map((cue) => (cue.target as { position: Coordinate }).position);
        if (landed.length === 0) continue;
        // One damage instance a tick here: one arrow, no thrall.
        expect(landed).toHaveLength(SEEN.acidTilesPerSpray);
        const centre = centreOf(row);
        expect(landed[0]).toEqual([
          centre[0] + sx * SEEN.acidAnchorFromCentre,
          centre[1] + sy * SEEN.acidAnchorFromCentre,
        ]);
        for (let index = 1; index < landed.length; index++) {
          const dx = landed[index]![0] - (landed[index - 1]![0] + sx);
          const dy = landed[index]![1] - (landed[index - 1]![1] + sy);
          expect(Math.max(Math.abs(dx), Math.abs(dy)), `seed ${seed} tick ${row.engineTick}`).toBeLessThanOrEqual(
            SEEN.acidChainReach,
          );
          expect(dx !== 0 || dy !== 0).toBe(true);
          // Turned so that the second number is outward, whatever the side.
          offsets.add(sx !== 0 ? `${dy * sx},${dx * sx}` : `${dx * sy},${dy * sy}`);
        }
        sprays += 1;
      }
    }
    expect(sprays).toBeGreaterThan(60);
    expect(sides.size).toBe(4);
    expect(offsets.size).toBe(everyTile);
  });

  it('draws a spray past a wall or a rock from the tiles left open, and lands nothing where none is', () => {
    const floorTiles = new Set(DOOM_FLOOR_TILES.map(([x, y]) => tileKey(x, y)));
    // A rock stands at (30, 48).
    const open = (x: number, y: number) => floorTiles.has(tileKey(x, y)) && !(x === 30 && y === 48);
    let turn = 0;
    const cycle = () => (turn++ % 97) / 97;
    for (let draw = 0; draw < 97; draw++) {
      // Against the arena's north edge, facing north: his first tile is off the floor, so nothing lands on it,
      // and the chain goes on from it along the floor's last rows.
      const edge = doomSprayTiles([29, 45], [0, 1], 4, cycle, open);
      expect(edge).toHaveLength(3);
      // Three rows lower the first tile is on the floor, and the later draws stay on it and off the rock.
      const inside = doomSprayTiles([29, 42], [0, 1], 4, cycle, open);
      expect(inside).toHaveLength(4);
      expect(inside[0]).toEqual([31, 47]);
      for (const [x, y] of [...edge, ...inside]) expect(open(x, y), `${x},${y}`).toBe(true);
    }
    // A later landing may fall back on the tile before it; with no open tile in reach the spray ends.
    expect(doomSprayTiles([29, 42], [0, 1], 4, cycle, (x, y) => x === 31 && y === 47)).toEqual(
      Array.from({ length: 4 }, () => [31, 47]),
    );
    expect(doomSprayTiles([29, 42], [0, 1], 4, cycle, () => false)).toEqual([]);
  });

  it("never draws the tile the player stood on as the tick began; the spray's fixed first tile still lands there", () => {
    // RSP: 0 of the 528 draws with the player's tile in reach landed on it (an even draw would put 22 there); the
    // first tile, which is not drawn, landed under the player in 50 of 1,999 sprays.
    const floorTiles = new Set(DOOM_FLOOR_TILES.map(([x, y]) => tileKey(x, y)));
    const open = (x: number, y: number) => floorTiles.has(tileKey(x, y));
    let turn = 0;
    const cycle = () => (turn++ % 211) / 211;
    // Facing south from (29, 35): the first tile is (31, 34), the second is drawn within two of (31, 33).
    const avoid: Coordinate = [31, 32];
    const without = new Set<string>();
    const withAvoid = new Set<string>();
    for (let draw = 0; draw < 211; draw++) {
      const free = doomSprayTiles([29, 35], [0, -1], 2, cycle, open);
      const kept = doomSprayTiles([29, 35], [0, -1], 2, cycle, open, avoid);
      without.add(tileKey(...free[1]!));
      withAvoid.add(tileKey(...kept[1]!));
      expect(kept[0]).toEqual([31, 34]);
    }
    // All 24 tiles in reach come up without a player there, and the other 23 with one.
    expect(without.size).toBe(24);
    expect(without.has(tileKey(...avoid))).toBe(true);
    expect(withAvoid.size).toBe(23);
    expect(withAvoid.has(tileKey(...avoid))).toBe(false);
    // On the first tile itself the player is no shelter.
    expect(doomSprayTiles([29, 35], [0, -1], 4, cycle, open, [31, 34])[0]).toEqual([31, 34]);
    for (let draw = 0; draw < 211; draw++) {
      const tiles = doomSprayTiles([29, 35], [0, -1], 4, cycle, open, [31, 34]);
      expect(tiles.slice(1)).not.toContainEqual([31, 34]);
    }
  });

  it('sprays around a player standing in its reach, spray after spray', () => {
    const first: Coordinate = [31, 34];
    let runs = 0;
    let drawsInReach = 0;
    for (let seed = 1; seed <= 60 && runs < 4; seed++) {
      const run = startDoomRun({ seed, mechanics: QUIET });
      toT0(run);
      // A delve that sprays south, the side the player arrives on.
      if (run.state().acidDirection !== 'south') continue;
      runs += 1;
      let previous = run.step([walk(31, 32)]);
      for (let tick = 0; tick < 150 && run.state().phase === 'normal'; tick++) {
        // Kept well above the health his shield comes at, so the sprays go on.
        setDoomHp(run, SEEN.hitpoints);
        const stood = [...run.player.position] as Coordinate;
        const row = run.step(previous.playerShot ? [] : [attack()]);
        previous = row;
        const landing = projectilesOf(run)
          .filter((cue) => cue.spotAnimId === DOOM_SPOTANIMS.acidProjectile)
          .map((cue) => (cue.target as { position: Coordinate }).position);
        // Each spray's first tile is his own; no later one is the tile the player stood on as the tick began.
        const drawn = landing.filter((tile) => tile[0] !== first[0] || tile[1] !== first[1]);
        if (apart(stood, [31, 32]) <= 3) drawsInReach += drawn.length;
        expect(drawn, `seed ${seed} tick ${row.engineTick}`).not.toContainEqual(stood);
      }
    }
    expect(runs).toBe(4);
    // Enough draws that an even one would have found the player's tile several times over.
    expect(drawsInReach).toBeGreaterThan(150);
  });

  it('lands the tick after the hit that sprayed it, from blood projectiles that splash where they fall', () => {
    const run = startDoomRun({ seed: 3, mechanics: QUIET });
    toT0(run);
    let checked = false;
    let previous = run.step([attack()]);
    for (let tick = 0; tick < 80 && !checked; tick++) {
      const row = run.step(previous.playerShot ? [] : [attack()]);
      if (row.phase === 'normal' && row.bossHitsplats.some((hit) => hit > 0)) {
        const sprayed = projectilesOf(run).filter((cue) => cue.spotAnimId === DOOM_SPOTANIMS.acidProjectile);
        expect(sprayed.length).toBeGreaterThan(0);
        expect(
          graphicsOf(run).filter((graphic) => DOOM_BLOOD_SPLAT_SPOTANIMS.includes(graphic.spotAnimId)).length,
        ).toBe(sprayed.length);
        // None of it is on the floor yet.
        const landing = sprayed.map((cue) => tileKey(...(cue.target as { position: Coordinate }).position));
        const acidNow = new Set(run.visuals().acid.map(([x, y]) => tileKey(x, y)));
        const fresh = landing.filter((key) => !acidNow.has(key));
        expect(fresh.length).toBeGreaterThan(0);
        run.step();
        const acidNext = new Set(run.visuals().acid.map(([x, y]) => tileKey(x, y)));
        for (const key of fresh) expect(acidNext.has(key)).toBe(true);
        checked = true;
      }
      previous = row;
    }
    expect(checked).toBe(true);
  });

  it('under a rock it is hidden, and back when the rock goes', () => {
    const run = startDoomRun({ seed: 2, mechanics: QUIET });
    toT0(run);
    const encounter = run.encounter as DoomEncounter;
    const tile: Coordinate = [25, 30];
    priv<Set<string>>(run, 'acid').add(tileKey(...tile));
    Reflect.apply(Reflect.get(encounter, 'addRock'), encounter, [tile]);
    expect(run.visuals().acid).not.toContainEqual(tile);
    expect(run.visuals().rocks).toContainEqual(tile);
    Reflect.apply(Reflect.get(encounter, 'removeRock'), encounter, [tile]);
    expect(run.visuals().rocks).not.toContainEqual(tile);
    expect(run.visuals().acid).toContainEqual(tile);
  });

  it('hits on the tick after the step into it and envenoms, then every tick the player stays', () => {
    const run = startDoomRun({ seed: 5, mechanics: QUIET });
    toT0(run);
    const [px, py] = run.player.position;
    const acid = priv<Set<string>>(run, 'acid');
    acid.add(tileKey(px + 1, py));
    run.step([walk(px + 1, py)]);
    const entry = run.step().damage.find((hit) => hit.source === 'DoomAcidBlood');
    expect(entry?.damage).toBeGreaterThanOrEqual(DOOM_ACID_MIN_HIT);
    expect(entry?.damage).toBeLessThanOrEqual(DOOM_ACID_MAX_HIT);
    expect(run.player.poisonState.poisonVarp).toBeGreaterThanOrEqual(VENOM_THRESHOLD);
    const hits: number[] = [];
    for (let tick = 0; tick < 14; tick++) {
      const acidHit = run.step().damage.find((hit) => hit.source === 'DoomAcidBlood');
      expect(acidHit).toBeDefined();
      hits.push(acidHit!.damage);
    }
    // RSP: 3 to 7, never less, and the low end does come up.
    expect(Math.min(...hits)).toBeGreaterThanOrEqual(3);
    expect(Math.max(...hits)).toBeLessThanOrEqual(7);
    expect(Math.min(...hits)).toBeLessThan(5);
  });

  it('spares a run across a pool that ends on clear floor, and hits one that stops on it', () => {
    // RSP: 0 of 18 runs over a pool onto clear floor were hit the tick after, against 15 of 15 steps that ended on one.
    const run = startDoomRun({ seed: 5, mechanics: QUIET });
    toT0(run);
    const [px, py] = run.player.position;
    priv<Set<string>>(run, 'acid').add(tileKey(px + 1, py));
    const acidHits = (row: DoomTraceRow) => row.damage.filter((hit) => hit.source === 'DoomAcidBlood');
    // Two tiles east in one tick, the pool the middle one.
    const across = run.step([walk(px + 2, py)]);
    expect(across.playerTile).toEqual([px + 2, py]);
    for (let tick = 0; tick < 3; tick++) expect(acidHits(run.step())).toEqual([]);
    expect(run.player.poisonState.poisonVarp).toBe(0);
    // And back the same way, over it again.
    expect(run.step([walk(px, py)]).playerTile).toEqual([px, py]);
    for (let tick = 0; tick < 3; tick++) expect(acidHits(run.step())).toEqual([]);
    // One tile, stopping on it: hit the tick after.
    expect(run.step([walk(px + 1, py)]).playerTile).toEqual([px + 1, py]);
    expect(acidHits(run.step())).toHaveLength(1);
  });

  it('hits a player immune to poison or venom every tick they stay too, and never envenoms them', () => {
    // RSP, Grid Master, him up in his own form: 69 of 69 ticks an immune player began on a pool, his death's tick apart.
    for (const immunity of [-20, -45]) {
      const run = startDoomRun({ seed: 5, mechanics: QUIET });
      toT0(run);
      run.player.poisonState = { ...run.player.poisonState, poisonVarp: immunity };
      const [px, py] = run.player.position;
      priv<Set<string>>(run, 'acid').add(tileKey(px + 1, py));
      run.step([walk(px + 1, py)]);
      for (let tick = 0; tick < 6; tick++) {
        const hits = run.step().damage.filter((hit) => hit.source === 'DoomAcidBlood');
        expect(hits, `immunity ${immunity}, tick ${tick}`).toHaveLength(1);
        expect(hits[0]!.damage).toBeGreaterThanOrEqual(DOOM_ACID_MIN_HIT);
        expect(hits[0]!.damage).toBeLessThanOrEqual(DOOM_ACID_MAX_HIT);
      }
      expect(run.player.poisonState.poisonVarp).toBeLessThan(0);
      // Off it: nothing more.
      run.step([walk(px, py)]);
      for (let tick = 0; tick < 3; tick++)
        expect(run.step().damage.map((hit) => hit.source)).not.toContain('DoomAcidBlood');
    }
  });

  it('does nothing before he appears or once he is dead (RSP: 0 of 178 ticks stood on a pool between delves)', () => {
    const run = startDoomRun({ seed: 5, mechanics: QUIET });
    const [px, py] = run.player.position;
    priv<Set<string>>(run, 'acid').add(tileKey(px + 1, py));
    const stood = run.step([walk(px + 1, py)]);
    expect(stood.tick).toBeNull();
    expect(stood.damage).toEqual([]);
    // He appears on the run's fourth tick; from the next the pool the player stands on burns.
    const before = run.stepUntil((row) => row.tick === 0, 12);
    expect(before.flatMap((row) => row.damage)).toEqual([]);
    expect(run.step().damage.map((hit) => hit.source)).toContain('DoomAcidBlood');
    killDoom(run);
    for (let tick = 0; tick < 4; tick++)
      expect(run.step().damage.map((hit) => hit.source)).not.toContain('DoomAcidBlood');
  });

  it('is sprayed by a thrall hit too', () => {
    const run = startDoomRun({ seed: 6, mechanics: QUIET });
    toT0(run);
    const encounter = run.encounter as DoomEncounter;
    const pending = () => priv<unknown[]>(run, 'pendingAcid').length;
    const before = pending();
    encounter.onPlayerAttackResolved(
      {
        tick: run.engine.currentTick,
        targetId: 'doom-boss',
        attackType: 'magic',
        effectiveDamage: 3,
        via: 'thrall',
      } as never,
      { world: run.world, tickEvents: { emit: () => {} } } as never,
    );
    expect(pending()).toBeGreaterThan(before);
  });
});

describe('the shield and the punish (J-2025-08-20)', () => {
  it('a hit launched before his shielded form harms the shield whatever the weapon', () => {
    let checked = false;
    for (let seed = 1; seed <= 30 && !checked; seed++) {
      const run = startDoomRun({ seed, mechanics: SAFE });
      toT0(run);
      run.step([equip(ITEM.twistedBow)]);
      run.stepUntil((row) => row.attacks.some((entry) => entry.name === 'standard' || entry.name === 'rock'), 40);
      run.stepUntil((row) => row.attacks.some((entry) => entry.name === 'standard' || entry.name === 'rock'), 40);
      setDoomHp(run, Math.floor(run.boss()!.vitals.maxHp * 0.7));
      let last: DoomTraceRow | null = null;
      for (let tick = 0; tick < 40 && !checked; tick++) {
        const row = run.step(last === null || last.playerShot === null ? [attack()] : []);
        if (row.phase === 'shield' && row.bossForm === 14708) {
          const form = priv<number | null>(run, 'shieldStartTick')!;
          // The twisted bow is not demonbane: only an arrow loosed before the form can harm the shield.
          if (row.engineTick <= form + 3 && row.bossHitsplats.some((hit) => hit > 0)) {
            expect(row.messages).not.toContain('The demonic shield resists your attack!');
            expect(row.bossHp).toBeLessThan(500);
            checked = true;
          }
        }
        last = row;
      }
    }
    expect(checked).toBe(true);
  });

  it('after a punish, his standard attack takes the style of a rock projectile landing with it', () => {
    /** The seed's next standard attack, with a rock projectile of `style` landing with it if given. */
    const nextStandard = (seed: number, style: 'range' | 'magic' | null) => {
      const run = startDoomRun({ seed, mechanics: SAFE });
      toT0(run);
      run.stepUntil((row) => row.attacks.some((entry) => entry.name === 'standard'), 40);
      const encounter = run.encounter as DoomEncounter;
      const flight = (Reflect.get(encounter, 'config') as { standardFlightTicks: number }).standardFlightTicks;
      const turn = Reflect.get(encounter, 'nextAttackTick') as number;
      if (style) {
        Reflect.set(encounter, 'afterPunish', true);
        // It leaves its rock the tick before it lands, after his turn, so it takes none of his rolls.
        priv<unknown[]>(run, 'pendingRockAttacks').push({
          tick: turn + flight - 1,
          style,
          impactDelay: 1,
          source: [25, 30],
        });
      }
      const rows = run.stepUntil((row) => row.attacks.length > 0, 10);
      return rows[rows.length - 1]!.attacks.find((entry) => entry.name === 'standard') ?? null;
    };
    let checked = false;
    for (let seed = 1; seed <= 40 && !checked; seed++) {
      const rolled = nextStandard(seed, null);
      if (!rolled || rolled.style === 'melee') continue;
      // A rock projectile of the other style than the one he rolls.
      const other = rolled.style === 'range' ? 'magic' : 'range';
      expect(nextStandard(seed, other)?.style).toBe(other);
      checked = true;
    }
    expect(checked).toBe(true);
  });
});

describe('the holy water (J-2025-08-06; RSP-1164, RSP-3342)', () => {
  it('a punish kill throws seven waters, one landing a tick, each restoring its share and clearing acid', () => {
    const found = findRun(
      { mechanics: SAFE },
      (row) => row.charge?.kind === 'melee' && row.engineTick === row.charge.startTick,
      400,
    );
    const { run } = found;
    run.player.prayerState = { ...run.player.prayerState, points: 10 };
    setDoomHp(run, 1);
    run.step([equip(ITEM.crystalHalberd)]);
    let killed: DoomTraceRow | null = null;
    for (let tick = 0; tick < 12 && !killed; tick++) {
      const row = run.step(tick === 0 ? [attack()] : []);
      if (row.stage !== 'fight') killed = row;
    }
    expect(killed).not.toBeNull();
    const waters = projectilesOf(run).filter((cue) => cue.spotAnimId === DOOM_SPOTANIMS.holyWater);
    expect(waters.map((cue) => cue.endDelayCycles)).toEqual([30, 60, 90, 120, 150, 180, 210]);
    const centre = centreOf(killed!);
    for (const cue of waters)
      expect(apart((cue.target as { position: Coordinate }).position, centre)).toBeLessThanOrEqual(4);
    // Acid around each landing tile, before it lands.
    const acid = priv<Set<string>>(run, 'acid');
    const landing = waters.map((cue) => (cue.target as { position: Coordinate }).position);
    for (const [x, y] of landing) acid.add(tileKey(x + 1, y));
    const before = run.player.prayerState.points;
    const gains: number[] = [];
    let previous = before;
    for (let index = 0; index < 7; index++) {
      run.step();
      const [x, y] = landing[index]!;
      expect(acid.has(tileKey(x + 1, y))).toBe(false);
      gains.push(run.player.prayerState.points - previous);
      previous = run.player.prayerState.points;
    }
    expect(gains.reduce((sum, gain) => sum + gain, 0)).toBe(24);
    for (const gain of gains) expect([3, 4]).toContain(gain);
  });
});

describe('demonic larvae (RSP, J-2025-08-06, J-2025-08-08)', () => {
  /** The first giant of `seed`'s run as it drops, the player standing on `stand` by then. */
  function firstGiant(seed: number, stand?: Coordinate): DoomTraceRow | null {
    const run = startDoomRun({ seed, mechanics: SAFE });
    toT0(run);
    if (stand) run.step([walk(stand[0], stand[1])]);
    for (let tick = 0; tick < 60; tick++) {
      const row = run.step();
      if (row.phase !== 'normal') return null;
      if (row.larvae.length > 0) return stand && String(row.playerTile) !== String(stand) ? null : row;
    }
    return null;
  }
  const floor = new Set(DOOM_FLOOR_TILES.map(([x, y]) => tileKey(x, y)));
  /** Every tile of a giant's 2 by 2, from its south-west one. */
  const onFloor = ([x, y]: Coordinate) =>
    [tileKey(x, y), tileKey(x + 1, y), tileKey(x, y + 1), tileKey(x + 1, y + 1)].every((key) => floor.has(key));

  it('a giant drops 8 to 12 tiles from his centre, toward the player', () => {
    let checked = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const row = firstGiant(seed);
      if (!row) continue;
      checked += 1;
      const centre = centreOf(row);
      const larva = row.larvae[0]!;
      expect(apart(larva.tile, centre), `seed ${seed}`).toBeGreaterThanOrEqual(8);
      expect(apart(larva.tile, centre), `seed ${seed}`).toBeLessThanOrEqual(12);
      // On the player's side of him.
      const toward =
        (larva.tile[0] - centre[0]) * (row.playerTile[0] - centre[0]) +
        (larva.tile[1] - centre[1]) * (row.playerTile[1] - centre[1]);
      expect(toward, `seed ${seed}`).toBeGreaterThan(0);
    }
    expect(checked).toBeGreaterThan(12);
  });

  it.each([
    ['under him, to the south, where his eye goes too', [31, 37] as Coordinate, (tile: Coordinate) => tile[1] < 32],
    ['by the east wall, with its whole footprint on the floor', [42, 37] as Coordinate, (t: Coordinate) => t[0] > 36],
    ['by the north wall, with its whole footprint on the floor', [31, 48] as Coordinate, (t: Coordinate) => t[1] > 42],
  ])('a giant drops 8 to 12 tiles from his centre with the player %s (policy 7)', (_label, stand, side) => {
    let checked = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const row = firstGiant(seed, stand);
      if (!row) continue;
      checked += 1;
      const { tile } = row.larvae[0]!;
      expect(apart(tile, centreOf(row)), `seed ${seed}`).toBeGreaterThanOrEqual(8);
      expect(side(tile), `seed ${seed} at ${tile}`).toBe(true);
      expect(onFloor(tile), `seed ${seed} at ${tile}`).toBe(true);
    }
    expect(checked).toBeGreaterThan(5);
  });

  it('wears the icon of its two prayers, and stays put while a hit that will kill it is on its way', () => {
    const found = findRun({ mechanics: SAFE }, (row) => row.larvae.some((larva) => larva.style === 'range'), 200);
    const { run } = found;
    const larva = found.rows[found.rows.length - 1]!.larvae.find((entry) => entry.style === 'range')!;
    expect(run.world.getNpc(larva.id)?.headIcon).toBe(8);
    // Two demonbane arrows kill a giant: from the second's launch to its landing the larva does not move.
    const first = run.step([attack({ id: larva.id })]);
    expect(first.playerShot?.target).toBe(larva.id);
    const second = run.step();
    const lethal = second.playerShot ?? first.playerShot!;
    const tile = [...run.world.getNpc(larva.id)!.position];
    const rows = run.stepUntil(
      () => !run.world.getNpc(larva.id)?.alive || run.engine.currentTick >= lethal.impactTick,
      10,
    );
    for (const row of rows.slice(0, -1)) expect(row.larvae.find((entry) => entry.id === larva.id)?.tile).toEqual(tile);
  });
});

describe("a larva's way to him (RSP)", () => {
  const addRock = (run: DoomRun, tile: Coordinate) =>
    Reflect.apply(Reflect.get(run.encounter, 'addRock'), run.encounter, [tile]);
  const sign = (value: number) => Math.sign(value);
  /** The step open ground gives: straight along the longer way until the two are level, then diagonally. */
  const openStep = (from: Coordinate, to: Coordinate): Coordinate => {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const along = Math.abs(dx) - Math.abs(dy);
    return along === 0 ? [sign(dx), sign(dy)] : along > 0 ? [sign(dx), 0] : [0, sign(dy)];
  };
  /** Steps until the larva has moved off `from`, and returns the step it took. */
  const nextStep = (run: DoomRun, id: string, limit = 6): Coordinate | null => {
    const from = [...run.world.getNpc(id)!.position] as Coordinate;
    for (let tick = 0; tick < limit; tick++) {
      run.step();
      const at = run.world.getNpc(id)?.position;
      if (!at) return null;
      if (at[0] !== from[0] || at[1] !== from[1]) return [at[0] - from[0], at[1] - from[1]];
    }
    return null;
  };
  /** A run in the shield phase with a one-tile larva walking, at least `least` tiles from his centre. */
  const withSmallLarva = (least: number): { run: DoomRun; id: string } => {
    for (let seed = 1; seed <= 40; seed++) {
      const run = startDoomRun({ seed, mechanics: SAFE });
      const shield = toShield(run);
      const before = new Set(shield.larvae.map((larva) => larva.id));
      const rows = run.stepUntil((row) => row.larvae.some((larva) => !before.has(larva.id)), 12);
      const row = rows[rows.length - 1]!;
      const larva = row.larvae.find((entry) => !before.has(entry.id));
      if (!larva || run.visuals().rocks.length > 0) continue;
      if (apart(larva.tile, centreOf(row)) >= least) return { run, id: larva.id };
    }
    throw new Error('no run with a small larva far enough out');
  };

  it('in open ground goes straight along the longer way until the two are level, then in on the diagonal', () => {
    // RSP: 1,954 of the 1,973 steps taken while he stood still; a rock on the route accounts for the rest.
    let straight = 0;
    let diagonal = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const run = startDoomRun({ seed, mechanics: SAFE });
      let last = toShield(run);
      // Every larva's every step through the shield phase, giants still walking included.
      for (let tick = 0; tick < 30 && last.phase === 'shield'; tick++) {
        const row = run.step();
        const centre = centreOf(row);
        for (const larva of row.larvae) {
          const before = last.larvae.find((entry) => entry.id === larva.id);
          if (!before || (before.tile[0] === larva.tile[0] && before.tile[1] === larva.tile[1])) continue;
          if (row.rocks > 0 || last.rocks > 0) continue;
          const step: Coordinate = [larva.tile[0] - before.tile[0], larva.tile[1] - before.tile[1]];
          expect(step, `seed ${seed} tick ${row.engineTick} from ${before.tile}`).toEqual(
            openStep(before.tile, centre),
          );
          if (step[0] !== 0 && step[1] !== 0) diagonal += 1;
          else straight += 1;
        }
        last = row;
      }
    }
    expect(straight).toBeGreaterThan(20);
    expect(diagonal).toBeGreaterThan(5);
  });

  it('steps around a rock on its way as the path search does: west of one straight ahead to the north or south', () => {
    // RSP: both larvae seen with a rock on the tile straight ahead to the north stepped west.
    const { run, id } = withSmallLarva(5);
    const row = run.step();
    const centre = centreOf(row);
    const from = [...run.world.getNpc(id)!.position] as Coordinate;
    const ahead = openStep(from, centre);
    addRock(run, [from[0] + ahead[0], from[1] + ahead[1]]);
    const step = nextStep(run, id);
    expect(step).not.toBeNull();
    expect(step).not.toEqual(ahead);
    // The search tries west, east, south, north, then the diagonals, and a diagonal step needs both of its
    // straight halves open: beside a rock straight ahead the first way round is the earlier of the two sides.
    if (ahead[0] === 0) expect(step).toEqual([-1, 0]);
    else if (ahead[1] === 0) expect(step).toEqual([0, -1]);
    else expect([ahead[0], 0].join() === step!.join() || [0, ahead[1]].join() === step!.join()).toBe(true);
    // And it has not gone through the rock.
    const now = run.world.getNpc(id)!.position;
    expect([now[0], now[1]]).not.toEqual([from[0] + ahead[0], from[1] + ahead[1]]);
  });

  it('waits where rocks close every way to him', () => {
    const { run, id } = withSmallLarva(5);
    run.step();
    const from = [...run.world.getNpc(id)!.position] as Coordinate;
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) if (dx !== 0 || dy !== 0) addRock(run, [from[0] + dx, from[1] + dy]);
    expect(nextStep(run, id, 8)).toBeNull();
    expect(run.world.getNpc(id)?.position).toEqual(from);
  });

  it('a giant keeps its 2 by 2 footprint clear of a rock: it goes round one its far side would meet', () => {
    // RSP-1168: a giant walking east with a rock ahead on its upper row climbed two tiles to pass above it.
    const found = findRun({ mechanics: SAFE }, (row) => row.larvae.length > 0 && row.rocks === 0, 200, 300);
    const { run } = found;
    const row = found.rows[found.rows.length - 1]!;
    const centre = centreOf(row);
    const { id } = row.larvae[0]!;
    const from = [...run.world.getNpc(id)!.position] as Coordinate;
    expect(run.world.getNpc(id)!.size).toBe(2);
    const ahead = openStep(from, centre);
    // A rock two steps on, on the footprint's far row or column: the south-west tile's own line stays clear.
    const side: Coordinate = ahead[0] === 0 ? [1, 0] : ahead[1] === 0 ? [0, 1] : [0, 0];
    const lead = (step: number): Coordinate => [
      from[0] + ahead[0] * step + (ahead[0] > 0 ? 1 : 0) + side[0],
      from[1] + ahead[1] * step + (ahead[1] > 0 ? 1 : 0) + side[1],
    ];
    const rock = lead(2);
    addRock(run, rock);
    const covered = (tile: Coordinate) =>
      rock[0] >= tile[0] && rock[0] <= tile[0] + 1 && rock[1] >= tile[1] && rock[1] <= tile[1] + 1;
    for (let move = 0; move < 6; move++) {
      if (!nextStep(run, id)) break;
      const at = run.world.getNpc(id);
      if (!at?.alive) break;
      expect(covered([at.position[0], at.position[1]]), `move ${move}`).toBe(false);
    }
    const end = run.world.getNpc(id)?.position;
    // It got past: nearer him than where it started.
    if (end) expect(apart([end[0], end[1]], centre)).toBeLessThan(apart(from, centre));
  });
});

describe('what the game draws (RSP)', () => {
  it('cues the charge loop on every tick of a charge, a clip his three forms keep looping between cues', () => {
    // RSP: the loop clip on every tick of a charge (1,367 of 1,367 a tick apart). C: it is one tick long and loops
    // itself, so the game shows no break between them; declared looping, neither does the scene.
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    const shield = toShield(run);
    for (let tick = 0; tick < 6; tick++) {
      const row = run.step();
      expect(row.engineTick).toBe(shield.engineTick + tick + 1);
      expect(clipsOf(run)).toContain(DOOM_CLIPS.chargeLoop);
    }
    const forms = DOOM_RENDER_CONFIG.preloadNpcTypes!.filter((type) =>
      [DOOM_NPC_ID, DOOM_SHIELDED_NPC_ID, DOOM_BURROWED_NPC_ID].includes(type.npcTypeId),
    );
    expect(forms).toHaveLength(3);
    for (const form of forms) {
      expect(form.loopingAttackClips).toContain(DOOM_CLIPS.chargeLoop);
      // Sent again on every tick of the charge, it plays on and does not start over.
      expect(form.resentAttackClipsPlayOn).toContain(DOOM_CLIPS.chargeLoop);
      expect(form.attackClips?.[DOOM_CLIPS.chargeLoop]).toBe(DOOM_SEQS.beamChargeLoop);
    }
  });

  it('charges 6 ticks before the first wave, loops from 4 before, slams 2 before each wave and returns to idle on the last', () => {
    const run = startDoomRun({ seed: 12, mechanics: QUIET });
    const surfaced = toSurface(run).at(-1)!.engineTick;
    const first = surfaced + SEEN.earthAfterSurfacing + SEEN.shockwaveAfterEarth;
    const waves = Array.from({ length: SEEN.shockwaves }, (_, index) => index * SEEN.shockwaveSpacing);
    const volley: string[] = [DOOM_CLIPS.earth, DOOM_CLIPS.earthLoop, DOOM_CLIPS.slam, DOOM_CLIPS.slamReturn];
    const cued: Record<string, number[]> = Object.fromEntries(volley.map((clip) => [clip, []]));
    const slamSpot: number[] = [];
    const ground: number[] = [];
    const landed: number[] = [];
    while (run.engine.currentTick < first + waves[waves.length - 1]! + 2) {
      const row = run.step();
      const at = row.engineTick - first;
      for (const clip of clipsOf(run)) cued[clip]?.push(at);
      if (graphicsOf(run).some((graphic) => graphic.spotAnimId === DOOM_SPOTANIMS.areaSlamBoss)) slamSpot.push(at);
      if (graphicsOf(run).some((graphic) => DOOM_RIPPLE_SPOTANIMS.includes(graphic.spotAnimId))) ground.push(at);
      if (row.attacks.some((entry) => entry.name === 'shockwave')) landed.push(at);
    }
    expect(landed).toEqual(waves);
    // None as the earth appears: the first is the charge.
    const { charge, loop, slam } = SEEN.shockwaveClipLeads;
    expect(cued).toEqual({
      [DOOM_CLIPS.earth]: [-charge],
      [DOOM_CLIPS.earthLoop]: [-loop],
      [DOOM_CLIPS.slam]: waves.map((wave) => wave - slam),
      [DOOM_CLIPS.slamReturn]: [waves[waves.length - 1]],
    });
    expect(slamSpot).toEqual(waves.map((wave) => wave - slam));
    // The ground goes up as each wave lands, two ticks into its slam.
    expect(ground).toEqual(waves);
    // C: the charge holds its end, its loop and the slam repeat, each until the next is sent; the return plays once.
    const own = DOOM_RENDER_CONFIG.preloadNpcTypes!.find((type) => type.npcTypeId === DOOM_NPC_ID)!;
    expect(own.attackClips).toMatchObject({
      [DOOM_CLIPS.earth]: 12412,
      [DOOM_CLIPS.earthLoop]: 12413,
      [DOOM_CLIPS.slam]: 12414,
      [DOOM_CLIPS.slamReturn]: 12415,
    });
    expect(own.loopingAttackClips).toEqual(
      expect.arrayContaining([DOOM_CLIPS.earth, DOOM_CLIPS.earthLoop, DOOM_CLIPS.slam]),
    );
    expect(own.loopingAttackClips).not.toContain(DOOM_CLIPS.slamReturn);
    // The slam is sent again with each wave: it and the charge clips play on.
    expect(own.resentAttackClipsPlayOn).toEqual(own.loopingAttackClips);
  });

  it('opens with "Delve level: 8" in red', () => {
    const run = startDoomRun({ seed: 1, mechanics: QUIET });
    const first = run.step();
    expect(first.messages).toContain('Delve level: 8');
  });

  it('charges with its clip, then its loop and glow every tick, its bar filling and his icon up', () => {
    const found = findRun(
      { mechanics: SAFE },
      (row) => row.charge?.kind === 'melee' && row.engineTick === row.charge.startTick,
      400,
    );
    const { run, rows } = found;
    const start = rows[rows.length - 1]!;
    expect(clipsOf(run)).toContain('charge');
    const boss = run.boss()!;
    expect(boss.chargeBar).toEqual({ startTick: start.charge!.startTick, endTick: start.charge!.fireTick });
    expect(boss.headIcon).toBe(6);
    for (let tick = 0; tick < 3; tick++) {
      const row = run.step();
      if (row.charge?.kind !== 'melee') break;
      expect(clipsOf(run)).toContain('chargeLoop');
      expect(graphicsOf(run).map((graphic) => graphic.spotAnimId)).toContain(DOOM_SPOTANIMS.beamChargeUp);
    }
  });

  it('fires the beam as its five projectiles, the hit a tick later with its impact on the player', () => {
    const found = findRun({ mechanics: SAFE }, (row) => row.attacks.some((entry) => entry.name === 'beam'), 600);
    const beam = projectilesOf(found.run);
    expect(beam.map((cue) => cue.spotAnimId)).toEqual([
      DOOM_SPOTANIMS.beamHead,
      DOOM_SPOTANIMS.beamMiddle,
      DOOM_SPOTANIMS.beamMiddle,
      DOOM_SPOTANIMS.beamMiddle,
      DOOM_SPOTANIMS.beamEnd,
    ]);
    expect(beam.map((cue) => cue.endDelayCycles)).toEqual([25, 26, 27, 28, 29]);
    const next = found.run.step();
    expect(next.damage.map((entry) => entry.source)).toContain('DoomBeam');
    expect(graphicsOf(found.run).map((graphic) => graphic.spotAnimId)).toContain(DOOM_SPOTANIMS.beamImpact);
  });

  it('shows the shield in its own colours, and his name with the delve on the overlay', () => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    toShield(run);
    run.step();
    const boss = run.boss()!;
    expect(boss.hudShieldBar).toBe(true);
    expect(boss.hudName).toBe('Doom of Mokhaiotl (Level 8)');
  });

  it('burrows with its spotanim, the rocks falling 20 cycles late and the camera shaking until his form', () => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    toShield(run);
    setDoomHp(run, 2);
    let burrowTick: number | null = null;
    run.stepUntil(
      (row) => {
        if (burrowTick === null && clipsOf(run).includes('burrow')) burrowTick = row.engineTick;
        return burrowTick !== null;
      },
      40,
      (last) => (last === null || last.playerShot === null ? [attack()] : []),
    );
    const graphics = graphicsOf(run);
    expect(graphics.map((graphic) => graphic.spotAnimId)).toContain(DOOM_SPOTANIMS.burrow);
    const falling = graphics.filter((graphic) => graphic.spotAnimId === DOOM_SPOTANIMS.fallingRock);
    expect(falling.length).toBeGreaterThanOrEqual(15);
    for (const rock of falling) expect(rock.delayCycles).toBe(20);
    expect(run.visuals().shake).toEqual({ from: burrowTick, until: burrowTick! + 5 });
    // The shake is a few units on each axis, every client cycle of it, and none after.
    const state = { encounter: { kind: 'doom', state: run.state(), visuals: run.visuals() } } as never;
    expect(doomCameraShake(state, burrowTick! + 0.5)).not.toBeNull();
    expect(doomCameraShake(state, burrowTick! + DOOM_SHAKE.burrowTicks)).toBeNull();
  });

  it('places the eye with its spawn graphic and, 60 cycles on, its telegraph', () => {
    const run = startDoomRun({ seed: 3, mechanics: SAFE });
    toBurrow(run);
    let found = false;
    for (let tick = 0; tick < 20 && !found; tick++) {
      run.step();
      const graphics = graphicsOf(run);
      const spawn = graphics.find((graphic) => graphic.spotAnimId === DOOM_SPOTANIMS.dashTelegraphSpawn);
      if (!spawn) continue;
      const telegraph = graphics.find((graphic) => graphic.spotAnimId === DOOM_SPOTANIMS.dashTelegraph);
      expect(telegraph?.delayCycles).toBe(60);
      expect(tileOf(telegraph!)).toEqual(tileOf(spawn));
      found = true;
    }
    expect(found).toBe(true);
  });

  it('shatters a rock up in the air, its debris falling onto each marked tile', () => {
    const found = findRun({ mechanics: SAFE }, (row) => row.attacks.some((entry) => entry.name === 'rock'), 400);
    const { run } = found;
    const rows = run.stepUntil(
      () =>
        graphicsOf(run).some(
          (graphic) =>
            graphic.spotAnimId === DOOM_SPOTANIMS.rockSplitRange ||
            graphic.spotAnimId === DOOM_SPOTANIMS.rockSplitMagic,
        ),
      12,
    );
    expect(rows.length).toBeGreaterThan(0);
    const graphics = graphicsOf(run);
    const split = graphics.find(
      (graphic) =>
        graphic.spotAnimId === DOOM_SPOTANIMS.rockSplitRange || graphic.spotAnimId === DOOM_SPOTANIMS.rockSplitMagic,
    )!;
    expect(split.height).toBe(244);
    const shadows = graphics.filter((graphic) => graphic.spotAnimId === DOOM_SPOTANIMS.debrisShadow).map(tileOf);
    const debris = projectilesOf(run).filter((cue) => DOOM_DEBRIS_SPOTANIMS.includes(cue.spotAnimId));
    expect(debris.map((cue) => (cue.target as { position: Coordinate }).position)).toEqual(shadows);
    for (const cue of debris)
      expect(cue.endDelayCycles).toBe(
        60 + 3 * apart(tileOf(split)!, (cue.target as { position: Coordinate }).position),
      );
  });

  it("marks the solid rock's tile and 20 to 25 picks of the 9 by 9 a rock, the second rock none the first marked", () => {
    const firsts: number[] = [];
    const seconds: number[] = [];
    for (let seed = 1; seed <= 40 && seconds.length < 8; seed++) {
      const found = findRun(
        { mechanics: QUIET },
        (row) => row.attacks.some((entry) => entry.name === 'rock'),
        300,
        200 + seed,
      );
      const { run } = found;
      const tiles: Coordinate[][] = [];
      let solid: Coordinate | null = null;
      for (let tick = 0; tick < 12 && tiles.length < 2; tick++) {
        // Where the player stood as the tick began: the first rock's landing may shove them off it this tick.
        const stood = [...run.player.position] as Coordinate;
        run.step();
        const shadows = graphicsOf(run)
          .filter((graphic) => graphic.spotAnimId === DOOM_SPOTANIMS.debrisShadow)
          .map((graphic) => tileOf(graphic)!);
        if (shadows.length === 0) continue;
        solid = stood;
        // RSP: every mark within 4 tiles of the solid rock's, the player's own.
        for (const tile of shadows) expect(apart(tile, solid)).toBeLessThanOrEqual(4);
        tiles.push(shadows);
      }
      if (tiles.length < 2 || !solid) continue;
      const [first, second] = tiles as [Coordinate[], Coordinate[]];
      const keys = new Set(first.map(([x, y]) => tileKey(x, y)));
      expect(second.filter(([x, y]) => keys.has(tileKey(x, y)))).toEqual([]);
      firsts.push(first.length);
      seconds.push(second.length);
    }
    expect(seconds.length).toBeGreaterThanOrEqual(8);
    // At most 26: the solid tile and 25 picks. A first rock in open floor keeps every pick (RSP: 22 to 26).
    for (const count of firsts) expect(count).toBeLessThanOrEqual(26);
    expect(Math.max(...firsts)).toBeGreaterThanOrEqual(22);
    // The second rock loses the picks the first marked (RSP: 15 to 20 to the first's 22 to 26).
    const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    expect(mean(seconds)).toBeLessThan(mean(firsts));
  });

  it('a rock thrown just before he dies still splits after, its debris falling harmlessly, and forms no rock', () => {
    const found = findRun({ mechanics: SAFE }, (row) => row.attacks.some((entry) => entry.name === 'rock'), 300);
    const { run } = found;
    const rocksBefore = run.visuals().rocks.length;
    run.step([pray('missiles')]);
    const killed = killDoom(run);
    expect(killed.stage).not.toBe('fight');
    const splits: number[] = [];
    const damage: string[] = [];
    let debris = 0;
    // Up to the victory screen (`DOOM_VICTORY_DELAY_TICKS` from the killing tick), when the run stops: both rocks
    // split before it, six and nine ticks after the throw.
    while (run.engine.currentTick < killed.engineTick - 1 + DOOM_VICTORY_DELAY_TICKS) {
      const row = run.step();
      if (
        graphicsOf(run).some(
          (graphic) =>
            graphic.spotAnimId === DOOM_SPOTANIMS.rockSplitRange ||
            graphic.spotAnimId === DOOM_SPOTANIMS.rockSplitMagic,
        )
      )
        splits.push(row.engineTick);
      debris += projectilesOf(run).filter((cue) => DOOM_DEBRIS_SPOTANIMS.includes(cue.spotAnimId)).length;
      damage.push(...row.damage.map((entry) => entry.source));
    }
    const thrown = found.rows[found.rows.length - 1]!.engineTick;
    expect(splits).toEqual([thrown + 6, thrown + 9]);
    expect(debris).toBeGreaterThan(0);
    // Nor does it switch his victim's prayers off.
    expect(run.player.activePrayer).not.toBeNull();
    expect(damage).toEqual([]);
    expect(run.visuals().rocks.length).toBe(rocksBefore);
  });

  it('names his larvae, the volatile earth and the earthen shield as the cache does', () => {
    const named = (npcTypeId: number) => npcDisplayName({ npcTypeId, archetypeId: 'stand-in' });
    expect(named(DOOM_RANGE_LARVA_NPC_ID)).toBe('Demonic range larva');
    expect(named(DOOM_MAGIC_LARVA_NPC_ID)).toBe('Demonic magic larva');
    expect(named(DOOM_MELEE_LARVA_NPC_ID)).toBe('Demonic melee larva');
    expect(named(DOOM_GIANT_RANGE_LARVA_NPC_ID)).toBe('Giant demonic range larva');
    expect(named(DOOM_GIANT_MAGIC_LARVA_NPC_ID)).toBe('Giant demonic magic larva');
    expect(named(DOOM_VOLATILE_EARTH_NPC_ID)).toBe('Volatile earth');
    expect(named(DOOM_EARTHEN_SHIELD_NPC_ID)).toBe('Earthen shield');
  });

  it('dies with his despawn spotanim', () => {
    const run = startDoomRun({ seed: 2, mechanics: QUIET });
    toT0(run);
    killDoom(run);
    expect(graphicsOf(run).map((graphic) => graphic.spotAnimId)).toContain(DOOM_SPOTANIMS.despawn);
  });
});

describe('the sound of his orbs (RSP)', () => {
  /** The orb cues sent this tick: each orb's style and the cycles until it starts to fly. */
  const orbsOf = (run: DoomRun): { style: string; delayCycles: number }[] =>
    (run.engine.getLastTickEvents() as unknown as Record<string, unknown>[])
      .filter((event) => event.type === DOOM_ORB_EVENT)
      .map((event) => ({ style: String(event.style), delayCycles: Number(event.delayCycles) }));

  it("sends one with each standard attack, timed to the orb's start, and none with a rock's own orbs", () => {
    // RSP: 215 of 215 standard orbs (start 55) had their style's sound with a 55-cycle delay; none of the 260
    // orbs that left a landed rock had one.
    const seen = { standard: 0, rockOrbs: 0, styles: new Set<string>() };
    for (const seed of [3, 6, 9]) {
      const run = startDoomRun({ seed, mechanics: QUIET });
      toT0(run);
      for (let tick = 0; tick < 120 && run.state().phase === 'normal'; tick++) {
        const row = run.step();
        const standard = row.attacks.filter((entry) => entry.name === 'standard');
        expect(orbsOf(run), `seed ${seed} tick ${row.engineTick}`).toEqual(
          standard.map((entry) => ({ style: entry.style, delayCycles: 55 })),
        );
        seen.standard += standard.length;
        for (const entry of standard) seen.styles.add(String(entry.style));
        seen.rockOrbs += projectilesOf(run).filter(
          (cue) =>
            standard.length === 0 &&
            [DOOM_SPOTANIMS.projectileRange, DOOM_SPOTANIMS.projectileMagic].includes(cue.spotAnimId as never),
        ).length;
      }
    }
    expect(seen.standard).toBeGreaterThan(10);
    expect(seen.styles.size).toBeGreaterThanOrEqual(2);
    // Orbs flew from landed rocks on ticks with no cue at all.
    expect(seen.rockOrbs).toBeGreaterThan(0);
  });

  it('sends one at once with each shot of his burrowed form (RSP: 77 of 77)', () => {
    const run = startDoomRun({ seed: 9, mechanics: QUIET });
    toBurrow(run);
    let shots = 0;
    for (let tick = 0; tick < 120 && run.state().phase === 'burrow'; tick++) {
      const row = run.step();
      const dash = row.attacks.filter((entry) => entry.name === 'dash');
      expect(orbsOf(run), `tick ${row.engineTick}`).toEqual(
        dash.map((entry) => ({ style: entry.style, delayCycles: 0 })),
      );
      shots += dash.length;
    }
    expect(shots).toBeGreaterThan(0);
  });
});

describe("the sound of his orbs' impacts (RSP)", () => {
  type Orb = { name: string; style: string | null; impactTick: number };
  /** The impact cues sent this tick, by style. */
  const impactsOf = (run: DoomRun): string[] =>
    (run.engine.getLastTickEvents() as unknown as Record<string, unknown>[])
      .filter((event) => event.type === DOOM_ORB_IMPACT_EVENT)
      .map((event) => String(event.style));
  const prayerFor = (style: string | null) =>
    pray(style === 'range' ? 'missiles' : style === 'magic' ? 'magic' : 'melee');
  /**
   * Steps a run while `going`, praying against the one orb due to land next when `block` says so, and hands each
   * tick on which exactly one orb landed to `landed`: the orb, what it dealt, and the impacts sent.
   */
  function watch(
    run: DoomRun,
    going: () => boolean,
    block: (orb: Orb) => boolean,
    landed: (orb: Orb, damage: number, impacts: string[], blocked: boolean) => void,
  ): void {
    const flying: Orb[] = [];
    for (let tick = 0; tick < 160 && going(); tick++) {
      const next = flying.filter((orb) => orb.impactTick === run.world.tick + 1);
      const blocking = next.length === 1 && block(next[0]!);
      const row = run.step([blocking ? prayerFor(next[0]!.style) : pray('off')]);
      for (const entry of row.attacks)
        if (entry.name === 'standard' || entry.name === 'rock-projectile' || entry.name === 'dash') flying.push(entry);
      if (next.length !== 1) continue;
      const hits = row.damage.filter((entry) => entry.source === 'DoomOfMokhaiotl');
      if (hits.length !== 1) continue;
      landed(next[0]!, hits[0]!.damage, impactsOf(run), blocking);
    }
  }

  it('sounds an orb of his own attack as it lands when it hurts, and not when a prayer blocks it', () => {
    // RSP: 10 of 10 that left a damage splat had their style's impact on the landing tick; none of 152 blocked.
    const seen = { hurt: 0, blocked: 0, styles: new Set<string>() };
    for (const seed of [3, 6, 9]) {
      const run = startDoomRun({ seed, mechanics: QUIET });
      toT0(run);
      let count = 0;
      watch(
        run,
        () => run.state().phase === 'normal',
        // Every other orb of his own is prayed against.
        (orb) => orb.name === 'standard' && count++ % 2 === 0,
        (orb, damage, impacts, blocked) => {
          if (orb.name !== 'standard') return;
          expect(impacts, `seed ${seed} tick ${orb.impactTick}`).toEqual(damage > 0 ? [orb.style] : []);
          if (blocked) expect(damage).toBe(0);
          if (damage > 0) {
            seen.hurt++;
            seen.styles.add(String(orb.style));
          } else if (blocked) seen.blocked++;
        },
      );
    }
    expect(seen.hurt).toBeGreaterThan(3);
    expect(seen.blocked).toBeGreaterThan(3);
    expect(seen.styles.size).toBeGreaterThanOrEqual(2);
  });

  it('sounds every orb from a landed rock as it lands, blocked or not', () => {
    // RSP: 242 of 242 landings with a splat, 164 of them blocks.
    const seen = { hurt: 0, blocked: 0 };
    for (const seed of [3, 6, 9, 12]) {
      const run = startDoomRun({ seed, mechanics: QUIET });
      toT0(run);
      let count = 0;
      watch(
        run,
        () => run.state().phase === 'normal',
        (orb) => orb.name === 'rock-projectile' && count++ % 2 === 0,
        (orb, damage, impacts, blocked) => {
          if (orb.name !== 'rock-projectile') return;
          expect(impacts, `seed ${seed} tick ${orb.impactTick}`).toEqual([orb.style]);
          if (blocked && damage === 0) seen.blocked++;
          else if (damage > 0) seen.hurt++;
        },
      );
    }
    expect(seen.hurt).toBeGreaterThan(3);
    expect(seen.blocked).toBeGreaterThan(3);
  });

  it('sounds a shot of his burrowed form as his own attack: only when it hurts', () => {
    // RSP: 13 of 13 that left a damage splat; none of 56 blocked.
    const seen = { hurt: 0, blocked: 0 };
    for (const seed of [9, 12, 15, 18]) {
      const run = startDoomRun({ seed, mechanics: QUIET });
      toBurrow(run);
      let count = 0;
      watch(
        run,
        () => run.state().phase === 'burrow',
        (orb) => orb.name === 'dash' && count++ % 2 === 0,
        (orb, damage, impacts, blocked) => {
          if (orb.name !== 'dash') return;
          expect(impacts, `seed ${seed} tick ${orb.impactTick}`).toEqual(damage > 0 ? [orb.style] : []);
          if (damage > 0) seen.hurt++;
          else if (blocked) seen.blocked++;
        },
      );
    }
    expect(seen.hurt).toBeGreaterThan(1);
    expect(seen.blocked).toBeGreaterThan(1);
  });

  it('sends none for a hit of his that is no orb: his tongue', () => {
    const run = startDoomRun({ seed: 3, mechanics: QUIET });
    toT0(run);
    // Beside him he licks, with no projectile.
    const boss = run.boss()!;
    run.step([walk(boss.position[0] + 2, boss.position[1] - 1)]);
    let licks = 0;
    for (let tick = 0; tick < 60 && run.state().phase === 'normal'; tick++) {
      const row = run.step();
      const flying = row.attacks.some((entry) => entry.name === 'standard' || entry.name === 'rock-projectile');
      if (flying) break;
      if (row.damage.some((entry) => entry.source === 'DoomOfMokhaiotl' && entry.damage > 0)) {
        licks++;
        expect(impactsOf(run)).toEqual([]);
      }
    }
    expect(licks).toBeGreaterThan(0);
  });
});

describe('the sound of his being struck (RSP)', () => {
  it('sounds once on each tick a block or damage splat lands on him, from his centre tile, and never for a splash', () => {
    const seen = { struck: 0, blocks: 0, splashes: 0, multiple: 0 };
    // The halberd's special hits a large target twice on one tick: still one sound.
    for (const weapon of [ITEM.purgingStaff, ITEM.twistedBow, ITEM.crystalHalberd]) {
      const run = startDoomRun({ seed: 6, mechanics: QUIET });
      toT0(run);
      run.step([equip(weapon)]);
      run.step(weapon === ITEM.crystalHalberd ? [spec(), attack()] : [attack()]);
      for (let tick = 0; tick < 90 && run.state().stage === 'fight'; tick++) {
        run.step(weapon === ITEM.crystalHalberd && tick % 12 === 0 ? [spec()] : []);
        const boss = run.boss();
        if (!boss) continue;
        const events = run.engine.getLastTickEvents() as unknown as Record<string, unknown>[];
        const splats = events.filter(
          (event) =>
            event.type === 'hitsplat_spawned' &&
            event.targetId === boss.id &&
            (event.hitsplatType === 'damage' || event.hitsplatType === 'block'),
        );
        const splashes = events.filter(
          (event) =>
            event.type === 'hit_applied' &&
            event.targetId === boss.id &&
            event.accurate === false &&
            String(event.attackKind).startsWith('magic'),
        ).length;
        const struck = struckOf(run);
        expect(struck.length).toBe(splats.length > splashes ? 1 : 0);
        if (struck.length > 0) expect(struck[0]).toEqual([boss.position[0] + 2, boss.position[1] + 2]);
        seen.struck += struck.length;
        seen.splashes += splashes;
        seen.blocks += splats.filter((event) => event.hitsplatType === 'block').length - splashes;
        if (splats.length - splashes > 1) seen.multiple += 1;
      }
    }
    expect(seen.struck).toBeGreaterThan(10);
    expect(seen.splashes).toBeGreaterThan(0);
    expect(seen.blocks).toBeGreaterThan(0);
    expect(seen.multiple).toBeGreaterThan(0);
  });
});
