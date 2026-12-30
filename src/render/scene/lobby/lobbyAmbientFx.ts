import { mulberry32 } from '../../../core/rng';
import { packHsl } from '../../../rs/util/ColorUtil';
import { STAR_BELT_ALPHA } from '../lobbyEffectConfig';
import { ARENA_CENTER_X, ARENA_CENTER_Y, type EmbeddedMeshCommand, hash, LOBBY_EFFECT } from './lobbyConstants';
import { createLobbyMeshBuilder } from './lobbyMeshBuilder';

/** A single wind carries silver flecks off the causeway and cooler ash across the glass. */
export function buildPlazaDust(baseZ: number, compact = false) {
  const mesh = createLobbyMeshBuilder();
  const dynamics: number[] = [];
  const corners: number[] = [];
  const rand = mulberry32(0xbbbbbbbb);
  for (let i = 0; i < 256; i++) {
    const rising = i < 68;
    const near = i >= 248;
    const north = near ? -15 + rand() * 16 : rising ? 3 + rand() * 37 : -9 + rand() * 49;
    const x = ARENA_CENTER_X + (2 * rand() - 1) * (near ? 17 : rising ? 8 + (40 - north) * 0.31 : 28);
    const y = ARENA_CENTER_Y + north;
    const z = baseZ + (rising ? 0.3 + 4.4 * rand() ** 2 : 1.8 + 6.6 * rand());
    const life = rising ? 3.5 + rand() * 5 : 7 + rand() * 6;
    const phase = rand();
    const size = near ? 0.068 + 0.064 * rand() : 0.036 + rand() ** 2 * 0.052;
    const color = rising ? packHsl(151, 32, 138 + rand() * 42) : packHsl(153, 51, 169);
    const lift = rising ? 1.7 * rand() : -1.4;
    const wind = life * (0.72 + 0.68 * rand());
    if (compact && i % 3 !== 0) continue;
    const vertex = (u: number, v: number, alpha: number) => {
      corners.push(u * size, v * size);
      dynamics.push(lift, life);
      return mesh.addVertex(x, y, z, wind * 0.48, -wind, phase, color, alpha * (near ? 0.115 : rising ? 0.89 : 0.4));
    };
    const first = vertex(0, 0, 1);
    for (let k = 0; k < 6; k++) {
      const angle = (k * Math.PI) / 3;
      vertex(Math.cos(angle), Math.sin(angle), 0);
      mesh.indices.push(first, first + k + 1, first + ((k + 1) % 6) + 1);
    }
  }
  const command = mesh.toCommand('lobby-plaza-dust', 9, { depth: 'read', blend: 'normal', shaderId: 'scene-effects' });
  return { ...command, uvs: new Float32Array(dynamics), tileCoords: new Float32Array(corners) };
}

// Smooth noise around the sky. The lattice wraps in longitude so the belt has no seam where its ends meet.
function clouds(turn: number, height: number, cells: number) {
  const x = turn * cells;
  const y = (height * cells) / 720;
  const i = Math.floor(x);
  const j = Math.floor(y);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const u = smooth(x - i);
  const v = smooth(y - j);
  const sample = (a: number, b: number) => hash((a % cells) + cells, b + 100) / 0xffffffff;
  const row = (b: number) => (1 - u) * sample(i, b) + u * sample(i + 1, b);
  return (1 - v) * row(j) + v * row(j + 1);
}

/**
 * The band of small stars around the horizon and the faint sky between them. The fragment shader draws both
 * in the stars' own lattice, `cells` of them around the sky, so they stay sharp however few vertices carry it.
 * Per vertex: the normal holds the lattice position and the height of the glass, the uv how brightly stars show.
 */
export function buildStarBelt(baseZ: number, compact = false): EmbeddedMeshCommand {
  const mesh = createLobbyMeshBuilder();
  const across = compact ? 216 : 336;
  const steps = compact ? 20 : 32;
  const radius = 115;
  const cells = compact ? 260 : 570;
  const cellsPerTile = cells / (2 * Math.PI * radius);
  const brightness = compact ? 0.45 : 0.86;
  const density = new Float32Array((across + 1) * (steps + 1) * 2);
  const color = packHsl(158, 120, 190);
  for (let i = 0; i <= across; i++) {
    const turn = (i % across) / across;
    const t = 2 * Math.PI * turn;
    const x = ARENA_CENTER_X + radius * Math.sin(t);
    const y = ARENA_CENTER_Y + radius * Math.cos(t);
    for (let j = 0; j <= steps; j++) {
      const z = 102 * (j / steps - 0.5);
      const a = mesh.addVertex(x, y, baseZ + z, (cells * i) / across, z * cellsPerTile, baseZ, color, STAR_BELT_ALPHA);
      // Vary the stars independently of the color between them.
      density[2 * a] = brightness * (0.24 + 0.76 * clouds(turn, z, 24)) * (0.4 + 0.6 * clouds(turn, z, 88));
      if (!i || !j) continue;
      const b = a - steps - 1;
      mesh.indices.push(b - 1, a - 1, a, b - 1, a, b);
    }
  }
  const command = mesh.toCommand('starfield-belt', 0, {
    depth: 'read',
    blend: 'normal',
    shaderId: 'scene-effects',
    uniforms: { u_animParams: [LOBBY_EFFECT.starBelt, cellsPerTile, ARENA_CENTER_X, ARENA_CENTER_Y] },
  });
  return { ...command, uvs: density };
}
