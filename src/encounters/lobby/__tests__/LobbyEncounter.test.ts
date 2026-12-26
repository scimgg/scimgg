import { describe, expect, it } from 'vitest';
import type { Encounter } from '../../../core/encounters/types';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { GRAARDOR_NPC_ID } from '../../../npcs/bandos/constants';
import { DOOM_NPC_ID } from '../../../npcs/doom/actors';
import { DUKE_NPC_ID } from '../../../npcs/duke/duke';
import { LEVIATHAN_NPC_ID } from '../../../npcs/leviathan/leviathan';
import { OLM_HEAD_ACTIVE_LOC_ID, OLM_HEAD_NPC_ID, OLM_SEQS } from '../../../npcs/olm/constants';
import { VARDORVIS_NPC_ID } from '../../../npcs/vardorvis/vardorvis';
import { WHISPERER_NPC_ID } from '../../../npcs/whisperer/whisperer';
import { createProjection3D } from '../../../render/projections/Projection3D';
import { createUnusedPlayerControlOps } from '../../../test/helpers/playerControlStubs';
import type { Coordinate } from '../../../types/simulation';
import { baseEncounterKind, VARDORVIS_KIND } from '../../catalog';
import { encounterDefaultCamera, encounterPresentationModuleForKind } from '../../presentationModules';
import { VERZIK_PHASE_THREE_NPC_ID } from '../../verzik/constants';
import { createLobbyArenaConfig, LobbyEncounter } from '../LobbyEncounter';
import {
  LOBBY_BOSS_NPCS,
  LOBBY_CENTER,
  LOBBY_FLOOR_RADIUS,
  LOBBY_NPC_ENCOUNTERS,
  LOBBY_STATUE_SIZE,
  type LobbyStageStation,
} from '../metadata';

function statueCenter({ position }: { position: readonly [number, number] }): { x: number; y: number } {
  return { x: position[0] + LOBBY_STATUE_SIZE / 2, y: position[1] + LOBBY_STATUE_SIZE / 2 };
}

const tileKey = (x: number, y: number) => `${x},${y}`;

/** Floor tiles inside the arena and outside every statue's 2.3-tile blocker. */
function floorBetween(stations: ReadonlyArray<{ position: readonly [number, number] }>): Set<string> {
  const floor = new Set<string>();
  for (let x = 0; x < 64; x++) {
    for (let y = 0; y < 64; y++) {
      const inArena = Math.hypot(x + 0.5 - LOBBY_CENTER.x, y + 0.5 - LOBBY_CENTER.y) <= LOBBY_FLOOR_RADIUS;
      const nearStatue = stations.some((station) => {
        const center = statueCenter(station);
        return Math.hypot(x + 0.5 - center.x, y + 0.5 - center.y) <= 2.3;
      });
      if (inArena && !nearStatue) floor.add(tileKey(x, y));
    }
  }
  return floor;
}

/** Tiles a player arriving at the start tile reaches, stepping between orthogonal neighbors. */
function reachableFromStart(walkable: ReadonlySet<string>): Set<string> {
  const start = new LobbyEncounter().getDefaultPlayerStart();
  const reached = new Set([tileKey(...start)]);
  const queue: Coordinate[] = [start];
  while (queue.length > 0) {
    const [x, y] = queue.shift() as Coordinate;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const key = tileKey(x + dx, y + dy);
      if (!walkable.has(key) || reached.has(key)) continue;
      reached.add(key);
      queue.push([x + dx, y + dy]);
    }
  }
  return reached;
}

/** Floor tiles touching a statue's blocker, corners included, that are not in `walkable`. */
function unwalkableAround(
  walkable: ReadonlySet<string>,
  stations: ReadonlyArray<{ position: readonly [number, number] }>,
): string[] {
  const missing: string[] = [];
  for (const station of stations) {
    const blocked = floorBetween([]);
    for (const key of floorBetween([station])) blocked.delete(key);
    for (const key of blocked) {
      const [x, y] = key.split(',').map(Number);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const beside = tileKey(x + dx, y + dy);
          if (!blocked.has(beside) && !walkable.has(beside)) missing.push(`${station.position}: ${beside}`);
        }
      }
    }
  }
  return missing;
}

/** Each station's center as a fraction of each viewport, in the default lobby camera. */
function screenFractions(stations: readonly LobbyStageStation[]) {
  const [startX, startY] = new LobbyEncounter().getDefaultPlayerStart();
  return [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
    { width: 1024, height: 768 },
    { width: 512, height: 334, logicalHeight: 334 },
  ].flatMap((viewport) => {
    const camera = encounterDefaultCamera('lobby', {}, undefined, viewport);
    const projection = createProjection3D(
      { ...viewport, dpr: 1 },
      { yaw: camera.yaw, pitch: camera.pitch, fovScale: camera.zoom, targetX: startX + 0.5, targetY: startY + 0.5 },
    );
    return stations.map((station, index) => {
      const screen = projection.tileToScreen({ ...statueCenter(station), level: 0 });
      return {
        label: `${index} at ${viewport.width}x${viewport.height}`,
        x: (screen?.x ?? Number.NaN) / viewport.width,
        y: (screen?.y ?? Number.NaN) / viewport.height,
      };
    });
  });
}

describe('lobby gallery', () => {
  const walkable = new LobbyEncounter().getArenaConfig().walkableTiles ?? new Set<string>();

  it('stands all thirteen statues at once, group by group from west to east', () => {
    expect(LOBBY_BOSS_NPCS.map((boss) => [boss.actorId, boss.npcTypeId, boss.position])).toEqual([
      ['lobby-npc-6', LEVIATHAN_NPC_ID, [19, 21]],
      ['lobby-npc-4', DUKE_NPC_ID, [18, 27]],
      ['lobby-npc-5', VARDORVIS_NPC_ID, [16, 34]],
      ['lobby-npc-12', WHISPERER_NPC_ID, [16, 40]],
      ['lobby-npc-8', OLM_HEAD_NPC_ID, [22, 34]],
      ['lobby-npc-10', 11756, [23, 40]],
      ['lobby-npc-9', VERZIK_PHASE_THREE_NPC_ID, [27, 45]],
      ['lobby-npc-0', 7706, [33, 44]],
      ['lobby-npc-2', 12821, [37, 39]],
      ['lobby-npc-1', 14176, [43, 41]],
      ['lobby-npc-7', GRAARDOR_NPC_ID, [43, 34]],
      ['lobby-npc-11', DOOM_NPC_ID, [43, 28]],
      ['lobby-npc-3', 2042, [41, 21]],
    ]);
    // Listed in the order they stand: each is clockwise from the one before, seen from the center.
    const bearings = LOBBY_BOSS_NPCS.map((boss) => {
      const { x, y } = statueCenter(boss);
      return Math.atan2(x - LOBBY_CENTER.x, y - LOBBY_CENTER.y);
    });
    for (let i = 1; i < bearings.length; i++) expect(bearings[i]).toBeGreaterThan(bearings[i - 1]);
    // The explore view frames a group at a time, so a group's statues are neighbors.
    const groups = LOBBY_BOSS_NPCS.map(({ actorId }) => {
      const kind = baseEncounterKind(LOBBY_NPC_ENCOUNTERS[actorId].encounterKind);
      return encounterPresentationModuleForKind(kind)?.presentation?.section ?? 'Bosses';
    });
    expect(groups).toEqual([
      ...Array(4).fill('Awakened'),
      ...Array(3).fill('Raids'),
      ...Array(2).fill('Waves'),
      ...Array(4).fill('Bosses'),
    ]);
  });

  it('mirrors its tips, every statue on the floor and turned inward', () => {
    const floor = floorBetween([]);
    for (const boss of LOBBY_BOSS_NPCS) {
      const [x, y] = boss.position;
      for (let dx = 0; dx < LOBBY_STATUE_SIZE; dx++) {
        for (let dy = 0; dy < LOBBY_STATUE_SIZE; dy++) {
          expect(floor.has(tileKey(x + dx, y + dy)), boss.actorId).toBe(true);
        }
      }
    }
    // Even with an extra statue west of the aisle, the two tips still pair up.
    const [west, east] = [statueCenter(LOBBY_BOSS_NPCS[0]), statueCenter(LOBBY_BOSS_NPCS[12])];
    expect(west.x + east.x).toBe(2 * LOBBY_CENTER.x);
    expect(west.y).toBe(east.y);
    // OSRS angles: 0 south, 512 west, 1024 north, 1536 east. The west side looks east of south, the east side west.
    expect(LOBBY_BOSS_NPCS.map((boss) => boss.facingAngle)).toEqual([
      1604, 1579, 1661, 1740, 1720, 1880, 1905, 51, 137, 228, 387, 489, 398,
    ]);
  });

  it('leaves a gap between the drawn widths of neighbors', () => {
    for (let i = 1; i < LOBBY_BOSS_NPCS.length; i++) {
      const [a, b] = [LOBBY_BOSS_NPCS[i - 1], LOBBY_BOSS_NPCS[i]];
      const [from, to] = [statueCenter(a), statueCenter(b)];
      const gap = Math.hypot(to.x - from.x, to.y - from.y) - (a.drawnWidth + b.drawnWidth) / 2;
      expect(gap, `${a.actorId} to ${b.actorId}`).toBeGreaterThan(0.75);
    }
  });

  it('opens Verzik from a statue of her final form', () => {
    const verzik = LOBBY_BOSS_NPCS.find((boss) => boss.npcTypeId === VERZIK_PHASE_THREE_NPC_ID);
    expect(verzik).toMatchObject({ actorId: 'lobby-npc-9', available: true });
    expect(verzik?.locFigure).toBeUndefined();
    expect(LOBBY_NPC_ENCOUNTERS['lobby-npc-9']).toEqual({
      encounterKind: 'verzik',
      displayName: 'Verzik Vitur',
    });
  });

  it('represents both claws and the head with one Great Olm encounter statue', () => {
    const olm = LOBBY_BOSS_NPCS.find((boss) => boss.npcTypeId === OLM_HEAD_NPC_ID)!;
    expect(olm).toMatchObject({
      actorId: 'lobby-npc-8',
      available: true,
      locFigure: {
        locId: OLM_HEAD_ACTIVE_LOC_ID,
        idleSeqId: OLM_SEQS.headNormal.idleLeft,
        leftClaw: { locId: 29884, idleSeqId: OLM_SEQS.leftClaw.idle },
        rightClaw: { locId: 29887, idleSeqId: OLM_SEQS.rightClaw.idle },
      },
    });
    expect(LOBBY_NPC_ENCOUNTERS[olm.actorId]).toEqual({
      encounterKind: 'great_olm',
      displayName: 'Great Olm',
    });
  });

  it('walks the whole floor of an empty arena', () => {
    const empty = floorBetween([]);
    expect(empty.size).toBe(1961);
    expect(createLobbyArenaConfig([]).walkableTiles).toEqual(empty);
  });

  it('blocks only the statues, and lets the player walk all the way round each one', () => {
    // Nothing is walled off: every floor tile outside the blockers is reached from the arrival tile.
    const floor = floorBetween(LOBBY_BOSS_NPCS);
    expect(walkable).toEqual(floor);
    expect(walkable).toEqual(reachableFromStart(floor));
    expect(walkable.size).toBe(1688);
    expect(unwalkableAround(walkable, LOBBY_BOSS_NPCS)).toEqual([]);
  });

  it('walks straight north from the arrival tile to the rim', () => {
    const [x, start] = new LobbyEncounter().getDefaultPlayerStart();
    for (let y = start; y + 0.5 <= LOBBY_CENTER.y + LOBBY_FLOOR_RADIUS; y++) {
      expect(walkable.has(tileKey(x, y)), `aisle tile ${x},${y}`).toBe(true);
    }
  });

  it('leaves the southern floor open and at least eight clear tiles between arrival and either tip', () => {
    const [startX, startY] = new LobbyEncounter().getDefaultPlayerStart();
    for (const boss of LOBBY_BOSS_NPCS) {
      const { x, y } = statueCenter(boss);
      expect(y, boss.actorId).toBeGreaterThanOrEqual(startY + 0.5);
      expect(Math.hypot(x - startX - 0.5, y - startY - 0.5) - 2.3, boss.actorId).toBeGreaterThan(8);
    }
    for (const tile of floorBetween([])) {
      if (Number(tile.split(',')[1]) < startY - 2) expect(walkable.has(tile), tile).toBe(true);
    }
  });

  it('shows every statue in the default lobby camera', () => {
    for (const { label, x, y } of screenFractions(LOBBY_BOSS_NPCS)) {
      expect(x, label).toBeGreaterThan(0.05);
      expect(x, label).toBeLessThan(0.95);
      expect(y, label).toBeGreaterThan(0);
      expect(y, label).toBeLessThan(1);
    }
  });

  it('opens Vardorvis from his statue', () => {
    const vardorvis = LOBBY_BOSS_NPCS.find((boss) => boss.npcTypeId === VARDORVIS_NPC_ID);
    expect(vardorvis).toMatchObject({ actorId: 'lobby-npc-5', available: true });
    expect(LOBBY_NPC_ENCOUNTERS['lobby-npc-5']).toEqual({
      encounterKind: VARDORVIS_KIND,
      displayName: 'Vardorvis',
    });
  });
});

describe('LobbyEncounter', () => {
  describe('interface methods', () => {
    const encounter = new LobbyEncounter();

    it('getDefaultPlayerStart returns lobby start position', () => {
      expect(encounter.getDefaultPlayerStart()).toEqual([31, 22]);
    });

    it('getIntroConfig returns teleport animation config', () => {
      const config = encounter.getIntroConfig();
      expect(config).not.toBeNull();
      expect(config!.facingAngle).toBe(1024);
      expect(config!.animationSeqId).toBe(12152);
    });

    it('kind is lobby', () => {
      expect(encounter.kind).toBe('lobby');
    });
  });

  it('creates no NPCs', () => {
    const encounter = new LobbyEncounter();

    expect(encounter.createNpcs([31, 22])).toEqual([]);
  });

  it('resolveHazards returns an empty list', () => {
    const encounter = new LobbyEncounter();

    const result = encounter.resolveHazards(
      {
        tick: 1,
        playerPos: [31, 22],
        world: {} as never,
        tickEvents: {} as never,
        logEvent: () => {},
        grantNextAttackSpeedup: () => {},
        spawnNpc: () => {},
        despawnNpc: () => {},
        ...createUnusedPlayerControlOps(),
      },
      {},
    );

    expect(result).toEqual([]);
  });

  it('takes no part in the NPC band: no band hooks and no per-NPC adapters', () => {
    const encounter: Encounter = new LobbyEncounter();

    expect([
      encounter.prepareNpcBand,
      encounter.moveNpc,
      encounter.resolveNpcLocalEffects,
      encounter.processNpcTick,
      encounter.completeNpcBand,
    ]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it('default mechanics config has infiniteHealth disabled', () => {
    const encounter = new LobbyEncounter();

    expect(encounter.getDefaultMechanicsConfig()).toEqual({ infiniteHealth: false });
  });

  it('processPostTick returns an empty list', () => {
    const encounter = new LobbyEncounter();

    const result = encounter.processPostTick(
      {
        tick: 1,
        playerPos: [31, 22],
        world: {} as never,
        tickEvents: {} as never,
        logEvent: () => {},
        grantNextAttackSpeedup: () => {},
        spawnNpc: () => {},
        despawnNpc: () => {},
        ...createUnusedPlayerControlOps(),
      },
      {},
    );

    expect(result).toEqual([]);
  });

  it('returns fresh encounter state objects each call', () => {
    const encounter = new LobbyEncounter();

    const stateOne = encounter.getSnapshot().state;
    const stateTwo = encounter.getSnapshot().state;

    expect(stateOne).not.toBe(stateTwo);
    (stateOne as Record<string, unknown>).marker = 1;
    expect((stateTwo as Record<string, unknown>).marker).toBeUndefined();
  });

  it('returns fresh encounter visuals objects each call', () => {
    const encounter = new LobbyEncounter();

    const visualsOne = encounter.getSnapshot().visuals;
    const visualsTwo = encounter.getSnapshot().visuals;

    expect(visualsOne).not.toBe(visualsTwo);
    expect(visualsOne).toEqual({});
    expect(visualsTwo).toEqual({});

    (visualsOne as Record<string, unknown>).marker = 42;
    expect(visualsOne).toEqual({ marker: 42 });
    expect(visualsTwo).toEqual({});
  });
  it('SimulationEngine advances 10 ticks with LobbyEncounter without crashing', () => {
    const engine = new SimulationEngine({ encounter: new LobbyEncounter(), objTypeLoader: null });

    for (let i = 0; i < 10; i += 1) {
      expect(() => engine.advanceTick([31, 22])).not.toThrow();
    }

    const state = engine.getState();
    expect(state.currentTick).toBe(10);
    expect(state.npcs).toEqual([]);
    expect(state.isAlive).toBe(true);
  });
});
