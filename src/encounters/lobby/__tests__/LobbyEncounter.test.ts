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
import { SOTETSEG_NPC_ID } from '../../sotetseg/constants';
import { VERZIK_PHASE_THREE_NPC_ID } from '../../verzik/constants';
import { XARPUS_FEEDING_NPC_ID } from '../../xarpus/constants';
import { createLobbyArenaConfig, LobbyEncounter } from '../LobbyEncounter';
import {
  LOBBY_BOSS_NPCS,
  LOBBY_CENTER,
  LOBBY_FLOOR_RADIUS,
  LOBBY_GAZE,
  LOBBY_NPC_ENCOUNTERS,
  LOBBY_STATUE_SIZE,
  type LobbyStageStation,
  WARDEN_STANDING_NPC_ID,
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

/** Each station's center as a fraction of each viewport, in the default lobby camera. */
function screenFractions(stations: readonly LobbyStageStation[]) {
  const [startX, startY] = new LobbyEncounter().getDefaultPlayerStart();
  return [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
    { width: 1920, height: 1080 },
    { width: 765, height: 503 },
    { width: 844, height: 390 },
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

  it('stands all fifteen statues at once, group by group from west to east', () => {
    expect(LOBBY_BOSS_NPCS.map((boss) => [boss.actorId, boss.npcTypeId])).toEqual([
      ['lobby-npc-6', LEVIATHAN_NPC_ID],
      ['lobby-npc-4', DUKE_NPC_ID],
      ['lobby-npc-5', VARDORVIS_NPC_ID],
      ['lobby-npc-13', WHISPERER_NPC_ID],
      ['lobby-npc-8', OLM_HEAD_NPC_ID],
      ['lobby-npc-10', WARDEN_STANDING_NPC_ID],
      ['lobby-npc-14', SOTETSEG_NPC_ID],
      ['lobby-npc-12', XARPUS_FEEDING_NPC_ID],
      ['lobby-npc-9', VERZIK_PHASE_THREE_NPC_ID],
      ['lobby-npc-0', 7706],
      ['lobby-npc-2', 12821],
      ['lobby-npc-1', 14176],
      ['lobby-npc-11', DOOM_NPC_ID],
      ['lobby-npc-7', GRAARDOR_NPC_ID],
      ['lobby-npc-3', 2042],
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
      ...Array(5).fill('Raids'),
      ...Array(2).fill('Waves'),
      ...Array(4).fill('Bosses'),
    ]);
  });

  it('stands every statue whole on the floor, in one arc around the rim', () => {
    const floor = floorBetween([]);
    const occupied = new Set<string>();
    const reach = LOBBY_BOSS_NPCS.map((boss) => {
      const [x, y] = boss.position;
      for (let dx = 0; dx < LOBBY_STATUE_SIZE; dx++) {
        for (let dy = 0; dy < LOBBY_STATUE_SIZE; dy++) {
          const tile = tileKey(x + dx, y + dy);
          expect(floor.has(tile), boss.actorId).toBe(true);
          expect(occupied.has(tile), `${boss.actorId} shares ${tile}`).toBe(false);
          occupied.add(tile);
        }
      }
      const center = statueCenter(boss);
      return Math.hypot(center.x - LOBBY_CENTER.x, center.y - LOBBY_CENTER.y);
    });
    expect(Math.max(...reach) - Math.min(...reach)).toBeLessThan(1.5);
  });

  it('leaves a passage between Verzik and Zuk just east of the causeway axis', () => {
    const passage = LOBBY_CENTER.x + 1;
    for (const boss of LOBBY_BOSS_NPCS) {
      const center = statueCenter(boss);
      // Three walkable columns. The actual reach of the idles is checked against the posed models.
      const aside = Math.abs(center.x - passage);
      expect(aside - 2.3, boss.actorId).toBeGreaterThan(1);
      expect(aside - boss.drawnWidth / 2, boss.actorId).toBeGreaterThan(1);
      // The floor's last row: the causeway lies beyond it.
      expect(center.y, boss.actorId).toBeLessThan(LOBBY_CENTER.y + LOBBY_FLOOR_RADIUS);
    }
    const east = LOBBY_BOSS_NPCS.findIndex((boss) => statueCenter(boss).x > LOBBY_CENTER.x);
    expect([LOBBY_BOSS_NPCS[east - 1].npcTypeId, LOBBY_BOSS_NPCS[east].npcTypeId]).toEqual([
      VERZIK_PHASE_THREE_NPC_ID,
      7706,
    ]);
  });

  it('turns every face to the one shared point, allowing for the two that look aside in their idles', () => {
    /** How far, in degrees, a posed face looks to its right of the way its model stands. */
    const aside: Record<number, number> = { [VARDORVIS_NPC_ID]: 41, [OLM_HEAD_NPC_ID]: 28 };
    for (const boss of LOBBY_BOSS_NPCS) {
      const center = statueCenter(boss);
      // OSRS angles: 0 south, 512 west, 1024 north, 1536 east.
      const stands = (boss.facingAngle / 2048) * 360;
      const toward = (Math.atan2(center.x - LOBBY_GAZE.x, center.y - LOBBY_GAZE.y) * 180) / Math.PI;
      const off = toward - stands - (aside[boss.npcTypeId] ?? 0);
      expect(Math.abs(((((off + 180) % 360) + 360) % 360) - 180), boss.actorId).toBeLessThan(5);
    }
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

  it('blocks only the statues, and walls off no floor behind or between them', () => {
    // Nothing is walled off: every floor tile outside the blockers is reached from the arrival tile.
    const floor = floorBetween(LOBBY_BOSS_NPCS);
    expect(walkable).toEqual(floor);
    expect(walkable).toEqual(reachableFromStart(floor));
  });

  it('walks straight north from arrival to the rim, with two more open lanes on the east', () => {
    const [x, start] = new LobbyEncounter().getDefaultPlayerStart();
    expect(walkable.has(tileKey(x, start))).toBe(true);
    expect(x + 0.5).toBe(LOBBY_CENTER.x);
    const floor = floorBetween([]);
    for (let y = start; y + 0.5 <= LOBBY_CENTER.y + LOBBY_FLOOR_RADIUS; y++) {
      for (let lane = x; lane <= x + 2; lane++) {
        // Only the middle tile reaches the very last row of the circular floor.
        if (lane !== x && !floor.has(tileKey(lane, y))) continue;
        expect(walkable.has(tileKey(lane, y)), `aisle tile ${lane},${y}`).toBe(true);
      }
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

  it('shows every statue in the default lobby camera wherever the scene is wide enough for the arc', () => {
    for (const { label, x, y } of screenFractions(LOBBY_BOSS_NPCS)) {
      expect(x, label).toBeGreaterThan(0);
      expect(x, label).toBeLessThan(1);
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

  it('opens Xarpus from the grounded statue beside Verzik', () => {
    expect(LOBBY_BOSS_NPCS.find((boss) => boss.actorId === 'lobby-npc-12')).toMatchObject({
      npcTypeId: XARPUS_FEEDING_NPC_ID,
      available: true,
    });
    expect(LOBBY_NPC_ENCOUNTERS['lobby-npc-12']).toEqual({ encounterKind: 'xarpus', displayName: 'Xarpus' });
  });
});

describe('LobbyEncounter', () => {
  describe('interface methods', () => {
    const encounter = new LobbyEncounter();

    it('getDefaultPlayerStart returns lobby start position', () => {
      expect(encounter.getDefaultPlayerStart()).toEqual([31, 11]);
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

    expect(encounter.createNpcs([31, 11])).toEqual([]);
  });

  it('resolveHazards returns an empty list', () => {
    const encounter = new LobbyEncounter();

    const result = encounter.resolveHazards(
      {
        tick: 1,
        playerPos: [31, 11],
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
        playerPos: [31, 11],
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
      expect(() => engine.advanceTick([31, 11])).not.toThrow();
    }

    const state = engine.getState();
    expect(state.currentTick).toBe(10);
    expect(state.npcs).toEqual([]);
    expect(state.isAlive).toBe(true);
  });
});
