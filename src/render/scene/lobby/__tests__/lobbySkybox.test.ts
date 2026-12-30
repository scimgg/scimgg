import { expect, it } from 'vitest';
import { buildStarfieldMesh } from '../lobbySkybox';

it('uses a finite, feathered wake with an independent flight vector for every shooting star', () => {
  const sky = buildStarfieldMesh({ baseZ: 2.5 });
  expect(sky).toHaveLength(5);
  const meteor = sky[4];
  expect(meteor).toMatchObject({ meshId: 'starfield-streaks', depth: 'read', shaderId: 'scene-effects' });
  expect(meteor.uniforms?.u_animParams).toEqual([8, 0.05, 0.08, 0]);
  const vertices = meteor.positions.length / 3;
  const { uvs, perVertexAlphas } = meteor;
  if (!uvs || !perVertexAlphas) throw new Error('Missing meteor wake');
  expect(uvs).toHaveLength(vertices * 2);
  expect(uvs.every(Number.isFinite)).toBe(true);
  expect(meteor.indices?.every((v) => v < vertices)).toBe(true);
  const stars = new Map<string, Set<number>>();
  for (let i = 0; i < vertices; i++) {
    const seed = meteor.normals.subarray(i * 3, i * 3 + 3);
    expect(Math.hypot(...seed)).toBeCloseTo(1, 5);
    const key = seed.join(',');
    const wake = stars.get(key) ?? new Set<number>();
    wake.add(uvs[i * 2]);
    stars.set(key, wake);
    if (!uvs[i * 2] || uvs[i * 2 + 1]) expect(perVertexAlphas[i]).toBe(0);
  }
  expect(stars.size).toBe(12);
  for (const wake of stars.values()) expect(wake.size).toBe(4);
  expect(Math.max(...perVertexAlphas)).toBe(1);
});
