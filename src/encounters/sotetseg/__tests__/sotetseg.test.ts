import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sotetsegAudioRules } from '../../../audio/sotetsegAudioRules';
import { layBurnStack } from '../../../core/combat/burnStacks';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  type getCollisionMap,
  setArenaConfig,
} from '../../../core/constants';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { playerMoveAutopath } from '../../../core/movement';
import type { Tile } from '../../../core/partners/view';
import { PLAYER_ACTOR_ID } from '../../../core/players/playerIds';
import { mulberry32 } from '../../../core/rng';
import type { SimulationEngine } from '../../../core/SimulationEngine';
import { createThrallActor } from '../../../core/thralls/thrall';
import { THRALL_VARIANTS } from '../../../core/thralls/thrallData';
import { offeredPartners } from '../../../hooks/partnerChoices';
import { isPartnerPresentAt } from '../../../render/core/partnerTimeline';
import type { ObjTypeLoader } from '../../../rs/config/objtype/ObjTypeLoader';
import { enqueueEnginePendingHit, type TestPendingHitDraft } from '../../../test/helpers/pendingHits';
import { loadCacheLoaders, skipWithoutRealCache } from '../../../test/helpers/real-cache';
import type { Coordinate, MechanicsConfig, SimulationState } from '../../../types/simulation';
import { createPartnerEngine } from '../../partnerFight';
import { requestedPartners } from '../../partnerRoster';
import { RAID_SCALE_KEY } from '../../raidScale';
import { sotetsegPlaceholderArena } from '../arena';
import {
  SOTETSEG_BOUNDS,
  SOTETSEG_KIND,
  SOTETSEG_MAZE_SHARES,
  SOTETSEG_PORTAL_KEY,
  SOTETSEG_RUNNER_START,
  SOTETSEG_SOUND_EVENT,
  SOTETSEG_SPOTS,
  SOTETSEG_TEAM_START,
  SOTETSEG_TELEPORT_SEQ,
  SOTETSEG_TORNADO_IDS,
  SOTETSEG_TORNADO_SPLASHES,
  sotetsegBallShare,
  sotetsegFlightTicks,
  sotetsegHpAt,
  sotetsegSplitFlight,
  sotetsegSplitShot,
  sotetsegTornadoSplash,
} from '../constants';
import {
  SOTETSEG_CONTROLS,
  SOTETSEG_MARK_MISTAKES_KEY,
  SOTETSEG_MAZE_ROLE_KEY,
  SOTETSEG_MAZE_ROUTE_KEY,
  SOTETSEG_START_KEY,
  SOTETSEG_TICK_EAT_KEY,
} from '../controls';
import { MazeFlash, mazeLightStrength, mazeWordsTop } from '../MazeFlash';
import {
  drawMazePath,
  isInShadowRealm,
  isOnMaze,
  MAZE,
  MAZE_LAST_Y,
  mazeRow,
  tileKey,
  toArenaTile,
  toShadowTile,
} from '../maze';
import { sotetsegMazeMarks } from '../mazeMarks';
import { createMazeRoutePlanner } from '../mazeRoute';
import { sotetsegCertification } from '../partner/certification';
import { extendKnownPath, finishStraightNorth, mazeStep } from '../partner/mazeWalk';
import { sotetsegMelee } from '../partner/melee';
import { createSotetsegObserver, sotetsegFacts } from '../partner/view';
import { sotetsegPartnerStands } from '../players';
import { sotetsegInstanceTimer } from '../renderConfig';
import { SotetsegSceneObjectController } from '../sceneObjects';
import { type SotetsegMaze, type SotetsegPublicState, sotetsegRoomTick } from '../snapshot';

const arena = getArenaConfig();
const unbounded = getArenaAllowUnboundedFallback();
beforeEach(() => clearResolvedArenaConfigs());
afterEach(() => {
  clearResolvedArenaConfigs();
  setArenaConfig(arena, unbounded);
});

const stateOf = (engine: SimulationEngine): SotetsegPublicState => {
  const { encounter } = engine.getState();
  if (encounter.kind !== SOTETSEG_KIND) throw new Error('not Sotetseg');
  return encounter.state;
};
const mazeOf = (engine: SimulationEngine): SotetsegMaze | undefined => stateOf(engine).maze;
const tornadoesOf = (engine: SimulationEngine) =>
  engine.getState().npcs.filter(({ id }) => SOTETSEG_TORNADO_IDS.some((tornado) => tornado === id));
/** Everyone in the fight and where they are, the user first. */
const playersOf = (engine: SimulationEngine) => {
  const { playerPosition, isAlive, partners = [] } = engine.getState();
  return [
    { id: PLAYER_ACTOR_ID as string, position: playerPosition, alive: isAlive },
    ...partners.map(({ id, position, alive }) => ({ id: id as string, position, alive })),
  ];
};
const bossOf = (engine: SimulationEngine) => engine['worldState'].getNpc('sotetseg')!;

/** The default team in fight `seed`, the user walking where `walk` says and otherwise standing still. */
function fight(
  seed: number,
  walk: (engine: SimulationEngine) => Tile | null = () => null,
  partners = 2,
  itemStats: ObjTypeLoader | null = null,
  mechanics: Partial<MechanicsConfig> = { infiniteHealth: true },
) {
  const engine = createPartnerEngine({
    certification: sotetsegCertification,
    roleId: sotetsegMelee.id,
    seed,
    itemStats,
    mechanics,
    partners: requestedPartners(
      SOTETSEG_KIND,
      partners === 2
        ? offeredPartners(SOTETSEG_KIND)
        : Array.from({ length: partners }, (_, index) => ({ slot: index + 1, roleId: sotetsegMelee.id })),
    ),
  });
  let target: Tile = engine.playerPosition;
  const seen = { tornado: false, behind: 0 };
  const play = (until: () => boolean, most = 120) => {
    for (let n = 0; n < most && !until(); n++) {
      target = walk(engine) ?? target;
      const before = playersOf(engine);
      const wasInMaze = mazeOf(engine);
      engine.advanceTick([target[0], target[1]]);
      const maze = mazeOf(engine);
      const tornadoes = tornadoesOf(engine);
      if (maze) followRows(maze.runnerId, engine.getState().currentTick);
      if (maze && wasInMaze) {
        // It is there on every tick after one that left anyone but the runner past the maze's third row, and no other.
        const isAlone = before.filter(({ alive }) => alive).length === 1;
        const isOnRows = before.some(
          ({ id, position: [x, y], alive }) =>
            alive && (isAlone || id !== maze.runnerId) && x >= 9 && x <= 22 && y >= 25 && y <= 36,
        );
        const number = stateOf(engine).phase - 1;
        expect(tornadoes.length, `tick ${engine.getState().currentTick}`).toBe(isOnRows ? number : 0);
      } else expect(tornadoes).toEqual([]);
      seen.tornado ||= tornadoes.length > 0;
    }
    expect(until()).toBe(true);
  };
  /** When each player was first past a maze row, for how far the others trail the runner. */
  let passed = new Map<string, number>();
  const followRows = (runnerId: string, tick: number) => {
    const { playerPosition, partners: others = [] } = engine.getState();
    for (const { id, position } of [{ id: PLAYER_ACTOR_ID, position: playerPosition }, ...others]) {
      const reached = Math.min(MAZE.rows - 1, mazeRow(toArenaTile(position)[1]));
      for (let row = 3; row <= reached; row++) {
        const key = `${id} ${row}`;
        if (passed.has(key)) continue;
        passed.set(key, tick);
        if (id !== PLAYER_ACTOR_ID && id !== runnerId)
          seen.behind = Math.max(seen.behind, tick - (passed.get(`${runnerId} ${row}`) ?? tick));
      }
    }
  };
  /** Plays the maze that starts at `share` of his hitpoints to its end. */
  const playMaze = (share: number) => {
    engine.setBossHp(sotetsegHpAt(3000, share));
    play(() => mazeOf(engine) !== undefined);
    const { runnerId } = mazeOf(engine)!;
    const { playerPosition, partners: others = [] } = engine.getState();
    // The runner alone is below.
    for (const { id, position } of [{ id: PLAYER_ACTOR_ID, position: playerPosition }, ...others])
      expect(isInShadowRealm(position), id).toBe(id === runnerId);
    seen.tornado = false;
    seen.behind = 0;
    passed = new Map();
    play(() => mazeOf(engine) === undefined);
    return { runnerId, tornado: seen.tornado, behind: seen.behind };
  };
  const hitsOn = (source: string) => engine.getState().damageHistory.filter((hit) => hit.source === source);
  return { engine, play, playMaze, hitsOn };
}

/** Clicks the portal, once, and stays put until it takes the user out. */
function enterPortal(engine: SimulationEngine): Tile {
  const click = { kind: 'locInteraction', key: SOTETSEG_PORTAL_KEY } as const;
  if (engine.getPendingLocInteraction() === null && engine.acceptsEncounterInput(click))
    engine.applyAction({ type: 'locInteraction', key: SOTETSEG_PORTAL_KEY });
  return engine.playerPosition;
}

/** The user takes every maze at a run: below as the runner, and across the arena as a follower or a lone player. */
const sprint = (engine: SimulationEngine): Tile => {
  const maze = mazeOf(engine);
  const { playerPosition } = engine;
  const tile = toArenaTile(playerPosition);
  if (isInShadowRealm(playerPosition)) {
    return !maze || tile[1] > MAZE_LAST_Y ? enterPortal(engine) : toShadowTile(mazeStep(tile, [...maze.path], true));
  }
  if (!maze || tile[1] > MAZE_LAST_Y) return playerPosition;
  const runner = playersOf(engine).find(({ id }) => id === maze.runnerId)!;
  const isAhead =
    !runner.alive ||
    runner.id === PLAYER_ACTOR_ID ||
    !isInShadowRealm(runner.position) ||
    mazeRow(toArenaTile(runner.position)[1]) > 4;
  return mazeStep(tile, [...maze.path], isAhead);
};
/** As {@link sprint}, but as the runner the user stops once past the maze. */
const sprintAndStay = (engine: SimulationEngine): Tile =>
  isInShadowRealm(engine.playerPosition) && (!mazeOf(engine) || toArenaTile(engine.playerPosition)[1] > MAZE_LAST_Y)
    ? engine.playerPosition
    : sprint(engine);
/** As {@link sprint}, but straight up the column beside the path's first tile, whatever is safe there. */
const straightThrough = (engine: SimulationEngine): Tile => {
  const maze = mazeOf(engine);
  const { playerPosition } = engine;
  const [x, y] = toArenaTile(playerPosition);
  if (!maze || y > MAZE_LAST_Y) return sprint(engine);
  const column = maze.path[0][0] + (maze.path[0][0] > 14 ? -1 : 1);
  const to: Tile = y < MAZE.minY && x !== column ? [column, MAZE.minY - 1] : [column, MAZE_LAST_Y + 1];
  return isInShadowRealm(playerPosition) ? toShadowTile(to) : to;
};
/** Puts `id` on `tile` as if the last tick had left them there. */
const place = (engine: SimulationEngine, id: string, [x, y]: Tile) => {
  const actor = engine['worldState'].getPlayerById(id)!;
  actor.position = [x, y];
  actor.previousPosition = [x, y];
  actor.movementPath = [];
};
const kill = (engine: SimulationEngine, id: string) => {
  const actor = engine['worldState'].getPlayerById(id)!;
  actor.vitals.hp = 0;
  actor.alive = false;
};
const eventsOf = (engine: SimulationEngine) =>
  engine.getLastTickEvents() as readonly {
    readonly type: string;
    readonly spotAnimId?: number;
    readonly sound?: string;
    readonly position?: Tile;
    readonly delayCycles?: number;
  }[];
const visualsOf = (engine: SimulationEngine) => engine.getLastTickEvents().filter(isEncounterVisualEvent);

describe('the maze', () => {
  it('has one tile on every even row and a run between them on every odd one', () => {
    const random = mulberry32(1);
    for (let n = 0; n < 200; n++) {
      const path = drawMazePath(random);
      expect(path.every(isOnMaze)).toBe(true);
      expect(mazeRow(path.at(-1)![1])).toBe(MAZE.rows - 1);
      for (let row = 0; row < MAZE.rows; row += 2) expect(path.filter(([, y]) => mazeRow(y) === row)).toHaveLength(1);
      // Each step goes to a tile beside the last.
      path.slice(1).forEach(([x, y], index) => {
        expect(Math.abs(x - path[index][0]) + Math.abs(y - path[index][1])).toBe(1);
      });
    }
  });

  it('hurts whoever steps on a wrong tile two ticks later, and those within two tiles for less', () => {
    const { engine, play, hitsOn } = fight(
      1,
      (current) => {
        const maze = mazeOf(current);
        if (!maze) return current.playerPosition;
        // Beside the path's first tile.
        const first = maze.path[0][0];
        return [first + (first > MAZE.minX + 6 ? -1 : 1), MAZE.minY];
      },
      2,
      null,
      { infiniteHealth: true, [SOTETSEG_MAZE_ROLE_KEY]: 'follow' },
    );
    engine.setBossHp(2000);
    let stepped: number | null = null;
    play(() => {
      const maze = mazeOf(engine);
      const [x, y] = engine.playerPosition;
      if (maze && y === MAZE.minY && x !== maze.path[0][0]) stepped ??= engine.getState().currentTick;
      return stepped !== null && engine.getState().currentTick >= stepped + 6;
    }, 120);
    const hits = hitsOn('Sotetseg maze');
    const mine = hits.filter(({ targetId }) => targetId === PLAYER_ACTOR_ID);
    expect(mine[0].tick).toBe(stepped! + 2);
    // 99 hitpoints: 15 and a fifteenth of them, or 10 and a twentieth beside someone else's tile.
    expect(new Set(mine.map(({ baseDamage }) => baseDamage))).toEqual(new Set([21]));
    const others = hits.filter(({ targetId }) => targetId !== PLAYER_ACTOR_ID);
    expect(others.length).toBeGreaterThan(0);
    for (const { baseDamage } of others) expect(baseDamage).toBeLessThanOrEqual(15);
  });

  it('hurts those three tiles from whoever stepped on a wrong tile, and nobody four away', () => {
    const { engine, play, hitsOn } = fight(1, undefined, 3, null, {
      infiniteHealth: true,
      [SOTETSEG_MAZE_ROLE_KEY]: 'follow',
    });
    engine.setBossHp(2000);
    play(() => mazeOf(engine) !== undefined);
    const { runnerId, path } = mazeOf(engine)!;
    const [near, far] = playersOf(engine).flatMap(({ id }) => (id === PLAYER_ACTOR_ID || id === runnerId ? [] : [id]));
    const x = path[0][0] === 15 ? 16 : 15;
    place(engine, PLAYER_ACTOR_ID, [x, MAZE.minY]);
    place(engine, near, [x, MAZE.minY - 3]);
    place(engine, far, [x, MAZE.minY - 4]);
    engine['worldState'].getPlayerById(near)!.vitals.hp = 82;
    for (let n = 0; n < 3; n++) engine.advanceTick([x, 20]);
    expect(hitsOn('Sotetseg maze').map(({ targetId, baseDamage }) => [targetId, baseDamage])).toEqual(
      expect.arrayContaining([
        [near, 14],
        [PLAYER_ACTOR_ID, 21],
      ]),
    );
    expect(hitsOn('Sotetseg maze').some(({ targetId }) => targetId === far)).toBe(false);
  });

  it.each([
    ['sets off the last of the wrong tiles run across on one tick', 'follow'],
    ['does nothing where the runner runs across wrong tiles below', 'run'],
  ])('%s, and notes them all', (_, role) => {
    const { engine, play, hitsOn } = fight(1, undefined, 1, null, {
      infiniteHealth: true,
      [SOTETSEG_MAZE_ROLE_KEY]: role,
    });
    engine.setBossHp(2000);
    play(() => mazeOf(engine) !== undefined);
    engine.advanceTick([...engine.playerPosition]);
    const { path } = mazeOf(engine)!;
    const realm = (tile: Tile): [number, number] => {
      const [x, y] = role === 'run' ? toShadowTile(tile) : tile;
      return [x, y];
    };
    const safe = path[path.length - 1];
    const step = safe[0] > 14 ? 1 : -1;
    // From two wrong tiles onto the safe one, along the maze's last row.
    const wrong = [3, 2, 1].map((off) => realm([safe[0] - step * off, safe[1]]));
    place(engine, PLAYER_ACTOR_ID, realm([safe[0], safe[1]]));
    engine['worldState'].getPlayerById(PLAYER_ACTOR_ID)!.movementPath = wrong;
    engine['encounter'].processPostTick(engine['buildEncounterCtx'](new Map()), {});
    // At once, and only the wrong ones of those it ran across.
    const noted = wrong.filter((tile) => !path.some((safeTile) => String(safeTile) === String(toArenaTile(tile))));
    expect(noted.length).toBeGreaterThan(0);
    expect(mazeOf(engine)!.mistakes).toEqual(noted);
    engine.advanceTick([...engine.playerPosition]);
    const shown = visualsOf(engine).flatMap(({ graphics }) =>
      graphics.filter(({ spotAnimId }) => spotAnimId === SOTETSEG_SPOTS.wrongTile),
    );
    const went = role === 'run' ? [] : [wrong[2]];
    expect(shown.map(({ target }) => target)).toEqual(went.map((position) => ({ kind: 'tile', position })));
    expect(eventsOf(engine).flatMap(({ sound, position }) => (sound === 'wrongTile' ? [position] : []))).toEqual(went);
    engine.advanceTick([...engine.playerPosition]);
    expect(hitsOn('Sotetseg maze').map(({ targetId }) => targetId)).toEqual(went.map(() => PLAYER_ACTOR_ID));
  });

  it('is run by the default team without a wrong tile, whoever is chosen', () => {
    const runners = new Set<string>();
    for (let seed = 1; seed <= 8; seed++) {
      // As the runner, the user takes it at a run after a moment on the third row.
      let waited = 0;
      const { playMaze, hitsOn, engine } = fight(seed, (current) => {
        const maze = mazeOf(current);
        // The teleport ended whatever walk the user was on.
        if (maze?.runnerId !== PLAYER_ACTOR_ID || !isInShadowRealm(current.playerPosition)) return sprint(current);
        const known = maze.path.map(([x, y]): Tile => [x, y]);
        const tile = toArenaTile(current.playerPosition);
        if (mazeRow(tile[1]) === 2) waited += 1;
        return tile[1] > MAZE_LAST_Y ? enterPortal(current) : toShadowTile(mazeStep(tile, known, waited > 3));
      });
      for (const share of SOTETSEG_MAZE_SHARES) {
        waited = 0;
        const { runnerId, behind } = playMaze(share);
        runners.add(runnerId);
        expect(behind, `seed ${seed}: ticks behind the runner`).toBeLessThanOrEqual(4);
        expect(behind, `seed ${seed}: the others ran it too`).toBeGreaterThan(0);
      }
      expect(hitsOn('Sotetseg maze'), `seed ${seed}`).toEqual([]);
      expect(hitsOn('Sotetseg tornado'), `seed ${seed}`).toEqual([]);
      expect(engine.getState().partners?.every(({ alive }) => alive)).toBe(true);
    }
    expect(runners.size).toBe(3);
  });

  it('has the others close behind a runner who never stops', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { playMaze } = fight(seed, sprint);
      for (const share of SOTETSEG_MAZE_SHARES) expect(playMaze(share).behind, `seed ${seed}`).toBeLessThanOrEqual(4);
    }
  });
});

describe('the maze aids', () => {
  const messagesOf = (engine: SimulationEngine) =>
    engine
      .getLastTickEvents()
      .flatMap((event) =>
        event.type === 'game_message'
          ? (event as unknown as { segments: { text: string }[] }).segments.map(({ text }) => text)
          : [],
      )
      .filter((text) => text.startsWith('Maze crossed'));
  /** Both mazes, with the crossing messages, the user's mistakes in each, and what there was of everyone on each tick. */
  const playBoth = (walk: typeof sprint, partners: number, mechanics: Partial<MechanicsConfig>) => {
    const { engine, play } = fight(3, walk, partners, null, { infiniteHealth: true, ...mechanics });
    const messages: string[] = [];
    const ticks: unknown[] = [];
    const mazes = SOTETSEG_MAZE_SHARES.map((share) => {
      engine.setBossHp(sotetsegHpAt(3000, share));
      play(() => mazeOf(engine) !== undefined);
      const opening = mazeOf(engine)!.mistakes;
      let mistakes: readonly Coordinate[] = [];
      let last = -1;
      play(() => {
        const { currentTick } = engine.getState();
        if (currentTick === last) return mazeOf(engine) === undefined;
        last = currentTick;
        messages.push(...messagesOf(engine));
        ticks.push([playersOf(engine), engine['worldState'].getPlayers().map(({ vitals }) => vitals.hp)]);
        mistakes = mazeOf(engine)?.mistakes ?? mistakes;
        return mazeOf(engine) === undefined;
      });
      return { opening, mistakes };
    });
    return { messages, mazes, ticks };
  };
  const counted = (count: number) => `Maze crossed with ${count || 'no'} wrong ${count === 1 ? 'tile' : 'tiles'}.`;

  it.each([
    ['the runner', 2, 'run'],
    ['a follower', 2, 'follow'],
    ['a lone player', 0, 'random'],
  ])('count the wrong tiles of %s once a crossing, and start over with the next maze', (_, partners, role) => {
    const mechanics = { [SOTETSEG_MAZE_ROLE_KEY]: role };
    const { messages, mazes } = playBoth(straightThrough, partners, mechanics);
    const expected = mazes.flatMap(({ opening, mistakes }, index) => {
      expect(opening).toEqual([]);
      expect(new Set(mistakes.map(tileKey)).size).toBe(mistakes.length);
      const below = mistakes.filter(isInShadowRealm).length;
      const above = mistakes.length - below;
      // The wrong tiles can kill the team, which leaves the user alone in the second.
      if (index === 0) expect([below > 0, above > 0]).toEqual([role !== 'follow', role !== 'run']);
      return [below, above].filter((count) => count > 0).map(counted);
    });
    expect(messages).toEqual(expected);
    const clean = playBoth(sprint, partners, mechanics);
    expect(clean.messages).toEqual(Array.from({ length: partners === 0 ? 4 : 2 }, () => counted(0)));
    expect(clean.mazes.flatMap(({ mistakes }) => mistakes)).toEqual([]);
  });

  it('change nothing in the fight, and say nothing while the mistakes are off', () => {
    const off = playBoth(straightThrough, 2, { [SOTETSEG_MARK_MISTAKES_KEY]: false, [SOTETSEG_MAZE_ROUTE_KEY]: 'off' });
    const on = playBoth(straightThrough, 2, { [SOTETSEG_MARK_MISTAKES_KEY]: true, [SOTETSEG_MAZE_ROUTE_KEY]: 'all' });
    expect(off.messages).toEqual([]);
    expect(on.messages).not.toEqual([]);
    expect(off.mazes).toEqual(on.mazes);
    expect(off.ticks).toEqual(on.ticks);
  });

  it('say one tile as one', () => {
    const { engine, play } = fight(1, undefined, 0);
    engine.setBossHp(2000);
    play(() => mazeOf(engine) !== undefined);
    const [x, y] = mazeOf(engine)!.path.at(-1)!;
    place(engine, PLAYER_ACTOR_ID, toShadowTile([x + (x > 14 ? -1 : 1), y]) as Tile);
    engine.advanceTick([...engine.playerPosition]);
    const [belowX, belowY] = engine.playerPosition;
    engine.advanceTick([belowX, belowY + 1]);
    expect(messagesOf(engine)).toEqual(['Maze crossed with 1 wrong tile.']);
  });

  /** The marks of a fight in a maze, the user on `tile`, as if its state came out of a recording. */
  const marksAt = (
    path: readonly Coordinate[],
    tile: Coordinate,
    route: string,
    mistakes: readonly Coordinate[] = [],
    mechanics: Partial<MechanicsConfig> = {},
  ) =>
    sotetsegMazeMarks({
      encounter: {
        kind: SOTETSEG_KIND,
        state: { maze: { path: structuredClone(path), mistakes: structuredClone(mistakes) } },
      },
      isAlive: true,
      playerPosition: [...tile],
      mechanicsConfig: { [SOTETSEG_MAZE_ROUTE_KEY]: route, ...mechanics },
    } as unknown as SimulationState);

  // The first remaining click takes the heavy outline. The tiles keep their numbers.
  const remaining = (all: ReturnType<typeof marksAt>, done: number) =>
    all.slice(done).map(({ x, y, label }, index) => ({ ...all[index], x, y, label }));

  it('mark mistakes and clicks apart, and give the same list for the same state', () => {
    setArenaConfig(sotetsegPlaceholderArena());
    const path = drawMazePath(mulberry32(5));
    const all = marksAt(path, SOTETSEG_RUNNER_START, 'all');
    expect(all.map(({ label }) => label)).toEqual(all.map((_, index) => String(index + 1)));
    expect(all[0].outlineWidth).toBeGreaterThan(all[1].outlineWidth!);
    expect(all.every(({ x }) => isInShadowRealm([x, 0]))).toBe(true);
    expect(marksAt(path, SOTETSEG_RUNNER_START, 'all')).toBe(all);
    expect(marksAt(path, SOTETSEG_RUNNER_START, 'next')).toEqual([all[0]]);
    // An unknown saved value is the default.
    for (const route of ['off', 'sideways']) expect(marksAt(path, SOTETSEG_RUNNER_START, route)).toEqual([]);

    // On both, a mistake is covered by the next click alone.
    const at = ({ x, y }: { x: number; y: number }): Coordinate => [x, y];
    const both = marksAt(path, SOTETSEG_RUNNER_START, 'all', [at(all[0]), at(all[1])]);
    expect(both.slice(0, 2).map(({ label }) => label)).toEqual(['1', 'X']);
    expect(both[1].color).not.toBe(both[0].color);
    const off = { [SOTETSEG_MARK_MISTAKES_KEY]: false };
    expect(marksAt(path, SOTETSEG_RUNNER_START, 'all', [at(all[1])], off)).toEqual(all);
    // Past the maze the mistakes stay, and there is nowhere left to go.
    expect(marksAt(path, [96, 39], 'all', [at(all[1])]).map(({ label }) => label)).toEqual(['X']);
  });

  it('plan a maze once, not on every tick of it', () => {
    let asked = 0;
    const collisionMap = { hasFlag: () => ++asked < 0 } as unknown as ReturnType<typeof getCollisionMap>;
    setArenaConfig({ ...sotetsegPlaceholderArena(), collisionMap });
    const path = drawMazePath(mulberry32(5));
    const all = marksAt(path, SOTETSEG_RUNNER_START, 'all');
    expect(asked).toBeGreaterThan(0);
    asked = 0;
    // On the first click, with only those after it left.
    expect(marksAt(path, [all[0].x, all[0].y], 'all')).toEqual(remaining(all, 1));
    expect(asked).toBe(0);
  });

  it('read a maze recorded before the mistakes were', () => {
    setArenaConfig(sotetsegPlaceholderArena());
    const state = {
      encounter: { kind: SOTETSEG_KIND, state: { maze: { path: drawMazePath(mulberry32(5)), wrong: [] } } },
      isAlive: true,
      playerPosition: SOTETSEG_RUNNER_START,
      mechanicsConfig: {},
    } as unknown as SimulationState;
    expect(sotetsegMazeMarks(state)).toEqual([]);
  });

  const run = (from: Coordinate, click: Coordinate) => playerMoveAutopath(from, click, true, SOTETSEG_BOUNDS);

  it.each([
    ['below', SOTETSEG_RUNNER_START],
    ['in the arena', SOTETSEG_TEAM_START],
  ] as const)('show clicks that touch no wrong tile and lose no tick, %s', (_, start) => {
    setArenaConfig(sotetsegPlaceholderArena());
    const random = mulberry32(11);
    const there = (tile: Coordinate): Coordinate => (isInShadowRealm(start) ? toShadowTile(tile) : tile);
    for (let n = 0; n < 60; n++) {
      const arenaPath = drawMazePath(random);
      const path = arenaPath.map(there);
      const safe = new Set(path.map(tileKey));
      const route = createMazeRoutePlanner(path)(start)!;
      const all = marksAt(arenaPath, start, 'all');
      let at: Coordinate = [...start];
      let ticks = 0;
      route.clicks.forEach((click, index) => {
        while (tileKey(at) !== tileKey(click)) {
          // Their numbers stay on the way: what is done goes, and the rest is as it was.
          expect(marksAt(arenaPath, at, 'all')).toEqual(remaining(all, index));
          const { position, stepTiles } = run(at, click);
          for (const tile of stepTiles) if (isOnMaze(toArenaTile(tile))) expect(safe).toContain(tileKey(tile));
          at = position;
          ticks += 1;
        }
      });
      expect(toArenaTile(at)[1]).toBeGreaterThan(MAZE_LAST_Y);
      expect(ticks).toBe(route.ticks);

      let partnerTicks = 0;
      for (at = [...start]; toArenaTile(at)[1] <= MAZE_LAST_Y; partnerTicks++) {
        const [x, y] = mazeStep(toArenaTile(at), arenaPath as Tile[], true);
        at = run(at, there([x, y])).position;
      }
      expect(route.ticks).toBeLessThanOrEqual(partnerTicks);
    }
  });

  it('show a new route from a wrong tile, over as few more as there are', () => {
    setArenaConfig(sotetsegPlaceholderArena());
    const random = mulberry32(12);
    for (let n = 0; n < 20; n++) {
      const path = drawMazePath(random);
      const safe = new Set(path.map(tileKey));
      // Beside an even row's only tile, so the path is one step away.
      const [x, y] = path.find(([, row]) => mazeRow(row) === 6)!;
      const astray: Coordinate = [x + (x > 14 ? -1 : 1), y];
      const route = createMazeRoutePlanner(path)(astray)!;
      expect(marksAt(path, astray, 'all').map(({ label }) => label)).toEqual(route.clicks.map((_, i) => `${i + 1}`));
      let at = astray;
      let wrong = 0;
      for (const click of route.clicks) {
        while (tileKey(at) !== tileKey(click)) {
          const { position, stepTiles } = run(at, click);
          wrong += stepTiles.filter((tile) => isOnMaze(tile) && !safe.has(tileKey(tile))).length;
          at = position;
        }
      }
      expect(wrong).toBe(0);
      expect(at[1]).toBeGreaterThan(MAZE_LAST_Y);
    }
  });
});

describe('where partners stand', () => {
  /** Where `count` partners are once the user has gone `by` a tile and then stood on `tile` for a while. */
  const stands = (count: number, tile: Tile, by: Tile = tile) => {
    const { engine } = fight(2, () => tile, count);
    for (let n = 0; n < 14; n++) engine.advanceTick([by[0], by[1]]);
    const held = new Map<string, number>();
    for (let n = 0; n < 60; n++) {
      engine.advanceTick([tile[0], tile[1]]);
      if (n < 25) continue;
      for (const { id, position } of engine.getState().partners ?? []) {
        const at = JSON.stringify([id, position]);
        held.set(at, (held.get(at) ?? 0) + 1);
      }
    }
    const most = [...held].sort((a, b) => b[1] - a[1]).map(([at]) => JSON.parse(at) as [string, Tile]);
    return Array.from({ length: count }, (_, i) => most.find(([id]) => id === `partner:${i + 1}`)?.[1]);
  };

  it('is on the corners, with one in front of his head in a team of five', () => {
    expect(stands(2, [17, 37])).toEqual([
      [12, 38],
      [13, 43],
    ]);
    expect(stands(4, [18, 38])).toEqual([
      [12, 38],
      [13, 43],
      [18, 42],
      [15, 37],
    ]);
  });

  it('is on the tile left for the user once the user takes theirs', () => {
    expect(stands(2, [12, 38])?.[0]).toEqual([17, 37]);
    expect(stands(4, [15, 37])?.[3]).toEqual([18, 38]);
  });

  it('is kept until the user is on it, and not gone back to', () => {
    const stand = (self: Tile, tile: Tile, held: [number, number] | null, isStill = true) =>
      sotetsegPartnerStands(
        [
          { id: 'partner:1', tile: self },
          { id: 'partner:2', tile: [13, 43] },
        ],
        { tile, isStill },
        new Map(held && [['partner:1', held]]),
      ).get('partner:1');
    // Beside it is not enough once it stands there, but is while it is still on its way, unless the user runs past.
    expect(stand([12, 38], [12, 37], [12, 38])).toEqual([12, 38]);
    expect(stand([14, 30], [12, 37], null)).toEqual([17, 37]);
    expect(stand([14, 30], [12, 37], null, false)).toEqual([12, 38]);
    expect(stand([12, 38], [12, 38], [12, 38])).toEqual([17, 37]);
    expect(stand([17, 37], [14, 30], [17, 37])).toEqual([17, 37]);
    expect(stand([17, 37], [17, 37], [17, 37])).toEqual([12, 38]);
  });

  it("is every tile but the user's in a team of five, whichever the user went to first", () => {
    const corners: readonly [number, number][] = [
      [12, 38],
      [13, 43],
      [18, 42],
      [15, 37],
      [18, 38],
    ];
    const ids = [1, 2, 3, 4].map((slot) => `partner:${slot}`);
    for (const first of corners)
      for (const last of corners) {
        let held: ReadonlyMap<string, [number, number]> = new Map();
        for (const tile of [first, last])
          held = sotetsegPartnerStands(
            ids.map((id) => ({ id, tile: held.get(id) ?? [15, 25] })),
            { tile, isStill: true },
            held,
          );
        expect([...held.values(), last].map(String).sort(), `${first} then ${last}`).toEqual(
          corners.map(String).sort(),
        );
      }
    // As played: in front of his head on the way in, then the first partner's corner.
    const tiles = stands(4, [12, 38], [15, 37]);
    expect(new Set(tiles.map(String))).toEqual(new Set(corners.slice(1).map(String)));
  });
});

describe('his orbs', () => {
  it.each([
    ['range', 1, 7],
    ['range', 12, 7],
    ['magic', 0, 4],
    ['magic', 3, 4],
    ['magic', 4, 5],
    ['magic', 9, 10],
  ] as const)('split into a %s one that takes, over %i tiles, %i ticks', (style, distance, ticks) => {
    expect(sotetsegSplitFlight(style, distance)).toBe(ticks);
    // Whoever watches the projectile reads the same tick off it.
    expect(sotetsegFlightTicks(sotetsegSplitShot(ticks).endDelayCycles)).toBe(ticks);
  });

  it('spend a Vengeance, whose damage stops at a maze like any other', () => {
    const { engine, play } = fight(3, () => [15, 34], 0);
    engine.setBossHp(2003);
    const player = engine['worldState'].getPlayer()!;
    player.combatTimers = { ...player.combatTimers, vengeanceActive: true };
    play(() => !player.combatTimers.vengeanceActive);
    play(() => bossOf(engine).vitals.hp !== 2003, 3);
    expect(bossOf(engine).vitals.hp).toBe(2000);
    play(() => mazeOf(engine) !== undefined, 6);
  });

  it('hit 7 ticks after the shot, and split a tick before that, blocked or not', () => {
    const { ORB, isOrb } = { ORB: SOTETSEG_SPOTS.magicOrb, isOrb: (id: number) => id === 1606 || id === 1607 };
    let [splits, delayed, own] = [0, 0, 0];
    for (let seed = 1; seed <= 4; seed++) {
      // As far from him as he still attacks, for flights of many lengths.
      const { engine, play, hitsOn } = fight(seed, () => [15, 28], 4);
      const flights: { on: number; to: string; own: boolean; style: string; lands: number }[] = [];
      let before = playersOf(engine);
      play(() => {
        const { currentTick } = engine.getState();
        for (const { projectiles, graphics } of visualsOf(engine))
          for (const { spotAnimId, target, endDelayCycles, sourcePosition } of projectiles) {
            if (!isOrb(spotAnimId) || target.kind !== 'actor') continue;
            const style = spotAnimId === ORB ? 'magic' : 'ranged';
            const lands = currentTick + sotetsegFlightTicks(endDelayCycles);
            const isOwn = endDelayCycles === 203;
            flights.push({ on: currentTick, to: target.actorId, own: isOwn, style, lands });
            // Only a magic one bursts, on whoever it is for, as it arrives.
            expect(graphics).toEqual(
              style === 'magic'
                ? [
                    {
                      spotAnimId: 131,
                      target: { kind: 'attached', actorId: target.actorId },
                      delayCycles: endDelayCycles,
                      height: isOwn ? 124 : 96,
                    },
                  ]
                : [],
            );
            if (isOwn) {
              own += 1;
              continue;
            }
            splits += 1;
            const shot = flights.find((flight) => flight.own && flight.on === currentTick - 6)!;
            const from = before.find(({ id }) => id === shot.to)!.position;
            const to = before.find(({ id }) => id === target.actorId)!.position;
            expect(sourcePosition).toEqual([from[0] + 0.5, from[1] + 0.5]);
            const distance = Math.max(Math.abs(from[0] - to[0]), Math.abs(from[1] - to[1]));
            const next = flights.find((flight) => flight.own && flight.on === currentTick - 1);
            const isNext = next?.to === target.actorId;
            const flight = style === 'magic' ? Math.max(4, distance + 1) : 7;
            expect(lands - currentTick, `seed ${seed}, tick ${currentTick}`).toBe(
              isNext ? Math.max(8, flight) : flight,
            );
            // Two ticks after the next one.
            if (isNext && flight <= 8) expect(lands).toBe(next!.lands + 2);
            delayed += Number(isNext);
          }
        before = playersOf(engine);
        return currentTick >= 100;
      });
      const hits = [...hitsOn('Sotetseg magic orb'), ...hitsOn('Sotetseg ranged orb')].map(
        ({ tick, targetId, source }) => `${tick} ${targetId} ${source?.split(' ')[1]}`,
      );
      expect(hits.sort(), `seed ${seed}`).toEqual(
        flights
          .filter(({ lands }) => lands <= 100)
          .map(({ lands, to, style }) => `${lands} ${to} ${style}`)
          .sort(),
      );
    }
    expect(own).toBeGreaterThan(40);
    expect(splits).toBeGreaterThan(60);
    expect(delayed).toBeGreaterThan(3);
  });

  it('are prayed against by teammates, his own and what they split into alike', () => {
    let [seen, wrong] = [0, 0];
    for (let seed = 1; seed <= 4; seed++) {
      const { play, engine, hitsOn } = fight(seed, () => [17, 37], 4);
      play(() => engine.getState().currentTick >= 100);
      const hits = [...hitsOn('Sotetseg magic orb'), ...hitsOn('Sotetseg ranged orb')].filter(
        ({ targetId }) => targetId !== PLAYER_ACTOR_ID,
      );
      for (const hit of hits) {
        // Two styles on one tick cannot both be blocked.
        const isClash = hits.some(
          (other) => other.tick === hit.tick && other.targetId === hit.targetId && other.source !== hit.source,
        );
        if (isClash) continue;
        seen += 1;
        wrong += Number(!hit.prayedCorrectly);
      }
    }
    expect(seen).toBeGreaterThan(70);
    expect(wrong).toBe(0);
  });

  it('are heard as they leave, as they split, and as what they split into arrives', () => {
    const { engine, play } = fight(4, () => [15, 28], 2);
    const sounds: { tick: number; sound?: string; delayCycles?: number }[] = [];
    play(() => {
      const { currentTick: tick } = engine.getState();
      if (sounds.at(-1)?.tick !== tick)
        for (const { type, sound, delayCycles } of eventsOf(engine))
          if (type === SOTETSEG_SOUND_EVENT) sounds.push({ tick, sound, delayCycles });
      return tick >= 15;
    });
    const named = (name: string) => sounds.filter(({ sound }) => sound === name).map(({ tick }) => tick);
    expect(named('orb')).toEqual([6, 11]);
    expect(named('orbHit')).toEqual([12]);
    expect(named('splitMagicHit')).toEqual([12]);
    // It carries its own flight, so nothing more is sent as it arrives.
    expect(sounds.find(({ sound }) => sound === 'splitRangedHit')).toMatchObject({
      tick: 12,
      delayCycles: expect.any(Number),
    });
    const heard = sotetsegAudioRules[SOTETSEG_SOUND_EVENT].resolve;
    if (typeof heard !== 'function') throw new Error('not a rule');
    const event = { type: SOTETSEG_SOUND_EVENT, tick: 1, eventId: 1, position: [1, 2] };
    expect(heard({ ...event, sound: 'orb' } as never)).toMatchObject({
      sound: { id: 3539, range: 10, delayCycles: 10 },
      position: [1, 2],
    });
    expect(heard({ ...event, sound: 'splitMagicHit', delayCycles: 126 } as never)).toMatchObject({
      sound: { id: 3996, range: 4, delayCycles: 126 },
    });
    expect(heard({ ...event, position: undefined, sound: 'teleport' } as never)).toMatchObject({ sound: { id: 3963 } });
  });
});

describe('the runner', () => {
  it('and the others are out of sight of each other', () => {
    const seen = new Map<string, readonly string[]>();
    for (let seed = 1; seed <= 12 && seen.size < 3; seed++) {
      const { engine, play } = fight(seed);
      engine.setBossHp(2000);
      play(() => mazeOf(engine) !== undefined);
      const { encounter, partners, currentTick } = engine.getState();
      const hidden = (partners ?? []).filter((partner) => !isPartnerPresentAt(partner, currentTick * 30, encounter));
      seen.set(
        mazeOf(engine)!.runnerId,
        hidden.map(({ id }) => id),
      );
    }
    expect(Object.fromEntries(seen)).toEqual({
      [PLAYER_ACTOR_ID]: ['partner:1', 'partner:2'],
      'partner:1': ['partner:1'],
      'partner:2': ['partner:2'],
    });
  });
});

describe('the default team', () => {
  it('is two teammates until the player saves another choice, nobody included', () => {
    expect(offeredPartners(SOTETSEG_KIND).map(({ slot }) => slot)).toEqual([1, 2]);
    expect(offeredPartners(SOTETSEG_KIND, [])).toEqual([]);
    expect(offeredPartners('xarpus')).toEqual([]);
  });
});

describe('the raid scale', () => {
  const { defaultMechanicsConfig, routeQuery } = SOTETSEG_CONTROLS;

  it('is 3 until another is chosen, and only another is in the link', () => {
    expect(defaultMechanicsConfig[RAID_SCALE_KEY]).toBe('3');
    expect(routeQuery!.write(defaultMechanicsConfig)).toBe('');
    expect(routeQuery!.write({ ...defaultMechanicsConfig, [RAID_SCALE_KEY]: '5' })).toBe('scale=5');
  });
});

describe('the death ball', () => {
  it('is shared by everyone beside its target', () => {
    const { engine, play, hitsOn } = fight(5, () => [15, 37]);
    play(() => hitsOn('Sotetseg death ball').length > 0, 300);
    // It bursts on each of them.
    const bursts = visualsOf(engine).flatMap(({ graphics }) => graphics);
    expect(bursts.filter(({ spotAnimId }) => spotAnimId === SOTETSEG_SPOTS.ballImpact)).toMatchObject(
      playersOf(engine).map(({ id }) => ({ target: { kind: 'attached', actorId: id } })),
    );
    const hits = hitsOn('Sotetseg death ball');
    expect(hits.map(({ baseDamage }) => baseDamage)).toEqual([23, 23, 23]);
  });

  // Players alive, players sharing, and what each lost (docs/encounters/sotetseg-facts-spec.md, B2).
  it.each([
    [1, 1, 70],
    [2, 2, 35],
    [3, 3, 23],
    [4, 4, 17],
    [3, 2, 52],
    [4, 3, 31],
  ])('with %i alive and %i sharing does %i to each, as recorded', (alive, sharing, each) => {
    expect(sotetsegBallShare(alive, sharing)).toBe(each);
  });
});

describe('his attacks', () => {
  /** What the user's hits from `source` did, with an Elysian spirit shield on. */
  const withElysian = (source: string, count: number) => {
    const { engine, play, hitsOn } = fight(3, () => [15, 37]);
    engine['player']().equipment.shield = 12817;
    const mine = () =>
      hitsOn(source).filter(({ targetId, baseDamage }) => targetId === PLAYER_ACTOR_ID && baseDamage > 3);
    play(() => mine().length >= count, 900);
    return mine();
  };

  it('are softened by the Elysian spirit shield, orbs and the ball alike', () => {
    const balls = withElysian('Sotetseg death ball', 5);
    for (const { effectiveDamage } of balls) expect([17, 23]).toContain(effectiveDamage);
    expect(balls.some(({ effectiveDamage }) => effectiveDamage === 17)).toBe(true);

    const orbs = withElysian('Sotetseg magic orb', 6);
    for (const { baseDamage, effectiveDamage } of orbs)
      expect([baseDamage, Math.floor(baseDamage * 0.75)]).toContain(effectiveDamage);
    expect(orbs.some(({ baseDamage, effectiveDamage }) => effectiveDamage < baseDamage)).toBe(true);
  });

  it('never miss with an orb: unblocked, each hits for 0 to 50 and turns protection prayers off for 5 ticks', () => {
    const { engine, play, hitsOn } = fight(4, () => [15, 30], 0);
    // More than enough for anything that rolls accuracy to miss.
    const { stats } = engine['worldState'].getPlayer()!;
    for (const stat of [stats.defence, stats.magic]) stat.current = 5000;
    const orbs = () => hitsOn('Sotetseg magic orb');
    let landed = 0;
    play(() => {
      if (orbs().length > landed) {
        landed = orbs().length;
        expect(engine['user'].protectionPrayersDisabledUntilTick - engine.currentTick).toBe(5);
      }
      return landed >= 150;
    }, 1200);
    const rolls = orbs().map(({ baseDamage }) => baseDamage);
    expect(Math.min(...rolls)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...rolls)).toBeGreaterThan(45);
    expect(Math.max(...rolls)).toBeLessThanOrEqual(50);
    expect(rolls.filter((roll) => roll === 0).length).toBeLessThan(15);
  });

  describe('reach 10 tiles', () => {
    /** His own shots in 120 ticks, with the user held on `user` and one teammate, if any, on `other`. */
    const shotsAt = (user: Tile, other: Tile | null, seed = 2) => {
      const { engine } = fight(seed, undefined, other === null ? 0 : 1);
      const shots: { tick: number; to: string; isBall: boolean }[] = [];
      /** The ticks he was due on and turned to someone without attacking. */
      const waits: { tick: number; seen: string | null }[] = [];
      let due = 6;
      for (let n = 0; n < 120; n++) {
        place(engine, PLAYER_ACTOR_ID, user);
        if (other !== null) place(engine, 'partner:1', other);
        engine.advanceTick([user[0], user[1]]);
        const { currentTick: tick } = engine;
        const own = visualsOf(engine).flatMap(({ projectiles }) =>
          projectiles.flatMap(({ target, endDelayCycles }) =>
            target.kind === 'actor' && (endDelayCycles === 203 || endDelayCycles === 480)
              ? [{ tick, to: target.actorId as string, isBall: endDelayCycles === 480 }]
              : [],
          ),
        );
        shots.push(...own);
        if (own.length > 0) due = tick + (own[0].isBall ? 10 : 5);
        else if (tick >= due) waits.push({ tick, seen: bossOf(engine).combat.targetId });
      }
      return { shots, waits };
    };

    it('and no further: 10 away is attacked on time, 11 never', () => {
      const near = shotsAt([15, 28], null);
      expect(near.waits).toEqual([]);
      expect(near.shots[0].tick).toBe(6);
      const far = shotsAt([15, 27], null);
      expect(far.shots).toEqual([]);
      expect(far.waits).toHaveLength(115);
    });

    it('and a pick out of reach costs him a tick, for orbs and the ball alike', () => {
      const [late, balls] = [new Set<number>(), new Set<number>()];
      for (let seed = 1; seed <= 6; seed++) {
        const { shots, waits } = shotsAt([15, 27], [15, 28], seed);
        expect(shots.every(({ to }) => to === 'partner:1')).toBe(true);
        // It is the one out of reach he turned to.
        expect(waits.every(({ seen }) => seen === PLAYER_ACTOR_ID)).toBe(true);
        expect(waits.length).toBeGreaterThan(5);
        late.add(shots[0].tick - 6);
        shots.forEach(({ tick, isBall }, index) => {
          if (isBall) balls.add(tick - shots[index - 1].tick - 5);
        });
      }
      expect(Math.min(...late)).toBe(0);
      expect(Math.max(...late)).toBeGreaterThan(0);
      expect(Math.max(...balls)).toBeGreaterThan(0);
    });
  });

  it('heal nobody by a blood spell', () => {
    expect(bossOf(fight(4).engine).immuneToLifeLeech).toBe(true);
  });

  it('are on the attack timer, except in a maze', () => {
    const { engine, play } = fight(4);
    const timer = () => engine.getState().npcs.find(({ id }) => id === 'sotetseg')?.attackTimer;
    engine.advanceTick([15, 20]);
    expect(timer()).toEqual({ nextAttackTick: 6, attackSpeed: 5 });
    engine.setBossHp(2000);
    play(() => mazeOf(engine) !== undefined);
    expect(timer()).toBeUndefined();
  });
});

describe('his body', () => {
  it('is walked around, by the user and teammates alike', () => {
    const inside = ([x, y]: readonly [number, number]) => x >= 13 && x <= 17 && y >= 38 && y <= 42;
    const corners: Tile[] = [
      [15, 37],
      [15, 43],
      [12, 40],
      [18, 40],
      [15, 40],
    ];
    const { engine } = fight(6, undefined, 4);
    const visited = new Set<string>();
    for (let n = 0; n < 200; n++) {
      const [x, y] = corners[Math.floor(n / 12) % corners.length];
      engine.advanceTick([x, y]);
      visited.add(`${engine.playerPosition}`);
      for (const { alive, movementPath, position } of engine['worldState'].getPlayers())
        if (alive) expect([...movementPath, position].filter(inside), `tick ${n}`).toEqual([]);
    }
    for (const tile of ['15,37', '15,43', '12,40', '18,40']) expect(visited).toContain(tile);
  });
});

describe('the opening', () => {
  // The bow's range is in the item stats.
  it.skipIf(skipWithoutRealCache('pinned'))('is a bow shot on the run, then the Elder maul', async () => {
    const { engine } = fight(7, undefined, 2, (await loadCacheLoaders('pinned')).objTypeLoader);
    const worn: Record<number, (number | null | undefined)[]> = {};
    const shots: [number, number][] = [];
    for (let n = 0; n < 12; n++) {
      engine.advanceTick([15, 20]);
      const { currentTick } = engine.getState();
      const { equipment, position } = engine['worldState'].getPlayers().find(({ id }) => id === 'partner:1')!;
      worn[currentTick] = [equipment.weapon, equipment.cape, equipment.body, equipment.head];
      for (const event of engine.getLastTickEvents())
        if (event.type === 'attack_started' && 'sourceId' in event && event.sourceId === 'partner:1')
          shots.push([currentTick, position[1]]);
    }
    expect(shots[0]).toEqual([4, 28]);
    // The recorded team, a tick later off the mark, first hits on ticks 10 and 11.
    expect([9, 10]).toContain(shots[1]?.[0]);
    expect(worn[5]).toEqual([20997, 28955, 13072, 11664]);
    expect(worn[6]).toEqual([21003, 24224, 13072, 11664]);
    expect(worn[7]).toEqual([21003, 24224, 30779, 11664]);
    expect(worn[8]).toEqual([21003, 24224, 30779, 28254]);
  });
});

describe('a maze start', () => {
  it.each([
    ['run', true],
    ['follow', false],
  ])('sends the team in at once, the user always to "%s"', (role, isRunner) => {
    for (let seed = 1; seed <= 6; seed++) {
      const { engine, play } = fight(seed, sprint, 2, null, {
        [SOTETSEG_START_KEY]: 'maze',
        [SOTETSEG_MAZE_ROLE_KEY]: role,
        infiniteHealth: true,
      });
      expect(engine.playerPosition).toEqual([17, 37]);
      play(() => mazeOf(engine) !== undefined, 6);
      expect(mazeOf(engine)!.runnerId === PLAYER_ACTOR_ID, `seed ${seed}`).toBe(isRunner);
      expect(isInShadowRealm(engine.playerPosition)).toBe(isRunner);
      play(() => mazeOf(engine) === undefined);
      expect(engine.getState().npcs.some(({ id }) => id === 'sotetseg')).toBe(true);
    }
  });
});

describe('a link', () => {
  const { defaultMechanicsConfig, routeQuery } = SOTETSEG_CONTROLS;

  it.each(['runner', 'follower'])('to the maze says who runs it: %s', (role) => {
    const query = `phase=maze&maze-role=${role}`;
    const read = routeQuery!.read(new URLSearchParams(query));
    expect(read).toMatchObject({ [SOTETSEG_MAZE_ROLE_KEY]: role === 'runner' ? 'run' : 'follow' });
    expect(routeQuery!.write({ ...defaultMechanicsConfig, ...read })).toBe(query);
  });
});

describe('a practice jump', () => {
  it.each([PLAYER_ACTOR_ID, 'partner'])('breaks off a maze and brings its runner back (%s)', (runs) => {
    const { engine, play } = fight(4, undefined, 2, null, {
      [SOTETSEG_MAZE_ROLE_KEY]: runs === PLAYER_ACTOR_ID ? 'run' : 'follow',
    });
    engine.setBossHp(2000);
    play(() => mazeOf(engine) !== undefined);
    const opening = SOTETSEG_CONTROLS.bossHpPresets!.find(({ phase }) => phase === 'opening')!;
    expect(engine.applyBossHpPreset(opening.hp, opening.phase)).toBe(true);
    engine.advanceTick([...engine.playerPosition]);
    expect(mazeOf(engine)).toBeUndefined();
    const { playerPosition, partners = [] } = engine.getState();
    expect([playerPosition, ...partners.map(({ position }) => position)].some(isInShadowRealm)).toBe(false);
    expect(engine['worldState'].getNpc('sotetseg')).not.toHaveProperty('untargetable');
  });

  it('ends the wait for a runner in the portal', () => {
    const { engine, play } = fight(3, sprint, 0, null, { infiniteHealth: true, [SOTETSEG_MAZE_ROLE_KEY]: 'run' });
    engine.setBossHp(2000);
    play(() => mazeOf(engine) !== undefined);
    play(() => engine.playerPosition[1] === 41);
    engine.applyBossHpPreset(3000, 'opening');
    engine.advanceTick([10, 25]);
    expect(engine.playerPosition).toEqual([10, 19]);
    engine.advanceTick([10, 25]);
    expect(engine.playerPosition).toEqual([10, 21]);
  });

  it('takes the ball in the air with it, for the teammates too', () => {
    const { engine } = fight(3);
    const ballIsUp = () => engine['encounter']['ball' as never] !== null;
    for (let n = 0; n < 200 && !ballIsUp(); n++) {
      engine.setBossHp(3000);
      engine.advanceTick([17, 37]);
    }
    expect(ballIsUp()).toBe(true);
    for (let n = 0; n < 6; n++) engine.advanceTick([17, 37]);
    expect(stateOf(engine)).not.toHaveProperty('cueCutBeforeTick');
    engine.applyBossHpPreset(3000, 'opening');
    // And off the screen: nothing sent out before the next tick is drawn any more.
    expect(stateOf(engine).cueCutBeforeTick).toBe(engine.getState().currentTick + 1);
    for (let n = 0; n < 4; n++) engine.advanceTick([17, 37]);
    expect(engine.getState().partners!.map(({ position }) => position)).not.toContainEqual([15, 37]);
  });

  it('starts each maze from its own chip, in any order', () => {
    const { engine, play } = fight(4, sprint);
    const jump = (phase: string) => {
      const chip = SOTETSEG_CONTROLS.bossHpPresets!.find((preset) => preset.phase === phase)!;
      expect(engine.applyBossHpPreset(chip.hp, chip.phase)).toBe(true);
    };
    const phaseNow = () => {
      const { encounter } = engine.getState();
      return encounter.kind === SOTETSEG_KIND ? encounter.state.phase : null;
    };
    for (const [phase, during] of [
      ['second-maze', 3],
      ['first-maze', 2],
      ['second-maze', 3],
    ] as const) {
      jump(phase);
      play(() => mazeOf(engine) !== undefined, 8);
      expect(phaseNow(), phase).toBe(during);
      play(() => mazeOf(engine) === undefined);
    }
    jump('opening');
    engine.advanceTick([15, 20]);
    expect([phaseNow(), engine['worldState'].getNpc('sotetseg')!.vitals.hp > 2700]).toEqual([1, true]);
  });
});

/** A hit of 30 on him, landing on the next tick. */
const hitHim = (engine: SimulationEngine, hit: Partial<TestPendingHitDraft> = {}) =>
  enqueueEnginePendingHit(engine, {
    sourceId: PLAYER_ACTOR_ID,
    targetId: 'sotetseg',
    style: 'range',
    attackKind: 'range_arrow',
    rolledDamage: 30,
    accuracySucceeded: true,
    launchTick: engine.currentTick,
    impactTick: engine.currentTick + 1,
    sourceDeathPolicy: 'persist',
    ...hit,
  });
const damageShown = (engine: SimulationEngine) =>
  engine
    .getLastTickEvents()
    .flatMap((event) => (event.type === 'hitsplat_spawned' && event.targetId === 'sotetseg' ? [event.amount] : []));

describe('his hitpoints at a maze', () => {
  it.each([
    ['3', 2000, 1000],
    ['4', 2333, 1166],
    ['5', 2666, 1333],
  ])('stop a hit at two thirds and at one third, at scale %s', (scale, first, second) => {
    const { engine, play } = fight(3, sprint, 0, null, { infiniteHealth: true, [RAID_SCALE_KEY]: scale });
    engine.advanceTick([...engine.playerPosition]);
    for (const [at, phase] of [
      [first, 2],
      [second, 3],
    ]) {
      engine.setBossHp(at + 10);
      for (let n = 0; n < 3; n++) hitHim(engine);
      engine.advanceTick([...engine.playerPosition]);
      expect(damageShown(engine)).toEqual([10, 0, 0]);
      expect(bossOf(engine).vitals.hp).toBe(at);
      expect(stateOf(engine)).toMatchObject({ phase, summons: { startedOn: engine.currentTick } });
      // Nor does anything until it is over.
      play(() => {
        if (stateOf(engine).summons === undefined && mazeOf(engine) === undefined) return true;
        expect(bossOf(engine).vitals.hp).toBe(at);
        hitHim(engine);
        return false;
      });
      // He can be hurt again on the very tick that ends it.
      expect(bossOf(engine).vitals.hp).toBeLessThan(at);
    }
    engine.setBossHp(20);
    hitHim(engine);
    engine.advanceTick([...engine.playerPosition]);
    expect(bossOf(engine).alive).toBe(false);
  });

  it('stop nothing while they are held: a whole hit beside a maze, his partners’ too, and one maze at its mark', () => {
    const held = { infiniteHealth: true, infiniteBossHealth: true };
    const { engine, play } = fight(3, sprint, 2, null, held);
    engine.advanceTick([...engine.playerPosition]);
    engine.setBossHp(2005);
    hitHim(engine);
    engine.advanceTick([...engine.playerPosition]);
    expect(damageShown(engine).some((amount) => Number(amount) > 5)).toBe(true);
    play(() => engine.getDamageHistory().some((hit) => hit.source === 'PartnerAttack' && hit.effectiveDamage > 5));
    expect(bossOf(engine).vitals.hp).toBe(2005);
    expect(stateOf(engine)).toMatchObject({ phase: 1 });

    engine.setBossHp(2000);
    play(() => mazeOf(engine) !== undefined);
    play(() => mazeOf(engine) === undefined);
    for (let n = 0; n < 40; n++) engine.advanceTick([...engine.playerPosition]);
    expect(mazeOf(engine)).toBeUndefined();
    expect(stateOf(engine)).toMatchObject({ phase: 2 });
    expect(bossOf(engine).vitals.hp).toBe(2000);
  });

  it("stop a thrall's hit too, and one on the tick a practice change owes a maze", () => {
    const { engine } = fight(3, undefined, 0);
    const world = engine['worldState'];
    const variant = THRALL_VARIANTS[0];
    const thrall = createThrallActor({ variant, position: [14, 20], tick: 0, durationTicks: 500, ownerId: 'player' });
    world.registerNpc(thrall);
    engine.advanceTick([...engine.playerPosition]);
    engine.setBossHp(2001);
    hitHim(engine, { sourceId: thrall.id, creditedToId: PLAYER_ACTOR_ID, rolledDamage: 3 });
    engine.advanceTick([...engine.playerPosition]);
    expect([bossOf(engine).vitals.hp, stateOf(engine).phase]).toEqual([2000, 2]);

    const { engine: other } = fight(3, undefined, 0);
    other.advanceTick([...other.playerPosition]);
    other.setBossHp(500);
    hitHim(other);
    other.advanceTick([...other.playerPosition]);
    // Straight below the second, which skips the first.
    expect([bossOf(other).vitals.hp, stateOf(other).phase]).toEqual([500, 3]);
  });

  it('are his Defence back at a maze and after a practice jump', () => {
    const { engine, play } = fight(3, undefined, 0);
    const defence = () => bossOf(engine).formulaStats!.levels.defence - (bossOf(engine).debuffs?.defenceDrain ?? 0);
    engine.advanceTick([...engine.playerPosition]);
    const maul = { postHitEffects: [{ effect: 'drain_defence', percent: 35 } as const] };
    engine.setBossHp(2010);
    // Cut to 10, it drains all the same.
    hitHim(engine, maul);
    engine.advanceTick([...engine.playerPosition]);
    expect([damageShown(engine), defence()]).toEqual([[10], 130]);
    play(() => mazeOf(engine) !== undefined, 4);
    expect(defence()).toBe(200);

    engine.applyBossHpPreset(3000, 'opening');
    engine.advanceTick([...engine.playerPosition]);
    hitHim(engine, maul);
    engine.advanceTick([...engine.playerPosition]);
    expect(defence()).toBe(130);
    engine.applyBossHpPreset(3000, 'opening');
    expect(defence()).toBe(200);
  });

  it('set to 0 in a maze end the fight and bring the runner back', () => {
    const { engine, play } = fight(3, undefined, 0);
    engine.setBossHp(2000);
    play(() => mazeOf(engine) !== undefined);
    engine.setBossHp(0);
    for (let n = 0; n < 6; n++) engine.advanceTick([...engine.playerPosition]);
    expect(mazeOf(engine)).toBeUndefined();
    expect(engine.playerPosition).toEqual([10, 19]);
    expect(engine.getState().encounterOutcome.phase).toBe('victory');
  });

  it('are left alone by a burn during a maze', () => {
    const { engine, play } = fight(3, undefined, 0);
    const burn = () => {
      const boss = bossOf(engine);
      const stack = { sourceId: PLAYER_ACTOR_ID, origin: 'special-attack', severity: 'strong', pulses: 9 } as const;
      return layBurnStack({ target: boss, tick: engine.currentTick, ...stack });
    };
    engine.advanceTick([...engine.playerPosition]);
    engine.setBossHp(2000);
    expect(burn()).toBe(true);
    play(() => stateOf(engine).summons !== undefined, 2);
    expect(burn()).toBe(true);
    const { hp } = bossOf(engine).vitals;
    for (let n = 0; n < 12; n++) engine.advanceTick([...engine.playerPosition]);
    expect(mazeOf(engine)).toBeDefined();
    expect(bossOf(engine).vitals.hp).toBe(hp);
  });
});

describe('a setup edit before the first tick', () => {
  const open = (scale: string) =>
    fight(3, undefined, 2, null, { infiniteHealth: true, [RAID_SCALE_KEY]: scale }).engine;
  const setup = { infiniteHealth: true, [RAID_SCALE_KEY]: '5' };
  const play = (engine: SimulationEngine) =>
    Array.from({ length: 12 }, () => {
      engine.advanceTick([...engine.playerPosition]);
      const { encounter, npcs, partners } = engine.getState();
      return { encounter, npcs, tiles: partners?.map(({ position }) => position) };
    });

  it.each(['a practice jump', 'a kill'])('opens the fight as if there had been no %s', (what) => {
    const engine = open('3');
    if (what === 'a kill') engine.setBossHp(0);
    else engine.applyBossHpPreset(1000, 'second-maze');
    expect(engine.setMechanicsConfig(setup)).toBe(true);
    expect(stateOf(engine)).not.toHaveProperty('cueCutBeforeTick');
    expect(stateOf(engine).phase).toBe(1);
    const untouched = open('3');
    untouched.setMechanicsConfig(setup);
    expect(play(engine)).toEqual(play(untouched));
    expect(engine.getState().encounterOutcome.phase).toBe('active');
    expect(bossOf(engine).vitals.maxHp).toBe(4000);
  });
});

describe('a lone player', () => {
  /** Plays both mazes and lists what each tick of them showed and did. */
  const runBoth = (seed: number, walk = sprint) => {
    const { engine, play } = fight(seed, walk, 0);
    const graphics: number[] = [];
    const starts: number[] = [];
    const seen: {
      tick: number;
      below: boolean;
      middle: Tile | null;
      tornadoes: number;
      tile: Tile;
      sounds: string[];
      maze: SotetsegMaze;
    }[] = [];
    for (const share of SOTETSEG_MAZE_SHARES) {
      engine.setBossHp(sotetsegHpAt(3000, share));
      let started = false;
      let last = -1;
      play(() => {
        const { maze, below } = stateOf(engine);
        const { currentTick } = engine.getState();
        if (maze && !started) starts.push(maze.startedOn);
        started ||= maze !== undefined;
        if (currentTick === last) return started && maze === undefined;
        last = currentTick;
        const events = eventsOf(engine);
        if (events.some(({ spotAnimId }) => spotAnimId === SOTETSEG_SPOTS.runnerChip)) graphics.push(currentTick);
        if (maze) {
          const [tornado, ...others] = tornadoesOf(engine);
          for (const { position } of others) expect(position).toEqual(tornado.position);
          seen.push({
            tick: currentTick,
            below: below !== undefined,
            middle: tornado ? [tornado.position[0] + 1, tornado.position[1] + 1] : null,
            tornadoes: tornado ? 1 + others.length : 0,
            tile: engine.playerPosition,
            sounds: events.flatMap(({ sound }) => sound ?? []),
            maze,
          });
        }
        return started && maze === undefined;
      });
    }
    const hits = (source: string) => engine.getState().damageHistory.filter((hit) => hit.source === source);
    return { graphics, starts, seen, hits };
  };

  it('is hurt below on a 7-tick clock that runs on between mazes, 2 ticks after its graphic', () => {
    const { graphics, hits, starts } = runBoth(3);
    // In both mazes, which start at different places on the clock.
    expect((starts[1] - starts[0]) % 7).not.toBe(0);
    for (const start of starts) expect(graphics.some((tick) => tick >= start && tick < start + 14)).toBe(true);
    expect(new Set(graphics.map((tick) => (tick - graphics[0]) % 7))).toEqual(new Set([0]));
    const hurt = hits('Shadow Realm').map(({ tick }) => tick);
    expect(hurt.length).toBeGreaterThan(1);
    for (const tick of hurt) expect(graphics).toContain(tick - 2);
  });

  it('is hurt by a wrong tile above and by none below', () => {
    const { hits, seen } = runBoth(3, straightThrough);
    const noted = seen.flatMap(({ maze }) => maze.mistakes ?? []);
    expect(new Set(noted.map(isInShadowRealm))).toEqual(new Set([true, false]));
    const back = new Set(seen.flatMap(({ tick, below }) => (below ? [] : [tick])));
    const hurt = hits('Sotetseg maze');
    expect(hurt.length).toBeGreaterThan(0);
    for (const { tick } of hurt) expect(back).toContain(tick);
    for (const { below, sounds } of seen) if (below) expect(sounds).not.toContain('wrongTile');
  });

  it('comes back to where a team starts and has the arena to cross, with nothing glowing there', () => {
    const { seen, hits } = runBoth(3);
    for (const number of [1, 2]) {
      const ticks = seen.filter(
        ({ maze }) => maze.startedOn === [...new Set(seen.map((s) => s.maze.startedOn))][number - 1],
      );
      const back = ticks.findIndex(({ below }) => !below);
      expect(ticks[back].tile).toEqual([10, 19]);
      // It goes on until a look after they are past the maze.
      expect(ticks.at(-1)!.tile[1]).toBeGreaterThan(MAZE_LAST_Y);
      for (const { below, maze, tornadoes } of ticks) {
        if (below) expect(tornadoes).toBe(0);
        else expect(maze.lit).toBeNull();
      }
      // One tornado in the first maze and two in the second.
      expect(Math.max(...ticks.map(({ tornadoes }) => tornadoes))).toBe(number);
    }
    expect(hits('Sotetseg maze')).toEqual([]);
  });

  it('is followed by a tornado three tiles wide whose middle takes the path a tile a tick', () => {
    const { seen } = runBoth(3);
    let steps = 0;
    seen.forEach(({ middle, maze }, index) => {
      if (middle === null) return;
      const before = seen[index - 1]?.middle ?? null;
      const at = maze.path.findIndex((tile) => String(tile) === String(middle));
      expect(at).toBe(before === null ? 0 : maze.path.findIndex((tile) => String(tile) === String(before)) + 1);
      steps += Number(at > 0);
    });
    expect(steps).toBeGreaterThan(6);
  });
});

describe('the tornado', () => {
  /** A team of five in maze `number`, all but the runner held on the tiles `tileOf` gives, until it strikes. */
  const strike = (seed: number, number: 1 | 2, tileOf: (index: number, path: SotetsegMaze['path']) => Tile) => {
    const { engine } = fight(seed, undefined, 4, null, {
      infiniteHealth: true,
      [SOTETSEG_MAZE_ROLE_KEY]: 'follow',
    });
    engine.setBossHp(number === 1 ? 2000 : 1000);
    const middles = new Map<number, Tile>();
    const hits = () => engine.getState().damageHistory.filter(({ source }) => source === 'Sotetseg tornado');
    for (let n = 0; n < 60; n++) {
      engine.advanceTick([...engine.playerPosition]);
      const maze = mazeOf(engine);
      if (!maze) continue;
      const followers = playersOf(engine).filter(({ id }) => id !== maze.runnerId);
      followers.forEach(({ id }, index) => {
        engine['worldState'].getPlayerById(id)!.vitals.hp = 99;
        place(engine, id, tileOf(index, maze.path));
      });
      const { currentTick } = engine.getState();
      const [tornado] = tornadoesOf(engine);
      const hums = eventsOf(engine).filter(({ sound }) => sound === 'tornado');
      if (tornado) {
        const middle: Tile = [tornado.position[0] + 1, tornado.position[1] + 1];
        // Not on the tick it appears, and from then on where it goes on that tick, back to the start included.
        expect(hums.map(({ position }) => position)).toEqual(middles.size === 0 ? [] : [middle]);
        middles.set(currentTick, middle);
      } else expect(hums).toEqual([]);
      const [first] = hits();
      if (first && currentTick >= first.tick + 2) return { hits: hits(), middles, path: maze.path, on: first.tick };
    }
    throw new Error('it never struck');
  };
  const at = (path: SotetsegMaze['path'], index: number): Tile => [path[index][0], path[index][1]];

  it.each([1, 2] as const)('strikes one of those on it and splashes the others near that one: maze %i', (number) => {
    const struck = new Set<string>();
    for (let seed = 1; seed <= 6; seed++) {
      // Two on one tile, one three tiles off and one four.
      const { hits, on } = strike(seed, number, (index, path) => {
        const [x, y] = at(path, 8);
        return index < 2 ? [x, y] : [x, y + index + 1];
      });
      const blows = hits.filter(({ tick, baseDamage }) => tick === on && baseDamage === 44);
      const splashes = hits.filter(({ tick, baseDamage }) => tick === on && baseDamage !== 44);
      expect(blows).toHaveLength(number);
      // The other one on the tile and the one three off, for each of them.
      expect(splashes).toHaveLength(2 * number);
      // At 99 hitpoints, and the same for both tornadoes.
      expect([14, 19]).toContain(splashes[0].baseDamage);
      expect(new Set(splashes.map(({ baseDamage }) => baseDamage)).size).toBe(1);
      expect(new Set(hits.map(({ targetId }) => targetId)).size).toBe(3);
      for (const { targetId } of blows) struck.add(targetId);
    }
    expect(struck.size).toBeGreaterThan(1);
  });

  // Recorded splashes of one tornado, by the hitpoints before them (docs/encounters/sotetseg-facts-spec.md).
  it.each([
    [67, 13],
    [99, 14],
    [76, 18],
    [61, 18],
    [99, 19],
  ])('splashes someone at %i hitpoints for %i, among others', (hp, taken) => {
    expect(SOTETSEG_TORNADO_SPLASHES.map((base) => sotetsegTornadoSplash(base, hp))).toContain(taken);
  });

  it('is back at the start of the path a tick after it struck, and leaves it on the next', () => {
    const { middles, path, on } = strike(2, 1, (_, tiles) => at(tiles, 8));
    expect(middles.get(on - 1)).not.toEqual(at(path, 0));
    expect(middles.get(on + 1)).toEqual(at(path, 0));
    expect(middles.get(on + 2)).toEqual(at(path, 1));
  });
});

describe('the way out', () => {
  it.each([
    [2, [11, 39]],
    [0, [10, 19]],
  ])('is straight ahead, two ticks in front of the portal and one in it, with %i partners', (partners, back) => {
    const { engine, play } = fight(3, sprint, partners, null, {
      infiniteHealth: true,
      [SOTETSEG_MAZE_ROLE_KEY]: 'run',
    });
    engine.setBossHp(2000);
    play(() => mazeOf(engine) !== undefined);
    play(() => engine.playerPosition[1] === 41);
    const [x] = engine.playerPosition;
    const tiles = Array.from({ length: 4 }, () => {
      engine.advanceTick([15, 25]);
      return engine.playerPosition;
    });
    // A walk clicked meanwhile does not get in the way.
    expect(tiles).toEqual([[x, 41], [x, 42], back, back]);
  });

  it('cannot be walked into', () => {
    const { engine, play } = fight(3, () => [96, 42], 0, null, {
      infiniteHealth: true,
      [SOTETSEG_MAZE_ROLE_KEY]: 'run',
    });
    engine.setBossHp(2000);
    play(() => mazeOf(engine) !== undefined);
    play(() => engine.playerPosition[1] === 41);
    for (let n = 0; n < 5; n++) engine.advanceTick([96, 42]);
    expect(engine.playerPosition).toEqual([96, 41]);
  });
});

describe('the end of a maze', () => {
  /** Whether everyone but the runner is past the maze. */
  const areFollowersThrough = (engine: SimulationEngine) =>
    playersOf(engine).every(({ id, alive, position }) => !alive || id === mazeOf(engine)?.runnerId || position[1] > 36);
  /** Plays on to the end of the maze and checks that it came on the first look after the others were through. */
  const endsOnFirstLook = (engine: SimulationEngine, play: (until: () => boolean) => void) => {
    let [through, looks] = [false, 0];
    play(() => {
      if (!mazeOf(engine)) return true;
      const { currentTick } = engine.getState();
      // What this look found it left alone.
      if (sotetsegRoomTick(currentTick, stateOf(engine).roomOffset) === 4) looks += Number(through);
      through = areFollowersThrough(engine);
      return false;
    });
    expect(looks).toBe(0);
    expect(through).toBe(true);
    const { currentTick } = engine.getState();
    expect(sotetsegRoomTick(currentTick, stateOf(engine).roomOffset)).toBe(4);
    return currentTick;
  };
  const runs = { infiniteHealth: true, [SOTETSEG_MAZE_ROLE_KEY]: 'run' } as const;
  const follows = { infiniteHealth: true, [SOTETSEG_MAZE_ROLE_KEY]: 'follow' } as const;

  it('is the first look at which the others are past it, with the runner still below', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { engine, play } = fight(seed, sprintAndStay, 2, null, runs);
      engine.setBossHp(2000);
      play(() => mazeOf(engine) !== undefined);
      const ended = endsOnFirstLook(engine, play);
      expect(isInShadowRealm(engine.playerPosition)).toBe(true);
      expect(bossOf(engine)).not.toHaveProperty('untargetable');
      play(() => engine.getState().currentTick > ended);
      expect(bossOf(engine).combat.lastAttackTick, `seed ${seed}`).toBe(ended + 1);
    }
  });

  it('leaves the runner below where they are, and out of his sight, until they take the portal', () => {
    const { engine, play, hitsOn } = fight(2, sprintAndStay, 2, null, runs);
    engine.setBossHp(2000);
    play(() => mazeOf(engine) !== undefined);
    play(() => mazeOf(engine) === undefined);
    const ended = engine.getState().currentTick;
    // Both floors go light, and nothing of the path is left.
    const floor = new SotetsegSceneObjectController().update({ state: engine.getState() } as never);
    expect(new Set(floor.map(({ data }) => data!.locId))).toEqual(new Set([33033]));
    expect(floor.filter(({ data }) => isInShadowRealm([data!.localX, data!.localY]))).toHaveLength(210);
    const chips: number[] = [];
    let checked = ended;
    play(() => {
      const { currentTick, encounter, partners = [] } = engine.getState();
      if (currentTick === checked) return currentTick >= ended + 30;
      checked = currentTick;
      // On what were wrong tiles too.
      place(engine, PLAYER_ACTOR_ID, [92 + (currentTick % 8), 30]);
      if (eventsOf(engine).some(({ spotAnimId }) => spotAnimId === SOTETSEG_SPOTS.runnerChip)) chips.push(currentTick);
      expect(bossOf(engine).combat.targetId).not.toBe(PLAYER_ACTOR_ID);
      expect(partners.every((partner) => !isPartnerPresentAt(partner, currentTick * 30, encounter))).toBe(true);
      return currentTick >= ended + 30;
    });
    expect(chips.length).toBeGreaterThanOrEqual(4);
    const hurt = hitsOn('Shadow Realm').map(({ tick }) => tick);
    for (const tick of chips) if (tick + 2 <= checked) expect(hurt).toContain(tick + 2);
    expect(hitsOn('Sotetseg maze')).toEqual([]);
    expect(
      engine
        .getState()
        .damageHistory.filter(
          ({ tick, targetId, source }) => tick > ended && targetId === PLAYER_ACTOR_ID && source !== 'Shadow Realm',
        ),
    ).toEqual([]);

    place(engine, PLAYER_ACTOR_ID, [96, 40]);
    enterPortal(engine);
    for (let n = 0; n < 8 && isInShadowRealm(engine.playerPosition); n++)
      engine.advanceTick([...engine.playerPosition]);
    expect(engine.playerPosition).toEqual([11, 39]);
    expect(stateOf(engine)).not.toHaveProperty('below');
    let isWatched = false;
    for (let n = 0; n < 30; n++) {
      engine.advanceTick([...engine.playerPosition]);
      isWatched ||= bossOf(engine).combat.targetId === PLAYER_ACTOR_ID;
    }
    expect(isWatched).toBe(true);
  });

  describe('with a wrong tile run across on the way out', () => {
    /** The user, a follower, runs over it `before` ticks before the look that ends the maze. */
    const crosses = (before: number) => {
      const { engine, play, hitsOn } = fight(3, undefined, 2, null, follows);
      engine.setBossHp(2000);
      play(() => mazeOf(engine) !== undefined);
      const maze = mazeOf(engine)!;
      const { roomOffset } = stateOf(engine);
      while (sotetsegRoomTick(engine.currentTick + before, roomOffset) !== 4) engine.advanceTick([10, 19]);
      for (const { id } of playersOf(engine)) if (id !== maze.runnerId) place(engine, id, [15, 37]);
      const x = maze.path.at(-1)![0] === 15 ? 16 : 15;
      engine['worldState'].getPlayerById(PLAYER_ACTOR_ID)!.movementPath = [[x, MAZE_LAST_Y]];
      const looksOn = engine.currentTick + before;
      engine.advanceTick([15, 37]);
      const wentOff = eventsOf(engine).filter(({ sound }) => sound === 'wrongTile').length;
      const mine = () =>
        hitsOn('Sotetseg maze').flatMap(({ targetId, tick }) => (targetId === PLAYER_ACTOR_ID ? [tick] : []));
      expect(mine()).toEqual([]);
      return { engine, mine, looksOn, wentOff };
    };

    it('on the tick before that look does nothing', () => {
      const { engine, mine, wentOff } = crosses(1);
      expect(mazeOf(engine)).toBeUndefined();
      expect(wentOff).toBe(0);
      for (let n = 0; n < 4; n++) engine.advanceTick([15, 37]);
      expect(mine()).toEqual([]);
    });

    it('that has gone off by then still hurts on the look', () => {
      const { engine, mine, looksOn, wentOff } = crosses(2);
      expect(wentOff).toBe(1);
      // Held there: a teammate was still on its way in.
      for (const { id } of playersOf(engine)) if (id !== mazeOf(engine)!.runnerId) place(engine, id, [15, 37]);
      engine.advanceTick([15, 37]);
      expect(mazeOf(engine)).toBeUndefined();
      expect(mine()).toEqual([looksOn]);
      for (let n = 0; n < 4; n++) engine.advanceTick([15, 37]);
      expect(mine()).toEqual([looksOn]);
    });

    it.each(['a practice jump', 'a kill'])('that has gone off does not hurt after %s', (how) => {
      const { engine, mine, wentOff } = crosses(2);
      expect(wentOff).toBe(1);
      if (how === 'a kill') engine.setBossHp(0);
      else engine.applyBossHpPreset(3000, 'opening');
      for (let n = 0; n < 4; n++) engine.advanceTick([15, 37]);
      expect(mine()).toEqual([]);
    });
  });

  it('is held off by a follower who waits in the south, however long the runner has been back', () => {
    let hold = true;
    const { engine, play } = fight(3, (current) => (hold ? current.playerPosition : sprint(current)), 2, null, follows);
    engine.setBossHp(2000);
    play(() => mazeOf(engine) !== undefined);
    const { runnerId } = mazeOf(engine)!;
    play(() => stateOf(engine).below === undefined);
    expect(playersOf(engine).find(({ id }) => id === runnerId)!.position).toEqual([11, 39]);
    for (let n = 0; n < 40; n++) engine.advanceTick([...engine.playerPosition]);
    expect(mazeOf(engine)).toBeDefined();
    expect(bossOf(engine).untargetable).toBe(true);
    // Nobody else gave up on it.
    expect(playersOf(engine).every(({ id, position }) => id === PLAYER_ACTOR_ID || position[1] > 36)).toBe(true);
    hold = false;
    endsOnFirstLook(engine, play);
  });

  it('is no nearer when the runner dies: the others still have to cross', () => {
    const { engine, play } = fight(3, sprint, 3, null, follows);
    engine.setBossHp(2000);
    play(() => mazeOf(engine)?.lit != null);
    kill(engine, mazeOf(engine)!.runnerId);
    endsOnFirstLook(engine, play);
  });

  it('is the next look once no follower is left', () => {
    const { engine, play } = fight(3, sprintAndStay, 2, null, runs);
    engine.setBossHp(2000);
    play(() => mazeOf(engine)?.lit != null);
    for (const id of ['partner:1', 'partner:2']) kill(engine, id);
    const killed = engine.getState().currentTick;
    expect(endsOnFirstLook(engine, play) - killed).toBeLessThanOrEqual(4);
  });

  it('takes a runner still below into the next maze like everyone else', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const role = seed % 2 === 0 ? 'run' : 'random';
      const { engine, play } = fight(seed, sprintAndStay, 2, null, runs);
      engine.setBossHp(2000);
      play(() => mazeOf(engine) !== undefined);
      play(() => mazeOf(engine) === undefined);
      engine.setMechanicsConfig({ infiniteHealth: true, [SOTETSEG_MAZE_ROLE_KEY]: role });
      // On the way into the portal as it starts, for half of them: in it a tick later.
      if (seed > 3) {
        enterPortal(engine);
        engine.advanceTick([...engine.playerPosition]);
      }
      engine.setBossHp(1000);
      let steppedIn = false;
      play(() => {
        steppedIn ||= engine.playerPosition[1] === 42;
        return mazeOf(engine) !== undefined;
      }, 6);
      const { runnerId } = mazeOf(engine)!;
      expect(steppedIn).toBe(seed > 3);
      // Their own light on the way out does not take the place of everyone's.
      expect(stateOf(engine).light).toMatchObject({ runnerId, isWayBack: false });
      for (const { id, position } of playersOf(engine))
        expect(position, `seed ${seed}: ${id}`).toEqual(id === runnerId ? [96, 21] : [10, 19]);
      expect(stateOf(engine).below?.runnerId).toBe(runnerId);
      // Nothing of the way out holds them.
      engine.advanceTick([engine.playerPosition[0], engine.playerPosition[1] + 2]);
      expect(engine.playerPosition[1]).toBe(runnerId === PLAYER_ACTOR_ID ? 23 : 21);
    }
  });

  it.each(['a practice jump', 'a kill'])('is cleaned up after by %s', (how) => {
    const { engine, play } = fight(2, sprintAndStay, 2, null, runs);
    engine.setBossHp(2000);
    play(() => mazeOf(engine) !== undefined);
    play(() => mazeOf(engine) === undefined);
    expect(isInShadowRealm(engine.playerPosition)).toBe(true);
    if (how === 'a kill') engine.setBossHp(0);
    else engine.applyBossHpPreset(3000, 'opening');
    for (let n = 0; n < 2; n++) engine.advanceTick([...engine.playerPosition]);
    const state = stateOf(engine);
    for (const left of ['below', 'maze', 'summons', 'light', 'partners']) expect(state).not.toHaveProperty(left);
    expect(engine.playerPosition).toEqual([10, 19]);
  });
});

describe('the instance timer', () => {
  it('counts 0 to 3 during a maze, green on 3, and is not there before or after', () => {
    const { engine, play } = fight(4, sprint, 0);
    const timer = () => sotetsegInstanceTimer(engine.getState());
    play(() => engine.getState().currentTick > 3);
    expect(timer()).toBeNull();
    engine.setBossHp(2000);
    play(() => mazeOf(engine) !== undefined);
    const shown = Array.from({ length: 8 }, () => {
      const now = timer()!;
      engine.advanceTick([...engine.playerPosition]);
      return now;
    });
    const first = Number(shown[0].text);
    expect(shown.map(({ text }) => Number(text))).toEqual(shown.map((_, n) => (first + n) % 4));
    for (const { text, color } of shown) expect(color).toBe(text === '3' ? '#00ff00' : '#ff0000');
    play(() => mazeOf(engine) === undefined);
    expect(timer()).toBeNull();
  });
});

describe('the maze floor', () => {
  it('is light without a maze and dark during one, with red where the runner stands', () => {
    const { engine, play } = fight(4, sprint, 2, null, {
      infiniteHealth: true,
      [SOTETSEG_MAZE_ROLE_KEY]: 'follow',
    });
    const controller = new SotetsegSceneObjectController();
    const floor = () => {
      const count: Record<number, number> = {};
      const context = { state: engine.getState() } as Parameters<typeof controller.update>[0];
      for (const { data } of controller.update(context)) count[data!.locId] = (count[data!.locId] ?? 0) + 1;
      return count;
    };
    expect(floor()).toEqual({ 33033: 210 });
    engine.setBossHp(2000);
    play(() => mazeOf(engine) !== undefined);
    expect(floor()).toEqual({ 33034: 210 });
    play(() => mazeOf(engine)?.lit != null);
    expect(floor()).toEqual({ 33034: 209, 33035: 1 });
    play(() => mazeOf(engine) === undefined);
    expect(floor()).toEqual({ 33033: 210 });
  });
});

describe('a teammate up close', () => {
  /** Plays `ticks` of a melee start with both teammates' hitpoints held at `hp`: his melees on them, and their swings. */
  async function upClose(hp: number | null, ticks: number, user: Tile = [15, 30], seed = 5) {
    const { objTypeLoader } = await loadCacheLoaders('pinned');
    const { engine } = fight(seed, undefined, 2, objTypeLoader, { [SOTETSEG_START_KEY]: 'melee' });
    const swings = new Map<string, number[]>([
      ['partner:1', []],
      ['partner:2', []],
    ]);
    const melees: number[] = [];
    for (let n = 0; n < ticks; n++) {
      for (const { id, vitals } of engine['worldState'].getPlayers())
        if (id === PLAYER_ACTOR_ID) vitals.hp = 99;
        else if (hp !== null) vitals.hp = hp;
      engine.advanceTick([user[0], user[1]]);
      const { currentTick } = engine.getState();
      const events = engine.getLastTickEvents();
      const isMelee = events
        .filter(isEncounterVisualEvent)
        .some(({ animations }) => animations.some(({ clipId }) => clipId === 'melee'));
      if (isMelee && engine['worldState'].getNpc('sotetseg')!.combat.targetId !== PLAYER_ACTOR_ID)
        melees.push(currentTick);
      for (const event of events)
        if (event.type === 'attack_started') swings.get(String(event.sourceId))?.push(currentTick);
    }
    return { engine, melees, swings };
  }

  it.skipIf(skipWithoutRealCache('pinned')).each([
    ['takes his melee while it cannot kill', 99, true],
    ['steps back from it once it can', 23, false],
  ])('%s, without losing an attack', async (_, hp, isHit) => {
    const { melees, swings } = await upClose(hp, 55);
    expect(melees.length > 0).toBe(isHit);
    for (const [id, ticks] of swings) {
      // From the Scythe's first swing to the ball.
      const steady = ticks.filter((tick) => tick >= 16);
      expect(steady.length, id).toBeGreaterThanOrEqual(8);
      expect(
        steady.slice(1).every((tick, index) => tick - steady[index] === 5),
        `${id}: ${steady}`,
      ).toBe(true);
    }
  });

  it.skipIf(skipWithoutRealCache('pinned'))(
    'stays out of a melee that could kill while he waits for someone in reach',
    async () => {
      for (let seed = 1; seed <= 5; seed++) {
        const { melees, swings } = await upClose(23, 55, [15, 20], seed);
        expect(melees, `seed ${seed}`).toEqual([]);
        // It still fights in between.
        for (const ticks of swings.values()) expect(ticks.length).toBeGreaterThanOrEqual(7);
      }
    },
  );

  it.skipIf(skipWithoutRealCache('pinned'))('starts boosted and drinks nothing for it', async () => {
    const { engine } = await upClose(null, 8);
    for (const { id, vitals, stats } of engine['worldState'].getPlayers()) {
      if (id === PLAYER_ACTOR_ID) continue;
      expect(vitals.hp, id).toBe(99);
      expect([stats.attack, stats.strength, stats.defence, stats.ranged].map(({ current }) => current)).toEqual([
        118, 118, 118, 112,
      ]);
    }
  });

  it('eats up in the maze', () => {
    const { engine, play } = fight(5, sprint);
    const food = () =>
      engine['worldState']
        .getPlayers()
        .filter(({ id }) => id !== PLAYER_ACTOR_ID)
        .map(({ inventory }) => inventory.filter((item) => item?.id === 385).length);
    engine.setBossHp(2000);
    play(() => mazeOf(engine) !== undefined);
    for (const { id, vitals } of engine['worldState'].getPlayers()) if (id !== PLAYER_ACTOR_ID) vitals.hp = 50;
    const before = food();
    play(() => mazeOf(engine) === undefined);
    food().forEach((left, index) => {
      expect(left).toBeLessThan(before[index]);
    });
  });
});

describe('a melee start', () => {
  it.each(['melee', 'maze'])('has the teammates in melee before the fight, for the %s start', (start) => {
    const worn = (engine: SimulationEngine) =>
      engine['worldState'].getPlayers().find(({ id }) => id === 'partner:1')!.equipment;
    const { engine } = fight(7, undefined, 2, null, { [SOTETSEG_START_KEY]: start });
    expect(worn(engine)).toMatchObject({ weapon: 22325, head: 28254, body: 30779, legs: 30781 });
    // The start chosen again before the fight.
    engine.setMechanicsConfig({ [SOTETSEG_START_KEY]: 'range' });
    expect(worn(engine)).toMatchObject({ weapon: 20997, head: 11664, body: 13072, legs: 13073 });
    engine.setMechanicsConfig({ [SOTETSEG_START_KEY]: start });
    expect(worn(engine)).toMatchObject({ weapon: 22325, head: 28254 });
  });

  it('has the teammates run in with melee on and never shoot', () => {
    const { engine, play } = fight(7, undefined, 2, null, { [SOTETSEG_START_KEY]: 'melee', infiniteHealth: true });
    let hits = 0;
    play(() => {
      const partner = engine['worldState'].getPlayers().find(({ id }) => id === 'partner:2')!;
      if (engine.getState().currentTick >= 2) expect(partner.equipment.weapon).toBe(22325);
      hits += engine
        .getLastTickEvents()
        .filter((event) => event.type === 'attack_started' && event.sourceId === 'partner:2').length;
      return hits > 1;
    }, 40);
  });
});

describe('his eyes', () => {
  it('are on someone in the arena every tick, at random, but for his first ticks and from a maze until he attacks', () => {
    const { engine } = fight(3, sprintAndStay, 3, null, { infiniteHealth: true, [SOTETSEG_MAZE_ROLE_KEY]: 'run' });
    const watched = new Map<string, number>();
    let isAway = true;
    let turnedAway = 0;
    for (let n = 1; n <= 400; n++) {
      if (n === 200) engine.setBossHp(2000);
      const [x, y] = sprintAndStay(engine);
      engine.advanceTick([x, y]);
      const boss = bossOf(engine);
      const { summons, below } = stateOf(engine);
      const hasAttacked = boss.combat.lastAttackTick === n;
      // From the tick before his first attack.
      if (n === 5 || hasAttacked) isAway = false;
      if (boss.untargetable) isAway = true;
      const { targetId } = boss.combat;
      if (!isAway) {
        const target = playersOf(engine).find(({ id }) => id === targetId);
        expect(target?.alive && target.id !== below?.runnerId, `tick ${n}`).toBe(true);
        if (n < 200) watched.set(targetId!, (watched.get(targetId!) ?? 0) + 1);
        if (hasAttacked) {
          const aimedAt = visualsOf(engine).flatMap(({ projectiles }) =>
            projectiles.flatMap(({ target: at, endDelayCycles }) =>
              at.kind === 'actor' && (endDelayCycles === 203 || endDelayCycles === 480) ? [at.actorId] : [],
            ),
          );
          for (const id of aimedAt) expect(targetId, `tick ${n}`).toBe(id);
        }
        continue;
      }
      turnedAway += 1;
      expect(targetId, `tick ${n}`).toBeNull();
      // Down and to the right of him until the team is moved, and at the entrance from the tick after that.
      const isMoving = summons !== undefined || stateOf(engine).maze?.startedOn === n;
      expect(boss.facing, `tick ${n}`).toBe(isMoving ? 1780 : 0);
    }
    expect(turnedAway).toBeGreaterThan(20);
    // Evenly over the four of them: 195 ticks.
    expect(watched.size).toBe(4);
    for (const count of watched.values()) expect(count).toBeGreaterThan(30);
  });
});

describe('the teleport to a maze', () => {
  it('is played by the whole team, three ticks before they are moved', () => {
    const { engine, play } = fight(2);
    engine.setBossHp(2000);
    const casters = () =>
      engine
        .getLastTickEvents()
        .flatMap((event) =>
          event.type === 'player_graphic_applied' &&
          event.sequenceId === SOTETSEG_TELEPORT_SEQ &&
          event.spotAnimId === undefined
            ? [event.actorId ?? PLAYER_ACTOR_ID]
            : [],
        );
    play(() => casters().length > 0, 10);
    expect(casters()).toEqual([PLAYER_ACTOR_ID, 'partner:1', 'partner:2']);
    const { currentTick } = engine.getState();
    play(() => mazeOf(engine) !== undefined, 5);
    expect(mazeOf(engine)!.startedOn).toBe(currentTick + 3);
  });
});

/** What the overlay lays over the view: each layer's opacity. */
function shownLayers(props: unknown): Record<string, number> {
  const box = MazeFlash(props as Parameters<typeof MazeFlash>[0]);
  const layers = [box?.props.children ?? []].flat().filter(Boolean);
  return Object.fromEntries(layers.map(({ props: layer }) => [layer['data-testid'], layer.style.opacity]));
}

describe('the choice of the runner', () => {
  it('is made as his hitpoints reach the maze, with his ranged clip and a sound that comes from nowhere', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { engine, play } = fight(seed);
      engine.setBossHp(2000);
      play(() => stateOf(engine).summons !== undefined, 3);
      const { runnerId, startedOn } = stateOf(engine).summons!;
      expect(startedOn).toBe(engine.getState().currentTick);
      expect(bossOf(engine).untargetable).toBe(true);
      expect(visualsOf(engine).flatMap(({ animations }) => animations)).toEqual([
        { actorId: 'sotetseg', clipId: 'magic', delayCycles: 0 },
      ]);
      const sounds = eventsOf(engine).filter(({ type }) => type === SOTETSEG_SOUND_EVENT);
      expect(sounds).toMatchObject([{ sound: 'teleport' }]);
      expect(sounds[0]).not.toHaveProperty('position');
      play(() => mazeOf(engine) !== undefined, 3);
      expect(mazeOf(engine)).toMatchObject({ runnerId, startedOn: startedOn + 3 });
    }
  });

  it('is made again if the one chosen has died by the teleport', () => {
    const { engine, play } = fight(2, undefined, 2, null, { infiniteHealth: true, [SOTETSEG_MAZE_ROLE_KEY]: 'follow' });
    engine.setBossHp(2000);
    play(() => stateOf(engine).summons !== undefined, 3);
    const { runnerId } = stateOf(engine).summons!;
    kill(engine, runnerId);
    play(() => mazeOf(engine) !== undefined, 3);
    expect(mazeOf(engine)!.runnerId).toBe(runnerId === 'partner:1' ? 'partner:2' : 'partner:1');
    expect(stateOf(engine).light!.runnerId).toBe(mazeOf(engine)!.runnerId);
  });
});

describe('the light over the view', () => {
  const light = { runnerId: PLAYER_ACTOR_ID as string, isWayBack: false, risesOn: 4, fadesOn: 8 };
  const show = (state: Partial<SotetsegPublicState>, tick: number, hideFlash = false) =>
    shownLayers({
      snapshot: { kind: SOTETSEG_KIND, state: { phase: 2, roomOffset: 0, ...state }, visuals: {} },
      cycle: tick * 30,
      viewSize: { width: 10, height: 10 },
      hideFlash,
    });

  it('rises from the choice and goes from four ticks later, in 20 even steps of a cycle each', () => {
    const strengths = [119, 120, 121, 130.9, 139, 140, 240, 241, 250, 259, 260].map((cycle) =>
      mazeLightStrength(light, cycle),
    );
    expect(strengths).toEqual([0, 0, 0.05, 0.5, 0.95, 1, 1, 0.95, 0.5, 0.05, 0]);
    // Its color comes out of black with it.
    const box = MazeFlash({
      snapshot: { kind: SOTETSEG_KIND, state: { phase: 2, roomOffset: 0, light }, visuals: {} },
      cycle: 130,
      viewSize: { width: 10, height: 10 },
    } as unknown as Parameters<typeof MazeFlash>[0]);
    expect(JSON.stringify(box)).toContain('rgb(111, 111, 111)');
  });

  it('has words that stay 150 cycles from when it begins to go, and slide out of the top in 22', () => {
    expect([119, 120, 240, 390].map((cycle) => mazeWordsTop(light, cycle))).toEqual([
      null,
      ...Array.from({ length: 3 }, () => 'calc(36% - 0px)'),
    ]);
    expect([399, 408, 410, 411, 412].map((cycle) => mazeWordsTop(light, cycle))).toEqual([
      'calc(18% - 0px)',
      'calc(0% - 0px)',
      'calc(0% - 25px)',
      'calc(0% - 37.5px)',
      null,
    ]);
    expect(mazeWordsTop({ ...light, isWayBack: true }, 130)).toBeNull();
  });

  it('has words the runner alone reads, long after it is gone, and is seen by all', () => {
    expect(show({ light }, 4)).toEqual({ 'maze-chosen': undefined });
    expect(show({ light }, 7)).toEqual({ 'maze-light': 1, 'maze-chosen': undefined });
    expect(show({ light }, 13.7)).toEqual({ 'maze-chosen': undefined });
    expect(show({ light }, 13.75)).toEqual({});
    expect(show({ light: { ...light, runnerId: 'partner:1' } }, 7)).toEqual({ 'maze-light': 1 });
    // The plugin's option is for the light alone.
    expect(show({ light }, 7, true)).toEqual({ 'maze-chosen': undefined });
  });

  it('comes again for the runner alone on the way back, and the dark goes a tick after they are back', () => {
    const below = { runnerId: PLAYER_ACTOR_ID, arrivedOn: 7 };
    const dark = { 'shadow-realm-dark': 105 / 255 };
    expect(show({ below }, 7.9)).toEqual({});
    expect(show({ below }, 8)).toEqual(dark);
    expect(show({ below: { ...below, runnerId: 'partner:1' } }, 8)).toEqual({});
    const wayBack = { ...light, isWayBack: true, risesOn: 20, fadesOn: 22 };
    expect(show({ below, light: wayBack }, 20)).toEqual(dark);
    expect(show({ light: wayBack }, 21.5)).toEqual({ ...dark, 'maze-light': 1 });
    expect(show({ light: wayBack }, 22)).toEqual({ 'maze-light': 1 });
    expect(show({ light: wayBack }, 23.5)).toEqual({});
    expect(show({ light: { ...wayBack, runnerId: 'partner:1' } }, 21.5)).toEqual({});
  });

  it('is given by the fight from the step into the portal, with its sound, and taken away once it is over', () => {
    const { engine, play } = fight(3, sprint, 2, null, { infiniteHealth: true, [SOTETSEG_MAZE_ROLE_KEY]: 'run' });
    engine.setBossHp(2000);
    play(() => mazeOf(engine) !== undefined);
    const { startedOn } = mazeOf(engine)!;
    const first = { runnerId: PLAYER_ACTOR_ID, isWayBack: false, risesOn: startedOn - 3, fadesOn: startedOn + 1 };
    // Until the words have gone: 292 cycles from the choice, in the tenth tick.
    for (let n = 0; n < 7; n++) {
      expect(stateOf(engine).light).toEqual(first);
      engine.advanceTick([...engine.playerPosition]);
    }
    expect(stateOf(engine)).not.toHaveProperty('light');
    const said = () =>
      engine
        .getLastTickEvents()
        .filter((event) => event.type === 'game_message' && JSON.stringify(event).includes('chooses'));
    play(() => {
      expect(said()).toEqual([]);
      return engine.playerPosition[1] === 42;
    });
    const { currentTick } = engine.getState();
    expect(stateOf(engine).light).toMatchObject({ isWayBack: true, risesOn: currentTick, fadesOn: currentTick + 2 });
    expect(eventsOf(engine).filter(({ sound }) => sound === 'teleport')).toHaveLength(1);
    for (let n = 0; n < 8; n++) engine.advanceTick([...engine.playerPosition]);
    expect(stateOf(engine)).not.toHaveProperty('light');
  });
});

describe('the spec orders', () => {
  it('are 1/2 and 2/3 for the two teammates, which leaves 1/3 for the user', () => {
    const { engine, play, playMaze } = fight(5, sprint);
    const specs: string[] = [];
    let phase = 1;
    const isDone = (ticks: number) => {
      const until = engine.getState().currentTick + ticks;
      return () => {
        for (const event of engine.getLastTickEvents())
          if (event.type === 'attack_started' && event.usingSpecialAttack === true)
            specs.push(`${event.sourceId} ${phase}`);
        return engine.getState().currentTick >= until;
      };
    };
    play(isDone(40));
    for (const share of SOTETSEG_MAZE_SHARES) {
      playMaze(share);
      phase += 1;
      play(isDone(40));
    }
    expect([...specs].sort()).toEqual(['partner:1 1', 'partner:1 2', 'partner:2 2', 'partner:2 3']);
  });
});

describe('a special attack of its own', () => {
  it('is what a teammate sees go off, whatever its energy says', () => {
    const { engine } = fight(5);
    engine.advanceTick([15, 20]);
    const seen = (sourceId: string, usingSpecialAttack: boolean) =>
      sotetsegFacts({
        state: engine.getState(),
        events: [{ type: 'attack_started', sourceId, targetId: 'sotetseg', usingSpecialAttack } as never],
        self: { ...engine.getCharacterState('partner:1'), walkTarget: null },
      }).spentSpecial;
    expect([seen('partner:1', true), seen('partner:1', false), seen('partner:2', true)]).toEqual([true, false, false]);
  });
});

describe('a ball a Phoenix necklace goes off before', () => {
  /** The user alone, at 40 hitpoints and hit for 35 on the tick `early` ticks before the ball lands. */
  const hitBefore = (early: number) => {
    const { engine, play, hitsOn } = fight(1, () => [15, 30], 0, null, {});
    const world = engine['worldState'];
    const player = world.getPlayer()!;
    const ball = () => engine['encounter']['ball' as never] as { lands: number } | null;
    play(() => {
      const { currentTick } = engine.getState();
      const lands = ball()?.lands ?? Infinity;
      if (currentTick < lands - early) player.vitals.hp = 99;
      if (currentTick === lands - early - 1) {
        player.vitals.hp = 40;
        player.equipment = { ...player.equipment, amulet: 11090 };
        engine['combatSystem'].queuePendingHit(
          world,
          {
            sourceId: 'sotetseg',
            targetId: player.id,
            style: 'typeless',
            attackKind: 'typeless',
            rolledDamage: 35,
            maxDamage: 35,
            accuracySucceeded: true,
            launchTick: currentTick,
            impactTick: currentTick + 1,
            sourceDeathPolicy: 'persist',
          } as never,
          { source: world.getNpc('sotetseg')!, target: player },
        );
      }
      return hitsOn('Sotetseg death ball').length > 0;
    }, 300);
    return { hit: hitsOn('Sotetseg death ball')[0], player };
  };

  it('is survived when the necklace heals on the tick before it lands', () => {
    const { hit, player } = hitBefore(1);
    // Left on 5, healed 29, and hit for the 5.
    expect([hit.hpBefore, hit.hpAfter, player.alive]).toEqual([34, 29, true]);
    expect(player.equipment.amulet).toBeUndefined();
  });

  it('is not when it heals any earlier, and the necklace takes nothing out of the air', () => {
    const { hit, player } = hitBefore(3);
    expect([hit.hpBefore, hit.hpAfter, player.alive]).toEqual([34, 0, false]);
  });
});

describe('a ball that is tick eaten', () => {
  it('leaves the team on their corners and whoever it is for alive', () => {
    const targets = new Set<string>();
    for (let seed = 1; seed <= 10; seed++) {
      const { engine, play, hitsOn } = fight(seed, () => [15, 30], 2, null, { [SOTETSEG_TICK_EAT_KEY]: true });
      const player = engine['worldState'].getPlayer()!;
      const balls = () => hitsOn('Sotetseg death ball');
      const ballAttack = () =>
        engine
          .getLastTickEvents()
          .filter(isEncounterVisualEvent)
          .some(({ projectiles }) => projectiles.some(({ spotAnimId }) => spotAnimId === SOTETSEG_SPOTS.ball));
      let thrown: number | null = null;
      play(() => {
        // Only the ball matters here: everyone is kept topped up until it is about to land.
        if (thrown === null || engine.getState().currentTick < thrown + 15)
          for (const actor of engine['worldState'].getPlayers()) if (actor.alive) actor.vitals.hp = 99;
        if (ballAttack()) thrown = engine.getState().currentTick;
        if (thrown !== null && engine.getState().currentTick === thrown + 15) {
          player.equipment = { ...player.equipment, amulet: 11090 };
          // His head bobs: the cue.
          const rest = player.inventory.findIndex((item) => item?.id === 4417);
          engine.applyAction({ type: 'itemAction', inventoryIndex: rest });
        }
        return balls().length > 0;
      }, 200);
      expect(balls()).toHaveLength(1);
      const [{ tick, targetId, hpAfter }] = balls();
      expect(tick).toBe(thrown! + 16);
      targets.add(targetId === PLAYER_ACTOR_ID ? 'user' : 'teammate');
      expect(hpAfter, `seed ${seed}`).toBeGreaterThan(0);
      if (targetId === PLAYER_ACTOR_ID) {
        // The rest's 5, then the necklace's 29.
        expect(hpAfter).toBe(5);
        expect([player.vitals.hp, player.equipment.amulet]).toEqual([34, undefined]);
      }
    }
    expect(targets.size).toBe(2);
  });
});

describe('what a teammate eats for the ball', () => {
  const SHARK = 385;
  const count = (engine: SimulationEngine, id: string, items: readonly number[]) =>
    engine['worldState'].getPlayerById(id)!.inventory.filter((item) => item && items.includes(item.id)).length;
  /** Doses left of a potion whose ids go up by `step` from its four-dose one. */
  const doses = (engine: SimulationEngine, id: string, four: number, step: number) =>
    [4, 3, 2, 1].reduce((sum, dose, index) => sum + dose * count(engine, id, [four + step * index]), 0);
  const left = (engine: SimulationEngine, id: string) => ({
    sharks: count(engine, id, [SHARK]),
    rests: doses(engine, id, 4417, 2),
    restores: doses(engine, id, 3024, 2),
  });
  /** To the tick before a teammate's own ball lands, with nobody beside it and `hp` hitpoints. */
  const awaitBall = (hp: number, isTickEaten: boolean, prayer = 99) => {
    for (let seed = 1; seed <= 20; seed++) {
      const { engine } = fight(seed, undefined, 2, null, { [SOTETSEG_TICK_EAT_KEY]: isTickEaten });
      const ball = () => engine['encounter']['ball' as never] as { targetId: string; lands: number } | null;
      for (let n = 0; n < 200 && engine.currentTick !== (ball()?.lands ?? Infinity) - 1; n++) {
        const lands = ball()?.lands;
        for (const actor of engine['worldState'].getPlayers()) {
          const isLast = lands !== undefined && engine.currentTick === lands - 2;
          actor.vitals.hp = isLast && actor.id === ball()!.targetId ? hp : 99;
          actor.prayerState.points = isLast ? prayer : 99;
          actor.alive = true;
          // The only one there, so that nobody shares it.
          if (lands !== undefined && actor.id !== ball()!.targetId) place(engine, actor.id, [10, 19]);
        }
        engine.advanceTick([10, 19]);
      }
      const target = ball()?.targetId;
      if (target === undefined || target === PLAYER_ACTOR_ID) continue;
      const vitals = () => engine['worldState'].getPlayerById(target)!.vitals.hp;
      expect(vitals()).toBe(hp);
      return { engine, target, hp: vitals, before: left(engine, target) };
    }
    throw new Error('no ball for a teammate');
  };

  it.each([
    ['shared', false],
    ['tick eaten', true],
  ])('is a Guthix rest alone at full hitpoints, which no Shark raises: a %s one', (_, isTickEaten) => {
    const { engine, target, hp, before } = awaitBall(99, isTickEaten);
    engine.advanceTick([10, 19]);
    expect(hp()).toBe(5);
    expect(left(engine, target)).toEqual({ ...before, rests: before.rests - 1 });
  });

  it('is a Shark before a routine prayer restore', () => {
    const { engine, target, hp, before } = awaitBall(60, false, 10);
    engine.advanceTick([10, 19]);
    expect(hp()).toBe(20);
    expect(left(engine, target)).toEqual({ ...before, sharks: before.sharks - 1 });
  });

  it('is nothing once a practice jump took it away, whether or not it had decided already', () => {
    const [live, rebuilt] = [true, false].map((hasDecided) => {
      const { engine, target, before } = awaitBall(60, true);
      if (hasDecided) for (let n = 0; n < 3; n++) engine.decideAhead();
      engine.applyBossHpPreset(3000, 'opening');
      engine.advanceTick([10, 19]);
      expect(left(engine, target)).toEqual(before);
      for (let n = 0; n < 10; n++) engine.advanceTick([10, 19]);
      return engine.getState();
    });
    expect(live).toEqual(rebuilt);
  });
});

describe('teammates in a maze', () => {
  /** The user below, straight up column `x` of the arena's count from the start, whatever is safe there. */
  const straightUp =
    (x: number) =>
    (engine: SimulationEngine): Tile => {
      const { playerPosition } = engine;
      if (!isInShadowRealm(playerPosition)) return sprint(engine);
      if (playerPosition[1] >= 41) return enterPortal(engine);
      return playerPosition[1] < 22 && playerPosition[0] !== x + 81 ? [x + 81, 21] : [x + 81, 41];
    };

  it.each([
    ['across wrong tiles', 12],
    ['beside the maze, lighting nothing', 8],
  ])('get through behind a runner who goes %s', (_, x) => {
    for (let seed = 1; seed <= 5; seed++) {
      const { engine, play } = fight(seed, straightUp(x), 4, null, {
        infiniteHealth: true,
        [SOTETSEG_MAZE_ROLE_KEY]: 'run',
      });
      engine.setBossHp(2000);
      play(() => mazeOf(engine) !== undefined);
      let wrong = 0;
      play(() => {
        const maze = mazeOf(engine);
        // Whatever the runner stands on glows, if it is on the maze.
        if (maze && isInShadowRealm(engine.playerPosition)) {
          const tile = toArenaTile(engine.playerPosition);
          expect(maze.lit).toEqual(isOnMaze(tile) ? tile : null);
          wrong += Number(maze.lit !== null && !maze.path.some((safe) => String(safe) === String(maze.lit)));
        }
        return maze === undefined;
      });
      expect(wrong > 0).toBe(x === 12);
    }
  });

  it('get through after a runner who dies, at any point', () => {
    for (let row = 0; row < MAZE.rows; row += 2) {
      const { engine, play } = fight(row + 1, sprint, 4, null, {
        infiniteHealth: true,
        [SOTETSEG_MAZE_ROLE_KEY]: 'follow',
      });
      engine.setBossHp(2000);
      play(() => mazeOf(engine) !== undefined);
      const { runnerId } = mazeOf(engine)!;
      const runner = () => playersOf(engine).find(({ id }) => id === runnerId)!;
      play(() => mazeRow(toArenaTile(runner().position)[1]) >= row);
      kill(engine, runnerId);
      // What they cannot know hurts, but does not stop them.
      play(() => {
        for (const { id, vitals, alive } of engine['worldState'].getPlayers())
          if (alive && id !== runnerId) vitals.hp = 99;
        return mazeOf(engine) === undefined;
      }, 60);
    }
  });

  it('finish every maze, in every size of team and either role', () => {
    for (let partners = 0; partners <= 4; partners++)
      for (const role of ['run', 'follow'])
        for (let seed = 1; seed <= 5; seed++) {
          const { playMaze, hitsOn } = fight(100 * partners + seed, sprint, partners === 2 ? 2 : partners, null, {
            infiniteHealth: true,
            [SOTETSEG_MAZE_ROLE_KEY]: role,
          });
          for (const share of SOTETSEG_MAZE_SHARES) playMaze(share);
          expect(hitsOn('Sotetseg maze'), `${partners} partners, ${role}, seed ${seed}`).toEqual([]);
        }
  }, 60_000);

  it('cut a detour out of the way they know, so that it never crosses itself', () => {
    const lit: Tile[] = [
      [12, 22],
      [12, 24],
      [14, 24],
      [16, 24],
      [14, 24],
      [12, 24],
      [11, 25],
      [11, 26],
    ];
    const known = lit.reduce<readonly Tile[]>(extendKnownPath, []);
    expect(known).toEqual([
      [12, 22],
      [12, 23],
      [12, 24],
      [12, 25],
      [11, 25],
      [11, 26],
    ]);
    expect(finishStraightNorth(known).at(-1)).toEqual([11, 36]);
    expect(finishStraightNorth([])).toHaveLength(MAZE.rows);
  });

  it('forget what was in the air as soon as the team starts to go', () => {
    const observe = createSotetsegObserver();
    const facts = { shot: [], attacked: false, spentSpecial: false, isTeleporting: false, maze: null };
    const others = { tickEats: false, phase: 1, jumpedOn: null, startsMelee: true };
    const see = (tick: number, seen: object) =>
      observe({ tick, party: [], facts: { ...facts, ...others, ...seen } } as never);
    const shot = [{ kind: 'ball', targetId: 'partner:1', lands: 26 }];
    expect(see(10, { shot, attacked: true }).shots).toHaveLength(1);
    expect(see(11, {})).toMatchObject({ hisNextAttack: 20 });
    // Overdue, it may come on any tick from the next.
    expect(see(20, {})).toMatchObject({ hisNextAttack: 21 });
    expect(see(21, {})).toMatchObject({ hisNextAttack: 22 });
    // He raises his arms for the maze as he does for an orb.
    expect(see(22, { attacked: true, isTeleporting: true })).toMatchObject({ shots: [], hisNextAttack: null });
    expect(see(23, {})).toMatchObject({ hisNextAttack: null });
  });

  it('leave him alone from below, and take the portal, once the maze is over', () => {
    const { engine, play } = fight(3, sprint, 2, null, { infiniteHealth: true, [SOTETSEG_MAZE_ROLE_KEY]: 'follow' });
    engine.setBossHp(2000);
    play(() => mazeOf(engine) !== undefined);
    const { runnerId } = mazeOf(engine)!;
    const others = playersOf(engine).filter(({ id }) => id !== runnerId);
    // Everyone else is over it at once, while the runner has not set off.
    play(() => {
      if (!mazeOf(engine)) return true;
      for (const { id } of others) place(engine, id, [15, 37]);
      return false;
    }, 6);
    expect(isInShadowRealm(playersOf(engine).find(({ id }) => id === runnerId)!.position)).toBe(true);
    play(() => {
      if (stateOf(engine).below) expect(engine['worldState'].getPlayerById(runnerId)!.attackTarget).toBeNull();
      return stateOf(engine).below === undefined;
    }, 25);
    expect(playersOf(engine).find(({ id }) => id === runnerId)!.position).toEqual([11, 39]);
  });
});

describe('a whole fight', () => {
  it.skipIf(skipWithoutRealCache('pinned')).each([1, 2, 3])(
    'of the default team goes through both mazes to a kill: seed %i',
    async (seed) => {
      const { objTypeLoader } = await loadCacheLoaders('pinned');
      const { engine, play } = fight(seed, sprint, 2, objTypeLoader, { infiniteHealth: true });
      const mazes = new Set<number>();
      const deaths: string[] = [];
      play(() => {
        const maze = mazeOf(engine);
        if (maze) mazes.add(maze.startedOn);
        for (const { id, alive } of playersOf(engine)) if (!alive && !deaths.includes(id)) deaths.push(id);
        return engine.getState().encounterOutcome.phase === 'victory';
      }, 1500);
      expect(mazes.size).toBe(2);
      expect(deaths).toEqual([]);
    },
    60_000,
  );
});
