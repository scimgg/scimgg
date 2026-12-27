import { mulberry32 } from '../../../core/rng';
import { packHsl } from '../../../rs/util/ColorUtil';
import { buildStarBelt } from './lobbyAmbientFx';
import type { EmbeddedMeshCommand, LobbyRenderContext } from './lobbyConstants';
import { ARENA_CENTER_X, ARENA_CENTER_Y, LOBBY_EFFECT } from './lobbyConstants';
import { createLobbyMeshBuilder } from './lobbyMeshBuilder';

type StarGenerator = (
  mesh: ReturnType<typeof createLobbyMeshBuilder>,
  x: number,
  y: number,
  z: number,
  size: number,
  centerX: number,
  centerY: number,
  zBase: number,
  rand: () => number,
) => void;

function createStar(
  mesh: ReturnType<typeof createLobbyMeshBuilder>,
  x: number,
  y: number,
  z: number,
  size: number,
  centerX: number,
  centerY: number,
  zBase: number,
  colorCenter: number,
  colorEdge: number,
  alphaCenter: number,
  numPoints: number,
  rand: () => number,
): void {
  const nx = x - centerX;
  const ny = y - centerY;
  const nz = z - zBase;
  const nLen = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
  const nnx = nx / nLen;
  const nny = ny / nLen;
  const nnz = nz / nLen;

  let tx = 0;
  let ty = nnz;
  let tz = -nny;
  if (Math.abs(nnx) >= 0.9) {
    tx = -nnz;
    ty = 0;
    tz = nnx;
  }

  const tLen = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
  tx /= tLen;
  ty /= tLen;
  tz /= tLen;

  const bx = nny * tz - nnz * ty;
  const by = nnz * tx - nnx * tz;
  const bz = nnx * ty - nny * tx;
  const centerIdx = mesh.vIdx();

  // Leave a few dim points below the horizon, not a second sky competing
  // with the highlights in the glass. Elevation is shared by the whole star.
  const visibility = Math.min(1, Math.max(0.22, (nnz + 0.47) * 3.8));
  mesh.addVertex(x, y, z, nnx, nny, nnz, colorCenter, alphaCenter * visibility);

  const baseRot = rand() * Math.PI * 2;
  for (let p = 0; p < numPoints; p++) {
    const angle = baseRot + (p / numPoints) * Math.PI * 2;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const px = x + size * (cosA * tx + sinA * bx);
    const py = y + size * (cosA * ty + sinA * by);
    const pz = z + size * (cosA * tz + sinA * bz);
    mesh.addVertex(px, py, pz, nnx, nny, nnz, colorEdge, 0);
  }

  for (let p = 0; p < numPoints; p++) {
    const next = (p + 1) % numPoints;
    mesh.indices.push(centerIdx, centerIdx + 1 + p, centerIdx + 1 + next);
  }
}

function buildLayer(
  id: string,
  numItems: number,
  radiusRange: [number, number],
  sizeRange: [number, number],
  animParams: [number, number, number, number],
  generator: StarGenerator,
  rand: () => number,
  baseZ: number,
): EmbeddedMeshCommand {
  const mesh = createLobbyMeshBuilder();
  for (let i = 0; i < numItems; i++) {
    const radius = radiusRange[0] + rand() * (radiusRange[1] - radiusRange[0]);
    const size = sizeRange[0] + rand() * (sizeRange[1] - sizeRange[0]);
    // The sky continues under the tiles, even when looking straight down.
    const theta = rand() * 2 * Math.PI;
    const elevation = rand() * 1.12 - 0.74;
    const planar = radius * Math.sqrt(1 - elevation ** 2);
    const x = ARENA_CENTER_X + planar * Math.cos(theta);
    const y = ARENA_CENTER_Y + planar * Math.sin(theta);
    const z = baseZ + radius * elevation;
    generator(mesh, x, y, z, size, ARENA_CENTER_X, ARENA_CENTER_Y, baseZ, rand);
  }

  return mesh.toCommand(id, 0, {
    depth: 'read',
    shaderId: 'scene-effects',
    uniforms: { u_animParams: animParams },
  });
}

export function buildStarfieldMesh(ctx: LobbyRenderContext, compact = false): EmbeddedMeshCommand[] {
  const { baseZ } = ctx;
  const rand = mulberry32(0xdeadbeef);
  // At a phone's size the moving stars only shimmer, so the few drawn there stay still.
  const twinkle = (speed: number, amount: number, phase: number): [number, number, number, number] =>
    compact ? [0, 0, 0, 0] : [LOBBY_EFFECT.stars, speed, amount, phase];

  const starBelt = buildStarBelt(baseZ, compact);

  const farStars = buildLayer(
    'starfield-far',
    compact ? 390 : 1030,
    [80, 110],
    [0.076, 0.154],
    twinkle(0.1, 0.3, 1),
    (mesh, x, y, z, size, centerX, centerY, zBase, nextRand) => {
      const lum = 122 + Math.floor(nextRand() * 85);
      const color = packHsl(0, 0, lum);
      createStar(mesh, x, y, z, size, centerX, centerY, zBase, color, color, 1.0, 4, nextRand);
    },
    rand,
    baseZ,
  );

  const midStars = buildLayer(
    'starfield-mid',
    compact ? 110 : 180,
    [50, 85],
    [0.094, 0.202],
    twinkle(0.1, 0.45, 2.5),
    (mesh, x, y, z, size, centerX, centerY, zBase, nextRand) => {
      const roll = nextRand();
      let hue = 0;
      let sat = 0;
      let lum = 159 + nextRand() * 62;
      if (roll < 0.15) {
        hue = 24;
        sat = 96 + nextRand() * 64;
        lum = 147 + nextRand() * 40;
      } else if (roll < 0.2) {
        hue = 151;
        sat = 64;
        lum = 120 + nextRand() * 40;
      }
      const color = packHsl(hue, sat, lum);
      const points = roll < 0.1 ? 5 : 4;
      createStar(mesh, x, y, z, size, centerX, centerY, zBase, color, color, 0.9, points, nextRand);
    },
    rand,
    baseZ,
  );

  const closeStars = buildLayer(
    'starfield-close',
    40,
    [45, 64],
    [0.14, 0.26],
    twinkle(0.14, 0.6, 5),
    (mesh, x, y, z, size, centerX, centerY, zBase, nextRand) => {
      const roll = nextRand();
      let hue = 0;
      let sat = 0;
      let lum = 180 + nextRand() * 45;
      if (roll < 0.25) {
        hue = 24;
        sat = 160;
        lum = 150 + nextRand() * 40;
      } else if (roll < 0.35) {
        hue = 151;
        sat = 96;
        lum = 160 + nextRand() * 40;
      }
      const centerColor = packHsl(hue, sat, lum);
      const edgeColor = packHsl(hue, sat, Math.max(0, lum - 100));
      createStar(mesh, x, y, z, size, centerX, centerY, zBase, centerColor, edgeColor, 0.7, 4, nextRand);
    },
    rand,
    baseZ,
  );

  const streaks: number[] = [];
  const shootingStars = buildLayer(
    'starfield-streaks',
    12,
    [52, 80],
    [1.0, 3.0],
    [LOBBY_EFFECT.shootingStars, 0.05, 0.08, 0],
    (mesh, x, y, z, size, centerX, centerY, zBase, nextRand) => {
      const nx = x - centerX;
      const ny = y - centerY;
      const nz = z - zBase;
      const nLen = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      const nnx = nx / nLen;
      const nny = ny / nLen;
      const nnz = nz / nLen;

      // The effect aligns the whole stroke with the flight. Its UVs give distances
      // along the wake and across it, independent of the opacity debug control.
      const width = size * 0.031 + 0.04;
      const head = packHsl(151, 0, 211 + nextRand() * 30);
      const tail = packHsl(151, 32, 136);
      for (const [along, breadth, alpha, color] of [
        [0, 0.12, 0, head],
        [0.04, 1, 1, head],
        [0.28, 0.72, 0.47, tail],
        [1, 0.09, 0, tail],
      ]) {
        const row = mesh.vIdx();
        for (const across of [-1, 0, 1]) {
          mesh.addVertex(x, y, z, nnx, nny, nnz, color, across ? 0 : alpha);
          streaks.push(size * along, across * width * breadth);
        }
        if (!along) continue;
        for (const a of [row, row + 1]) mesh.indices.push(a - 3, a - 2, a, a, a - 2, a + 1);
      }
    },
    rand,
    baseZ,
  );

  return [starBelt, farStars, midStars, closeStars, { ...shootingStars, uvs: new Float32Array(streaks) }];
}
