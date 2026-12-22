import { LOBBY_FLOOR_RADIUS } from '../../../encounters/lobby/metadata';
import { packHsl } from '../../../rs/util/ColorUtil';
import { ARENA_FLOOR_ALPHA } from '../lobbyEffectConfig';
import { ARENA_CENTER_X, ARENA_CENTER_Y, type EmbeddedMeshCommand, hash } from './lobbyConstants';
import { createLobbyMeshBuilder } from './lobbyMeshBuilder';

type Mesh = ReturnType<typeof createLobbyMeshBuilder>;
type GlassWeight = (dx: number, dy: number) => number;

const corners = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

/** Where the glass is warmest: the open middle of the plaza, between arrival and the statues. */
const HEARTH = { x: ARENA_CENTER_X, y: ARENA_CENTER_Y + 8 } as const;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** The glass warms toward the middle of the plaza, once for all, whichever statue is looked at. */
function warmth(dx: number, dy: number): number {
  const x = ARENA_CENTER_X + dx - HEARTH.x;
  const y = ARENA_CENTER_Y + dy - HEARTH.y;
  return Math.exp(-((x / 4.2) ** 2) - (y / 3.4) ** 2);
}

/**
 * How much of the glass shows here, 0 to 1. Full across the approach and the gallery, then receding:
 * into the dark foreground beneath the camera, and toward the rim behind the statues, where the open sky
 * and its light show through.
 */
function presence(dx: number, dy: number): number {
  const near = 0.22 + 0.78 * smoothstep(-7, 5, dy);
  const far = 1 - 0.55 * smoothstep(11, LOBBY_FLOOR_RADIUS, dy);
  const rim = 1 - 0.4 * smoothstep(LOBBY_FLOOR_RADIUS - 6, LOBBY_FLOOR_RADIUS, Math.abs(dx));
  return near * far * rim;
}

/** Keep the glass smoky. Its color comes from the pools above it, not a baked-in red lamp. */
function glassColor(warm: number, lightness: number): number {
  return packHsl(248, 64, Math.min(120, lightness + 36 * warm));
}

/**
 * Let one corner catch the sky. Only the plaza needs depth on every pane.
 * Returns the first of the four face vertices, counterclockwise from southwest.
 */
export function addGlassPane(
  mesh: Mesh,
  dx: number,
  dy: number,
  z: number,
  strength: GlassWeight,
  depth = 0,
  edgeFade = 1,
): number {
  const x = ARENA_CENTER_X + dx;
  const y = ARENA_CENTER_Y + dy;
  const seed = hash(dx, dy + LOBBY_FLOOR_RADIUS);
  const litSide = seed & 1 ? 1 : -1;
  const litEnd = seed & 2 ? 1 : -1;
  const tone = 0.55 + (0.45 * ((seed >>> 8) % 101)) / 100;
  const alpha = (u: number, v: number) =>
    ARENA_FLOOR_ALPHA * 0.36 * tone * edgeFade * strength(dx + u * 0.5, dy + v * 0.5);
  const color = (u: number, v: number, lift: number) =>
    glassColor(warmth(dx + u * 0.5, dy + v * 0.5), 22 + (seed % 22) + lift);
  if (depth) {
    const side = packHsl(252, 64, 10);
    const walls = mesh.vIdx();
    for (const [i, [u, v]] of corners.entries()) {
      const lit = u === litSide && v === litEnd;
      const a = mesh.addVertex(x + u * 0.5, y + v * 0.5, z - 0.02, 0, 0, 1, color(u, v, lit ? 30 : 0), alpha(u, v));
      mesh.addVertex(x + u * 0.5, y + v * 0.5, z - depth, 0, 0, 1, side, alpha(u, v) * 0.28);
      const b = walls + 2 * ((i + 1) % corners.length);
      mesh.indices.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }
  const face = mesh.vIdx();
  for (const [u, v] of corners) {
    const lit = u === litSide && v === litEnd;
    mesh.addVertex(x + u * 0.48, y + v * 0.48, z, 0, 0, 1, color(u, v, lit ? 46 : 8), alpha(u, v));
  }
  mesh.indices.push(face, face + 1, face + 2, face, face + 2, face + 3);
  return face;
}

// Half-widths in tiles of the solid line and its feather. A line running across the view lies
// foreshortened, so it is drawn wider in depth to read at the same weight as one running into it.
const ACROSS = { half: 0.012, feather: 0.026 };
const INTO = { half: 0.005, feather: 0.01 };

/**
 * One line of the grid between panes, `fixed` tiles from the center on one axis, running along the
 * other from `from` to `to`. Its weight follows the glass it divides and breaks up pane by pane, like
 * light catching uneven bevels.
 */
export function addGridLine(
  mesh: Mesh,
  axis: 'x' | 'y',
  fixed: number,
  from: number,
  to: number,
  z: number,
  strength: GlassWeight,
): void {
  const { half, feather } = axis === 'y' ? ACROSS : INTO;
  const first = mesh.vIdx();
  const length = Math.abs(to - from);
  const step = Math.sign(to - from);
  for (let i = 0; i <= length; i++) {
    const t = from + i * step;
    const [dx, dy] = axis === 'y' ? [t, fixed] : [fixed, t];
    const warm = warmth(dx, dy);
    const glint = 0.62 + (0.38 * ((hash(dx * 7 + 3, dy * 5 + (axis === 'y' ? 11 : 0)) >>> 4) % 101)) / 100;
    const ends = Math.min(1, i / 1.5, (length - i) / 1.5);
    const alpha = ARENA_FLOOR_ALPHA * strength(dx, dy) * (0.32 + 0.68 * warm) * glint * ends;
    const color = warm > 0.3 ? packHsl(12, 96, 88 + 60 * warm) : packHsl(252, 64, 92 + 60 * warm);
    for (const [offset, weight] of [
      [-half - feather, 0],
      [-half, 1],
      [half, 1],
      [half + feather, 0],
    ] as const) {
      const [ox, oy] = axis === 'y' ? [0, offset] : [offset, 0];
      mesh.addVertex(ARENA_CENTER_X + dx + ox, ARENA_CENTER_Y + dy + oy, z, 0, 0, 1, color, alpha * weight);
    }
    if (!i) continue;
    const row = first + i * 4;
    for (let k = 0; k < 3; k++) {
      const a = row - 4 + k;
      mesh.indices.push(a, a + 1, row + k + 1, a, row + k + 1, row + k);
    }
  }
}

/** Whether the pane centered `dx`, `dy` tiles from the center is part of the floor. */
function isPane(dx: number, dy: number): boolean {
  return dx * dx + dy * dy <= LOBBY_FLOOR_RADIUS ** 2;
}

export function buildArenaFloor(baseZ: number): EmbeddedMeshCommand {
  const mesh = createLobbyMeshBuilder();
  for (let dx = -LOBBY_FLOOR_RADIUS; dx <= LOBBY_FLOOR_RADIUS; dx++) {
    for (let dy = -LOBBY_FLOOR_RADIUS; dy <= LOBBY_FLOOR_RADIUS; dy++) {
      if (!isPane(dx, dy)) continue;
      const edgeFade = Math.min(1, (LOBBY_FLOOR_RADIUS + 0.5 - Math.hypot(dx, dy)) / 4);
      addGlassPane(mesh, dx, dy, baseZ, presence, 0.64, edgeFade);
    }
  }
  // Pane centers sit on whole offsets from the center, so the lines between them lie on halves.
  const z = baseZ + 0.002;
  for (const axis of ['x', 'y'] as const) {
    for (let k = -LOBBY_FLOOR_RADIUS; k <= LOBBY_FLOOR_RADIUS + 1; k++) {
      const fixed = k - 0.5;
      // The line runs wherever a pane lies on either side of it.
      let from = Infinity;
      let to = -Infinity;
      for (let t = -LOBBY_FLOOR_RADIUS; t <= LOBBY_FLOOR_RADIUS; t++) {
        const [before, after] = axis === 'y' ? [isPane(t, k - 1), isPane(t, k)] : [isPane(k - 1, t), isPane(k, t)];
        if (!before && !after) continue;
        from = Math.min(from, t - 0.5);
        to = Math.max(to, t + 0.5);
      }
      if (from < to) addGridLine(mesh, axis, fixed, from, to, z, presence);
    }
  }
  // The brightest bevel sets the floor's level exactly, so the default draw reuses these buffers.
  let peak = 0;
  for (const alpha of mesh.alphas) peak = Math.max(peak, alpha);
  for (let i = 0; i < mesh.alphas.length; i++) mesh.alphas[i] *= ARENA_FLOOR_ALPHA / peak;
  return mesh.toCommand('lobby-arena-floor-tiles', 0, { depth: 'read', blend: 'normal' });
}
