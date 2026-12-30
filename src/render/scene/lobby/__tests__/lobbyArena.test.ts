import { afterEach, expect, it, vi } from 'vitest';
import { createLobbyArenaConfig } from '../../../../encounters/lobby/LobbyEncounter';
import {
  LOBBY_BOSS_NPCS,
  LOBBY_CENTER,
  LOBBY_FLOOR_RADIUS,
  LOBBY_STATUE_SIZE,
} from '../../../../encounters/lobby/metadata';
import { expectSameBytes } from '../../../../test/helpers/sameBytes';
import { OSRS_TICK_MS } from '../../../../types/simulation';
import type { Viewport } from '../../../core/camera';
import type { NpcMesh3DCommand, RenderQueue } from '../../../core/commands';
import { getLobbyEffectDefaults } from '../../lobbyEffectConfig';
import { buildArenaFloor, buildContacts } from '../lobbyArenaBase';
import { buildDebrisMesh, buildFallenColumnsMesh } from '../lobbyArenaProps';
import { LobbyArenaRenderer } from '../lobbyArenaRenderer';
import { buildLobbyCauseway, buildPierReflections } from '../lobbyCauseway';
import { type EmbeddedMeshCommand, LOBBY_EFFECT, lobbyStationCenter } from '../lobbyConstants';

const baseZ = 2.5;
/** Where the causeway's first row of panes would lie, had it not fallen: just off the floor's north rim. */
const CAUSEWAY_START = LOBBY_CENTER.y + LOBBY_FLOOR_RADIUS + 1.25;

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
  // Thousands of corners: what breaks the rule is collected, and asserted once.
  const wrong: string[] = [];
  for (let i = 0; i < floor.positions.length; i += 3) {
    const [x, y, z] = floor.positions.subarray(i, i + 3);
    depths.add(z);
    if (z === baseZ && !Number.isInteger(x) && !Number.isInteger(y)) {
      panes.add(`${Math.floor(x)},${Math.floor(y)}`);
      // Every pane shows, and none as strongly as the brightest line between them.
      const alpha = floor.perVertexAlphas?.[i / 3] ?? 0;
      if (!(alpha > 0 && alpha < level)) wrong.push(`${x},${y}: ${alpha}`);
    }
  }
  expect(wrong).toEqual([]);
  expect(depths.size).toBeGreaterThanOrEqual(3);
  expect(panes).toEqual(createLobbyArenaConfig([]).walkableTiles);
});

it('rules a fine grid between the panes, brightest in the middle of the plaza and receding toward the camera', () => {
  const floor = buildArenaFloor(baseZ);
  const { walkableTiles } = createLobbyArenaConfig([]);
  if (!walkableTiles) throw new Error('Lobby requires walkable tiles');
  const brightest = { foreground: 0, middle: 0 };
  const wrong: string[] = [];
  let lines = 0;
  for (let i = 0; i < floor.positions.length; i += 3) {
    const [x, y, z] = floor.positions.subarray(i, i + 3);
    if (z <= baseZ) continue;
    lines++;
    // Just above the panes, along the whole-tile edges between them.
    const along = Number.isInteger(x) || Number.isInteger(y);
    const off = Math.max(Math.abs(x - Math.round(x)), Math.abs(y - Math.round(y)));
    if (!(z - baseZ < 0.01 && along && off < 0.04)) wrong.push(`${x},${y},${z}: not on an edge`);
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
    if (touching.length === 0) wrong.push(`${x},${y}: no glass beside it`);
    const north = y - LOBBY_CENTER.y;
    const zone = north < -12 ? 'foreground' : north > 4 && north < 12 ? 'middle' : null;
    if (zone) brightest[zone] = Math.max(brightest[zone], alpha);
  }
  expect(wrong).toEqual([]);
  expect(lines).toBeGreaterThan(0);
  expect(brightest.foreground).toBeGreaterThan(0);
  expect(brightest.foreground).toBeLessThan(brightest.middle);
});

it('quiets the grid in a short scene, leaving the panes as they are', () => {
  const [full, compact] = [buildArenaFloor(baseZ), buildArenaFloor(baseZ, true)];
  expectSameBytes(compact.positions, full.positions);
  const wrong: string[] = [];
  for (let v = 0; v < full.positions.length / 3; v++) {
    const [was = 0, is = 0] = [full.perVertexAlphas?.[v], compact.perVertexAlphas?.[v]];
    const line = full.positions[v * 3 + 2] > baseZ;
    if (line && was > 0 ? !(is < was) : is !== was) wrong.push(`corner ${v}: ${was} to ${is}`);
  }
  expect(wrong).toEqual([]);
});

it('rests a soft shadow on the glass under each statue, in roster order', () => {
  const contacts = buildContacts(baseZ);
  expect(contacts).toMatchObject({ depth: 'read', blend: 'normal' });
  expect((contacts.uniforms?.u_animParams as number[])[0]).toBe(LOBBY_EFFECT.contact);
  expect(contacts.positions).toHaveLength(LOBBY_BOSS_NPCS.length * 4 * 3);
  for (const [i, boss] of LOBBY_BOSS_NPCS.entries()) {
    const { x, y } = lobbyStationCenter(boss);
    const corners = [0, 1, 2, 3].map((k) => contacts.positions.subarray((i * 4 + k) * 3, (i * 4 + k) * 3 + 3));
    expect(Math.min(...corners.map(([east]) => east)), boss.actorId).toBeLessThan(x);
    expect(Math.max(...corners.map(([east]) => east)), boss.actorId).toBeGreaterThan(x);
    expect(Math.min(...corners.map(([, north]) => north)), boss.actorId).toBeLessThan(y);
    expect(Math.max(...corners.map(([, north]) => north)), boss.actorId).toBeGreaterThan(y);
    for (const [, , z] of corners) {
      expect(z).toBeGreaterThan(baseZ);
      expect(z).toBeLessThan(baseZ + 0.01);
    }
  }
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
  for (let i = 0; i < indices.length; i += 3) {
    const corners = [indices[i], indices[i + 1], indices[i + 2]];
    const y = corners.map((v) => positions[v * 3 + 1] - CAUSEWAY_START);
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

it('continues the plaza in fifteen whole panes and their fine bevels up the causeway, facing the camera', () => {
  const { positions, indices = [], perVertexHslColors: colors, perVertexAlphas: alpha } = buildLobbyCauseway(baseZ);
  // A whole course beyond the break. The span narrows with distance, so measure its panes in their own width.
  const start = CAUSEWAY_START + 15;
  const reach = Array.from({ length: positions.length / 3 }, (_, v) => v)
    .filter((v) => positions[v * 3 + 1] >= start && positions[v * 3 + 1] <= start + 1)
    .map((v) => Math.abs(positions[v * 3] - LOBBY_CENTER.x));
  const spacing = Math.max(...reach) / 7.5;
  const panes = new Map<number, Set<number>>();
  const bevels = new Set<string>();
  for (let i = 0; i < indices.length; i += 3) {
    const vertices = [indices[i], indices[i + 1], indices[i + 2]];
    const x = vertices.map((v) => (positions[v * 3] - LOBBY_CENTER.x) / spacing);
    const y = vertices.map((v) => positions[v * 3 + 1] - start);
    if (Math.min(...y) < 0 || Math.max(...y) > 3) continue;
    const area = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
    if (Math.abs(area) < 1e-6) {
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
      expect(alpha?.[v]).toBeGreaterThan(0);
      expect(alpha?.[v]).toBeLessThan(1);
      pane.add(v);
    }
    panes.set(Math.round(column), pane);
  }
  expect(bevels).toEqual(new Set(['across', 'into']));
  expect([...panes.keys()].sort((a, b) => a - b)).toEqual(Array.from({ length: 15 }, (_, i) => i - 7));
  // Each catches the sky a little differently.
  const tones = [...panes.values()].map((pane) => [...pane].map((v) => colors[v]).join());
  expect(new Set(tones).size).toBeGreaterThan(1);
});

it('mirrors the nearest pair of piers in the glass, fading below it and never standing above', () => {
  const image = buildPierReflections(baseZ);
  // Turned over, its faces wind the other way from the causeway's own.
  expect(image).toMatchObject({ depth: 'read', blend: 'normal', cullFace: 'front' });
  expect(image.uniforms?.u_animParams).toEqual([LOBBY_EFFECT.pierReflections, 0, LOBBY_CENTER.x, LOBBY_CENTER.y]);
  const sides = new Set<number>();
  for (let v = 0; v < image.positions.length / 3; v++) {
    if (!image.perVertexAlphas?.[v]) continue;
    expect(image.positions[v * 3 + 2]).toBeLessThanOrEqual(baseZ);
    expect(image.perVertexAlphas[v]).toBeLessThan(1);
    // The shader finds the plane of the glass here.
    expect(image.normals[v * 3 + 2]).toBe(baseZ);
    sides.add(Math.sign(image.positions[v * 3] - LOBBY_CENTER.x));
  }
  expect(sides).toEqual(new Set([-1, 1]));
});

type Vec3 = [number, number, number];

const columnParams = [LOBBY_EFFECT.ruins, OSRS_TICK_MS / 1000, LOBBY_CENTER.x, LOBBY_CENTER.y];

// Groups the column vertices by the axis point (normal) and rolling rate (uv)
// that the `ruins` effect turns them with, and decodes each piece's axis: uv is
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
    return { speed, submerged: anchor[2] < baseZ, orbits };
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
  const sides = new Set<number>();
  const distant = new Set<string>();
  for (const { submerged, orbits } of columnPieces(columns)) {
    let clearance = Number.POSITIVE_INFINITY;
    let top = Number.NEGATIVE_INFINITY;
    for (const { vertex, center, radius } of orbits) {
      // At every angle a vertex stays within its orbit radius of the axis.
      clearance = Math.min(clearance, Math.hypot(center[0] - LOBBY_CENTER.x, center[1] - LOBBY_CENTER.y) - radius);
      top = Math.max(top, center[2] + radius);
      const dx = vertex[0] - LOBBY_CENTER.x;
      const dy = vertex[1] - LOBBY_CENTER.y;
      if (submerged) sides.add(Math.sign(dx));
      else if (vertex[2] > baseZ) distant.add(`${Math.sign(dx)},${Math.sign(dy)}`);
    }
    if (submerged) {
      expect(clearance).toBeGreaterThan(LOBBY_FLOOR_RADIUS + Math.SQRT1_2);
      expect(top).toBeLessThan(baseZ);
    } else {
      expect(clearance).toBeGreaterThan(32);
    }
  }
  expect(sides).toEqual(new Set([-1, 1]));
  expect(distant).toEqual(new Set(['-1,-1', '-1,1', '1,-1', '1,1']));
});

it('rolls each broken column about its own long axis at a slow rate of its own', () => {
  const pieces = columnPieces(buildFallenColumnsMesh(baseZ));
  const directions = { submerged: new Set<number>(), distant: new Set<number>() };
  for (const { speed, submerged, orbits } of pieces) {
    expect((speed * 180) / Math.PI).toBeGreaterThanOrEqual(2.5);
    expect((speed * 180) / Math.PI).toBeLessThanOrEqual(4.5);
    // Only the shaft's own centerline keeps every facet, collar and broken
    // end at one of two radii, so the piece turns in place.
    const radii = orbits.map(({ radius }) => radius);
    const [narrow, wide] = [Math.min(...radii), Math.max(...radii)];
    expect(narrow).toBeGreaterThan(0.4);
    expect(radii.filter((r) => Math.min(r - narrow, wide - r) > 1e-4)).toEqual([]);
    // The rate's sign: the turn about the shaft from its collar to its break.
    directions[submerged ? 'submerged' : 'distant'].add(Math.sign(orbits.reduce((sum, { along }) => sum + along, 0)));
  }
  expect(directions).toEqual({ submerged: new Set([-1, 1]), distant: new Set([-1, 1]) });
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

/** A scene short enough for the compact meshes. */
const SHORT: Viewport = { width: 844, height: 390, dpr: 1 };

/** The effect settings the app starts with. */
const appFlags = () =>
  Object.fromEntries(Object.entries(getLobbyEffectDefaults()).map(([key, alpha]) => [`lobby_${key}_alpha`, alpha]));

function drawArena(
  renderer: LobbyArenaRenderer,
  reflections?: NpcMesh3DCommand[],
  lookAt?: Parameters<LobbyArenaRenderer['renderTo']>[3],
  viewport: Viewport = { width: 1280, height: 720, dpr: 1 },
) {
  const queue: RenderQueue = { replayPresentationReady: true, commands: [] };
  renderer.renderTo(queue, viewport, reflections, lookAt);
  return queue.commands as EmbeddedMeshCommand[];
}

it('layers the sky, the ruins and the reflections under the glass, reusing native buffers at app defaults', () => {
  const renderer = new LobbyArenaRenderer();
  const reflection: NpcMesh3DCommand = {
    kind: 'mesh3d',
    meshId: 'npc-reflected',
    materialId: 'osrs-npc',
    modelMatrix: new Float32Array(16).fill(7),
    positions: new Float32Array(9),
  };
  const render = (viewport?: Viewport) => drawArena(renderer, [reflection], undefined, viewport);
  for (const viewport of [SHORT, undefined]) {
    renderer.setEffectFlags({});
    const native = render(viewport);
    renderer.setEffectFlags(appFlags());
    const defaults = render(viewport);
    expect(defaults.map(({ meshId }) => meshId)).toEqual(native.map(({ meshId }) => meshId));
    for (const [i, command] of defaults.entries()) {
      expect(command.positions, command.meshId).toBe(native[i].positions);
      expect(command.perVertexAlphas, command.meshId).toBe(native[i].perVertexAlphas);
      // Even with distinct matrix origins, the backend must keep submission order.
      expect(command.transparentOrder, command.meshId).toBe('first');
    }
  }
  const native = render();
  const ids = native.map((command) => command.meshId);
  expect(ids).toEqual([
    'starfield-belt',
    'starfield-far',
    'starfield-mid',
    'starfield-close',
    'starfield-streaks',
    'lobby-fallen-columns',
    'lobby-causeway',
    'lobby-pier-reflections',
    'npc-reflected',
    'lobby-arena-floor-tiles',
    'lobby-contact',
    'lobby-debris',
    'lobby-plaza-dust',
  ]);
  const passes = {
    starBelt: 'starfield-belt',
    farStars: 'starfield-far',
    midStars: 'starfield-mid',
    closeStars: 'starfield-close',
    shootingStars: 'starfield-streaks',
    arenaFloorTiles: 'lobby-arena-floor-tiles',
    fallenColumns: 'lobby-fallen-columns',
    debris: 'lobby-debris',
    plazaDust: 'lobby-plaza-dust',
  };
  // Every control but the statues' light, which the statues' own draws take, switches one mesh.
  expect(Object.keys(getLobbyEffectDefaults()).sort()).toEqual([...Object.keys(passes), 'statueLight'].sort());
  for (const [key, meshId] of Object.entries(passes)) {
    renderer.setEffectFlags({ [`lobby_${key}`]: false });
    expect(render().map((command) => command.meshId)).toEqual(ids.filter((id) => id !== meshId));
  }
});

it.each([
  ['a full', undefined],
  ['a short', SHORT],
])("scales the whole floor by its setting in %s scene, keeping its lines' weight against its panes", (_, viewport) => {
  const renderer = new LobbyArenaRenderer();
  const floor = (flags: Record<string, number>) => {
    renderer.setEffectFlags({ ...appFlags(), ...flags });
    return drawArena(renderer, [], undefined, viewport).find(({ meshId }) =>
      meshId.startsWith('lobby-arena-floor-tiles'),
    )!;
  };
  const built = floor({});
  const halved = floor({ lobby_arenaFloorTiles_alpha: getLobbyEffectDefaults().arenaFloorTiles / 2 });
  // The backend caches static buffers by mesh id.
  expect(halved.meshId).not.toBe(built.meshId);
  const off = halved.perVertexAlphas!.map((alpha, v) => Math.abs(alpha - built.perVertexAlphas![v] / 2));
  expect(off.reduce((most, by) => Math.max(most, by), 0)).toBeLessThan(1e-6);
  expect(floor({}).perVertexAlphas).toBe(built.perVertexAlphas);
});

it('fades the shadow under a statue with it, leaving the others and the scenery as they are', () => {
  const renderer = new LobbyArenaRenderer();
  // The renderer writes the shadows' opacity into one buffer, so keep what each frame holds.
  const shadows = (draws: EmbeddedMeshCommand[]) => {
    const { perVertexAlphas = new Float32Array() } = draws.find(({ meshId }) => meshId === 'lobby-contact')!;
    return LOBBY_BOSS_NPCS.map((_, i) => [...perVertexAlphas.subarray(i * 4, i * 4 + 4)]);
  };
  const whole = drawArena(renderer);
  const resting = shadows(whole);
  const [gone, fading] = LOBBY_BOSS_NPCS.map(({ actorId }) => actorId);
  const faded = drawArena(renderer, [], (actorId) => ({
    opacity: actorId === gone ? 0 : actorId === fading ? 0.4 : 1,
  }));
  const [first, second, ...others] = shadows(faded);
  expect(first).toEqual([0, 0, 0, 0]);
  for (const [k, alpha] of second.entries()) expect(alpha).toBeCloseTo(resting[1][k] * 0.4);
  expect(others).toEqual(resting.slice(2));
  expect(faded.map(({ meshId }) => meshId)).toEqual(whole.map(({ meshId }) => meshId));
  for (const [i, command] of faded.entries()) {
    expect(command.uniforms).toEqual(whole[i].uniforms);
    if (command.meshId !== 'lobby-contact') expect(command.perVertexAlphas).toBe(whole[i].perVertexAlphas);
  }
  expect(shadows(drawArena(renderer))).toEqual(resting);
});

it('keeps the scenery moving on the game clock when the system asks for reduced motion', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const params = Object.fromEntries(
    drawArena(new LobbyArenaRenderer()).map(({ meshId, uniforms }) => [meshId, uniforms?.u_animParams]),
  );
  const seconds = OSRS_TICK_MS / 1000;
  expect(params['lobby-plaza-dust']).toEqual([LOBBY_EFFECT.dust, seconds, 1280, 720]);
  expect(params['lobby-fallen-columns']).toEqual(columnParams);
});

it('changes to calmer meshes of their own when the scene gets short, and back', () => {
  const renderer = new LobbyArenaRenderer();
  const at = (height: number, logicalHeight?: number) =>
    drawArena(renderer, [], undefined, { width: 844, height, dpr: 1, logicalHeight });
  const full = at(720);
  const compact = at(390);
  // The backend caches static buffers by mesh id, so a mesh that differs must not share one.
  const fullById = new Map(full.map((command) => [command.meshId, command]));
  expect(compact).toHaveLength(full.length);
  let changed = 0;
  for (const command of compact) {
    const same = fullById.get(command.meshId);
    if (!same) changed++;
    else {
      expect(command.positions, command.meshId).toEqual(same.positions);
      expect(command.perVertexAlphas, command.meshId).toEqual(same.perVertexAlphas);
    }
  }
  expect(changed).toBeGreaterThan(0);
  expect(at(720).map(({ meshId }) => meshId)).toEqual(full.map(({ meshId }) => meshId));
  // Magnified, the scene's own height decides, not the pixels it fills.
  expect(at(720, 334).map(({ meshId }) => meshId)).toEqual(compact.map(({ meshId }) => meshId));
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
  expectSameBytes(fresh, pathOf(before));
  renderer.setEffectFlags({ lobby_debris: false });
  renderer.dispose();
  expect(drawArena(renderer).map(({ meshId }) => meshId)).toContain('lobby-debris');
  renderer.dispose();
  expect(pathOf(drawArena(renderer))).not.toBe(fresh);
});
