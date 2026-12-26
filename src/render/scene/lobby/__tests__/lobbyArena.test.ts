import { afterEach, expect, it, vi } from 'vitest';
import { createLobbyArenaConfig } from '../../../../encounters/lobby/LobbyEncounter';
import {
  LOBBY_BOSS_NPCS,
  LOBBY_CENTER,
  LOBBY_FLOOR_RADIUS,
  LOBBY_STATUE_SIZE,
} from '../../../../encounters/lobby/metadata';
import { OSRS_TICK_MS } from '../../../../types/simulation';
import type { NpcMesh3DCommand, RenderQueue } from '../../../core/commands';
import { getLobbyEffectDefaults } from '../../lobbyEffectConfig';
import { buildPlazaDust } from '../lobbyAmbientFx';
import { buildArenaFloor } from '../lobbyArenaBase';
import { buildDebrisMesh, buildFallenColumnsMesh } from '../lobbyArenaProps';
import { LobbyArenaRenderer } from '../lobbyArenaRenderer';
import {
  buildStatueBeams,
  getStatueLights,
  lightAtHeight,
  lobbyStatueLights,
  statuePalette,
} from '../lobbyBossEffects';
import { buildLobbyCauseway, causewaySection } from '../lobbyCauseway';
import { type EmbeddedMeshCommand, lobbyStationCenter } from '../lobbyConstants';

const baseZ = 2.5;

afterEach(() => vi.unstubAllGlobals());

it('covers the playable tiles with low-opacity glass panes, not opaque paving', () => {
  const floor = buildArenaFloor(baseZ);
  expect(floor.depth).toBe('read');
  expect(floor.blend).toBe('normal');
  expect(floor.perVertexAlphas).toHaveLength(floor.positions.length / 3);
  const level = getLobbyEffectDefaults().arenaFloorTiles;
  expect(Math.max(...(floor.perVertexAlphas ?? []))).toBeCloseTo(level);
  const panes = new Set<string>();
  const depths = new Set<number>();
  for (let i = 0; i < floor.positions.length; i += 3) {
    const [x, y, z] = floor.positions.subarray(i, i + 3);
    depths.add(z);
    if (z === baseZ && !Number.isInteger(x) && !Number.isInteger(y)) {
      panes.add(`${Math.floor(x)},${Math.floor(y)}`);
      // Every pane shows, and none more than faintly.
      expect(floor.perVertexAlphas?.[i / 3]).toBeGreaterThan(0);
      expect(floor.perVertexAlphas?.[i / 3]).toBeLessThan(level / 2);
    }
  }
  expect(depths.size).toBeGreaterThanOrEqual(3);
  expect(panes).toEqual(createLobbyArenaConfig([]).walkableTiles);
});

it('rules a fine grid between the panes, brightest in the middle of the plaza and receding toward either end', () => {
  const floor = buildArenaFloor(baseZ);
  const { walkableTiles } = createLobbyArenaConfig([]);
  if (!walkableTiles) throw new Error('Lobby requires walkable tiles');
  const brightest = { foreground: 0, middle: 0, rim: 0 };
  let lines = 0;
  for (let i = 0; i < floor.positions.length; i += 3) {
    const [x, y, z] = floor.positions.subarray(i, i + 3);
    if (z <= baseZ) continue;
    lines++;
    // Just above the panes, along the whole-tile edges between them.
    expect(z - baseZ).toBeLessThan(0.01);
    expect(Number.isInteger(x) || Number.isInteger(y)).toBe(true);
    expect(Math.max(Math.abs(x - Math.round(x)), Math.abs(y - Math.round(y)))).toBeLessThan(0.04);
    const alpha = floor.perVertexAlphas?.[i / 3] ?? 0;
    if (alpha === 0) continue;
    // Lines only show where the glass is: a pane touches the nearest corner.
    const [cx, cy] = [Math.round(x), Math.round(y)];
    const touching = [
      [cx - 1, cy - 1],
      [cx, cy - 1],
      [cx - 1, cy],
      [cx, cy],
    ].filter(([tx, ty]) => walkableTiles.has(`${tx},${ty}`));
    expect(touching.length, `${x},${y}`).toBeGreaterThan(0);
    const north = y - LOBBY_CENTER.y;
    const zone = north < -12 ? 'foreground' : north > 20 ? 'rim' : north > 4 && north < 12 ? 'middle' : null;
    if (zone) brightest[zone] = Math.max(brightest[zone], alpha);
  }
  expect(lines).toBeGreaterThan(0);
  expect(brightest.middle).toBeCloseTo(getLobbyEffectDefaults().arenaFloorTiles, 1);
  expect(brightest.foreground).toBeLessThan(brightest.middle / 2);
  expect(brightest.rim).toBeLessThan(brightest.middle * 0.75);
});

it('leaves a gap to the broken causeway, clears the camera and loses its far end in the sky', () => {
  const path = buildLobbyCauseway(baseZ);
  expect(path).toMatchObject({ depth: 'read', blend: 'normal', cullFace: 'back', materialId: 'osrs-terrain' });
  expect(path.shaderId).toBeUndefined();
  const { positions, perVertexAlphas } = path;
  const rows = new Map<number, { left: number; right: number; opacity: number }>();
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = positions.subarray(i, i + 3);
    const north = y - LOBBY_CENTER.y;
    const row = rows.get(north) ?? { left: Infinity, right: -Infinity, opacity: 0 };
    row.left = Math.min(row.left, x - LOBBY_CENTER.x);
    row.right = Math.max(row.right, x - LOBBY_CENTER.x);
    row.opacity = Math.max(row.opacity, perVertexAlphas?.[i / 3] ?? 1);
    rows.set(north, row);
    // The orbit eye can sit 9.62 tiles north of the player. Even at the shallowest pitch
    // (60 JAU, about 10.5 degrees), the sight line to the last pane clears the deck.
    const fromGlass = north - LOBBY_FLOOR_RADIUS - 0.5;
    if (fromGlass < 10 && z - baseZ >= fromGlass * Math.tan((60 * Math.PI) / 1024)) {
      throw new Error(`Scenery in front of the player at ${x},${y},${z}`);
    }
  }
  const start = Math.min(...rows.keys());
  const end = Math.max(...rows.keys());
  expect(start).toBeGreaterThan(LOBBY_FLOOR_RADIUS + 3);
  expect(start).toBeLessThan(LOBBY_FLOOR_RADIUS + 6);
  expect(end).toBeGreaterThan(LOBBY_FLOOR_RADIUS * 3);
  expect(rows.get(end)?.opacity).toBe(0);
  const distant = [...rows].filter(([north]) => north > start + 25);
  expect(distant.some(([, row]) => row.left < -4 && row.right > 4 && row.opacity > 0.1)).toBe(true);
});

it('shears diagonally through sagging panes, with no fascia or seams bridging the deeper central gap', () => {
  const { positions, indices = [] } = buildLobbyCauseway(baseZ);
  const edge = { west: Infinity, middle: Infinity, east: Infinity };
  const dropped = new Set<number>();
  const cuts = new Set<number>();
  const start = causewaySection(0).y;
  for (let i = 0; i < indices.length; i += 3) {
    const corners = [indices[i], indices[i + 1], indices[i + 2]];
    const y = corners.map((v) => positions[v * 3 + 1] - start);
    if (Math.min(...y) >= 10) continue;
    const x = corners.map((v) => positions[v * 3] - LOBBY_CENTER.x);
    const z = corners.map((v) => positions[v * 3 + 2] - baseZ);
    expect(Math.max(...x) - Math.min(...x)).toBeLessThan(1.2);
    // Leave the central channel clear right down through the break, including
    // the underside of the deck and the hairlines which run between panes.
    if (Math.min(...x) < 0.5 && Math.max(...x) > -0.5) expect(Math.min(...y)).toBeGreaterThan(7);
    if (Math.max(...z) < -0.2) continue; // Loose shards below the deck.
    const side = x[0] < -4 ? 'west' : x[0] > 4 ? 'east' : 'middle';
    edge[side] = Math.min(edge[side], ...y);
    const near = y.indexOf(Math.min(...y));
    const far = y.indexOf(Math.max(...y));
    const area = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
    if (area > 0.5 && z[far] - z[near] > 0.4) dropped.add(Math.sign(x[0]));
    // A vertical cut face crosses most of a tile at an angle to both grid axes.
    if (area === 0 && Math.max(...x) - Math.min(...x) > 0.7 && y[far] - y[near] > 0.4) {
      cuts.add(Math.sign(x[far] - x[near]));
    }
  }
  expect(Math.max(edge.west, edge.east)).toBeLessThan(5);
  expect(edge.middle).toBeGreaterThan(Math.max(edge.west, edge.east));
  expect(dropped).toEqual(new Set([-1, 1]));
  expect(cuts).toEqual(new Set([-1, 1]));
});

it('continues the smoky panes and their fine bevels up the causeway, facing the camera', () => {
  const floor = buildArenaFloor(baseZ);
  const path = buildLobbyCauseway(baseZ);
  const { positions, indices = [], perVertexHslColors: colors, perVertexAlphas: alpha } = path;
  // Compare a whole course beyond the break to unlit glass away from the middle of the plaza.
  const start = causewaySection(15).y;
  const spacing = causewaySection(15.5).halfWidth / 7.5;
  const cold = new Set(floor.perVertexHslColors.filter((_, v) => floor.positions[v * 3 + 1] < LOBBY_CENTER.y - 8));
  const level = getLobbyEffectDefaults().arenaFloorTiles;
  const panes = new Map<number, Set<number>>();
  const bevels = new Set<string>();
  for (let i = 0; i < indices.length; i += 3) {
    const vertices = [indices[i], indices[i + 1], indices[i + 2]];
    const x = vertices.map((v) => (positions[v * 3] - LOBBY_CENTER.x) / spacing);
    const y = vertices.map((v) => positions[v * 3 + 1] - start);
    if (Math.min(...y) < 0 || Math.max(...y) > 3) continue;
    const area = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
    if (!area) {
      // Only the two outer edges need thickness, never a translucent wall
      // behind every tile in the same line of sight.
      expect(Math.min(...x.map(Math.abs))).toBeGreaterThan(7);
      continue;
    }
    expect(area).toBeGreaterThan(0);
    if (area < 0.1) {
      if (vertices.some((v) => alpha?.[v])) bevels.add(Math.max(...y) - Math.min(...y) < 0.1 ? 'across' : 'into');
      continue;
    }
    if (Math.max(...y) > 1) continue;
    // A one-tile pane inset on each side, with its center on an arena column.
    expect(area).toBeCloseTo(0.96 ** 2, 1);
    const column = (Math.max(...x) + Math.min(...x)) / 2;
    expect(Math.abs(column - Math.round(column))).toBeLessThan(0.08);
    const pane = panes.get(Math.round(column)) ?? new Set<number>();
    for (const v of vertices) {
      expect(cold.has(colors[v])).toBe(true);
      expect(alpha?.[v]).toBeGreaterThan(0);
      expect(alpha?.[v]).toBeLessThan(level / 2);
      pane.add(v);
    }
    panes.set(Math.round(column), pane);
  }
  expect(bevels).toEqual(new Set(['across', 'into']));
  expect(panes.size).toBe(15);
  const tones = [...panes.values()].map((pane) => {
    const [base, ...others] = [...pane].map((v) => colors[v]).sort((a, b) => a - b);
    expect(others).toEqual([base, base, base + 19]); // One bright corner in packed HSL.
    return base;
  });
  expect(new Set(tones).size).toBeGreaterThan(1);
});

it('lets the sky show through the standing shafts as through the drifting ruins', () => {
  const { positions, perVertexAlphas } = buildLobbyCauseway(baseZ);
  const sides = new Set<number>();
  const peak = getLobbyEffectDefaults().fallenColumns;
  const start = causewaySection(0).y;
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = positions.subarray(i, i + 3);
    if (z < baseZ + causewaySection(y - start).height + 1) continue;
    sides.add(Math.sign(x - LOBBY_CENTER.x));
    expect(perVertexAlphas?.[i / 3]).toBeGreaterThan(0);
    expect(perVertexAlphas?.[i / 3]).toBeLessThanOrEqual(Math.fround(peak));
  }
  expect(sides).toEqual(new Set([-1, 1]));
});

type Vec3 = [number, number, number];

const columnParams = [14, OSRS_TICK_MS / 1000, LOBBY_CENTER.x, LOBBY_CENTER.y];

// Groups the column vertices by the axis point (normal) and rolling rate (uv)
// that shader mode 14 turns them with, and decodes each piece's axis: uv is
// the signed rate times (run, rise) across the outward direction.
function columnPieces(columns: ReturnType<typeof buildFallenColumnsMesh>) {
  const key = (v: number) => `${columns.normals.subarray(v * 3, v * 3 + 3)}|${columns.uvs.subarray(v * 2, v * 2 + 2)}`;
  const indices = columns.indices ?? [];
  let sheared = 0;
  for (let i = 0; i < indices.length; i += 3) {
    if (key(indices[i + 1]) !== key(indices[i]) || key(indices[i + 2]) !== key(indices[i])) sheared++;
  }
  // A different axis or rate on even one cap or bevel face shears it off over time.
  expect(sheared).toBe(0);
  const pieces = new Map<string, { anchor: Vec3; spin: number[]; vertices: Vec3[] }>();
  for (let v = 0; v < columns.positions.length / 3; v++) {
    const piece = pieces.get(key(v)) ?? {
      anchor: [...columns.normals.subarray(v * 3, v * 3 + 3)] as Vec3,
      spin: [...columns.uvs.subarray(v * 2, v * 2 + 2)],
      vertices: [],
    };
    piece.vertices.push([...columns.positions.subarray(v * 3, v * 3 + 3)] as Vec3);
    pieces.set(key(v), piece);
  }
  return [...pieces.values()].map(({ anchor, spin, vertices }) => {
    const [x, y] = [anchor[0] - LOBBY_CENTER.x, anchor[1] - LOBBY_CENTER.y];
    const distance = Math.hypot(x, y);
    const speed = Math.hypot(spin[0], spin[1]);
    const axis = [(-y * spin[0]) / distance, (x * spin[0]) / distance, spin[1]].map((a) => a / speed);
    // Each vertex circles the point of the axis beside it.
    const orbits = vertices.map((vertex) => {
      const along = vertex.reduce((sum, v, a) => sum + (v - anchor[a]) * axis[a], 0);
      const center = anchor.map((p, a) => p + axis[a] * along);
      return { vertex, along, center, radius: Math.hypot(...vertex.map((v, a) => v - center[a])) };
    });
    return { speed, near: distance < LOBBY_FLOOR_RADIUS + 4, orbits };
  });
}

it('keeps the broken shafts below the glass and the distant ruins beyond it at every angle', () => {
  const columns = buildFallenColumnsMesh(baseZ);
  expect(columns.shaderId).toBe('scene-effects');
  expect(columns.uniforms?.u_animParams).toEqual(columnParams);
  const { walkableTiles } = createLobbyArenaConfig([]);
  if (!walkableTiles) throw new Error('Lobby requires walkable tiles');
  // Every corner of every walkable tile lies within this distance of the center.
  const tileReach = Math.max(
    ...[...walkableTiles].map((tile) => {
      const [x, y] = tile.split(',').map(Number);
      const dx = Math.max(Math.abs(x - LOBBY_CENTER.x), Math.abs(x + 1 - LOBBY_CENTER.x));
      const dy = Math.max(Math.abs(y - LOBBY_CENTER.y), Math.abs(y + 1 - LOBBY_CENTER.y));
      return Math.hypot(dx, dy);
    }),
  );
  expect(tileReach).toBeLessThanOrEqual(LOBBY_FLOOR_RADIUS + Math.SQRT1_2);
  const submerged = new Set<number>();
  const distant = new Set<string>();
  for (const { near, orbits } of columnPieces(columns)) {
    let clearance = Number.POSITIVE_INFINITY;
    let top = Number.NEGATIVE_INFINITY;
    for (const { vertex, center, radius } of orbits) {
      // At every angle a vertex stays within its orbit radius of the axis.
      clearance = Math.min(clearance, Math.hypot(center[0] - LOBBY_CENTER.x, center[1] - LOBBY_CENTER.y) - radius);
      top = Math.max(top, center[2] + radius);
      const dx = vertex[0] - LOBBY_CENTER.x;
      const dy = vertex[1] - LOBBY_CENTER.y;
      if (near) submerged.add(Math.sign(dx));
      else if (vertex[2] > baseZ) distant.add(`${Math.sign(dx)},${Math.sign(dy)}`);
    }
    if (near) {
      expect(clearance).toBeGreaterThan(LOBBY_FLOOR_RADIUS + Math.SQRT1_2);
      expect(top).toBeLessThan(baseZ);
    } else {
      expect(clearance).toBeGreaterThan(32);
    }
  }
  expect(submerged).toEqual(new Set([-1, 1]));
  expect(distant).toEqual(new Set(['-1,-1', '-1,1', '1,-1', '1,1']));
});

it('rolls each broken column about its own long axis at a slow rate of its own', () => {
  const pieces = columnPieces(buildFallenColumnsMesh(baseZ));
  const directions = { near: new Set<number>(), far: new Set<number>() };
  for (const { speed, near, orbits } of pieces) {
    expect((speed * 180) / Math.PI).toBeGreaterThanOrEqual(2.5);
    expect((speed * 180) / Math.PI).toBeLessThanOrEqual(4.5);
    // Only the shaft's own centerline keeps every facet, collar and broken
    // end at one of two radii, so the piece turns in place.
    const radii = orbits.map(({ radius }) => radius);
    const [narrow, wide] = [Math.min(...radii), Math.max(...radii)];
    expect(narrow).toBeGreaterThan(0.4);
    expect(radii.filter((r) => Math.min(r - narrow, wide - r) > 1e-4)).toEqual([]);
    // The rate's sign: the turn about the shaft from its collar to its break.
    directions[near ? 'near' : 'far'].add(Math.sign(orbits.reduce((sum, { along }) => sum + along, 0)));
  }
  expect(directions).toEqual({ near: new Set([-1, 1]), far: new Set([-1, 1]) });
  expect(new Set(pieces.map(({ speed }) => speed)).size).toBe(pieces.length);
});

it('keeps the columns turning on the game clock whatever the reduced-motion preference', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const standard = buildFallenColumnsMesh(baseZ);
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const reduced = buildFallenColumnsMesh(baseZ);
  for (const columns of [standard, reduced]) {
    expect(columns.uniforms?.u_animParams).toEqual(columnParams);
  }
  expect(reduced.positions).toEqual(standard.positions);
  // The axes, rates and faint alpha stay as authored.
  expect(reduced.normals).toEqual(standard.normals);
  expect(reduced.uvs).toEqual(standard.uvs);
  expect(reduced.perVertexAlphas).toEqual(standard.perVertexAlphas);
  expect(reduced.perVertexHslColors).toEqual(standard.perVertexHslColors);
});

it('rests the rubble on the glass either side of the open approach', () => {
  const debris = buildDebrisMesh(baseZ);
  const { walkableTiles } = createLobbyArenaConfig([]);
  if (!walkableTiles) throw new Error('Lobby requires walkable tiles');
  const stoneAlpha = getLobbyEffectDefaults().debris;
  expect(Math.max(...(debris.perVertexAlphas ?? []))).toBeCloseTo(stoneAlpha);
  const feet = new Set<number>();
  const tops = new Set<number>();
  for (let i = 0; i < debris.positions.length; i += 3) {
    const [x, y, z] = debris.positions.subarray(i, i + 3);
    expect(walkableTiles.has(`${Math.floor(x)},${Math.floor(y)}`)).toBe(true);
    expect(Math.abs(x - LOBBY_CENTER.x)).toBeGreaterThan(4);
    expect(z).toBeGreaterThanOrEqual(baseZ);
    expect(z).toBeLessThan(baseZ + 0.5);
    expect(debris.perVertexAlphas?.[i / 3]).toBeCloseTo(stoneAlpha);
    if (y >= LOBBY_CENTER.y) continue;
    const side = Math.sign(x - LOBBY_CENTER.x);
    if (z === baseZ) feet.add(side);
    if (z > baseZ + 0.15) tops.add(side);
  }
  expect(feet).toEqual(new Set([-1, 1]));
  expect(tops).toEqual(feet);
});

it('scatters stable, solid fragments from the rear panes to the gallery without entering statue footprints', () => {
  const debris = buildDebrisMesh(baseZ);
  expect(buildDebrisMesh(baseZ).positions).toEqual(debris.positions);
  const regions = new Set<string>();
  for (let i = 0; i < debris.positions.length; i += 3) {
    const [x, y, z] = debris.positions.subarray(i, i + 3);
    if (z === baseZ) continue;
    for (const station of LOBBY_BOSS_NPCS.map(lobbyStationCenter)) {
      if (Math.max(Math.abs(x - station.x), Math.abs(y - station.y)) < LOBBY_STATUE_SIZE / 2) {
        throw new Error(`Fragment inside statue footprint at ${x},${y}`);
      }
    }
    const offset = y - LOBBY_CENTER.y;
    const zone = offset < -8 ? 'rear' : offset < -3 ? 'near' : offset < 3 ? 'sides' : 'gallery';
    regions.add(`${x < LOBBY_CENTER.x ? 'west' : 'east'}-${zone}`);
  }
  expect(regions.size).toBe(8);
});

/** The walls and the pools of `beams`, told apart by the power the mesh carries per vertex. */
function lightParts(beams: ReturnType<typeof buildStatueBeams>) {
  const parts = { walls: [] as number[], pool: [] as number[] };
  for (let v = 0; v < beams.positions.length / 3; v++) parts[beams.uvs[v * 2] === 0 ? 'pool' : 'walls'].push(v);
  return parts;
}

it('stands one light behind each of the thirteen statues, apart from its neighbors, none outshining another', () => {
  const lights = lobbyStatueLights();
  expect(LOBBY_BOSS_NPCS).toHaveLength(13);
  expect(lights.map(({ x, y }) => ({ x, y }))).toEqual(LOBBY_BOSS_NPCS.map(lobbyStationCenter));
  for (const [i, light] of lights.entries()) {
    const boss = LOBBY_BOSS_NPCS[i];
    // The figure stands inside its own light.
    expect(light.radius * 2, boss.actorId).toBeGreaterThan(boss.drawnWidth);
    for (const other of lights) {
      if (other === light) continue;
      const gap = Math.hypot(other.focus.x - light.focus.x, other.focus.y - light.focus.y);
      expect(light.radius + other.radius, boss.actorId).toBeLessThan(gap);
    }
    const beams = buildStatueBeams(baseZ, light);
    expect(beams).toMatchObject({ cullFace: 'front', depth: 'read', blend: 'normal' });
    expect(beams.uvs).toHaveLength((beams.positions.length / 3) * 2);
    const peak = Math.max(...(beams.perVertexAlphas ?? []));
    expect(peak, boss.actorId).toBeCloseTo(getLobbyEffectDefaults().statueBeams);
  }
});

it('shares dusk across the gallery, keeping a distinct core, glint and focused backlight for each statue', () => {
  const colors = lobbyStatueLights().map((light) => {
    const beams = buildStatueBeams(baseZ, light);
    const { walls, pool } = lightParts(beams);
    const shafts = walls.filter((v) => beams.uvs[v * 2] === 2);
    const resting = (vertices: number[]) => vertices.map((v) => beams.perVertexHslColors[v]).join();
    return {
      dusk: resting(shafts),
      core: resting(walls.filter((v) => beams.uvs[v * 2] === 4)),
      pool: resting(pool),
      focused: shafts.map((v) => beams.uvs[v * 2 + 1]).join(),
    };
  });
  expect(new Set(colors.map((light) => light.dusk)).size).toBe(1);
  for (const part of ['core', 'pool', 'focused'] as const)
    expect(new Set(colors.map((light) => light[part])).size).toBe(13);
  // A statue with no color of its own is lit plainly, not in another's.
  const plain = statuePalette('lobby-npc-unknown');
  for (const { actorId } of LOBBY_BOSS_NPCS) expect(statuePalette(actorId), actorId).not.toEqual(plain);
});

it('aims the light forward without moving the footprint', () => {
  const [light] = getStatueLights([{ x: 4.5, y: 6.5, facingAngle: 512, beamFocusForward: 0.44 }]);
  expect([light.x, light.y]).toEqual([4.5, 6.5]);
  expect(light.focus.x).toBeCloseTo(4.06);
  expect(light.focus.y).toBeCloseTo(6.5);
});

it('fits the closer optical gap even beside a wide aisle, and opens unconstrained lights to the statue', () => {
  const station = { x: 0, y: 0, facingAngle: 512 };
  const neighbor = { ...station, x: 5, beamFocusForward: 1 };
  const [left, middle] = getStatueLights([station, neighbor, { ...station, x: 14 }]);
  const gap = middle.focus.x - left.focus.x;
  expect(left.radius * 2).toBeLessThanOrEqual(gap);
  expect(middle.radius * 2).toBeLessThanOrEqual(gap);
  expect(middle.radius).toBe(getStatueLights([station, neighbor])[1].radius);
  const [narrow, wide] = getStatueLights([
    { ...station, drawnWidth: 2 },
    { ...station, x: 20, drawnWidth: 5 },
  ]);
  expect(narrow.radius).toBeLessThan(wide.radius);
});

/** The north side of each of the light's walls, ring by ring from the bottom, with the power each draws at. */
function lightWalls(beams: ReturnType<typeof buildStatueBeams>, light: { focus: { y: number } }) {
  const walls = new Map<string, Array<{ x: number; height: number; radius: number; alpha: number; power: number }>>();
  for (let v = 0; v < beams.positions.length / 3; v++) {
    const power = beams.uvs[v * 2];
    if (power === 0 || beams.normals[v * 3 + 1] !== 1) continue;
    // The halo stands wider than the shaft; the core shares the shaft's wall but draws in tighter.
    const key = power === 3 ? 'halo' : power === 4 ? 'core' : 'shaft';
    walls.set(key, [
      ...(walls.get(key) ?? []),
      {
        x: beams.positions[v * 3],
        height: beams.positions[v * 3 + 2] - baseZ,
        radius: beams.positions[v * 3 + 1] - light.focus.y,
        alpha: beams.perVertexAlphas?.[v] ?? 1,
        power,
      },
    ]);
  }
  return walls;
}

it('leans through the statue, concentrating the light behind the body with a faint reflection below', () => {
  const [light] = getStatueLights([{ x: 0, y: 0, facingAngle: 0 }]);
  const beams = buildStatueBeams(baseZ, light);
  const walls = lightWalls(beams, light);
  // A broad halo and the shaft, both meeting their neighbors softly, and a narrower hot core on the shaft's wall.
  expect([...walls.keys()].sort()).toEqual(['core', 'halo', 'shaft']);
  const rings = walls.get('shaft') ?? [];
  // The shaft meets its neighbors with zero slope, as the halo does at least.
  expect(new Set(rings.map(({ power }) => power))).toEqual(new Set([2]));
  for (const { power } of walls.get('halo') ?? []) expect(power).toBeGreaterThanOrEqual(2);
  const peakAlpha = Math.max(...rings.map(({ alpha }) => alpha));
  const peak = rings.findIndex(({ alpha }) => alpha === peakAlpha);
  expect(rings[0].height).toBeLessThan(-LOBBY_STATUE_SIZE);
  expect(rings[0].alpha).toBe(0);
  expect(rings[peak].x).toBeCloseTo(light.focus.x);
  expect(rings[peak].height).toBeGreaterThan(0);
  expect(rings[peak].height).toBeLessThan(LOBBY_STATUE_SIZE / 2);
  const glass = rings.find((ring) => ring.height === 0);
  expect(glass?.x).toBeGreaterThan(light.focus.x);
  for (const [i, { radius, height, alpha, x }] of rings.entries()) {
    expect(radius).toBeGreaterThan(light.radius / 2);
    expect(radius).toBeLessThanOrEqual(Math.fround(light.radius));
    if (i > 0 && height <= 0) expect(x).toBeGreaterThan(rings[i - 1].x);
    if (height > 0) expect(x).toBeLessThan(rings[i - 1].x);
    if (height >= 0 && i <= peak) expect(radius).toBeCloseTo(light.radius);
    if (i > peak) expect(radius).toBeLessThanOrEqual(rings[i - 1].radius);
    if (height > LOBBY_STATUE_SIZE) {
      expect(radius).toBeLessThan(light.radius);
      expect(alpha).toBeLessThan(peakAlpha);
    }
    // The reflection below the glass is fainter, and fades out deeper down.
    if (height < 0) expect(alpha).toBeLessThan(peakAlpha / 2);
    if (height < -1) expect(alpha).toBeLessThan(peakAlpha / 4);
    if (i > peak) expect(alpha).toBeLessThanOrEqual(rings[i - 1].alpha);
  }
  // Still strong past the shoulders of a statue, then dying away well above the tallest head.
  const shoulder = rings.find(({ height }) => height > LOBBY_STATUE_SIZE);
  expect(shoulder?.alpha).toBeGreaterThan(peakAlpha / 2);
  expect(shoulder?.alpha).toBeLessThan(peakAlpha);
  const high = rings.find(({ height }) => height >= LOBBY_STATUE_SIZE * 2);
  expect(high?.alpha).toBeGreaterThan(0);
  expect(high?.alpha).toBeLessThan(peakAlpha / 6);
  expect(rings.at(-1)?.alpha).toBe(0);

  // The halo stands wider than the shaft and dimmer, and reaches higher.
  const halo = walls.get('halo') ?? [];
  for (const { radius, height } of halo) {
    expect(radius).toBeGreaterThan(lightAtHeight(light, height).radius * 1.3);
  }
  expect(Math.max(...halo.map(({ alpha }) => alpha))).toBeLessThan(peakAlpha * 0.6);
  expect(Math.max(...halo.map(({ height }) => height))).toBeGreaterThan(rings.at(-1)?.height ?? 0);
  // The core burns low on the body, inside the shaft's own wall.
  const core = walls.get('core') ?? [];
  const hottest = core.reduce((best, ring) => (ring.alpha > best.alpha ? ring : best));
  expect(hottest.height).toBeGreaterThan(0);
  expect(hottest.height).toBeLessThan(2);
  for (const { radius, height } of core) expect(radius).toBeCloseTo(lightAtHeight(light, height).radius);
  expect(core.at(-1)?.alpha).toBe(0);
});

it('pools each light on the glass, turned the way the statue faces and wider than deep', () => {
  // Facing west, so across the figure runs north and south.
  const [light] = getStatueLights([{ x: 0, y: 0, facingAngle: 512 }]);
  const beams = buildStatueBeams(baseZ, light);
  const { pool } = lightParts(beams);
  const along = (axis: 0 | 1) => {
    const at = pool.map((v) => beams.positions[v * 3 + axis]);
    return { least: Math.min(...at), most: Math.max(...at) };
  };
  const [x, y] = [along(0), along(1)];
  expect(y.most - y.least).toBeGreaterThan((x.most - x.least) * 1.2);
  expect(y.most).toBeCloseTo(-y.least);
  // It reaches further in front of the feet than behind them, and is clear at its edge.
  expect(-x.least).toBeGreaterThan(x.most);
  expect(beams.perVertexAlphas?.[pool.at(-1)!]).toBe(0);
  for (const v of pool) {
    const height = beams.positions[v * 3 + 2] - baseZ;
    expect(height).toBeGreaterThan(0);
    expect(height).toBeLessThan(0.005);
  }
});

it('winds every face of every pool to survive the front-face cull, as the far walls do', () => {
  // The camera looks down on the glass, and with yaw 0 screen up is north: a face drawn counterclockwise
  // in the plane (east, north) faces the camera and is culled. Every face of a pool must be clockwise.
  for (const light of lobbyStatueLights()) {
    const beams = buildStatueBeams(baseZ, light);
    const indices = beams.indices ?? [];
    let faces = 0;
    for (let t = 0; t < indices.length; t += 3) {
      const corners = [indices[t], indices[t + 1], indices[t + 2]];
      if (corners.some((v) => beams.uvs[v * 2] !== 0)) continue;
      const [a, b, c] = corners.map((v) => [beams.positions[v * 3], beams.positions[v * 3 + 1]]);
      const signedArea = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      expect(signedArea, `pool face ${t / 3}`).toBeLessThan(0);
      faces++;
    }
    // A fan and three rings beyond it.
    expect(faces).toBe(36 * (1 + 2 * 3));
  }
});

it('tracks the sloping edge of the light at each mote’s height above the glass', () => {
  const [light] = getStatueLights([{ x: 4.5, y: 6.5, facingAngle: 512, beamFocusForward: 0.44 }]);
  const beams = buildStatueBeams(baseZ, light);
  const dust = buildPlazaDust(baseZ, [light]);
  // The shaft's east edge, ring by ring.
  const edge = [];
  for (let i = 0; i < beams.positions.length; i += 3) {
    const power = beams.uvs[(i / 3) * 2];
    if (beams.normals[i] === 1 && power === 2) {
      edge.push({ x: beams.positions[i], z: beams.positions[i + 2] });
    }
  }
  const heights = new Set<number>();
  for (let i = 0; i < dust.positions.length; i += 3) {
    const z = dust.positions[i + 2];
    if (heights.has(z)) continue;
    heights.add(z);
    const upper = edge.findIndex((point) => point.z >= z);
    const a = edge[upper - 1];
    const b = edge[upper];
    const radius = dust.uvs[(i / 3) * 2];
    expect(dust.normals[i] + radius).toBeCloseTo(a.x + ((z - a.z) / (b.z - a.z)) * (b.x - a.x), 5);
  }
  expect(heights.size).toBeGreaterThan(0);
});

const BEAMS = LOBBY_BOSS_NPCS.map(({ actorId }) => `lobby-statue-beams:${actorId}`);

function drawArena(
  renderer: LobbyArenaRenderer,
  reflections?: NpcMesh3DCommand[],
  lookAt?: Parameters<LobbyArenaRenderer['renderTo']>[3],
) {
  const queue: RenderQueue = { replayPresentationReady: true, commands: [] };
  renderer.renderTo(queue, { width: 1280, height: 720, dpr: 1 }, reflections, lookAt);
  return queue.commands as EmbeddedMeshCommand[];
}

it('layers the reflections under the glass and the light over it, reusing native buffers at app defaults', () => {
  const renderer = new LobbyArenaRenderer();
  const reflection: NpcMesh3DCommand = {
    kind: 'mesh3d',
    meshId: 'npc-reflected',
    materialId: 'osrs-npc',
    modelMatrix: new Float32Array(16).fill(7),
    positions: new Float32Array(9),
  };
  const render = () => drawArena(renderer, [reflection]);
  const native = render();
  const flags = Object.fromEntries(Object.entries(getLobbyEffectDefaults()).map(([k, v]) => [`lobby_${k}_alpha`, v]));
  renderer.setEffectFlags(flags);
  const defaults = render();
  expect(defaults).toHaveLength(native.length);
  for (const [i, command] of defaults.entries()) {
    expect(command.positions).toBe(native[i].positions);
    expect(command.perVertexAlphas).toBe(native[i].perVertexAlphas);
    // Even with distinct matrix origins, the backend must keep submission order.
    expect(command.transparentOrder, command.meshId).toBe('first');
    expect(command.animated).not.toBe(true);
  }
  const ids = native.map((command) => command.meshId);
  expect(ids).toEqual([
    'starfield-nebula',
    'starfield-far',
    'starfield-mid',
    'starfield-close',
    'starfield-streaks',
    'lobby-ambient-haze',
    'lobby-fallen-columns',
    'lobby-causeway',
    'npc-reflected',
    'lobby-arena-floor-tiles',
    ...BEAMS,
    'lobby-ground-mist',
    'lobby-debris',
    'lobby-plaza-dust',
  ]);
  const levels = getLobbyEffectDefaults();
  expect(levels).toMatchObject({ statueBeams: 0.32, debris: 0.35, ambientHaze: 0.2, arenaFloorTiles: 0.34 });
  const passes = {
    arenaFloorTiles: ['lobby-arena-floor-tiles'],
    statueBeams: BEAMS,
    ambientHaze: ['lobby-ambient-haze', 'lobby-ground-mist'],
    fallenColumns: ['lobby-fallen-columns'],
    debris: ['lobby-debris'],
  };
  for (const [key, meshIds] of Object.entries(passes)) {
    renderer.setEffectFlags({ [`lobby_${key}`]: false });
    expect(render().map((command) => command.meshId)).toEqual(ids.filter((id) => !meshIds.includes(id)));
  }
});

it("fades a statue's light with it from the same geometry, leaving the scenery as it is", () => {
  const renderer = new LobbyArenaRenderer();
  const whole = drawArena(renderer);
  const [gone, fading] = LOBBY_BOSS_NPCS.map(({ actorId }) => actorId);
  const own = (command: EmbeddedMeshCommand, actorId: string) => command.meshId.endsWith(`:${actorId}`);
  const faded = drawArena(renderer, [], (actorId) => ({
    opacity: actorId === gone ? 0 : actorId === fading ? 0.4 : 1,
    signature: 0,
  }));
  const expected = whole.filter((command) => !own(command, gone));
  expect(faded.map(({ meshId }) => meshId)).toEqual(expected.map(({ meshId }) => meshId));
  for (const [i, command] of faded.entries()) {
    expect(command.positions).toBe(expected[i].positions);
    expect(command.perVertexAlphas).toBe(expected[i].perVertexAlphas);
    expect(command.transparentOrder).toBe('first');
    if (own(command, fading)) expect(command.uniforms?.u_animParams).toEqual([11, 0.4, 0, 0]);
    else expect(command.uniforms).toEqual(expected[i].uniforms);
  }
  // Nothing of it stays on the meshes themselves.
  for (const command of drawArena(renderer)) {
    if (command.meshId.includes('beams')) expect(command.uniforms?.u_animParams).toEqual([11, 1, 0, 0]);
  }
});

it('changes only the focused beam uniforms through a preview, selection and fade', () => {
  const renderer = new LobbyArenaRenderer();
  const idle = drawArena(renderer);
  const focus = LOBBY_BOSS_NPCS[0].actorId;
  const target = idle.findIndex((cmd) => cmd.meshId === BEAMS[0]);
  for (const [opacity, signature] of [
    [1, 0.55],
    [1, 1],
    [0.4, 0.25],
    [1, 0],
  ]) {
    const draws = drawArena(renderer, [], (id) =>
      id === focus ? { opacity, signature } : { opacity: 1, signature: 0 },
    );
    expect(draws.map((cmd) => cmd.meshId)).toEqual(idle.map((cmd) => cmd.meshId));
    for (const [i, command] of draws.entries()) {
      if (i !== target) expect(command.uniforms).toEqual(idle[i].uniforms);
    }
    expect(draws[target].uniforms?.u_animParams).toEqual([11, opacity, signature, 0]);
    expect(draws[target].animated).not.toBe(true);
    for (const key of ['positions', 'normals', 'indices', 'uvs', 'perVertexHslColors', 'perVertexAlphas'] as const) {
      expect(draws[target][key]).toBe(idle[target][key]);
    }
  }
});

it('keeps the scenery moving on the game clock when the system asks for reduced motion', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const params = Object.fromEntries(
    drawArena(new LobbyArenaRenderer()).map(({ meshId, uniforms }) => [meshId, uniforms?.u_animParams]),
  );
  const seconds = OSRS_TICK_MS / 1000;
  expect(params['lobby-ground-mist']).toEqual([13, seconds, 0, 0]);
  expect(params['lobby-plaza-dust']).toEqual([12, seconds, 1280, 720]);
  expect(params['lobby-fallen-columns']).toEqual(columnParams);
});

it('builds its meshes once, and again only for another floor', () => {
  const renderer = new LobbyArenaRenderer();
  const before = drawArena(renderer);
  const again = drawArena(renderer);
  for (const [i, command] of again.entries()) expect(command.positions).toBe(before[i].positions);
  // 128 OSRS units up is one tile.
  renderer.setTerrainHeights(Array.from({ length: 65 }, () => new Int32Array(65).fill(-128)));
  const raised = drawArena(renderer);
  expect(raised.map(({ meshId }) => meshId)).toEqual(before.map(({ meshId }) => meshId));
  const floorOf = (draws: EmbeddedMeshCommand[]) =>
    draws.find(({ meshId }) => meshId === 'lobby-arena-floor-tiles')!.positions[2];
  expect(floorOf(raised) - floorOf(before)).toBeCloseTo(1);
  const pathOf = (draws: EmbeddedMeshCommand[]) => draws.find(({ meshId }) => meshId === 'lobby-causeway')!.positions;
  expect(pathOf(raised)[2] - pathOf(before)[2]).toBeCloseTo(1);
  renderer.dispose();
  const fresh = pathOf(drawArena(renderer));
  expect(fresh).toEqual(pathOf(before));
  renderer.dispose();
  expect(pathOf(drawArena(renderer))).not.toBe(fresh);
});
