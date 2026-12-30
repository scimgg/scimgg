import { LOBBY_BOSS_NPCS, LOBBY_FLOOR_RADIUS } from '../../../encounters/lobby/metadata';
import { packHsl } from '../../../rs/util/ColorUtil';
import { ARENA_FLOOR_ALPHA } from '../lobbyEffectConfig';
import {
  ARENA_CENTER_X,
  ARENA_CENTER_Y,
  type EmbeddedMeshCommand,
  hash,
  LOBBY_DISPLAY_SIZE,
  LOBBY_EFFECT,
  lobbyStationCenter,
} from './lobbyConstants';
import { createLobbyMeshBuilder } from './lobbyMeshBuilder';

type Mesh = ReturnType<typeof createLobbyMeshBuilder>;
type GlassWeight = (dx: number, dy: number) => number;

const corners = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * How much of the glass shows here, 0 to 1. Full across the approach and the gallery, then receding:
 * into the dark foreground beneath the camera, and toward the rim behind the statues, where the open sky
 * and its light show through.
 */
function presence(dx: number, dy: number): number {
  const near = 0.54 + 0.46 * smoothstep(-22, 6, dy);
  const rim = 1 - 0.26 * smoothstep(17, LOBBY_FLOOR_RADIUS, Math.hypot(dx, dy));
  return near * rim;
}

// The cool light on the bridge falls away softly along the approach.
function silver(x: number, y: number, plaza: boolean) {
  if (!plaza) {
    const run = y - LOBBY_FLOOR_RADIUS;
    return Math.exp(-(((run - 16) / 16) ** 2)) * (0.63 + 0.26 * Math.sin(x * 0.52 - run * 0.35));
  }
  const reach = smoothstep(-22, 19, y);
  return (0.21 + 0.79 * reach) * Math.exp(-((x / (14 - 7 * reach)) ** 2));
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
  const tone = 0.82 + (0.18 * ((seed >>> 8) % 101)) / 100;
  const alpha = (u: number, v: number) =>
    ARENA_FLOOR_ALPHA * (depth ? 0.39 : 0.34) * tone * edgeFade * strength(dx + u * 0.5, dy + v * 0.5);
  // Even the lowest saturation step carries a little of the sky's hue.
  const color = (lift: number, sky = false) => packHsl(sky ? 151 : 34, 0, 27 + (seed % 11) + lift);
  if (depth) {
    const side = packHsl(151, 0, 9);
    const walls = mesh.vIdx();
    for (const [i, [u, v]] of corners.entries()) {
      const lit = u === litSide && v === litEnd;
      const a = mesh.addVertex(x + u * 0.5, y + v * 0.5, z - 0.02, 0, 0, 1, color(lit ? 20 : 0), alpha(u, v) * 0.31);
      mesh.addVertex(x + u * 0.5, y + v * 0.5, z - depth, 0, 0, 1, side, alpha(u, v) * 0.18);
      const b = walls + 2 * ((i + 1) % corners.length);
      mesh.indices.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }
  const face = mesh.vIdx();
  for (const [u, v] of corners) {
    const lit = u === litSide && v === litEnd;
    const light = silver(dx + u * 0.48, dy + v * 0.48, !!depth);
    const lift = lit ? 17 : u === litSide ? 7 : 0;
    const pane = depth
      ? color(4 + lift + light * 60, u === litSide)
      : packHsl(lit ? 153 : 151, lit || u === litSide ? 0 : 43, 44 + (seed % 13) + lift + light * 76);
    const reflected = depth ? alpha(u, v) * (1 + 0.92 * light) : alpha(u, v) * (1 + 0.65 * light);
    const half = depth ? 0.486 : 0.48;
    mesh.addVertex(x + u * half, y + v * half, z, 0, 0, 1, pane, reflected);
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
    const glint = ((hash(dx * 7 + 3, dy * 5 + (axis === 'y' ? 11 : 0)) >>> 4) % 101) / 100;
    const ends = Math.min(1, i / 1.5, (length - i) / 1.5);
    const alpha = ARENA_FLOOR_ALPHA * strength(dx, dy) * (0.18 + 0.82 * glint ** 6) * ends;
    const color = packHsl(152, 51, 102);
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

export function buildArenaFloor(baseZ: number, compact = false): EmbeddedMeshCommand {
  const mesh = createLobbyMeshBuilder();
  for (let dx = -LOBBY_FLOOR_RADIUS; dx <= LOBBY_FLOOR_RADIUS; dx++) {
    for (let dy = -LOBBY_FLOOR_RADIUS; dy <= LOBBY_FLOOR_RADIUS; dy++) {
      if (!isPane(dx, dy)) continue;
      const edgeFade = 0.41 + 0.59 * smoothstep(0, 3.5, LOBBY_FLOOR_RADIUS - Math.hypot(dx, dy));
      addGlassPane(mesh, dx, dy, baseZ, presence, 0.64, edgeFade);
    }
  }
  // Pane centers sit on whole offsets from the center, so the lines between them lie on halves.
  const z = baseZ + 0.002;
  const firstBevel = mesh.vIdx();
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
  // The brightest bevel sets the floor's level exactly. A short scene then dims the lines alone.
  let peak = 0;
  for (const alpha of mesh.alphas) peak = Math.max(peak, alpha);
  for (let i = 0; i < mesh.alphas.length; i++) {
    const seam = i >= firstBevel;
    mesh.alphas[i] *= (ARENA_FLOOR_ALPHA / peak) * (compact && seam ? 0.29 : 1);
  }
  return mesh.toCommand('lobby-arena-floor-tiles', 0, { depth: 'read', blend: 'normal' });
}

/** How dark the shadow under a statue is, before that statue's own opacity. */
export const CONTACT_ALPHA = 0.37;

/** A soft shadow under each statue, four vertices each in roster order: the renderer fades them with the statues. */
export function buildContacts(baseZ: number) {
  const mesh = createLobbyMeshBuilder();
  for (const boss of LOBBY_BOSS_NPCS) {
    const { x, y } = lobbyStationCenter(boss);
    const width = Math.min(2.65, 0.55 * (boss.displaySize ?? LOBBY_DISPLAY_SIZE));
    const a = mesh.vIdx();
    for (const [u, v] of corners)
      mesh.addVertex(x + width * u, y + 0.16 + width * v * 0.84, baseZ + 0.003, u, v, 1, 0, CONTACT_ALPHA);
    mesh.indices.push(a, a + 1, a + 2, a, a + 2, a + 3);
  }
  return {
    ...mesh.toCommand('lobby-contact', 0, {
      depth: 'read',
      blend: 'normal',
      shaderId: 'scene-effects',
      uniforms: { u_animParams: [LOBBY_EFFECT.contact, 0, 0, 0] },
    }),
    animated: true,
  };
}
