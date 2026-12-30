import { LOBBY_FLOOR_RADIUS } from '../../../encounters/lobby/metadata';
import { packHsl } from '../../../rs/util/ColorUtil';
import { FALLEN_COLUMNS_ALPHA } from '../lobbyEffectConfig';
import { addGlassPane, addGridLine } from './lobbyArenaBase';
import {
  ARENA_CENTER_X,
  ARENA_CENTER_Y,
  type EmbeddedMeshCommand,
  faceLuminanceShift,
  hash,
  LOBBY_EFFECT,
} from './lobbyConstants';
import { createLobbyMeshBuilder } from './lobbyMeshBuilder';

// The intact span would have reached here, just beyond the last playable pane.
const SOUTH = ARENA_CENTER_Y + LOBBY_FLOOR_RADIUS + 1.25;
const CAUSEWAY_LENGTH = 108;

// West to east: first surviving row, how much glass remains along the two
// sides of its pane, and the sine of its tilt about the intact north joint.
const BREAK = [
  [4, 0.28, 0.92, 0.12],
  [4, 0.96, 1, 0.08],
  [4, 0.95, 0.14, 0.55],
  [5, 0.86, 0.24, 0.35],
  [6, 0.92, 0.68, 0.14],
  [6, 0.83, 0.12, 0.53],
  [11, 0.12, 0.98, 0.04],
  [9, 0.54, 0.96, 0.18],
  [8, 0.93, 0.28, 0.42],
  [8, 0.12, 0.78, 0.08],
  [6, 0.67, 1, 0.64],
  [6, 0.97, 0.42, 0.49],
  [6, 0.24, 0.94, 0.12],
  [4, 0.18, 0.96, 0.23],
  [3, 0.36, 0.95, 0.08],
] as const;
const HALF_WIDTH = BREAK.length / 2;

// A gentle rise keeps the paving in sight even looking across it from the statues' feet.
const rise = (run: number) => -0.2 + run / 15;
const taper = (run: number) => 0.66 + 0.34 * Math.exp(-run / 30);
const visibility = (run: number) => {
  const t = Math.max(0, (run - 12) / (CAUSEWAY_LENGTH - 12));
  return 1 - t * t * (3 - 2 * t);
};

// A thin lit cut, darkening into the glass. Don't stack translucent walls
// between adjacent panes: at a grazing angle they read as a flight of stairs.
function addEdge(
  mesh: ReturnType<typeof createLobbyMeshBuilder>,
  a: number,
  b: number,
  depth: number,
  jointZ?: number,
) {
  for (const v of [a, b]) {
    const i = v * 3;
    const alpha = mesh.alphas[v];
    const x = mesh.positions[i];
    const y = mesh.positions[i + 1];
    const z = mesh.positions[i + 2];
    // The exposed cuts that pitch down toward the void catch more sky.
    const pitch = jointZ === undefined ? 0 : Math.max(0, Math.min(1, (jointZ - z - 0.11) / 0.24));
    const color = packHsl(151, 61, 114 + pitch * (hash(x, y) % 31));
    mesh.addVertex(x, y, z, 0, 0, 1, color, Math.min(1, alpha * (1.35 + 0.58 * pitch)));
    mesh.addVertex(x, y, z - depth, 0, 0, 1, packHsl(164, 64, 8), alpha * 0.7);
  }
  const e = mesh.vIdx() - 4;
  mesh.indices.push(e, e + 1, e + 3, e, e + 3, e + 2);
}

function addDeck(mesh: ReturnType<typeof createLobbyMeshBuilder>, baseZ: number) {
  const start = mesh.vIdx();
  const south = LOBBY_FLOOR_RADIUS + 0.5;
  const presence = (x: number, y: number) => visibility(y - south) * Math.min(1, HALF_WIDTH + 0.6 - Math.abs(x));
  const glass = (x: number, y: number) => 2.7 * presence(x, y);
  for (let row = CAUSEWAY_LENGTH - 1; row >= 0; row--) {
    for (const [column, [first, west, east, tilt]] of BREAK.entries()) {
      if (row < first) continue;
      const x = column - HALF_WIDTH + 0.5;
      const y = south + row + 0.5;
      const face = addGlassPane(mesh, x, y, baseZ, glass);
      if (row === first) {
        const length = mesh.positions[(face + 3) * 3 + 1] - mesh.positions[face * 3 + 1];
        const cos = Math.sqrt(1 - tilt * tilt);
        for (const [side, remaining] of [west, east].entries()) {
          const i = (face + side) * 3;
          mesh.positions[i + 1] += length * (1 - remaining * cos);
          mesh.positions[i + 2] -= length * remaining * tilt;
          mesh.alphas[face + side] *= 1.6;
        }
        addEdge(mesh, face, face + 1, 0.24, baseZ);
      }
      if (row < (BREAK[column - 1]?.[0] ?? Infinity)) addEdge(mesh, face + 3, face, 0.38);
      if (row < (BREAK[column + 1]?.[0] ?? Infinity)) addEdge(mesh, face + 1, face + 2, 0.38);
    }
  }
  // Fade out the fine bevels before they become subpixel noise. Run the cross
  // lines east to west so both strips face up under the stone's back-face cull.
  const end = south + 26;
  const bevel = (x: number, y: number) => presence(x, y) * Math.min(0.5, (end - y) / 24);
  // Stop each seam before either pane drops away. Only whole rows carry a cross seam.
  for (let k = 1; k < BREAK.length; k++) {
    const from = south + Math.max(BREAK[k - 1][0], BREAK[k][0]) + 1;
    addGridLine(mesh, 'x', k - HALF_WIDTH, from, end, baseZ + 0.002, bevel);
  }
  const intact = south + Math.max(...BREAK.map(([first]) => first)) + 1;
  for (let y = intact; y < end; y++) addGridLine(mesh, 'y', y, HALF_WIDTH, -HALF_WIDTH, baseZ + 0.002, bevel);
  for (let i = start * 3; i < mesh.positions.length; i += 3) {
    const run = mesh.positions[i + 1] - ARENA_CENTER_Y - south;
    mesh.positions[i] = ARENA_CENTER_X + (mesh.positions[i] - ARENA_CENTER_X) * taper(run);
    mesh.positions[i + 1] = SOUTH + run;
    mesh.positions[i + 2] += rise(run);
  }
}

/** Detached splinters under the hanging panes, clear of the broken edge. */
function addShards(mesh: ReturnType<typeof createLobbyMeshBuilder>, baseZ: number) {
  for (const [x, run, z, radius, tilt] of [
    [-1.48, 6.92, -0.7, 0.37, 0.62],
    [-1.01, 6.28, -1.04, 0.13, -0.35],
    [-2.22, 5.87, -1.61, 0.09, 0.14],
    [2.42, 5.78, -1.08, 0.23, -0.54],
    [3.21, 5.36, -1.37, 0.11, -0.72],
  ]) {
    const corner = (u: number, v: number, up: number, tone: number) =>
      mesh.addVertex(
        ARENA_CENTER_X + x * taper(run) + u * radius,
        SOUTH + run + v * radius,
        baseZ + z + (up + tilt * u) * radius,
        0,
        0,
        1,
        packHsl(151, 64, tone > 60 ? 110 : tone),
        0.48,
      );
    const a = corner(-1, -0.6, 0, 16);
    const b = corner(0.88, -0.34, 0, 38);
    const c = corner(tilt, 1, 0.43, 70);
    const d = corner(-0.24, 0, -0.98, 4);
    mesh.indices.push(a, b, c, b, a, d, c, b, d, a, c, d);
  }
}

/**
 * Octagonal like the drifting fragments. The foot flares out from under the slab;
 * above the shoulder the broken shaft narrows to an uneven cut.
 */
function addPier(
  mesh: ReturnType<typeof createLobbyMeshBuilder>,
  baseZ: number,
  run: number,
  side: number,
  height: number,
) {
  const x = ARENA_CENTER_X + side * (HALF_WIDTH - 0.5) * taper(run);
  const y = SOUTH + run;
  const z = baseZ + rise(run);
  const alpha = FALLEN_COLUMNS_ALPHA * visibility(run);
  // Height above the paving, radius, lightness.
  const profile = [
    [-3.2, 0.6, 5],
    [-0.46, 1.04, 8],
    [0.1, 1.04, 12],
    [0.32, 0.74, 24],
    [0.44, 0.69, 14],
    [height, 0.6, 14],
  ];
  const top = profile.length - 1;
  const sky = Math.exp(-(((run - 14) / 23) ** 2));
  const corner = (i: number, k: number, light: number) => {
    const angle = (i * Math.PI) / 4;
    const [up, radius, tone] = profile[k];
    const cut = k === top ? ((hash(side * run, i) % 13) - 6) * 0.065 : 0;
    const color = packHsl(151, 61, Math.min(244, Math.max(4, tone * 1.58 + light)));
    const east = radius * Math.cos(angle);
    const north = radius * Math.sin(angle);
    const catchLight = k === top ? 1 + 0.91 * sky : 1;
    return mesh.addVertex(x + east, y + north, z + up + cut, 0, 0, 1, color, k === 0 ? 0 : alpha * catchLight);
  };
  const center = mesh.addVertex(x, y, z + height, 0, 0, 1, packHsl(148, 77, 128 + 116 * sky), alpha * (1 + sky));
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    const angle = ((i + 0.5) * Math.PI) / 4;
    const light = faceLuminanceShift(Math.cos(angle), Math.sin(angle), 0);
    // South-facing stone catches the same light along both sides of the span.
    const lit = Math.max(0, 0.16 * Math.cos(angle) - 0.98 * Math.sin(angle));
    for (let k = 1; k <= top; k++) {
      const shade = k === top ? light * 7 : light * 4;
      const a = corner(i, k - 1, shade);
      corner(j, k - 1, shade);
      const highlight = k === top ? (27 + 142 * lit ** 3) * sky : 0;
      corner(j, k, shade + highlight);
      corner(i, k, shade + highlight);
      mesh.indices.push(a, a + 1, a + 2, a, a + 2, a + 3);
    }
    const cap = 90 + light + sky * (60 + 57 * lit);
    mesh.indices.push(center, corner(i, top, cap), corner(j, top, cap));
  }
}

/** Background scenery only. The first pier stands beyond even the northernmost orbit of the camera. */
export function buildLobbyCauseway(baseZ: number): EmbeddedMeshCommand {
  const mesh = createLobbyMeshBuilder();
  addDeck(mesh, baseZ);
  addShards(mesh, baseZ);
  // Progressively longer spans keep the silhouettes apart in perspective.
  for (const [run, west, east] of [
    [81, 3.8, 3.4],
    [56, 1.8, 1.4],
    [37, 3.4, 2.5],
    [22, 1.2, 2.1],
    [11, 4.2, 3.5],
  ]) {
    addPier(mesh, baseZ, run, -1, west);
    addPier(mesh, baseZ, run, 1, east);
  }
  const causeway = mesh.toCommand('lobby-causeway', 0, { depth: 'read', blend: 'normal' });
  causeway.cullFace = 'back';
  return causeway;
}

/** Just the tall pair can show in the plaza. The shader clips their reflection to the glass. */
export function buildPierReflections(baseZ: number) {
  const mesh = createLobbyMeshBuilder();
  addPier(mesh, baseZ, 11, -1, 4.2);
  addPier(mesh, baseZ, 11, 1, 3.5);
  for (let i = 0; i < mesh.vIdx(); i++) {
    const z = i * 3 + 2;
    const height = mesh.positions[z] - baseZ;
    mesh.positions[z] = baseZ - height;
    mesh.normals[z] = baseZ;
    mesh.alphas[i] *= Math.max(0, 0.44 - 0.06 * height);
  }
  const image = mesh.toCommand('lobby-pier-reflections', 0, {
    depth: 'read',
    blend: 'normal',
    shaderId: 'scene-effects',
    uniforms: { u_animParams: [LOBBY_EFFECT.pierReflections, 0, ARENA_CENTER_X, ARENA_CENTER_Y] },
  });
  image.cullFace = 'front';
  return image;
}
