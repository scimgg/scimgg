import { expect, it } from 'vitest';
import { createLobbyArenaConfig } from '../../../../encounters/lobby/LobbyEncounter';
import { LOBBY_CENTER, LOBBY_FLOOR_RADIUS } from '../../../../encounters/lobby/metadata';
import { AMBIENT_HAZE_ALPHA } from '../../lobbyEffectConfig';
import { buildAmbientHaze, buildGroundMist, buildPlazaDust } from '../lobbyAmbientFx';
import { getStatueLights, lightAtHeight, lobbyStatueLights, STATUE_LIGHT_TOP } from '../lobbyBossEffects';
import { CAUSEWAY_LENGTH, causewaySection } from '../lobbyCauseway';

const GALLERY_LIGHTS = lobbyStatueLights();

it('keeps the distant haze behind the gallery with banks above and below the glass', () => {
  const baseZ = 2.5;
  const sky = buildAmbientHaze(baseZ);
  const heights = [];
  const peak = Math.max(...(sky.perVertexAlphas ?? []));
  for (let i = 0; i < sky.positions.length; i += 3) {
    const [x, y, z] = sky.positions.subarray(i, i + 3);
    expect(Math.hypot(x - LOBBY_CENTER.x, y - LOBBY_CENTER.y)).toBeGreaterThan(LOBBY_FLOOR_RADIUS * 3);
    if ((sky.perVertexAlphas?.[i / 3] ?? 0) > peak * 0.75) heights.push(z - baseZ);
  }
  expect(Math.min(...heights)).toBeLessThan(-4);
  expect(Math.max(...heights)).toBeGreaterThan(4);
});

it('carries the same base mist over every pane including arrival, with a feathered outer edge', () => {
  const baseZ = 2.5;
  const mist = buildGroundMist(baseZ, GALLERY_LIGHTS);
  const tiles = new Set<string>();
  const densities = new Set<number>();
  const fringe = new Set<number>();
  const bridge = causewaySection(0).y;
  let clearEdge = false;
  for (let i = 0; i < mist.positions.length; i += 3) {
    const [x, y, z] = mist.positions.subarray(i, i + 3);
    if (z <= baseZ || mist.normals[i + 2] !== 0) throw new Error(`Unexpected mist plane at ${x},${y}`);
    const alpha = mist.perVertexAlphas?.[i / 3] ?? 1;
    const distance = Math.hypot(x - LOBBY_CENTER.x, y - LOBBY_CENTER.y);
    if (alpha === 0) clearEdge = true;
    if (distance > LOBBY_FLOOR_RADIUS + 1 && y < bridge && alpha > 0) fringe.add(alpha);
    if (distance > LOBBY_FLOOR_RADIUS) continue;
    if (alpha <= 0 || alpha > Math.fround(AMBIENT_HAZE_ALPHA) || z > baseZ + 0.25) {
      throw new Error(`Unexpected ground mist at ${x},${y}: height ${z - baseZ}, alpha ${alpha}`);
    }
    if (x % 1 === 0.5 && y % 1 === 0.5) {
      tiles.add(`${Math.floor(x)},${Math.floor(y)}`);
      densities.add(alpha);
    }
  }
  expect(clearEdge).toBe(true);
  expect(tiles).toEqual(createLobbyArenaConfig([]).walkableTiles);
  expect(densities.size).toBe(1);
  expect(fringe.size).toBeGreaterThan(1);
  expect(Math.max(...fringe)).toBeLessThan(Math.min(...densities));
});

it('carries the arena mist over the broken span and up the causeway, fading beyond its sides and far end', () => {
  const { positions, normals, perVertexAlphas } = buildGroundMist(0, GALLERY_LIGHTS);
  const south = causewaySection(0).y;
  let gap = 0;
  let notch = 0;
  let bank = 0;
  let end = -Infinity;
  const sides = new Set<number>();
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = positions.subarray(i, i + 3);
    const run = y - south;
    if (run < 3) continue; // Past the last wisps of the circular arena.
    const dx = x - LOBBY_CENTER.x;
    const dy = y - LOBBY_CENTER.y;
    if (Math.abs(normals[i] - dx) > 1e-4 || Math.abs(normals[i + 1] - dy) > 1e-4) {
      throw new Error(`Mist out of phase with the arena at ${x},${y}`);
    }
    const { height, halfWidth } = causewaySection(run);
    if (Math.abs(z - height - 0.06) > 1e-4) throw new Error(`Mist off the deck at ${x},${y}`);
    const alpha = perVertexAlphas?.[i / 3] ?? 1;
    if (Math.abs(dx) > halfWidth && alpha === 0) sides.add(Math.sign(dx));
    if (run <= 5) gap = Math.max(gap, alpha);
    if (run <= 5 && Math.abs(dx) < 1) notch = Math.max(notch, alpha);
    if (run > 10) bank = Math.max(bank, alpha);
    if (run === CAUSEWAY_LENGTH) end = Math.max(end, alpha);
  }
  expect(notch).toBeGreaterThan(0);
  expect(notch).toBeLessThan(gap / 2);
  expect(gap).toBeLessThan(bank / 2);
  expect(bank).toBeCloseTo(AMBIENT_HAZE_ALPHA);
  expect(end).toBe(0);
  expect(sides).toEqual(new Set([-1, 1]));
});

it('picks up more light under a beam without double-lighting overlaps', () => {
  const [light] = getStatueLights([{ x: LOBBY_CENTER.x, y: LOBBY_CENTER.y + 8, facingAngle: 0 }]);
  const sample = (lights: (typeof light)[]) => {
    const { positions, perVertexHslColors } = buildGroundMist(0, lights);
    for (let i = 0; i < positions.length; i += 3) {
      if (positions[i] === light.x && positions[i + 1] === light.y && positions[i + 2] > 0) {
        return perVertexHslColors[i / 3] & 0x7f;
      }
    }
    throw new Error('Missing ground mist under the beam');
  };
  const lit = sample([light]);
  expect(lit).toBeGreaterThan(sample([]));
  expect(lit).toBe(sample([light, light]));
});

it('keeps the same mist and lighting when a still render stops the current', () => {
  const current = buildGroundMist(0, GALLERY_LIGHTS);
  expect(current.shaderId).toBe('scene-effects');
  expect(current.uniforms?.u_animParams).toEqual([13, expect.any(Number), 0, 0]);
  expect((current.uniforms?.u_animParams as number[])[1]).toBeGreaterThan(0);
  const still = buildGroundMist(0, GALLERY_LIGHTS, true);
  expect(still.uniforms?.u_animParams).toEqual([13, 0, 0, 0]);
  expect(still.positions).toEqual(current.positions);
  expect(still.perVertexAlphas).toEqual(current.perVertexAlphas);
  expect(still.perVertexHslColors).toEqual(current.perVertexHslColors);
});

it.each([
  3, 5, 8, 9, 10, 12,
])('scales the drafts to %i shafts with a fixed budget and an even share each', (statueCount) => {
  const baseZ = 2.5;
  // The gallery itself, or a row of equal lights.
  const lights =
    statueCount === GALLERY_LIGHTS.length
      ? GALLERY_LIGHTS
      : getStatueLights(
          Array.from({ length: statueCount }, (_, i) => ({ x: 6 * i, y: 0, facingAngle: 0, beamFocusForward: 0.44 })),
        );
  const mesh = buildPlazaDust(baseZ, lights);
  const counts = Array.from({ length: 4 }, () => Array<number>(statueCount).fill(0));
  const centers = new Set<string>();
  for (let v = 0; v < mesh.positions.length; v += 3) {
    // Billboard vertices share a mote's world center, regardless of its shape.
    const [x, y, z] = mesh.positions.subarray(v, v + 3);
    const key = `${x},${y},${z}`;
    if (centers.has(key)) continue;
    centers.add(key);
    const height = z - baseZ;
    // Each mote drifts about its own statue's leaning axis at the mote's height.
    const axes = lights.map((light) => lightAtHeight(light, height));
    const [cx, cy] = [mesh.normals[v], mesh.normals[v + 1]];
    const owner = axes.findIndex((axis) => Math.hypot(axis.x - cx, axis.y - cy) < 1e-4);
    expect(owner).toBeGreaterThanOrEqual(0);
    const radius = mesh.uvs[(v / 3) * 2];
    expect(radius).toBeCloseTo(axes[owner].radius, 5);
    const shoulder = Math.hypot(x - cx, y - cy) / radius;
    expect(shoulder).toBeGreaterThanOrEqual(0.47 - 1e-5);
    expect(shoulder).toBeLessThanOrEqual(0.93 + 1e-5);
    if (height >= 1.75) expect(y).toBeGreaterThanOrEqual(cy);
    const band = [0.65, 1.75, 3.8, STATUE_LIGHT_TOP].findIndex((high) => height < high);
    counts[band][owner]++;
  }
  expect(centers.size).toBe(330);
  expect(counts.map((band) => band.reduce((a, b) => a + b, 0))).toEqual([90, 72, 90, 78]);
  const totals = lights.map((_, i) => counts.reduce((sum, band) => sum + band[i], 0));
  for (const allocation of [...counts, totals]) {
    expect(Math.max(...allocation) - Math.min(...allocation)).toBeLessThanOrEqual(1);
  }
});

it('seeds a soft edge around the dust and separates fine sparks from slow, defocused ash', () => {
  const dust = buildPlazaDust(0, GALLERY_LIGHTS);
  const { uvs, tileCoords, perVertexAlphas: alpha = [] } = dust;
  const sizes: number[] = [];
  const lives: number[] = [];
  const vertices = dust.positions.length / 3;
  expect(vertices).toBeLessThan(5000);
  expect(uvs).toHaveLength(vertices * 2);
  expect(tileCoords).toHaveLength(vertices * 2);
  expect(alpha).toHaveLength(vertices);
  expect(Math.max(...alpha)).toBeCloseTo(0.89);
  for (let i = 0; i < vertices; i++) {
    const radius = Math.hypot(tileCoords[i * 2], tileCoords[i * 2 + 1]);
    if (radius === 0) lives.push(uvs[i * 2 + 1]);
    else if (alpha[i] === 0) sizes.push(radius);
    else expect(alpha[i]).toBeLessThan(0.45);
  }
  expect(Math.min(...lives)).toBeGreaterThan(1.5);
  expect(Math.max(...lives)).toBeGreaterThan(8);
  expect(Math.max(...sizes) / Math.min(...sizes)).toBeGreaterThan(4);
  expect(buildPlazaDust(0, GALLERY_LIGHTS).tileCoords).toEqual(tileCoords);
});

it('leaves the plaza clear without statue lights', () => {
  expect(buildPlazaDust(0, []).positions).toHaveLength(0);
});
