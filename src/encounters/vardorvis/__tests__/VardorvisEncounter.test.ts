import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { isArenaFootprintWalkable } from '../../../core/npcMovementCollision';
import { SimulationEngine } from '../../../core/SimulationEngine';
import {
  scaledVardorvisLevels,
  VARDORVIS_AWAKENED_MAX_HP,
  VARDORVIS_ID,
  VARDORVIS_NPC_ID,
  VARDORVIS_SPAWN_FACING,
} from '../../../npcs/vardorvis/vardorvis';
import { type Coordinate, PrayerType } from '../../../types/simulation';
import { BESIDE_BOSS_TILE, BOSS_SPAWN_TILE, RUN_START_TILE } from '../arena';
import { toLocal } from '../constants';
import { VardorvisEncounter } from '../VardorvisEncounter';
import { VARDORVIS_MELEE_SWINGS, VARDORVIS_PLAYER_HITS } from './fixtures/vardorvisCapture';

let arena = getArenaConfig();
let allowUnbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  arena = getArenaConfig();
  allowUnbounded = getArenaAllowUnboundedFallback();
});
afterEach(() => {
  setArenaConfig(arena, allowUnbounded);
  vi.restoreAllMocks();
});

function createVardorvisRun(seed = 71, infiniteHealth = true): SimulationEngine {
  const engine = new SimulationEngine({
    encounter: new VardorvisEncounter(seed),
    mechanics: { infiniteHealth },
    combatSeed: 42,
    startPos: BESIDE_BOSS_TILE,
  });
  engine.setEquipment({ weapon: 22325 }); // Scythe of vitur
  return engine;
}

function advanceTo(engine: SimulationEngine, tick: number, target: Coordinate = BESIDE_BOSS_TILE): void {
  while (engine.currentTick < tick) {
    const before = engine.currentTick;
    engine.advanceTick(target);
    if (engine.currentTick === before) throw new Error(`Simulation stopped at tick ${before}`);
  }
}

function boss(engine: SimulationEngine) {
  const npc = engine.getState().npcs.find(({ id }) => id === VARDORVIS_ID);
  if (!npc) throw new Error('Vardorvis is missing');
  return npc;
}

/** Ticks on which the boss launched a swing, read from the damage and animation events of each tick. */
function runSwings(engine: SimulationEngine, endTick: number, target: Coordinate = BESIDE_BOSS_TILE) {
  const swings: number[] = [];
  const firstHit: { tick: number | null } = { tick: null };
  while (engine.currentTick < endTick) {
    engine.advanceTick(target);
    const events = engine.getLastTickEvents();
    if (firstHit.tick === null && events.some((e) => e.type === 'hitsplat_spawned' && e.targetId === VARDORVIS_ID)) {
      firstHit.tick = engine.currentTick;
    }
    if (
      events.some(
        (e) =>
          e.type === 'encounter_visual' && JSON.stringify(e).includes(`"actorId":"${VARDORVIS_ID}","clipId":"attack"`),
      )
    ) {
      swings.push(engine.currentTick);
    }
  }
  return { swings, firstHit: firstHit.tick };
}

describe('Awakened Vardorvis encounter', () => {
  it('spawns on the recorded boss tile at full health, facing north-west', () => {
    const engine = createVardorvisRun();
    expect(boss(engine)).toMatchObject({
      position: BOSS_SPAWN_TILE,
      hp: VARDORVIS_AWAKENED_MAX_HP,
      facingAngle: VARDORVIS_SPAWN_FACING,
    });
    expect(VARDORVIS_SPAWN_FACING).toBe(768);
  });

  it('starts the player 2 tiles diagonally north-west of his footprint', () => {
    const engine = new SimulationEngine({ encounter: new VardorvisEncounter(71), combatSeed: 42 });
    expect(engine.playerPosition).toEqual(RUN_START_TILE);
    // His footprint's north-west tile is (sw x, sw y + 1).
    const [bx, by] = BOSS_SPAWN_TILE;
    expect(RUN_START_TILE).toEqual([bx - 2, by + 1 + 2]);
    expect(isArenaFootprintWalkable(RUN_START_TILE, 1)).toBe(true);
  });

  it('reaches victory once the completion tick passes with the player alive', () => {
    const engine = createVardorvisRun();
    advanceTo(engine, 2);
    engine.setBossHp(0);
    advanceTo(engine, 3);
    const outcome = engine.getState().encounterOutcome;
    expect(outcome.phase).toBe('resolving');
    if (outcome.phase !== 'resolving') throw new Error('expected resolving');
    advanceTo(engine, outcome.completionTick);
    expect(engine.getState().encounterOutcome.phase).toBe('victory');
  });

  it('stays passive until attacked, and then swings one tick after his first hit, as in both recordings', () => {
    // A1 hit at 20, swing at 21; A2 hit at 13, swing at 14 (docs/encounters/vardorvis-policy.md#first-swing-delay).
    expect(VARDORVIS_MELEE_SWINGS.A1[0]).toBe(21);
    expect(VARDORVIS_MELEE_SWINGS.A2[0]).toBe(14);
    const idle = createVardorvisRun();
    expect(runSwings(idle, 60).swings).toEqual([]);
    expect(boss(idle).position).toEqual(BOSS_SPAWN_TILE);

    const engine = createVardorvisRun();
    advanceTo(engine, 12);
    engine.setAttackTarget(VARDORVIS_ID);
    const { swings, firstHit } = runSwings(engine, 40);
    expect(firstHit).not.toBeNull();
    expect(swings[0]).toBe((firstHit as number) + 1);
  });

  it('swings every 5 ticks while the player stands adjacent, a tick later across his dash', () => {
    const engine = createVardorvisRun();
    engine.setAttackTarget(VARDORVIS_ID);
    const { swings } = runSwings(engine, 80);
    expect(swings.length).toBeGreaterThanOrEqual(10);
    const gaps = swings.slice(0, 10).map((tick, i, all) => (i === 0 ? 5 : tick - all[i - 1]));
    // His sixth attack slot is a single dash at full health, which takes the slot and puts his swing a tick later (A1 41 to 47, A2 34 to 40).
    expect(gaps).toEqual([5, 5, 5, 5, 5, 6, 5, 5, 5, 5]);
  });

  it('chases a player standing at a distance once attacked', () => {
    const engine = createVardorvisRun();
    engine.setAttackTarget(VARDORVIS_ID);
    advanceTo(engine, 6);
    expect(runSwings(engine, 12).firstHit).not.toBeNull();
    engine.setAttackTarget(null);
    // The inner floor's south-east corner, template (1134, 3413), inside the Tendril wall.
    const far: Coordinate = [BESIDE_BOSS_TILE[0] + 4, BESIDE_BOSS_TILE[1] - 4];
    const distance = () => {
      const [bx, by] = boss(engine).position;
      return Math.hypot(bx - far[0], by - far[1]);
    };
    advanceTo(engine, engine.currentTick + 1, far);
    const before = distance();
    advanceTo(engine, engine.currentTick + 12, far);
    expect(distance()).toBeLessThan(before);
  });

  it('runs his chase: two tiles a tick while one step does not reach, one when it does, none in reach', () => {
    const engine = createVardorvisRun();
    engine.setAttackTarget(VARDORVIS_ID);
    advanceTo(engine, 6);
    expect(runSwings(engine, 12).firstHit).not.toBeNull();
    engine.setAttackTarget(null);
    // The Tendril wall keeps the chase on the inner floor, so the run crosses it corner to corner: the player starts in its north-east corner, template (1134, 3423), beside him, and runs 9 tiles diagonally to (1125, 3414), so its last tick is a 1-tile step.
    const far: Coordinate = toLocal([1125, 3414]);
    const world = engine['worldState'];
    const [player, npc] = [world.getPlayer(), world.getNpc(VARDORVIS_ID)];
    if (!player || !npc) throw new Error('Missing actors');
    player.position = toLocal([1134, 3423]);
    player.previousPosition = [...player.position];
    player.movementPath = [];
    npc.position = toLocal([1132, 3422]);
    npc.previousPosition = [...npc.position];
    // A 2x2 at south-west (x, y) is in melee reach of a 1x1 beside one of its edges. He moves before the player, so his turn chases the tile the player stood on at its start.
    const inReach = ([x, y]: Coordinate, player: Coordinate) =>
      ((player[0] === x - 1 || player[0] === x + 2) && player[1] >= y && player[1] <= y + 1) ||
      ((player[1] === y - 1 || player[1] === y + 2) && player[0] >= x && player[0] <= x + 1);
    const turns: { path: Coordinate[]; reachedBefore: boolean; reachedAfter: boolean; firstStepReached: boolean }[] =
      [];
    for (let guard = 0; guard < 14; guard++) {
      const from = boss(engine).position;
      const player = engine.playerPosition;
      advanceTo(engine, engine.currentTick + 1, far);
      const npc = boss(engine);
      // The snapshot publishes a path only for a move of 2+ steps.
      const moved = npc.position[0] !== from[0] || npc.position[1] !== from[1];
      const path = moved ? (npc.movementPath ?? [npc.position]) : [];
      turns.push({
        path,
        reachedBefore: inReach(from, player),
        reachedAfter: inReach(npc.position, player),
        firstStepReached: path.length > 0 && inReach(path[0], player),
      });
    }
    expect(engine.playerPosition).toEqual(far);
    const chase = turns.filter((turn) => !turn.reachedBefore);
    expect(chase.filter((turn) => turn.path.length === 2).length).toBeGreaterThanOrEqual(2);
    expect(chase.at(-1)?.path).toHaveLength(1);
    for (const turn of chase) {
      expect(turn.path.length).toBeGreaterThan(0);
      expect(turn.path.length).toBeLessThanOrEqual(2);
      expect(turn.reachedAfter).toBe(true);
      // A second step only when the first did not reach.
      expect(turn.firstStepReached).toBe(turn.path.length === 1);
    }
    expect(turns.filter((turn) => turn.reachedBefore).every((turn) => turn.path.length === 0)).toBe(true);
  });

  it('takes a single step when one step reaches', () => {
    const engine = createVardorvisRun();
    engine.setAttackTarget(VARDORVIS_ID);
    advanceTo(engine, 6);
    expect(runSwings(engine, 12).firstHit).not.toBeNull();
    engine.setAttackTarget(null);
    const [bx, by] = boss(engine).position;
    // One tile clear of his east edge: one step east puts him beside the player.
    const near: Coordinate = [bx + 3, by];
    const moves: number[] = [];
    for (let guard = 0; guard < 6; guard++) {
      advanceTo(engine, engine.currentTick + 1, near);
      const { position, previousPosition } = boss(engine);
      moves.push(Math.max(Math.abs(position[0] - previousPosition[0]), Math.abs(position[1] - previousPosition[1])));
    }
    expect(engine.playerPosition).toEqual(near);
    expect(moves.filter((tiles) => tiles > 0)).toEqual([1]);
    expect(boss(engine).position).toEqual([bx + 1, by]);
  });

  describe('around a pillar', () => {
    // Pillar (1127, 3413) is local (39, 21). The player stands two tiles west of it on its row, inside the Tendril wall that rises on the first hit, and he stands east of it, so the straight step west is blocked and only a route around the pillar's north side reaches.
    const PILLAR: Coordinate = [39, 21];
    const PLAYER_TILE: Coordinate = [37, 21];
    const BOSS_TILE: Coordinate = [40, 21];

    function placedBehindPillar(seed = 71): SimulationEngine {
      const engine = createVardorvisRun(seed);
      engine.setAttackTarget(VARDORVIS_ID);
      advanceTo(engine, 6);
      expect(runSwings(engine, 12).firstHit).not.toBeNull();
      engine.setAttackTarget(null);
      const world = engine['worldState'];
      const player = world.getPlayer();
      const npc = world.getNpc(VARDORVIS_ID);
      if (!player || !npc) throw new Error('Missing actors');
      player.position = [...PLAYER_TILE];
      player.previousPosition = [...PLAYER_TILE];
      player.movementPath = [];
      npc.position = [...BOSS_TILE];
      npc.previousPosition = [...BOSS_TILE];
      return engine;
    }

    function track(engine: SimulationEngine, ticks: number): Coordinate[] {
      const tiles: Coordinate[] = [];
      for (let tick = 0; tick < ticks; tick++) {
        advanceTo(engine, engine.currentTick + 1, PLAYER_TILE);
        tiles.push([...boss(engine).position]);
      }
      return tiles;
    }

    const inReach = ([x, y]: Coordinate, [px, py]: Coordinate) =>
      ((px === x - 1 || px === x + 2) && py >= y && py <= y + 1) ||
      ((py === y - 1 || py === y + 2) && px >= x && px <= x + 1);

    it('paths around it to melee range, moving every tick until he reaches, at most 2 tiles a tick', () => {
      const engine = placedBehindPillar();
      expect(isArenaFootprintWalkable(PILLAR, 1)).toBe(false);
      const tiles = track(engine, 6);
      expect(engine.playerPosition).toEqual(PLAYER_TILE);
      const reached = tiles.findIndex((tile) => inReach(tile, PLAYER_TILE));
      expect(reached).toBeGreaterThanOrEqual(0);
      const path = [BOSS_TILE, ...tiles];
      for (let i = 1; i <= reached + 1; i++) {
        const [from, to] = [path[i - 1], path[i]];
        const tiles = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
        expect(tiles, `tick ${i}`).toBeGreaterThan(0);
        expect(tiles, `tick ${i}`).toBeLessThanOrEqual(2);
      }
      // In reach he stays.
      expect(new Set(tiles.slice(reached).map(String)).size).toBe(1);
    });

    it('takes the same route over the same seed', () => {
      expect(track(placedBehindPillar(), 6)).toEqual(track(placedBehindPillar(), 6));
    });
  });

  it('hits for less with Protect from Melee over the same seed', () => {
    const total = (prayer: PrayerType | null) => {
      const engine = createVardorvisRun();
      if (prayer) engine.applyAction({ type: 'protectionPrayer', prayer });
      engine.setAttackTarget(VARDORVIS_ID);
      advanceTo(engine, 120);
      return engine
        .getState()
        .damageHistory.filter((hit) => hit.targetId === 'player')
        .reduce((sum, hit) => sum + hit.effectiveDamage, 0);
    };
    const open = total(null);
    expect(open).toBeGreaterThan(0);
    expect(total(PrayerType.ProtectMelee)).toBeLessThan(open);
  });

  it('chips through Protect from Melee for 0 to 5, as the recorded protected hits', () => {
    // A2 251 (20) was swung on tick 250 while the head's lockout had the overhead off, so it is not a protected hit.
    const recorded = (['A1', 'A2'] as const).flatMap((attempt) =>
      VARDORVIS_PLAYER_HITS[attempt].filter(
        (hit) =>
          hit.cause === 'melee' &&
          hit.prayers.includes('PROTECT_FROM_MELEE') &&
          !(attempt === 'A2' && hit.tick === 251),
      ),
    );
    expect(recorded).toHaveLength(81);
    expect(Math.max(...recorded.map((hit) => hit.amount))).toBe(5);
    const engine = createVardorvisRun();
    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMelee });
    engine.setAttackTarget(VARDORVIS_ID);
    advanceTo(engine, 300);
    const protectedHits = engine
      .getState()
      .damageHistory.filter(
        (hit) => hit.targetId === 'player' && hit.sourceNpcTypeId === VARDORVIS_NPC_ID && hit.prayedCorrectly,
      );
    expect(protectedHits.length).toBeGreaterThan(30);
    const amounts = protectedHits.map((hit) => hit.effectiveDamage);
    expect(Math.max(...amounts)).toBeLessThanOrEqual(5);
    expect(amounts.filter((amount) => amount > 0).length).toBeGreaterThan(protectedHits.length / 3);
  });

  it('scales his levels as he takes damage', () => {
    const engine = createVardorvisRun();
    const actor = engine['worldState'].getNpc(VARDORVIS_ID);
    if (!actor?.formulaStats) throw new Error('Vardorvis is missing');
    expect(actor.formulaStats.levels).toMatchObject(scaledVardorvisLevels(VARDORVIS_AWAKENED_MAX_HP));
    actor.vitals.hp = 700;
    // A fixed zero roll makes every player attack accurate.
    vi.spyOn(engine as unknown as { combatRandom: () => number }, 'combatRandom').mockReturnValue(0);
    engine.setAttackTarget(VARDORVIS_ID);
    advanceTo(engine, 10);
    expect(
      engine.getState().damageHistory.some((hit) => hit.targetId === VARDORVIS_ID && hit.effectiveDamage > 0),
    ).toBe(true);
    const live = scaledVardorvisLevels(actor.vitals.hp);
    expect(live.strength).toBeGreaterThan(scaledVardorvisLevels(VARDORVIS_AWAKENED_MAX_HP).strength);
    expect(actor.formulaStats.levels).toMatchObject(live);
  });

  it('heals half of each melee hit he deals, rounded down', () => {
    const engine = createVardorvisRun();
    engine.setAttackTarget(VARDORVIS_ID);
    advanceTo(engine, 8);
    const actor = engine['worldState'].getNpc(VARDORVIS_ID);
    if (!actor) throw new Error('Vardorvis is missing');
    actor.vitals.hp = 1000;
    // One attack wakes him; after that the player only stands and takes his swings.
    engine.setAttackTarget(null);
    // Only his melee heals him: axe and bleed hits never do (docs/encounters/vardorvis-policy.md#healing).
    const hpOnly = (tick: number) =>
      engine
        .getState()
        .damageHistory.filter(
          (hit) => hit.tick === tick && hit.targetId === 'player' && hit.sourceNpcTypeId === VARDORVIS_NPC_ID,
        );
    let checked = 0;
    for (let tick = engine.currentTick + 1; tick < 120; tick++) {
      const before = boss(engine).hp;
      advanceTo(engine, tick);
      const dealt = hpOnly(tick).reduce((sum, hit) => sum + hit.effectiveDamage, 0);
      if (dealt === 0) continue;
      const expected = Math.min(Math.floor(dealt / 2), VARDORVIS_AWAKENED_MAX_HP - before);
      expect(boss(engine).hp - before, `tick ${tick}`).toBe(expected);
      if (expected > 0) checked++;
    }
    expect(checked).toBeGreaterThan(3);
  });
});

// https://oldschool.runescape.wiki/w/Vardorvis/Strategies?oldid=15404623, Awakened mode: "The boss is immune to stat drains."
describe('Awakened Vardorvis: stat drain immunity', () => {
  const DRAINING_SPECIALS = [
    { name: 'Dragon warhammer', weapon: 13576 },
    { name: 'Bandos godsword', weapon: 11804 },
    { name: 'Elder maul', weapon: 21003 },
    { name: 'Emberlight', weapon: 29589 },
    { name: 'Accursed sceptre', weapon: 27665 },
  ] as const;

  it.each(DRAINING_SPECIALS)('takes the $name special attack without losing a level', ({ weapon }) => {
    const engine = createVardorvisRun();
    engine.setEquipment({ weapon });
    const npc = () => engine['worldState'].getNpc(VARDORVIS_ID);
    const levelsBefore = { ...npc()?.formulaStats?.levels };
    const { strength: _s, defence: _d, ...unscaledBefore } = levelsBefore;
    engine.applyAction({ type: 'specialAttackToggle' });
    engine.applyAction({ type: 'attackTarget', targetId: VARDORVIS_ID });
    const roll = vi
      .spyOn(engine as unknown as { combatRandom: () => number }, 'combatRandom')
      .mockReturnValueOnce(0)
      .mockReturnValue(0.5);
    const landed = () =>
      engine.getState().damageHistory.some((hit) => hit.targetId === VARDORVIS_ID && hit.effectiveDamage > 0);
    for (let guard = 0; guard < 20 && !landed(); guard++) engine.advanceTick(BESIDE_BOSS_TILE);
    roll.mockRestore();
    expect(landed()).toBe(true);
    expect(engine.getState().specialAttack.energy).toBeLessThan(100);
    expect(npc()?.debuffs ?? {}).toEqual({});
    // His Strength and Defence follow his health alone; the rest keep their levels.
    const actor = npc();
    expect(actor?.formulaStats?.levels).toMatchObject({
      ...unscaledBefore,
      ...scaledVardorvisLevels(actor?.vitals.hp ?? 0),
    });
  });

  it('blocks every stat drain on him, on any player hit, and on nothing else', () => {
    const encounter = new VardorvisEncounter(71);
    const rules = encounter.getEngineRules();
    const [vardorvis] = encounter.createNpcs();
    const hit = { style: 'magic', attackKind: 'magic', damage: 12, accurate: true } as const;
    const resolve = (target: typeof vardorvis) =>
      rules.resolveTargetHitDamage?.({ ...hit, target } as never, {} as never);
    expect(resolve(vardorvis)).toEqual({ kind: 'damage', damage: 12, blockStatDrains: true });
    expect(resolve({ ...vardorvis, id: 'other' })).toEqual({ kind: 'damage', damage: 12, blockStatDrains: false });
  });
});
