import type { NpcHitTestData } from '../../types';

/** Sotetseg's idle collapses whole faces to three points well above his back.
 * Those points have no drawn surface and cannot be picked. Measure every vertex
 * used by a face that hasn't collapsed, even when it also belongs to one that has. */
export function posedVertices(hit: NpcHitTestData): Set<number> {
  const { verticesX: x, verticesY: y, verticesZ: z } = hit;
  const same = (a: number, b: number) => x[a] === x[b] && y[a] === y[b] && z[a] === z[b];
  const vertices = new Set<number>();
  for (let i = 0; i < hit.faceCount; i++) {
    const a = hit.indices1[i];
    const b = hit.indices2[i];
    const c = hit.indices3[i];
    if (same(a, b) && same(a, c)) continue;
    vertices.add(a).add(b).add(c);
  }
  return vertices;
}
