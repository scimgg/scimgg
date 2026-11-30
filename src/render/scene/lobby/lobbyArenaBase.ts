import {
  COLOR_ACCENT_DARK,
  COLOR_ACCENT_STONE,
  COLOR_BASE_STONE,
  COLOR_DARK_STONE,
  COLOR_DECO_STONE,
  COLOR_DROP_DARK,
  COLOR_EDGE_STONE,
  COLOR_GROUT,
  COLOR_LIGHT_STONE,
  COLOR_MAGIC_TEAL,
  darken,
  jitterLuminance,
} from './lobbyColorUtils';
import type { EmbeddedMeshCommand } from './lobbyConstants';
import { ARENA_CENTER_X, ARENA_CENTER_Y, faceLuminanceShift, hash } from './lobbyConstants';
import { createLobbyMeshBuilder } from './lobbyMeshBuilder';

function getZone(r: number, theta: number): { zOffset: number; color: number } {
  let t = theta;
  if (t < 0) t += Math.PI * 2;

  if (r <= 9.4) return { zOffset: 0, color: COLOR_BASE_STONE };
  if (r <= 13.2) {
    const sector = Math.floor((t + Math.PI / 24) / (Math.PI / 24));
    const ring = Math.floor((r - 9.4) / 0.45);
    const checker = (sector + ring) % 2 === 0;
    const highlight = sector % 3 === 0 && ring % 3 === 0;
    if (highlight) {
      const highlightVar = (sector + ring) % 2;
      return { zOffset: 0.01, color: highlightVar === 0 ? COLOR_ACCENT_STONE : COLOR_ACCENT_DARK };
    }
    return {
      zOffset: checker ? 0.006 : -0.004,
      color: checker ? COLOR_DECO_STONE : COLOR_BASE_STONE,
    };
  }
  if (r <= 13.9) return { zOffset: -0.01, color: COLOR_BASE_STONE };
  if (r <= 14.6) return { zOffset: -0.03, color: COLOR_DARK_STONE };
  if (r <= 15.2) return { zOffset: 0.02, color: COLOR_EDGE_STONE };
  if (r <= 16.2) {
    const angleMod = t % (Math.PI / 8);
    const distToKeystone = Math.min(angleMod, Math.PI / 8 - angleMod);
    if (distToKeystone < 0.06) {
      return { zOffset: 0.06, color: COLOR_LIGHT_STONE };
    }
    const patternCoord = t / 0.04;
    const patternMod = patternCoord % 4;
    const isWide = patternMod < 2;
    const blockId = Math.floor(patternCoord / 4) * 2 + (isWide ? 0 : 1);
    const lumVar = (hash(blockId, 0) % 9) - 4;
    const crenellation = isWide ? 0.04 : 0.01;
    const colorChoice = hash(blockId, 1) % 5;
    if (colorChoice < 2) {
      return { zOffset: crenellation, color: jitterLuminance(COLOR_ACCENT_STONE, lumVar) };
    }
    if (colorChoice < 3) {
      return { zOffset: crenellation, color: jitterLuminance(COLOR_ACCENT_DARK, lumVar) };
    }
    return { zOffset: crenellation, color: jitterLuminance(COLOR_EDGE_STONE, lumVar) };
  }
  return { zOffset: -0.58, color: COLOR_DROP_DARK };
}

function addFlatQuad(
  mesh: ReturnType<typeof createLobbyMeshBuilder>,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  z: number,
  color: number,
): void {
  mesh.addQuad(
    { x: x1, y: y1, z, nx: 0, ny: 0, nz: 1, color },
    { x: x2, y: y1, z, nx: 0, ny: 0, nz: 1, color },
    { x: x2, y: y2, z, nx: 0, ny: 0, nz: 1, color },
    { x: x1, y: y2, z, nx: 0, ny: 0, nz: 1, color },
  );
}

function addQuadVerticalX(
  mesh: ReturnType<typeof createLobbyMeshBuilder>,
  x1: number,
  x2: number,
  y: number,
  zBottom: number,
  zTop: number,
  color: number,
  facePositiveY: boolean,
): void {
  if (facePositiveY) {
    mesh.addQuad(
      { x: x2, y, z: zBottom, nx: 0, ny: 0, nz: 1, color },
      { x: x1, y, z: zBottom, nx: 0, ny: 0, nz: 1, color },
      { x: x1, y, z: zTop, nx: 0, ny: 0, nz: 1, color },
      { x: x2, y, z: zTop, nx: 0, ny: 0, nz: 1, color },
    );
    return;
  }

  mesh.addQuad(
    { x: x1, y, z: zBottom, nx: 0, ny: 0, nz: 1, color },
    { x: x2, y, z: zBottom, nx: 0, ny: 0, nz: 1, color },
    { x: x2, y, z: zTop, nx: 0, ny: 0, nz: 1, color },
    { x: x1, y, z: zTop, nx: 0, ny: 0, nz: 1, color },
  );
}

function addQuadVerticalY(
  mesh: ReturnType<typeof createLobbyMeshBuilder>,
  x: number,
  y1: number,
  y2: number,
  zBottom: number,
  zTop: number,
  color: number,
  facePositiveX: boolean,
): void {
  if (facePositiveX) {
    mesh.addQuad(
      { x, y: y1, z: zBottom, nx: 0, ny: 0, nz: 1, color },
      { x, y: y2, z: zBottom, nx: 0, ny: 0, nz: 1, color },
      { x, y: y2, z: zTop, nx: 0, ny: 0, nz: 1, color },
      { x, y: y1, z: zTop, nx: 0, ny: 0, nz: 1, color },
    );
    return;
  }

  mesh.addQuad(
    { x, y: y2, z: zBottom, nx: 0, ny: 0, nz: 1, color },
    { x, y: y1, z: zBottom, nx: 0, ny: 0, nz: 1, color },
    { x, y: y1, z: zTop, nx: 0, ny: 0, nz: 1, color },
    { x, y: y2, z: zTop, nx: 0, ny: 0, nz: 1, color },
  );
}

export function buildArenaFloor(baseZ: number): EmbeddedMeshCommand {
  const tileMesh = createLobbyMeshBuilder();

  for (let ix = -17; ix <= 17; ix++) {
    for (let iy = -17; iy <= 17; iy++) {
      const r = Math.sqrt(ix * ix + iy * iy);
      if (r > 16.5) continue;

      const cx = ARENA_CENTER_X + ix;
      const cy = ARENA_CENTER_Y + iy;
      const theta = Math.atan2(iy, ix);
      const zone = getZone(r, theta);
      const tileHash = hash(ix, iy);
      const wearZ = ((tileHash % 100) / 100) * 0.02 - 0.01;
      const lumJitter = (tileHash % 17) - 8;
      const topZ = baseZ + zone.zOffset + wearZ;
      const groutZ = topZ - 0.02;
      const color = jitterLuminance(zone.color, lumJitter);
      const sideColor = darken(color, 16);

      addFlatQuad(tileMesh, cx - 0.5, cy - 0.5, cx + 0.5, cy + 0.5, groutZ, COLOR_GROUT);
      addQuadVerticalX(tileMesh, cx - 0.5, cx + 0.5, cy + 0.5, baseZ - 1.0, groutZ, sideColor, true);
      addQuadVerticalX(tileMesh, cx - 0.5, cx + 0.5, cy - 0.5, baseZ - 1.0, groutZ, sideColor, false);
      addQuadVerticalY(tileMesh, cx + 0.5, cy - 0.5, cy + 0.5, baseZ - 1.0, groutZ, sideColor, true);
      addQuadVerticalY(tileMesh, cx - 0.5, cy - 0.5, cy + 0.5, baseZ - 1.0, groutZ, sideColor, false);

      addFlatQuad(tileMesh, cx - 0.46, cy - 0.46, cx + 0.46, cy + 0.46, topZ, color);
      addQuadVerticalX(tileMesh, cx - 0.46, cx + 0.46, cy + 0.46, groutZ, topZ, sideColor, true);
      addQuadVerticalX(tileMesh, cx - 0.46, cx + 0.46, cy - 0.46, groutZ, topZ, sideColor, false);
      addQuadVerticalY(tileMesh, cx + 0.46, cy - 0.46, cy + 0.46, groutZ, topZ, sideColor, true);
      addQuadVerticalY(tileMesh, cx - 0.46, cy - 0.46, cy + 0.46, groutZ, topZ, sideColor, false);
    }
  }

  const tiles = tileMesh.toCommand('lobby-arena-floor-tiles', 0, {
    depth: 'read',
    blend: 'normal',
  });
  tiles.perVertexAlphas = new Float32Array(tiles.positions.length / 3).fill(0.03);

  return tiles;
}

export function buildBoundaryGems(baseZ: number): EmbeddedMeshCommand {
  const mesh = createLobbyMeshBuilder();

  for (let i = 0; i < 32; i++) {
    const t = (i / 32) * Math.PI * 2;
    const cx = ARENA_CENTER_X + Math.cos(t) * 15.75;
    const cy = ARENA_CENTER_Y + Math.sin(t) * 15.75;
    const dx = Math.cos(t);
    const dy = Math.sin(t);
    const nx = -dy;
    const ny = dx;

    const color = jitterLuminance(COLOR_MAGIC_TEAL, faceLuminanceShift(0, 0, 1));
    mesh.addQuad(
      { x: cx + dx * 0.12, y: cy + dy * 0.12, z: baseZ + 0.05, nx: 0, ny: 0, nz: 1, color, alpha: 0.6 },
      { x: cx + nx * 0.12, y: cy + ny * 0.12, z: baseZ + 0.05, nx: 0, ny: 0, nz: 1, color, alpha: 0.6 },
      { x: cx - dx * 0.12, y: cy - dy * 0.12, z: baseZ + 0.05, nx: 0, ny: 0, nz: 1, color, alpha: 0.6 },
      { x: cx - nx * 0.12, y: cy - ny * 0.12, z: baseZ + 0.05, nx: 0, ny: 0, nz: 1, color, alpha: 0.6 },
    );
  }

  return mesh.toCommand('lobby-boundary-gems', 4, {
    depth: 'read',
    blend: 'normal',
    shaderId: 'scene-effects',
    uniforms: { u_animParams: [3.0, 0.3, 0.5, 0.0] },
  });
}
