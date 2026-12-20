import { describe, expect, it } from 'vitest';
import type { Encounter } from '../../../core/encounters/types';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { GRAARDOR_NPC_ID } from '../../../npcs/bandos/constants';
import { LEVIATHAN_NPC_ID } from '../../../npcs/leviathan/leviathan';
import { OLM_HEAD_ACTIVE_LOC_ID, OLM_HEAD_NPC_ID, OLM_SEQS } from '../../../npcs/olm/constants';
import { VARDORVIS_NPC_ID } from '../../../npcs/vardorvis/vardorvis';
import { createProjection3D } from '../../../render/projections/Projection3D';
import { createUnusedPlayerControlOps } from '../../../test/helpers/playerControlStubs';
import type { Coordinate } from '../../../types/simulation';
import { VARDORVIS_KIND } from '../../catalog';
import { encounterDefaultCamera } from '../../presentationModules';
import { VERZIK_PHASE_THREE_NPC_ID } from '../../verzik/constants';
import { createLobbyArenaConfig, LobbyEncounter } from '../LobbyEncounter';
import {
  LOBBY_BOSS_NPCS,
  LOBBY_CENTER,
  LOBBY_FLOOR_RADIUS,
  LOBBY_NPC_ENCOUNTERS,
  LOBBY_STATUE_SIZE,
  lobbyGalleryLayout,
} from '../metadata';

type Station = { position: readonly [number, number]; facingAngle: number };

function statueCenter({ position }: { position: readonly [number, number] }): { x: number; y: number } {
  return { x: position[0] + LOBBY_STATUE_SIZE / 2, y: position[1] + LOBBY_STATUE_SIZE / 2 };
}

/** Radians counterclockwise from east, as seen from the lobby center. */
function bearingOf(station: { position: readonly [number, number] }): number {
  const center = statueCenter(station);
  return Math.atan2(center.y - LOBBY_CENTER.y, center.x - LOBBY_CENTER.x);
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

/**
 * Where the route north passes the statues: between the two central statues of an even roster, or either side
 * of an odd roster's center statue, as bearings midway between theirs.
 */
function aisleBearingsOf(stations: readonly Station[]): number[] {
  const bearings = stations.map(bearingOf);
  const middle = (stations.length - 1) / 2;
  const between = (i: number) => (bearings[i] + bearings[i + 1]) / 2;
  return Number.isInteger(middle) ? [between(middle - 1), between(middle)] : [between(Math.floor(middle))];
}

/** The tiles along `bearing` out to the last full ring that the start tile does not reach. */
function blockedAlongAisle(reached: ReadonlySet<string>, bearing: number): string[] {
  const blocked: string[] = [];
  for (let r = 3; r <= LOBBY_FLOOR_RADIUS - 1; r += 0.25) {
    const key = tileKey(
      Math.floor(LOBBY_CENTER.x + r * Math.cos(bearing)),
      Math.floor(LOBBY_CENTER.y + r * Math.sin(bearing)),
    );
    if (!reached.has(key)) blocked.push(key);
  }
  return blocked;
}

/** Statues with no tile the start reaches within 3.5 tiles of their center. */
function unreachableStatues(reached: ReadonlySet<string>, stations: readonly Station[]): number[] {
  return stations.flatMap((station, index) => {
    const center = statueCenter(station);
    const beside = [...reached].some((key) => {
      const [x, y] = key.split(',').map(Number);
      return Math.hypot(x + 0.5 - center.x, y + 0.5 - center.y) < 3.5;
    });
    return beside ? [] : [index];
  });
}

/** The OSRS angle that faces the lobby center from a station: back along its offset from the center. */
function angleToCenter(station: Station): number {
  const center = statueCenter(station);
  const toward = Math.atan2(center.x - LOBBY_CENTER.x, center.y - LOBBY_CENTER.y);
  return Math.round((((toward / (2 * Math.PI)) * 2048) % 2048) + 2048) % 2048;
}

/** Each station's center as a fraction of each viewport, in the default lobby camera. */
function screenFractions(stations: readonly Station[]) {
  const [startX, startY] = new LobbyEncounter().getDefaultPlayerStart();
  return [
    { width: 1280, height: 720 },
    { width: 1024, height: 768 },
    { width: 512, height: 334 },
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

function neighborDistances(stations: readonly Station[]): number[] {
  return stations.slice(1).map((station, i) => {
    const a = statueCenter(stations[i]);
    const b = statueCenter(station);
    return Math.hypot(b.x - a.x, b.y - a.y);
  });
}

function expectMirroredAboutNorth(stations: readonly Station[]): void {
  for (let i = 0; i < stations.length; i++) {
    const center = statueCenter(stations[i]);
    const mirror = statueCenter(stations[stations.length - 1 - i]);
    expect(center.x - LOBBY_CENTER.x + (mirror.x - LOBBY_CENTER.x), `station ${i}`).toBe(0);
    expect(center.y, `station ${i}`).toBe(mirror.y);
  }
}

describe('lobby statue layout', () => {
  const walkable = new LobbyEncounter().getArenaConfig().walkableTiles ?? new Set<string>();
  const reached = reachableFromStart(walkable);

  it('stands ten statues west to east, with Yama and the Colosseum either side of the aisle and Verzik beside Olm', () => {
    expect(LOBBY_BOSS_NPCS.map((boss) => [boss.actorId, boss.npcTypeId, boss.position])).toEqual([
      ['lobby-npc-6', LEVIATHAN_NPC_ID, [10, 36]],
      ['lobby-npc-4', 12191, [13, 40]],
      ['lobby-npc-5', VARDORVIS_NPC_ID, [16, 43]],
      ['lobby-npc-0', 7706, [21, 45]],
      ['lobby-npc-1', 14176, [27, 47]],
      ['lobby-npc-2', 12821, [33, 47]],
      ['lobby-npc-8', OLM_HEAD_NPC_ID, [37, 46]],
      ['lobby-npc-9', VERZIK_PHASE_THREE_NPC_ID, [42, 43]],
      ['lobby-npc-7', GRAARDOR_NPC_ID, [47, 40]],
      ['lobby-npc-3', 2042, [50, 36]],
    ]);
    // The gallery is listed in the order it stands: each statue is east of (clockwise from) the one before.
    const bearings = LOBBY_BOSS_NPCS.map(bearingOf);
    for (let i = 1; i < bearings.length; i++) expect(bearings[i]).toBeLessThan(bearings[i - 1]);
    expect(new Set(LOBBY_BOSS_NPCS.map((boss) => boss.actorId)).size).toBe(LOBBY_BOSS_NPCS.length);
  });

  it('stands the ends and the aisle symmetrically about north, with the floor under every statue', () => {
    expectMirroredAboutNorth([LOBBY_BOSS_NPCS[0], LOBBY_BOSS_NPCS[9]]);
    expectMirroredAboutNorth([LOBBY_BOSS_NPCS[4], LOBBY_BOSS_NPCS[5]]);
    const floor = floorBetween([]);
    for (const boss of LOBBY_BOSS_NPCS) {
      const center = statueCenter(boss);
      expect(Math.hypot(center.x - LOBBY_CENTER.x, center.y - LOBBY_CENTER.y), boss.actorId).toBeGreaterThan(22.3);
      expect(Math.hypot(center.x - LOBBY_CENTER.x, center.y - LOBBY_CENTER.y), boss.actorId).toBeLessThan(23.7);
      const [x, y] = boss.position;
      for (let dx = 0; dx < LOBBY_STATUE_SIZE; dx++) {
        for (let dy = 0; dy < LOBBY_STATUE_SIZE; dy++) expect(floor.has(tileKey(x + dx, y + dy))).toBe(true);
      }
    }
  });

  it("spaces each half of the gallery by its statues' drawn widths, so the gaps between them look even", () => {
    // Center to center less half of each drawn width: the gap the eye sees. Each half spreads its gaps equally
    // (2.16 tiles in the west, 1.63 in the east, where the wider statues stand) before snapping to whole tiles.
    const drawnGaps = neighborDistances(LOBBY_BOSS_NPCS).map((distance, i) =>
      Number((distance - (LOBBY_BOSS_NPCS[i].drawnWidth + LOBBY_BOSS_NPCS[i + 1].drawnWidth) / 2).toFixed(2)),
    );
    expect(drawnGaps).toEqual([2.9, 1.87, 2.51, 2.02, 2.6, 1.42, 1.73, 1.98, 1.9]);
  });

  it('gives a wider statue more room on either side', () => {
    const even = lobbyGalleryLayout(Array(10).fill(LOBBY_STATUE_SIZE)).stations;
    const wide = lobbyGalleryLayout([3, 3, 6, 3, 3, 3, 3, 3, 3, 3]).stations;
    expect(neighborDistances(wide)[1]).toBeGreaterThan(neighborDistances(even)[1]);
    expect(neighborDistances(wide)[2]).toBeGreaterThan(neighborDistances(even)[2]);
    // The fixed statues stay put: the ends and the aisle.
    for (const i of [0, 4, 5, 9]) expect(wide[i]).toEqual(even[i]);
    // The other half is untouched.
    expect(wide.slice(5)).toEqual(even.slice(5));
  });

  it('opens Verzik from a statue of her final form, with the copy of her encounter', () => {
    const verzik = LOBBY_BOSS_NPCS.find((boss) => boss.npcTypeId === VERZIK_PHASE_THREE_NPC_ID);
    expect(verzik).toMatchObject({ actorId: 'lobby-npc-9', available: true });
    expect(verzik?.locFigure).toBeUndefined();
    expect(LOBBY_NPC_ENCOUNTERS['lobby-npc-9']).toEqual({
      encounterKind: 'verzik',
      displayName: 'Verzik Vitur',
      description: 'Fight Verzik in solo Normal Mode from Phase 2, Phase 3, webs, or enrage.',
    });
  });

  it('represents both claws and the head with one Great Olm encounter statue', () => {
    const OLM = LOBBY_BOSS_NPCS[6];
    expect(OLM).toMatchObject({
      available: true,
      locFigure: {
        locId: OLM_HEAD_ACTIVE_LOC_ID,
        idleSeqId: OLM_SEQS.headNormal.idleLeft,
        leftClaw: { locId: 29884, idleSeqId: OLM_SEQS.leftClaw.idle },
        rightClaw: { locId: 29887, idleSeqId: OLM_SEQS.rightClaw.idle },
      },
    });
    expect(LOBBY_NPC_ENCOUNTERS[OLM.actorId]).toEqual({
      encounterKind: 'great_olm',
      displayName: 'Great Olm',
      description: 'Solo the Great Olm in the Chambers of Xeric across all phases.',
    });
  });

  it('turns every statue to face the center', () => {
    // OSRS angles: 0 south, 512 west, 1024 north, 1536 east.
    for (const boss of LOBBY_BOSS_NPCS) expect(boss.facingAngle, boss.actorId).toBe(angleToCenter(boss));
  });

  it('walks the whole floor of an empty arena', () => {
    const empty = floorBetween([]);
    expect(empty.size).toBe(1961);
    expect(createLobbyArenaConfig([]).walkableTiles).toEqual(empty);
  });

  it('walks the floor the start reaches round the statues, and no pocket they wall off', () => {
    const floor = floorBetween(LOBBY_BOSS_NPCS);
    expect(walkable).toEqual(reachableFromStart(floor));
    // 10 floor tiles are shut in between the statues and the rim, such as the one behind Vardorvis and Zuk.
    expect([floor.size, walkable.size]).toEqual([1776, 1766]);
    expect(floor.has(tileKey(19, 46))).toBe(true);
    expect(walkable.has(tileKey(19, 46))).toBe(false);
    for (const boss of LOBBY_BOSS_NPCS) {
      const center = statueCenter(boss);
      expect(walkable.has(tileKey(Math.floor(center.x), Math.floor(center.y))), boss.actorId).toBe(false);
    }
  });

  it('walks straight north between Yama and the Colosseum to the rim, and to every statue', () => {
    // The central aisle runs from the start tile due north to the floor's last row.
    for (let y = 25; y + 0.5 <= LOBBY_CENTER.y + LOBBY_FLOOR_RADIUS; y++) {
      expect(reached.has(tileKey(31, y)), `aisle tile 31,${y}`).toBe(true);
    }
    const aisles = aisleBearingsOf(LOBBY_BOSS_NPCS);
    expect(aisles).toHaveLength(1);
    expect(aisles[0]).toBeCloseTo(Math.PI / 2, 12);
    expect(blockedAlongAisle(reached, aisles[0])).toEqual([]);
    expect(unreachableStatues(reached, LOBBY_BOSS_NPCS)).toEqual([]);
  });

  it('shows every statue in the default lobby camera', () => {
    for (const { label, x, y } of screenFractions(LOBBY_BOSS_NPCS)) {
      expect(x, label).toBeGreaterThan(0.05);
      expect(x, label).toBeLessThan(0.95);
      expect(y, label).toBeGreaterThan(0);
      expect(y, label).toBeLessThan(1);
    }
  });

  it("splits an odd roster's route north round its center statue, through an aisle either side", () => {
    // The lobby's roster is even; a statue fewer stands one at the center, between the same two ends.
    const { stations } = lobbyGalleryLayout(Array(LOBBY_BOSS_NPCS.length - 1).fill(LOBBY_STATUE_SIZE));
    expect(stations[0].position).toEqual(LOBBY_BOSS_NPCS[0].position);
    expect(stations.at(-1)?.position).toEqual(LOBBY_BOSS_NPCS.at(-1)?.position);
    expectMirroredAboutNorth(stations);
    for (const station of stations) expect(station.facingAngle).toBe(angleToCenter(station));

    const oddWalkable = createLobbyArenaConfig(stations).walkableTiles ?? new Set<string>();
    const oddFloor = floorBetween(stations);
    expect(oddWalkable).toEqual(reachableFromStart(oddFloor));
    expect([oddFloor.size, oddWalkable.size]).toEqual([1786, 1776]);

    // The central approach runs from the start tile due north to the front of the center statue's blocker.
    const middle = stations[(stations.length - 1) / 2];
    const front = statueCenter(middle).y - 2.3;
    for (let y = 25; y + 0.5 < front; y++) expect(oddWalkable.has(tileKey(31, y)), `approach tile 31,${y}`).toBe(true);
    expect(oddWalkable.has(tileKey(31, Math.floor(front) + 1))).toBe(false);

    const aisles = aisleBearingsOf(stations);
    expect(aisles).toHaveLength(2);
    expect(aisles[0] + aisles[1]).toBeCloseTo(Math.PI, 12);
    for (const bearing of aisles) expect(blockedAlongAisle(oddWalkable, bearing)).toEqual([]);
    expect(unreachableStatues(oddWalkable, stations)).toEqual([]);
  });

  it('lays out up to ten statues on distinct tiles, and refuses more or a width that is not positive', () => {
    expect(lobbyGalleryLayout([]).stations).toEqual([]);
    expect(lobbyGalleryLayout([LOBBY_STATUE_SIZE]).stations).toEqual([{ position: [30, 47], facingAngle: 0 }]);
    for (let count = 1; count <= 10; count++) {
      const { stations } = lobbyGalleryLayout(Array(count).fill(LOBBY_STATUE_SIZE));
      expect(stations).toHaveLength(count);
      expectMirroredAboutNorth(stations);
      const tiles = new Set(
        stations.flatMap(({ position: [x, y] }) =>
          Array.from({ length: LOBBY_STATUE_SIZE ** 2 }, (_, i) =>
            tileKey(x + (i % LOBBY_STATUE_SIZE), y + Math.floor(i / LOBBY_STATUE_SIZE)),
          ),
        ),
      );
      expect(tiles.size, `${count} statues`).toBe(count * LOBBY_STATUE_SIZE ** 2);
    }
    for (const widths of [Array(11).fill(LOBBY_STATUE_SIZE), [3, 0, 3], [3, -1, 3], [3, Number.NaN, 3]]) {
      expect(() => lobbyGalleryLayout(widths), String(widths)).toThrow(RangeError);
    }
    // Statues too wide for their half of the arc.
    expect(() => lobbyGalleryLayout(Array(10).fill(12))).toThrow(RangeError);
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
