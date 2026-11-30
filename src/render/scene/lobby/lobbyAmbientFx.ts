import { mulberry32 } from '../../../core/rng';
import { packHsl } from '../../../rs/util/ColorUtil';
import { getLobbyStatueLightPairs, lightRadiusAtHeight, SHAFT_RADII } from './lobbyBossEffects';
import type { EmbeddedMeshCommand } from './lobbyConstants';
import { ARENA_CENTER_X, ARENA_CENTER_Y } from './lobbyConstants';
import { createLobbyMeshBuilder } from './lobbyMeshBuilder';

// Count, height band (tiles), drift rates for its heaviest and lightest flakes.
const DUST_BANDS = [
  [128, 0.18, 0.65, 0.42, 0.8],
  [28, 0.65, 1.75, 0.65, 1.05],
  [32, 1.75, 3.8, 0.85, 1.26],
  [24, 3.8, 8, 1.02, 1.5],
] as const;

// Each mote is a clipped lozenge, in units of its size.
const DUST_OUTLINE = [
  [1, 0],
  [0.23, 0.67],
  [-0.27, 0.67],
  [-1, 0],
  [-0.23, -0.67],
  [0.27, -0.67],
] as const;

export function buildPlazaDust(baseZ: number, statues = getLobbyStatueLightPairs()) {
  const mesh = createLobbyMeshBuilder();
  const dynamics: number[] = [];
  const corners: number[] = [];
  const rand = mulberry32(0xbbbbbbbb);
  const mainShare = SHAFT_RADII[0] ** 2 / (SHAFT_RADII[0] ** 2 + SHAFT_RADII[1] ** 2);
  // Continue the deal across bands so their remainders don't all favor the first statue.
  let dealt = 0;
  for (const [count, low, high, slow, fast] of DUST_BANDS) {
    for (let i = 0; i < count && statues.length > 0; i++, dealt++) {
      const pair = statues[dealt % statues.length];
      const light = pair[rand() < mainShare ? 0 : 1];
      const height = low + ((i + rand()) / count) * (high - low);
      const z = baseZ + height;
      const radius = lightRadiusAtHeight(light.layer, height);
      // Sample uniformly by area over this shaft's lit shoulder at the grain's height.
      const distance = radius * Math.sqrt(0.4 ** 2 + rand() * (1.1 ** 2 - 0.4 ** 2));
      const angle = rand() * 2 * Math.PI;
      const x = light.x + distance * Math.cos(angle);
      const y = light.y + distance * Math.sin(angle);
      const phase = rand();
      const weight = rand() ** 2;
      const size = (0.057 + weight * 0.018) * (1 - 0.015 * height);
      const rate = fast + (slow - fast) * weight;
      const turn = rand() * 2 * Math.PI;
      const dx = Math.cos(turn) * size;
      const dy = Math.sin(turn) * size;
      const color = packHsl(4 + rand() * 5, 150 + rand() * 32, 170 + rand() * 26);
      // All vertices drift about one world center. The tile-coordinate attribute
      // carries offsets in the camera plane for this untextured mesh.
      const vertex = (u: number, v: number, alpha: number) => {
        dynamics.push(radius, rate);
        corners.push(u * dx - v * dy, u * dy + v * dx);
        return mesh.addVertex(x, y, z, light.x, light.y, phase, color, alpha);
      };
      // A glint on the upper bevel, softer on the reverse face, fading to clear
      // around the perimeter instead of a hard polygon.
      const core = vertex(-0.09, 0.08, 0.89);
      for (const [u, v] of DUST_OUTLINE) {
        vertex(u * 0.54, v * 0.54, v > 0 ? 0.43 : 0.24);
        vertex(u, v, 0);
      }
      for (let s = 0; s < DUST_OUTLINE.length; s++) {
        const a = core + 1 + s * 2;
        const b = core + 1 + ((s + 1) % DUST_OUTLINE.length) * 2;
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

export function buildAmbientHaze(baseZ: number): EmbeddedMeshCommand {
  const mesh = createLobbyMeshBuilder();
  const centerColor = packHsl(0, 160, 36);
  const centerIdx = mesh.addVertex(ARENA_CENTER_X, ARENA_CENTER_Y, baseZ + 1.0, 0, 0, 1, centerColor, 0.35);
  let previousIdx: number | null = null;

  for (let s = 0; s <= 32; s++) {
    const t = (s / 32) * Math.PI * 2;
    const currentIdx = mesh.addVertex(
      ARENA_CENTER_X + Math.cos(t) * 19.0,
      ARENA_CENTER_Y + Math.sin(t) * 19.0,
      baseZ + 1.0,
      0,
      0,
      1,
      centerColor,
      0.0,
    );
    if (previousIdx !== null) {
      mesh.indices.push(centerIdx, previousIdx, currentIdx);
    }
    previousIdx = currentIdx;
  }

  return mesh.toCommand('lobby-ambient-haze', 4, {
    depth: 'read',
    blend: 'normal',
    shaderId: 'scene-effects',
    uniforms: { u_animParams: [2.0, 0.1, 0.2, 0.0] },
  });
}
