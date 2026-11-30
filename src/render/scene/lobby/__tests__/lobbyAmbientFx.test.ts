import { expect, it } from 'vitest';
import { buildPlazaDust } from '../lobbyAmbientFx';

it.each([5, 8])('shares the fixed dust budget evenly across %i statues in every height band', (statueCount) => {
  const statues = Array.from(
    { length: statueCount },
    (_, i) =>
      [
        { x: i * 10, y: 0, layer: 0 },
        { x: i * 10, y: 1, layer: 1 },
      ] as const,
  );
  const mesh = buildPlazaDust(0, statues);
  const counts = Array.from({ length: 4 }, () => Array<number>(statueCount).fill(0));
  const centers = new Set<string>();
  for (let v = 0; v < mesh.positions.length; v += 3) {
    // Billboard vertices share a mote's world center, regardless of its shape.
    const [x, y, z] = mesh.positions.subarray(v, v + 3);
    const key = `${x},${y},${z}`;
    if (centers.has(key)) continue;
    centers.add(key);
    const owner = statues.findIndex((pair) => pair.some((s) => s.x === mesh.normals[v] && s.y === mesh.normals[v + 1]));
    expect(owner).toBeGreaterThanOrEqual(0);
    const shoulder = Math.hypot(x - mesh.normals[v], y - mesh.normals[v + 1]) / mesh.uvs[(v / 3) * 2];
    expect(shoulder).toBeGreaterThanOrEqual(0.4 - 1e-5);
    expect(shoulder).toBeLessThanOrEqual(1.1 + 1e-5);
    const band = [0.65, 1.75, 3.8, 8].findIndex((high) => z < high);
    counts[band][owner]++;
  }
  expect(centers.size).toBe(212);
  expect(counts.map((band) => band.reduce((a, b) => a + b, 0))).toEqual([128, 28, 32, 24]);
  const totals = statues.map((_, i) => counts.reduce((sum, band) => sum + band[i], 0));
  for (const allocation of [...counts, totals]) {
    expect(Math.max(...allocation) - Math.min(...allocation)).toBeLessThanOrEqual(1);
  }
});
