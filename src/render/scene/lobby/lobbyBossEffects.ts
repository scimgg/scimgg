import { LOBBY_BOSS_NPCS } from '../../../encounters/lobby/metadata';
import { packHsl } from '../../../rs/util/ColorUtil';
import { getLobbyBossCenter } from './lobbyConstants';
import { createLobbyMeshBuilder } from './lobbyMeshBuilder';

export const SHAFT_RADII = [2.04, 0.9] as const;
const HEIGHT_SCALE = [1, 0.72];
const crimson = packHsl(3, 170, 133);
const rose = packHsl(7, 142, 151);
// Height, relative radius, axial density and color. Both ends fade completely.
const bands = [
  [0, 1, 0, crimson],
  [1.4, 0.97, 0.058, crimson],
  [4.2, 0.9, 0.1, crimson],
  [7.2, 0.8, 0.08, rose],
  [10.3, 0.72, 0.039, rose],
  [12.5, 0.64, 0.011, rose],
  [14, 0.6, 0, rose],
];

export function lightRadiusAtHeight(layer: 0 | 1, height: number) {
  const level = height / HEIGHT_SCALE[layer];
  for (let i = 1; i < bands.length; i++) {
    const [h, w] = bands[i];
    if (h < level) continue;
    const [previousH, previousW] = bands[i - 1];
    return SHAFT_RADII[layer] * (previousW + ((level - previousH) / (h - previousH)) * (w - previousW));
  }
  return 0;
}

/** The same feet and widths seat the light and determine which drifting grains catch it. */
export function getLobbyStatueLightPairs() {
  return LOBBY_BOSS_NPCS.map((boss, index) => {
    const center = getLobbyBossCenter(index);
    const facing = (boss.facingAngle / 2048) * 2 * Math.PI;
    // Model forward is -Z: sin/cos points out from the back of the statue.
    const rearX = Math.sin(facing);
    const rearY = Math.cos(facing);
    const forward = boss.beamFocusForward ?? 0;
    const x = center.x - rearX * forward;
    const y = center.y - rearY * forward;
    return [
      { x, y, layer: 0 },
      { x: x + 1.35 * rearX, y: y + 1.35 * rearY, layer: 1 },
    ] as const;
  });
}

export function buildStatueBeams(baseZ: number) {
  const mesh = createLobbyMeshBuilder();
  const sides = 32;
  for (const { x, y, layer } of getLobbyStatueLightPairs().flat()) {
    const first = mesh.vIdx();
    for (const [level, width, alpha, color] of bands) {
      // Parallel axes, with the finer stroke fading sooner rather than peeling away.
      const height = level * HEIGHT_SCALE[layer];
      const radius = SHAFT_RADII[layer] * width;
      const ring = mesh.vIdx();
      for (let s = 0; s < sides; s++) {
        const angle = (s * 2 * Math.PI) / sides;
        const nx = Math.cos(angle);
        const ny = Math.sin(angle);
        mesh.addVertex(
          x + nx * radius,
          y + ny * radius,
          baseZ + height,
          nx,
          ny,
          0,
          color,
          alpha * (layer === 0 ? 0.94 : 0.42),
        );
        if (ring === first) continue;
        const a = ring + s;
        const b = ring + ((s + 1) % sides);
        mesh.indices.push(a - sides, b - sides, b, a - sides, b, a);
      }
    }
  }
  const beam = mesh.toCommand('lobby-statue-beams', 7, {
    depth: 'read',
    blend: 'normal',
    shaderId: 'scene-effects',
    uniforms: { u_animParams: [11, 0, 0, 0] },
  });
  beam.cullFace = 'back';
  return beam;
}
