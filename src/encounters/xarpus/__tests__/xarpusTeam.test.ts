import { describe, expect, it } from 'vitest';
import type { ActorId } from '../../../core/actors/types';
import { chebyshevDistance } from '../../../core/coordinates';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import type { GameEvent } from '../../../core/events/types';
import type { PlayerInput } from '../../../core/playerInput';
import type { PartnerSetup } from '../../../core/players/partnerSetup';
import { eventPlayerActorId } from '../../../core/players/playerIds';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { enqueueEnginePendingHit } from '../../../test/helpers/pendingHits';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../types/inventory';
import { createDefaultStats } from '../../../types/playerState';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../../types/simulation';
import { RAID_SCALE_KEY } from '../../raidScale';
import { isInQuadrant, isUnderXarpus, XARPUS_OPEN_TILES } from '../arena';
import {
  XARPUS_CENTER,
  XARPUS_FEEDING_ID,
  XARPUS_HIT_SOUND_EVENT,
  XARPUS_ID,
  XARPUS_PLAYER_START,
  XARPUS_SPOTS,
  xarpusScreechHp,
} from '../constants';
import { XARPUS_BOUNCES_KEY, XARPUS_CONTROLS, XARPUS_START_KEY } from '../controls';
import { XARPUS_MAX_PARTNERS, xarpusPartnerStart } from '../players';
import { XarpusEncounter } from '../XarpusEncounter';
import { RECORDED_ROOMS, RECORDED_TURNS, type RecordedRoom } from './fixtures/recordedRooms';

/** The fight with simulated partners. What one player meets is pinned by the solo suite. */

const USER = 'player';
const ONE = 'partner:1';
const TWO = 'partner:2';
const THREE = 'partner:3';
/** The fight's players in turn. */
const IDS = [USER, ONE, TWO, THREE, 'partner:4'] as const;
const WHIP = 4151;
const SCYTHE = 22325;
/** The tick he gets up in a base start, and the ticks he first aims, stares and is stared from. */
const UP = 8;
const FIRST_AIM = 16;
const FIRST_STARE = 16;

/** Far from him and from each other, one in each corner of the room and one between. */
const APART: readonly Coordinate[] = [
  [28, 29],
  [40, 29],
  [40, 41],
  [28, 41],
  [34, 41],
];

type Inputs = Readonly<Record<number, readonly PlayerInput[]>>;
const attackOn = (tick: number): Inputs => ({
  [tick]: [{ kind: 'action', action: { type: 'attackTarget', targetId: XARPUS_ID } }],
});

function partner(slot: number, at: Coordinate, inputs: Inputs, weapon?: number): PartnerSetup {
  return {
    slot,
    roleId: 'scripted',
    label: `Partner ${slot}`,
    params: {},
    options: {},
    loadout: {
      equipment: weapon === undefined ? {} : { weapon },
      inventory: createEmptyInventory(),
      supplies: createEmptyCombatSupplies(),
    },
    stats: createDefaultStats(),
    startTile: () => at,
    createController: () => {
      let last = 0;
      return {
        observe: ({ state }) => {
          last = state.currentTick;
        },
        decide: () => inputs[last + 1] ?? [],
      };
    },
  };
}

interface TeamOptions {
  readonly mechanics?: Partial<MechanicsConfig>;
  readonly seed?: number;
  readonly inputs?: Inputs;
  readonly weapon?: number;
  /** False leaves the partners their 99 hitpoints. */
  readonly tough?: boolean;
}

/** The first of `tiles` is the user's, who never dies by default. Nobody acts but as `inputs` has every partner do. */
function team(tiles: readonly Coordinate[], options: TeamOptions = {}) {
  const { mechanics, seed = 7, inputs = {}, weapon, tough = true } = options;
  const encounter = new XarpusEncounter(seed);
  const engine = new SimulationEngine({
    encounter,
    startPos: tiles[0],
    mechanics: { infiniteHealth: true, ...mechanics },
    combatSeed: seed,
    partners: tiles.slice(1).map((at, i) => partner(i + 1, at, inputs, weapon)),
  });
  if (tough) for (const id of IDS.slice(1, tiles.length)) setHp(engine, id, 5000, 5000);
  const events = new Map<number, readonly GameEvent[]>();
  const to = (tick: number): void => {
    while (engine.currentTick < tick) {
      const before = engine.currentTick;
      engine.advanceTick([...actorOf(engine, USER).position]);
      if (engine.currentTick === before) throw new Error(`the fight stopped on tick ${before}`);
      events.set(engine.currentTick, engine.getLastTickEvents());
    }
  };
  return { engine, encounter, events, to };
}

function actorOf(engine: SimulationEngine, id: ActorId) {
  const actor = engine['worldState'].getPlayerById(id);
  if (actor === null) throw new Error(`no '${id}'`);
  return actor;
}
function put(engine: SimulationEngine, id: ActorId, [x, y]: Coordinate): void {
  const actor = actorOf(engine, id);
  actor.position = [x, y];
  actor.previousPosition = actor.position;
  actor.movementPath = [];
}
function setHp(engine: SimulationEngine, id: ActorId, hp: number, maxHp = 99): void {
  const actor = actorOf(engine, id);
  actor.vitals = { hp, maxHp };
  actor.stats = { ...actor.stats, hitpoints: { current: hp, max: maxHp } };
}
const sameTile = (a: Coordinate, b: Coordinate): boolean => String(a) === String(b);
/** An attack by `sourceId` this tick that hits him for nothing `delay` ticks later. */
function hitHim(engine: SimulationEngine, sourceId: ActorId, delay = 1): void {
  enqueueEnginePendingHit(engine, {
    sourceId,
    targetId: XARPUS_ID,
    style: 'melee',
    attackKind: 'melee_slash',
    launchTick: engine.currentTick,
    impactTick: engine.currentTick + delay,
    rolledDamage: 0,
    accuracySucceeded: false,
  });
}
/** Kills `id` on the next tick, as a hazard would. */
function killNextTick(engine: SimulationEngine, encounter: XarpusEncounter, id: ActorId): void {
  setHp(engine, id, 1);
  encounter['hits'].push({
    tick: engine.currentTick + 1,
    damage: { targetId: id, source: 'Xarpus acid pool', attackType: 'typeless', baseDamage: 99 },
  });
}
const bossOf = (engine: SimulationEngine) => engine['worldState'].getNpc(XARPUS_ID);
const poolsOf = (engine: SimulationEngine) => {
  const encounter = engine.getEncounterSnapshot();
  if (encounter.kind !== 'xarpus') throw new Error('expected Xarpus');
  return encounter.visuals.pools.map(({ tile }) => String(tile));
};
const hits = (engine: SimulationEngine, source: string) =>
  engine.getDamageHistory().filter((entry) => entry.source === source);
const victims = (engine: SimulationEngine, source: string) => hits(engine, source).map(({ targetId }) => targetId);

/** The tiles his spits (`startHeight` 400) or splatters (0) are thrown at in `events`, by one landing on `from` if given. */
function thrownAt(events: readonly GameEvent[] | undefined, startHeight: 400 | 0, from?: Coordinate): Coordinate[] {
  return (events ?? [])
    .filter(isEncounterVisualEvent)
    .flatMap(({ projectiles }) => projectiles)
    .filter((cue) => cue.spotAnimId === XARPUS_SPOTS.spit && cue.startHeight === startHeight)
    .filter(({ sourcePosition: [x, y] }) => !from || (x === from[0] + 0.5 && y === from[1] + 0.5))
    .flatMap(({ target }) => (target.kind === 'tile' ? [target.position] : []));
}
const splashesIn = (events: readonly GameEvent[]) =>
  events
    .filter(isEncounterVisualEvent)
    .flatMap(({ graphics }) => graphics)
    .flatMap(({ spotAnimId, target }) =>
      spotAnimId === XARPUS_SPOTS.splash && target.kind === 'tile' ? [String(target.position)] : [],
    );
/** The tick and tile of every spit so far. */
const spitsIn = (events: ReadonlyMap<number, readonly GameEvent[]>) =>
  [...events].flatMap(([tick, seen]) => thrownAt(seen, 400).map((tile) => ({ tick, tile })));
/** Makes every landing throw `count` splatters. The tiles stay random. */
function alwaysThrow(encounter: XarpusEncounter, count: 1 | 2): void {
  const splatter = encounter['splatter'].bind(encounter);
  encounter['splatter'] = (...args) => {
    const random = encounter['random'];
    let first = true;
    encounter['random'] = () => {
      const roll = random();
      if (!first) return roll;
      first = false;
      return count === 2 ? 0 : 0.999;
    };
    splatter(...args);
    encounter['random'] = random;
  };
}
const lineOf = (events: readonly GameEvent[] | undefined, text: string) =>
  (events ?? []).filter((event) => event.type === 'game_message' && JSON.stringify(event).includes(text));

describe('Xarpus’ size', () => {
  it.each([
    { players: 1, scale: undefined, hp: 3750, screechHp: 1247, feedingMax: 4870 },
    { players: 1, scale: 1, hp: 3750, screechHp: 1247, feedingMax: 4870 },
    { players: 2, scale: undefined, hp: 3750, screechHp: 1247, feedingMax: 4902 },
    { players: 3, scale: undefined, hp: 3750, screechHp: 1247, feedingMax: 4902 },
    { players: 4, scale: undefined, hp: 4375, screechHp: 1455, feedingMax: 5455 },
    { players: 5, scale: undefined, hp: 5000, screechHp: 1663, feedingMax: 6152 },
    { players: 1, scale: 5, hp: 5000, screechHp: 1663, feedingMax: 6152 },
    { players: 2, scale: 4, hp: 4375, screechHp: 1455, feedingMax: 5455 },
    // Fewer than the party is the party's own, and one he has not is Auto.
    { players: 4, scale: 2, hp: 4375, screechHp: 1455, feedingMax: 5455 },
    { players: 1, scale: 6, hp: 3750, screechHp: 1247, feedingMax: 4870 },
  ])('$players players at scale $scale: $hp', ({ players, scale, hp, screechHp, feedingMax }) => {
    const mechanics = scale === undefined ? {} : { [RAID_SCALE_KEY]: String(scale) };
    const base = team(APART.slice(0, players), { mechanics });
    expect(base.engine['worldState'].getNpc(XARPUS_FEEDING_ID)?.vitals).toEqual({ hp, maxHp: feedingMax });
    base.to(UP);
    expect(bossOf(base.engine)?.vitals).toEqual({ hp, maxHp: hp });

    const enrage = team(APART.slice(0, players), { mechanics: { ...mechanics, [XARPUS_START_KEY]: 'enrage' } });
    expect(bossOf(enrage.engine)?.vitals).toEqual({ hp: screechHp, maxHp: hp });
    for (const [left, screeches] of [
      [screechHp, true],
      [screechHp + 1, false],
    ] as const) {
      const run = team(APART.slice(0, players), { mechanics });
      run.to(FIRST_AIM - 1);
      run.engine.setBossHp(left);
      run.to(FIRST_AIM);
      expect(lineOf(run.events.get(FIRST_AIM), 'begins to stare')).toHaveLength(screeches ? 1 : 0);
    }
  });

  it('keeps a lone player’s rules at any scale: he spits, and splatters at random, as ever', () => {
    const play = (scale?: string) => {
      const run = team([[34, 29]], { mechanics: scale === undefined ? {} : { [RAID_SCALE_KEY]: scale } });
      run.to(200);
      return { spits: spitsIn(run.events), pools: poolsOf(run.engine) };
    };
    expect(play('5')).toEqual(play());
  });

  it('stays when a partner dies', () => {
    const { engine, encounter, to } = team(APART.slice(0, 4));
    to(UP);
    killNextTick(engine, encounter, THREE);
    to(UP + 4);
    engine.queueEncounterCommand({ encounter: 'xarpus', type: 'jump-to-phase', phase: 'enrage' });
    to(UP + 5);
    expect(bossOf(engine)?.vitals).toEqual({ hp: xarpusScreechHp(4375), maxHp: 4375 });
  });

  it('is part of the link, beside the phase', () => {
    const query = XARPUS_CONTROLS.routeQuery;
    expect(query?.read(new URLSearchParams('phase=enrage&scale=4'))).toEqual({
      [XARPUS_START_KEY]: 'enrage',
      [RAID_SCALE_KEY]: '4',
    });
    const written = (start: string, scale?: string) => query?.write({ [XARPUS_START_KEY]: start, raidScale: scale });
    expect([written('base'), written('enrage'), written('base', '4'), written('enrage', '4')]).toEqual([
      '',
      'phase=enrage',
      'scale=4',
      'phase=enrage&scale=4',
    ]);
  });
});

describe('where partners start', () => {
  it('is the entrance, each on a tile of its own that is not the user’s', () => {
    const starts = [XARPUS_PLAYER_START, ...[1, 2, 3, 4].map(xarpusPartnerStart)];
    expect(XARPUS_MAX_PARTNERS).toBe(4);
    expect(new Set(starts.map(String)).size).toBe(5);
    const open = new Set(XARPUS_OPEN_TILES.map(String));
    for (const tile of starts) expect(open).toContain(String(tile));
  });

  it('is refused to a fifth', () => {
    expect(() => team([...APART, [34, 28]])).toThrow('at most 4');
  });
});

describe('recorded rooms', () => {
  /** Plays a room's positions, hits and splatter rolls, and gives what he threw and every splash, by the room's ticks. */
  function replay({ spits, hits }: RecordedRoom) {
    const run = team(APART.slice(0, spits[0].at.length));
    const { engine, encounter } = run;
    const splatter = encounter['splatter'].bind(encounter);
    encounter['splatter'] = (from, next, late, ctx) => {
      const recorded = spits.find((spit) => UP + spit.landed === ctx.tick && sameTile(spit.at[spit.target], from));
      if (!recorded) throw new Error(`an unrecorded landing on ${ctx.tick - UP}`);
      // One for a player on that tile was rolled but is not in the recording.
      const wasted = next.length > 0 && sameTile(next[0], from) ? 1 : 0;
      const count = Math.max(1, recorded.splatters.length + wasted);
      const named = next.slice(0, count).map(String);
      const random = recorded.splatters.map(({ tile }) => tile).filter((tile) => !named.includes(String(tile)));
      encounter['random'] = () => (count === 2 ? 0 : 0.999);
      encounter['drawTile'] = () => random.shift() ?? null;
      splatter(from, next, late, ctx);
    };
    const end = spits[spits.length - 1].tick + 3;
    for (let tick = 1; tick <= end; tick++) {
      run.to(UP + tick);
      // He aims on the tick before the spit, from where everyone ended the one before that.
      const at = spits.find((spit) => spit.tick === tick + 2)?.at;
      for (const [index, tile] of at?.entries() ?? []) put(engine, IDS[index], tile);
      // A slot he spat on nobody in was one with the lone player under him.
      if (!at && (tick + 2) % 4 === 1) put(engine, USER, [34, 36]);
      for (const hit of hits) if (hit.tick === tick) hitHim(engine, USER, hit.landed - hit.tick);
    }
    return { events: run.events, end };
  }

  it.each(RECORDED_ROOMS)('$name: whom he spits at, where it splatters, and the tick every acid lands', (room) => {
    const { events, end } = replay(room);
    const expected: string[] = [];
    for (const { tick, at, target, landed, splatters } of room.spits) {
      expect(thrownAt(events.get(UP + tick), 400), `spit on ${tick}`).toEqual([at[target]]);
      expected.push(`${landed} ${at[target]}`);
      if (landed > end) continue;
      const from = at[target];
      expect(
        thrownAt(events.get(UP + landed), 0, from)
          .map(String)
          .sort(),
        `landing on ${landed}`,
      ).toEqual(splatters.map(({ tile }) => String(tile)).sort());
      for (const { tile, late } of splatters)
        expected.push(`${landed + chebyshevDistance(from, tile) + 1 + Number(late)} ${tile}`);
    }
    const splashes = [...events].flatMap(([tick, seen]) => splashesIn(seen).map((tile) => `${tick - UP} ${tile}`));
    expect(splashes.sort()).toEqual(expected.filter((splash) => Number.parseInt(splash, 10) <= end).sort());
  });

  it.each(RECORDED_TURNS)('passes over a player $why: $source from $turn to $target', ({ at, turn, target }) => {
    const { engine, encounter, events, to } = team(APART.slice(0, at.length));
    to(FIRST_AIM - 2);
    for (const [index, tile] of at.entries()) if (tile === null) killNextTick(engine, encounter, IDS[index]);
    to(FIRST_AIM - 1);
    for (const [index, tile] of at.entries()) if (tile !== null) put(engine, IDS[index], tile);
    encounter['turn'] = turn;
    to(FIRST_AIM + 1);
    expect(thrownAt(events.get(FIRST_AIM + 1), 400)).toEqual([at[target]]);
    // The order goes on from whom he spat at.
    expect(encounter['turn']).toBe((target + 1) % at.length);
  });
});

describe('whose turn it is', () => {
  /** Whom each spit went to, by the tile they never leave. */
  const targets = (events: ReadonlyMap<number, readonly GameEvent[]>, tiles: readonly Coordinate[]) =>
    spitsIn(events).map(({ tile }) => tiles.map(String).indexOf(String(tile)));

  it('goes round the user, then the partners by slot, every 4 ticks', () => {
    for (const players of [1, 2, 3, 4, 5]) {
      const run = team(APART.slice(0, players));
      run.to(FIRST_AIM + 40);
      const spits = spitsIn(run.events);
      expect(spits.map(({ tick }) => tick)).toEqual(Array.from({ length: 10 }, (_, i) => FIRST_AIM + 1 + 4 * i));
      expect(targets(run.events, APART)).toEqual(Array.from({ length: 10 }, (_, i) => i % players));
    }
  });

  it('passes over a dead partner without dealing the others’ turns again', () => {
    const { engine, encounter, events, to } = team(APART);
    to(FIRST_AIM + 1);
    killNextTick(engine, encounter, TWO);
    to(FIRST_AIM + 40);
    expect(targets(events, APART)).toEqual([0, 1, 3, 4, 0, 1, 3, 4, 0, 1]);
  });

  it('passes over a partner who dies on the very tick he aims', () => {
    const { engine, encounter, events, to } = team(APART.slice(0, 3));
    to(FIRST_AIM + 3);
    killNextTick(engine, encounter, ONE);
    to(FIRST_AIM + 5);
    expect(targets(events, APART)).toEqual([0, 2]);
  });

  it('waits when everyone is under him', () => {
    const { engine, events, to } = team(APART.slice(0, 3));
    to(FIRST_AIM + 1);
    for (const id of [USER, ONE, TWO]) put(engine, id, [34, 36]);
    to(FIRST_AIM + 8);
    expect(spitsIn(events)).toHaveLength(1);
    for (const [index, id] of [USER, ONE, TWO].entries()) put(engine, id, APART[index]);
    to(FIRST_AIM + 13);
    expect(targets(events, APART)).toEqual([0, 1]);
  });

  it('starts again with the user after a phase jump', () => {
    const { engine, events, to } = team(APART.slice(0, 3));
    to(FIRST_AIM + 5);
    expect(targets(events, APART)).toEqual([0, 1]);
    engine.queueEncounterCommand({ encounter: 'xarpus', type: 'jump-to-phase', phase: 'base' });
    to(FIRST_AIM + 6);
    events.clear();
    to(FIRST_AIM + 6 + FIRST_AIM + 5);
    expect(targets(events, APART)).toEqual([0, 1]);
  });
});

describe('splatters with a team', () => {
  /** The first landing's, whose target is the user, with everyone on `tiles` as he aims and `after` it. */
  function firstSplatters(tiles: readonly Coordinate[], count: 1 | 2, after = tiles, seed = 7) {
    const run = team(tiles, { seed });
    alwaysThrow(run.encounter, count);
    run.to(FIRST_AIM);
    for (const [index, tile] of after.entries()) put(run.engine, IDS[index], tile);
    while (poolsOf(run.engine).length === 0) run.to(run.engine.currentTick + 1);
    return thrownAt(run.events.get(run.engine.currentTick), 0);
  }

  it('go to the next one or two in turn, on the tiles they held as he aimed', () => {
    const moved: Coordinate[] = APART.map(([x, y]) => [x, y === 29 ? 31 : 39]);
    expect(firstSplatters(APART, 1, moved)).toEqual([APART[1]]);
    expect(firstSplatters(APART, 2, moved)).toEqual([APART[1], APART[2]]);
  });

  it('pass over whoever is under him', () => {
    const tiles: Coordinate[] = [APART[0], [34, 36], APART[2], APART[3]];
    expect(firstSplatters(tiles, 1)).toEqual([APART[2]]);
    expect(firstSplatters(tiles, 2)).toEqual([APART[2], APART[3]]);
  });

  it('take a random clear tile for whoever is missing', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const [first, second, ...rest] = firstSplatters(APART.slice(0, 2), 2, undefined, seed);
      expect(first).toEqual(APART[1]);
      expect(rest).toEqual([]);
      expect(isUnderXarpus(second)).toBe(false);
      expect([String(APART[0]), String(APART[1])]).not.toContain(String(second));
      seen.add(String(second));
    }
    expect(seen.size).toBeGreaterThan(6);
  });

  it('are not thrown at a player who stood where the spit landed, and nothing replaces one', () => {
    const [a, b, c] = APART;
    expect(firstSplatters([a, a], 1)).toEqual([]);
    expect(firstSplatters([a, a], 2)).toHaveLength(1);
    expect(firstSplatters([a, a, c], 1)).toEqual([]);
    expect(firstSplatters([a, a, c], 2)).toEqual([c]);
    expect(firstSplatters([a, b, a], 2)).toEqual([b]);
  });

  it('may both go to one tile that two players share', () => {
    expect(firstSplatters([APART[0], APART[1], APART[1]], 2)).toEqual([APART[1], APART[1]]);
  });

  it('are off with the bounces', () => {
    const { engine, events, to } = team(APART.slice(0, 3), { mechanics: { [XARPUS_BOUNCES_KEY]: false } });
    to(80);
    expect([...events.values()].flatMap((seen) => thrownAt(seen, 0))).toEqual([]);
    expect(new Set(poolsOf(engine))).toEqual(new Set(APART.slice(0, 3).map(String)));
  });
});

describe('what reaches each player', () => {
  const NO_BOUNCES = { [XARPUS_BOUNCES_KEY]: false };

  it('acid lands on whoever is in reach, by their own tile and whomever it was for', () => {
    // The first is for the user, who has left; ONE is on its tile, TWO beside it and THREE two away.
    const spat: Coordinate = [28, 29];
    const { engine, to } = team([spat, [38, 29], [38, 31], [38, 33]], { mechanics: NO_BOUNCES });
    to(FIRST_AIM);
    put(engine, USER, [36, 41]);
    put(engine, ONE, spat);
    put(engine, TWO, [29, 30]);
    put(engine, THREE, [30, 29]);
    while (poolsOf(engine).length === 0) to(engine.currentTick + 1);
    const damage = Object.fromEntries(
      hits(engine, 'Xarpus acid splash').map(({ targetId, baseDamage }) => [targetId, baseDamage]),
    );
    expect(Object.keys(damage).sort()).toEqual([ONE, TWO]);
    expect(damage[ONE]).toBeGreaterThanOrEqual(5);
    expect(damage[ONE]).toBeLessThanOrEqual(9);
    expect(damage[TWO]).toBeGreaterThanOrEqual(3);
    expect(damage[TWO]).toBeLessThanOrEqual(6);
    // Only those two are poisoned, and only the one on it is in the pool.
    expect([USER, ONE, TWO, THREE].map((id) => actorOf(engine, id).poisonState.poisonVarp > 0)).toEqual([
      false,
      true,
      true,
      false,
    ]);
    to(engine.currentTick + 1);
    expect(victims(engine, 'Xarpus acid pool')).toEqual([ONE]);
  });

  it('a pool hits whoever stands on it or runs across it, each for themselves', () => {
    const { engine, encounter, to } = team([APART[0], APART[1], APART[2]], {
      inputs: { [UP + 3]: [{ kind: 'walk', to: [36, 41] }] },
    });
    to(UP + 2);
    for (const tile of [
      [28, 29],
      [39, 41],
    ] as Coordinate[])
      encounter['pools'].set(String(tile), { tile, spawnTick: 1 });
    // Both partners set off for [36, 41], and only TWO's first run goes over the second pool.
    to(UP + 5);
    expect(hits(engine, 'Xarpus acid pool').map(({ tick, targetId }) => [tick, targetId])).toEqual(
      expect.arrayContaining([
        [UP + 4, USER],
        [UP + 5, TWO],
      ]),
    );
    expect(victims(engine, 'Xarpus acid pool')).not.toContain(ONE);
  });

  it('everyone under him is hit twice a tick, whoever he spits at', () => {
    const { engine, events, to } = team([APART[0], [34, 36], [33, 35], [32, 33]]);
    to(FIRST_AIM + 1);
    expect(spitsIn(events)).toHaveLength(1);
    const onTick = hits(engine, 'Under Xarpus').filter(({ tick }) => tick === FIRST_AIM + 1);
    expect(onTick.map(({ targetId }) => targetId).sort()).toEqual([ONE, ONE, TWO, TWO]);
    // His corner tile is free.
    expect(victims(engine, 'Under Xarpus')).not.toContain(THREE);
    const at = [...events.values()]
      .flat()
      .filter(isEncounterVisualEvent)
      .flatMap(({ projectiles }) => projectiles)
      .filter(({ spotAnimId }) => spotAnimId === XARPUS_SPOTS.guano)
      .map(({ target }) => (target.kind === 'tile' ? String(target.position) : ''));
    expect(new Set(at)).toEqual(new Set(['34,36', '33,35']));
  });

  it('no overhead prayer helps any of them', () => {
    const { engine, to } = team([
      [34, 36],
      [34, 34],
    ]);
    actorOf(engine, ONE).activePrayer = PrayerType.ProtectRange;
    to(UP + 12);
    const taken = hits(engine, 'Under Xarpus');
    expect(new Set(taken.map(({ targetId }) => targetId))).toEqual(new Set([USER, ONE]));
    for (const { baseDamage, effectiveDamage } of taken) expect(effectiveDamage).toBe(baseDamage);
  });

  it('a partner’s hits do not change what the user takes', () => {
    const own = (tiles: readonly Coordinate[]) => {
      const { engine, to } = team(tiles, { mechanics: NO_BOUNCES });
      to(UP + 20);
      return hits(engine, 'Under Xarpus')
        .filter(({ targetId }) => targetId === USER)
        .map(({ tick, baseDamage }) => [tick, baseDamage]);
    };
    const alone = own([[34, 36]]);
    expect(alone.length).toBeGreaterThan(10);
    expect(
      own([
        [34, 36],
        [33, 35],
        [35, 35],
      ]),
    ).toEqual(alone);
  });
});

describe('late spits with a team', () => {
  it('come on time for an attack by anyone as he aims', () => {
    for (const attacker of [undefined, USER, TWO]) {
      const { engine, to } = team(APART.slice(0, 3));
      to(FIRST_AIM);
      if (attacker !== undefined) hitHim(engine, attacker);
      while (poolsOf(engine).length === 0) to(engine.currentTick + 1);
      const due = FIRST_AIM + 1 + chebyshevDistance(APART[0], XARPUS_CENTER) - 1;
      expect(engine.currentTick, attacker).toBe(attacker === undefined ? due + 1 : due);
    }
  });
});

describe('his stare with a team', () => {
  const BESIDE = { n: [34, 38], s: [34, 32] } as const satisfies Record<string, Coordinate>;

  /** A fight whose first stare is to the north, where everyone stands. */
  function staredAt(weapon: number, inputs: Inputs, tough = true) {
    for (let seed = 1; seed < 60; seed++) {
      const run = team([BESIDE.n, BESIDE.n, BESIDE.n, BESIDE.s], {
        mechanics: { [XARPUS_START_KEY]: 'enrage' },
        seed,
        weapon,
        inputs,
        tough,
      });
      run.to(FIRST_STARE);
      if (run.encounter['stare']?.[0] === 'n') return run;
    }
    throw new Error('he never stared north first');
  }

  it.each([
    ['whip', WHIP, 1],
    ['scythe', SCYTHE, 3],
  ])('answers each attacker in it, once a hitsplat of their %s, and nobody else', (_, weapon, each) => {
    const { engine, events, to } = staredAt(weapon, attackOn(FIRST_STARE + 1));
    // All three partners attack, THREE from the south. The user stands with the other two and does not.
    to(FIRST_STARE + 2);
    const taken = hits(engine, 'Xarpus retaliation');
    expect(taken.map(({ tick, targetId }) => [tick, targetId])).toEqual(
      [ONE, TWO].flatMap((id) => Array.from({ length: each }, () => [FIRST_STARE + 2, id])),
    );
    for (const { baseDamage } of taken) {
      expect(baseDamage).toBeGreaterThanOrEqual(50);
      expect(baseDamage).toBeLessThanOrEqual(75);
    }
    const flights = (events.get(FIRST_STARE + 1) ?? [])
      .filter(isEncounterVisualEvent)
      .filter(({ projectiles }) => projectiles[0]?.startHeight === 350);
    expect(flights.map(({ projectiles, graphics }) => [projectiles[0].target, graphics[0].target])).toEqual(
      [ONE, TWO].map((actorId) => [
        expect.objectContaining({ actorId }),
        expect.objectContaining({ kind: 'attached', actorId }),
      ]),
    );
    // The line is each attacker's own to read, so the user reads none of theirs.
    expect(lineOf(events.get(FIRST_STARE + 1), 'staring in your direction')).toEqual([]);
  });

  it('tells and hits the user for their own attack alone', () => {
    const { engine, events, to } = staredAt(WHIP, {});
    engine.applyAction({ type: 'attackTarget', targetId: XARPUS_ID });
    to(FIRST_STARE + 2);
    expect(victims(engine, 'Xarpus retaliation').every((id) => id === USER)).toBe(true);
    expect(victims(engine, 'Xarpus retaliation')).not.toHaveLength(0);
    expect(lineOf(events.get(FIRST_STARE + 1), 'staring in your direction')).toHaveLength(1);
  });

  it('turns by its own clock and choice, whoever stands or attacks where', () => {
    const stares = (players: number) => {
      const run = team(APART.slice(0, players), { mechanics: { [XARPUS_START_KEY]: 'enrage' } });
      const seen: unknown[] = [];
      while (run.engine.currentTick < 90) {
        run.to(run.engine.currentTick + 1);
        seen.push(run.encounter['stare']);
      }
      return seen;
    };
    expect(stares(5)).toEqual(stares(1));
    for (const tile of APART.slice(0, 4)) {
      const seenFrom = (['nw', 'ne', 'sw', 'se'] as const).filter((quadrant) => isInQuadrant(tile, quadrant));
      expect(seenFrom).toHaveLength(1);
    }
  });

  it('plays his hit sound as the attacker’s own, for each hitsplat', () => {
    const { events, to } = staredAt(SCYTHE, attackOn(FIRST_STARE + 1));
    to(FIRST_STARE + 4);
    const owners = [...events.values()]
      .flat()
      .filter(({ type }) => type === XARPUS_HIT_SOUND_EVENT)
      .map(eventPlayerActorId);
    expect(owners.sort()).toEqual([ONE, ONE, ONE, TWO, TWO, TWO, THREE, THREE, THREE]);
  });

  it('kills an attacker and leaves the rest', () => {
    const { engine, to } = staredAt(SCYTHE, attackOn(FIRST_STARE + 1), false);
    to(FIRST_STARE + 12);
    expect([ONE, TWO, THREE].map((id) => actorOf(engine, id).alive)).toEqual([false, false, true]);
    expect(engine.getState().failedCondition).toBeNull();
  });
});

describe('deaths', () => {
  it('leave a spit and splatters in the air to land where they were going', () => {
    // The user's spit is aimed on 16 and splatters at ONE and TWO; ONE's own is aimed on 20.
    const { engine, encounter, events, to } = team(APART.slice(0, 3));
    alwaysThrow(encounter, 2);
    to(FIRST_AIM + 4);
    killNextTick(engine, encounter, ONE);
    to(FIRST_AIM + 5);
    expect(actorOf(engine, ONE).alive).toBe(false);
    expect(thrownAt(events.get(FIRST_AIM + 5), 400)).toEqual([APART[1]]);
    const before = engine.getDamageHistory().length;
    to(FIRST_AIM + 24);
    expect(poolsOf(engine)).toEqual(expect.arrayContaining(APART.slice(0, 3).map(String)));
    // Nothing more is done to the body.
    expect(
      engine
        .getDamageHistory()
        .slice(before)
        .map(({ targetId }) => targetId),
    ).not.toContain(ONE);
    expect(spitsIn(events).map(({ tile }) => APART.map(String).indexOf(String(tile)))).toEqual([0, 1, 2, 0, 2, 0]);
  });

  it('of the user end the fight', () => {
    const { engine, encounter, to } = team(APART.slice(0, 3), { mechanics: { infiniteHealth: false } });
    to(FIRST_AIM + 2);
    killNextTick(engine, encounter, USER);
    to(FIRST_AIM + 3);
    expect(engine.getState().failedCondition).toBe('Death');
  });

  it('of the user and a partner on one landing are each their own', () => {
    const { engine, to } = team([APART[0], APART[0], APART[2]], { mechanics: { infiniteHealth: false } });
    to(FIRST_AIM);
    for (const id of [USER, ONE]) setHp(engine, id, 1);
    while (poolsOf(engine).length === 0) to(engine.currentTick + 1);
    expect(victims(engine, 'Xarpus acid splash')).toEqual([USER, ONE]);
    expect([USER, ONE, TWO].map((id) => actorOf(engine, id).alive)).toEqual([false, false, true]);
  });

  it('of Xarpus end every hazard for everyone', () => {
    const { engine, to } = team([[34, 36], [34, 34], APART[2]]);
    to(FIRST_AIM + 2);
    engine.setBossHp(0);
    to(FIRST_AIM + 3);
    const before = engine.getDamageHistory().length;
    while (engine.getState().encounterOutcome.phase !== 'victory') to(engine.currentTick + 1);
    expect(engine.getDamageHistory()).toHaveLength(before);
  });
});
