import { describe, expect, it } from 'vitest';
import type { Encounter } from '../../../core/encounters/types';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { VARDORVIS_NPC_ID } from '../../../npcs/vardorvis/vardorvis';
import { createProjection3D } from '../../../render/projections/Projection3D';
import { createUnusedPlayerControlOps } from '../../../test/helpers/playerControlStubs';
import { VARDORVIS_KIND } from '../../catalog';
import { encounterDefaultCamera } from '../../presentationModules';
import { LobbyEncounter } from '../LobbyEncounter';
import { LOBBY_BOSS_NPCS, LOBBY_NPC_ENCOUNTERS } from '../metadata';

const LOBBY_CENTER = { x: 31.5, y: 25.5 };

function statueCenter(boss: (typeof LOBBY_BOSS_NPCS)[number]): { x: number; y: number } {
  return { x: boss.position[0] + 1.5, y: boss.position[1] + 1.5 };
}

/** Statues west to east, by their bearing from the lobby center. */
function statuesWestToEast() {
  const bearing = (boss: (typeof LOBBY_BOSS_NPCS)[number]) => {
    const center = statueCenter(boss);
    return Math.atan2(center.y - LOBBY_CENTER.y, center.x - LOBBY_CENTER.x);
  };
  return [...LOBBY_BOSS_NPCS].sort((a, b) => bearing(b) - bearing(a));
}

describe('lobby statue layout', () => {
  const walkable = new LobbyEncounter().getArenaConfig().walkableTiles ?? new Set<string>();
  const isWalkable = (x: number, y: number) => walkable.has(`${x},${y}`);

  it('stands six statues west to east: Duke, Vardorvis, Yama, Zuk, Sol, Zulrah', () => {
    expect(statuesWestToEast().map((boss) => [boss.actorId, boss.npcTypeId, boss.position])).toEqual([
      ['lobby-npc-4', 12191, [19, 28]],
      ['lobby-npc-5', VARDORVIS_NPC_ID, [22, 33]],
      ['lobby-npc-1', 14176, [27, 36]],
      ['lobby-npc-0', 7706, [33, 36]],
      ['lobby-npc-2', 12821, [38, 33]],
      ['lobby-npc-3', 2042, [41, 28]],
    ]);
    expect(new Set(LOBBY_BOSS_NPCS.map((boss) => boss.actorId)).size).toBe(LOBBY_BOSS_NPCS.length);
  });

  it('spaces the statues evenly on an arc symmetric about north', () => {
    const centers = statuesWestToEast().map(statueCenter);
    // Mirror pairs about the north axis through the center: Duke and Zulrah, Vardorvis and Sol, Yama and Zuk.
    for (let i = 0; i < centers.length; i++) {
      const mirror = centers[centers.length - 1 - i];
      expect(centers[i].x - LOBBY_CENTER.x + (mirror.x - LOBBY_CENTER.x)).toBe(0);
      expect(centers[i].y).toBe(mirror.y);
    }
    // Whole tiles allow 5.83-6.00 tiles between neighbors, about 28° apart.
    const gaps = centers.slice(1).map((center, i) => Math.hypot(center.x - centers[i].x, center.y - centers[i].y));
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(5.8);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(0.2);
  });

  it('turns every statue to face the center', () => {
    for (const boss of LOBBY_BOSS_NPCS) {
      const center = statueCenter(boss);
      // OSRS angles: 0 south, 512 west, 1024 north, 1536 east. Facing the center points back along
      // the statue's offset from it.
      const toward = Math.atan2(center.x - LOBBY_CENTER.x, center.y - LOBBY_CENTER.y);
      const expected = Math.round((((toward / (2 * Math.PI)) * 2048) % 2048) + 2048) % 2048;
      expect(boss.facingAngle, boss.actorId).toBe(expected);
    }
  });

  it('blocks each statue, keeps the north pathway open between Yama and Zuk, and reaches every statue', () => {
    for (const boss of LOBBY_BOSS_NPCS) {
      const center = statueCenter(boss);
      expect(isWalkable(Math.floor(center.x), Math.floor(center.y)), boss.actorId).toBe(false);
    }
    // The north pathway runs from the center to the arena edge between Yama and Zuk.
    for (let y = 26; y <= 40; y++) expect(isWalkable(31, y), `north pathway tile 31,${y}`).toBe(true);

    const start = new LobbyEncounter().getDefaultPlayerStart();
    const reached = new Set([`${start[0]},${start[1]}`]);
    const queue: [number, number][] = [start];
    while (queue.length > 0) {
      const [x, y] = queue.shift() as [number, number];
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const key = `${x + dx},${y + dy}`;
        if (!walkable.has(key) || reached.has(key)) continue;
        reached.add(key);
        queue.push([x + dx, y + dy]);
      }
    }
    for (const boss of LOBBY_BOSS_NPCS) {
      const center = statueCenter(boss);
      const beside = [...reached].some((key) => {
        const [x, y] = key.split(',').map(Number);
        return Math.hypot(x + 0.5 - center.x, y + 0.5 - center.y) < 3.5;
      });
      expect(beside, `${boss.actorId} reachable from the start tile`).toBe(true);
    }
  });

  it('shows every statue in the default lobby camera', () => {
    const camera = encounterDefaultCamera('lobby');
    const [startX, startY] = new LobbyEncounter().getDefaultPlayerStart();
    for (const viewport of [
      { width: 1280, height: 720 },
      { width: 1024, height: 768 },
    ]) {
      const projection = createProjection3D(
        { ...viewport, dpr: 1 },
        { yaw: camera.yaw, pitch: camera.pitch, fovScale: camera.zoom, targetX: startX + 0.5, targetY: startY + 0.5 },
      );
      for (const boss of LOBBY_BOSS_NPCS) {
        const center = statueCenter(boss);
        const screen = projection.tileToScreen({ x: center.x, y: center.y, level: 0 });
        expect(screen, boss.actorId).not.toBeNull();
        const x = (screen?.x ?? Number.NaN) / viewport.width;
        const y = (screen?.y ?? Number.NaN) / viewport.height;
        expect(x, `${boss.actorId} at ${viewport.width}x${viewport.height}`).toBeGreaterThan(0.05);
        expect(x, `${boss.actorId} at ${viewport.width}x${viewport.height}`).toBeLessThan(0.95);
        expect(y, `${boss.actorId} at ${viewport.width}x${viewport.height}`).toBeGreaterThan(0);
        expect(y, `${boss.actorId} at ${viewport.width}x${viewport.height}`).toBeLessThan(1);
      }
    }
  });

  it('opens Vardorvis from his statue, with the copy of his encounter', () => {
    const vardorvis = LOBBY_BOSS_NPCS.find((boss) => boss.npcTypeId === VARDORVIS_NPC_ID);
    expect(vardorvis).toMatchObject({ actorId: 'lobby-npc-5', available: true });
    expect(LOBBY_NPC_ENCOUNTERS['lobby-npc-5']).toEqual({
      encounterKind: VARDORVIS_KIND,
      displayName: 'Vardorvis',
      description: 'Face Vardorvis in Awakened mode from the opening or start at a later phase.',
    });
  });
});

describe('LobbyEncounter', () => {
  describe('interface methods', () => {
    const encounter = new LobbyEncounter();

    it('getDefaultPlayerStart returns lobby start position', () => {
      expect(encounter.getDefaultPlayerStart()).toEqual([31, 25]);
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

    expect(encounter.createNpcs([31, 25])).toEqual([]);
  });

  it('resolveHazards returns an empty list', () => {
    const encounter = new LobbyEncounter();

    const result = encounter.resolveHazards(
      {
        tick: 1,
        playerPos: [31, 25],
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
        playerPos: [31, 25],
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
      expect(() => engine.advanceTick([31, 25])).not.toThrow();
    }

    const state = engine.getState();
    expect(state.currentTick).toBe(10);
    expect(state.npcs).toEqual([]);
    expect(state.isAlive).toBe(true);
  });
});
