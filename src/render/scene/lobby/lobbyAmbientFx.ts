import { mulberry32 } from '../../../core/rng';
import { LOBBY_FLOOR_RADIUS } from '../../../encounters/lobby/metadata';
import { packHsl } from '../../../rs/util/ColorUtil';
import { OSRS_TICK_MS } from '../../../types/simulation';
import { AMBIENT_HAZE_ALPHA } from '../lobbyEffectConfig';
import { lightAtHeight, STATUE_LIGHT_TOP, type StatueLight } from './lobbyBossEffects';
import { CAUSEWAY_LENGTH, causewaySection } from './lobbyCauseway';
import { ARENA_CENTER_X, ARENA_CENTER_Y, type EmbeddedMeshCommand } from './lobbyConstants';
import { createLobbyMeshBuilder } from './lobbyMeshBuilder';

// Count, local height in the shaft, shortest and longest flight in seconds.
// Hot fines lift quickly at the foot; higher up, the current carries cooler ash.
const DUST_BANDS = [
  [90, 0.18, 0.65, 1.7, 3.6],
  [72, 0.65, 1.75, 2.4, 4.6],
  [90, 1.75, 3.8, 3.5, 6.2],
  [78, 3.8, STATUE_LIGHT_TOP, 4.5, 8.4],
] as const;

const DUST_SIDES = 7;

export function buildPlazaDust(baseZ: number, lights: readonly StatueLight[]) {
  const mesh = createLobbyMeshBuilder();
  const dynamics: number[] = [];
  const corners: number[] = [];
  const rand = mulberry32(0xbbbbbbbb);
  // Dealt round the lights in turn: an even share each, without growing the budget with the roster.
  let dealt = 0;
  for (const [count, low, high, short, long] of DUST_BANDS) {
    for (let i = 0; i < count && lights.length > 0; i++, dealt++) {
      const lamp = lights[dealt % lights.length];
      const height = low + ((i + rand()) / count) * (high - low);
      const z = baseZ + height;
      const light = lightAtHeight(lamp, height);
      const radius = Math.max(0.001, light.radius);
      // Two uneven drafts curling past the shoulders. Near the face, keep the
      // grains on the far side where the figure can occlude them.
      const distance = radius * (0.47 + 0.46 * rand());
      const side = rand() < 0.57 ? 1 : -1;
      const spread = height < 1.75 ? 1.46 : 0.78;
      const angle = (rand() - 0.5) * 2 * spread + 0.38 * Math.sin(1.3 * height + lamp.x);
      const across = side * Math.cos(angle);
      const behind = height < 1.75 ? Math.sin(angle) : Math.abs(Math.sin(angle));
      const x = light.x + distance * across;
      const y = light.y + distance * behind;
      const phase = rand();
      const life = short + (long - short) * rand();
      const heat = rand() ** 2;
      const soft = behind < -0.45;
      const size = soft ? 0.145 + 0.11 * heat : 0.056 + 0.078 * heat;
      const ember = packHsl(12 + rand() * 10, 232, 115 + 26 * heat);
      const heart = packHsl(18 + 12 * heat, 190, 148 + 62 * heat);
      const lightFade = Math.min(1, (STATUE_LIGHT_TOP - height) / (STATUE_LIGHT_TOP - 3));
      const strength = 0.89 * lightFade * (soft ? 0.32 : 1);
      const vertex = (u: number, v: number, color: number, alpha: number) => {
        dynamics.push(radius, life);
        corners.push(u * size, v * size);
        return mesh.addVertex(x, y, z, light.x, light.y, phase, color, alpha * strength);
      };
      const core = vertex(0, 0, heart, 1);
      for (let s = 0; s < DUST_SIDES; s++) {
        const turn = (s / DUST_SIDES + phase) * 2 * Math.PI;
        const u = Math.cos(turn);
        const v = Math.sin(turn);
        vertex(u * 0.29, v * 0.29, soft ? ember : heart, soft ? 0.48 : 0.34);
        vertex(u, v, ember, 0);
        const a = core + 1 + s * 2;
        const b = core + 1 + ((s + 1) % DUST_SIDES) * 2;
        mesh.indices.push(core, a, b, a, a + 1, b + 1, a, b + 1, b);
      }
    }
  }
  const command = mesh.toCommand('lobby-plaza-dust', 9, {
    depth: 'read',
    blend: 'normal',
    shaderId: 'scene-effects',
  });
  return { ...command, uvs: new Float32Array(dynamics), tileCoords: new Float32Array(corners) };
}

// Join each new sample to the preceding row. The large clear corners of
// the mist planes need no fragment work, even when viewed from below.
function joinHazeCell(mesh: ReturnType<typeof createLobbyMeshBuilder>, a: number, steps: number) {
  const b = a - steps - 1;
  const { alphas } = mesh;
  if (alphas[b - 1] || alphas[a - 1] || alphas[a] || alphas[b]) {
    mesh.indices.push(b - 1, a - 1, a, b - 1, a, b);
  }
}

export function buildAmbientHaze(baseZ: number): EmbeddedMeshCommand {
  const mesh = createLobbyMeshBuilder();
  // Separate banks beyond the ruins. Some drift below the glass; leave
  // stretches of open sky between them instead of wrapping a horizon.
  // East, north, height, horizontal and vertical reach, rise across a half-width, strength.
  const banks = [
    [-36, 68, 5, 49, 22, 13, 1],
    [20, 76, -9, 46, 19, 6, 0.7],
    [71, 29, 10, 42, 24, -8, 0.56],
    [63, -46, -8, 50, 26, 14, 0.86],
    [15, -78, 18, 38, 18, -12, 0.44],
    [-48, -62, -6, 54, 23, -15, 0.84],
    [-78, 13, 9, 43, 25, 11, 0.62],
  ];
  const color = packHsl(0, 128, 48);
  const steps = 12;
  for (const [east, north, height, width, depth, rise, strength] of banks) {
    const distance = Math.hypot(east, north);
    for (let i = 0; i <= steps; i++) {
      const u = (2 * i) / steps - 1;
      const x = ARENA_CENTER_X + east - (north / distance) * width * u;
      const y = ARENA_CENTER_Y + north + (east / distance) * width * u;
      for (let j = 0; j <= steps; j++) {
        const v = (2 * j) / steps - 1;
        const z = baseZ + height + rise * u + depth * v;
        const weight = strength * Math.max(0, 1 - u * u - v * v) ** 3;
        const a = mesh.addVertex(x, y, z, 0, 0, 1, color, AMBIENT_HAZE_ALPHA * weight);
        if (i && j) joinHazeCell(mesh, a, steps);
      }
    }
  }
  addBackdrop(mesh, baseZ);

  return mesh.toCommand('lobby-ambient-haze', 4, { depth: 'read', blend: 'normal' });
}

// Far north, behind the gallery: east-west and vertical reach of the sheet, its distance, and the
// center of its glow, below the glass so the arrival view finds it behind the statues.
const BACKDROP = { reach: 74, low: -46, high: 12, north: 82, glow: -15 } as const;

/**
 * The light the gallery stands against: one broad red glow far beyond the rim, hottest due north of the
 * arrival tile and dying out toward the sides and the open sky above. The statues' own shafts stand
 * in front of it, with darker sky left between them.
 */
function addBackdrop(mesh: ReturnType<typeof createLobbyMeshBuilder>, baseZ: number) {
  const across = 28;
  const tall = 22;
  for (let i = 0; i <= across; i++) {
    const east = BACKDROP.reach * ((2 * i) / across - 1);
    for (let j = 0; j <= tall; j++) {
      const height = BACKDROP.low + ((BACKDROP.high - BACKDROP.low) * j) / tall;
      const core = Math.exp(-((east / 30) ** 2) - ((height - BACKDROP.glow) / 13) ** 2);
      const wide = Math.exp(-((east / 58) ** 2) - ((height - BACKDROP.glow + 3) / 24) ** 2);
      // Fade the sheet's own edges to clear, whatever the falloff left there.
      const edge = Math.min(1, (1 - Math.abs((2 * i) / across - 1)) * 4, (1 - Math.abs((2 * j) / tall - 1)) * 4);
      const weight = Math.min(1, core * 0.86 + wide * 0.2) * edge;
      const color =
        core > 0.5 ? packHsl(4, 255, 112) : core > 0.18 ? packHsl(0, 255, 92) : packHsl(0, 224, 64 + 40 * wide);
      const a = mesh.addVertex(
        ARENA_CENTER_X + east,
        ARENA_CENTER_Y + BACKDROP.north,
        baseZ + height,
        0,
        0,
        1,
        color,
        AMBIENT_HAZE_ALPHA * weight,
      );
      if (i && j) joinHazeCell(mesh, a, tall);
    }
  }
}

/** The mist drifting over the glass; a `still` one keeps its authored composition. */
export function buildGroundMist(baseZ: number, lights: readonly StatueLight[], still = false): EmbeddedMeshCommand {
  const mesh = createLobbyMeshBuilder();
  // Sample the moving field equally along both axes so the wisps have
  // the same detail from above as they do looking across the glass.
  const extent = LOBBY_FLOOR_RADIUS + 1;
  const steps = extent * 2 * 3;
  for (let i = 0; i <= steps; i++) {
    const u = i / 3 - extent;
    for (let j = 0; j <= steps; j++) {
      const v = j / 3 - extent;
      // Spend the outermost samples on a soft tail beyond the last
      // walkable tile, without thinning the moving field on the glass.
      const distance = Math.hypot(u, v);
      const outside = Math.min(1, Math.max(0, distance - LOBBY_FLOOR_RADIUS));
      const scale = outside ? 1 + (3 * outside) / distance : 1;
      const dx = u * scale;
      const dy = v * scale;
      const x = ARENA_CENTER_X + dx;
      const y = ARENA_CENTER_Y + dy;
      // Ash in the foreground picks up a warmer, longer reflection under
      // each shaft. Use the nearest light rather than stacking the spill.
      let spill = 0;
      for (const { focus, radius } of lights) {
        const u = (x - focus.x) / (radius * 1.16);
        const v = (y - focus.y + 0.9) / (radius * 2.1);
        spill = Math.max(spill, 1 - u * u - v * v);
      }
      // The shafts tint the mist, but only the moving current changes
      // its density inside the arena. Fade beyond the last tile centers.
      const rim = Math.max(0, Math.min(1, (distance - LOBBY_FLOOR_RADIUS + 3) / 3));
      // Light dust over the glass shouldn't cast a red veil across a cool pool.
      const color = spill > 0.25 ? packHsl(16, 80, 130 + 24 * spill) : packHsl(252, 52 + 48 * spill, 126 - 46 * rim);
      const alpha = AMBIENT_HAZE_ALPHA * (1 - outside);
      const a = mesh.addVertex(x, y, baseZ + 0.06, dx, dy, 0, color, alpha);
      if (i && j) joinHazeCell(mesh, a, steps);
    }
  }
  // One current in world space. Leave only a wisp over the missing span and
  // let the banks drift past the piers instead of tracing the edges of the deck.
  const across = 44;
  const ash = packHsl(252, 52, 126);
  for (let i = 0; i <= CAUSEWAY_LENGTH * 2; i++) {
    const run = i / 2;
    const { y, height, halfWidth, visibility } = causewaySection(run);
    const density = AMBIENT_HAZE_ALPHA * visibility * Math.min(1, run / 11);
    const z = baseZ + Math.max(0, height) + 0.06;
    for (let j = 0; j <= across; j++) {
      const offset = (2 * j) / across - 1;
      const dx = offset * (halfWidth + 3.5);
      // The mist thins in the central notch, leaving the broken tips in silhouette.
      const opening = Math.max(0, 1 - (dx / 5) ** 2 - ((run - 5) / 6) ** 2);
      const alpha = density * (1 - 0.8 * opening) * Math.min(1, 2 * (1 - Math.abs(offset)));
      const a = mesh.addVertex(ARENA_CENTER_X + dx, y, z, dx, y - ARENA_CENTER_Y, 0, ash, alpha);
      if (i && j) joinHazeCell(mesh, a, across);
    }
  }
  return mesh.toCommand('lobby-ground-mist', 4, {
    depth: 'read',
    blend: 'normal',
    shaderId: 'scene-effects',
    uniforms: { u_animParams: [13, still ? 0 : OSRS_TICK_MS / 1000, 0, 0] },
  });
}
