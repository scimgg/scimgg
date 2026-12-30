import { describe, expect, it } from 'vitest';
import { PRIORITY_LAYER_FACE_BIAS } from '../../core/priorityLayerBias';
import { FLOOR_EFFECT_DEPTH_BIAS, GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS } from '../../effects/spotAnimRenderPolicy';
import { Projection3D } from '../../projections/Projection3D';
import sceneBaseVertSource from './shaders/scene-base.vert.glsl';

const TILE = 128;
/** RuneLite's near plane, in OSRS units (GpuPlugin: `Mat4.projection(viewportWidth, viewportHeight, 50)`). */
const RUNELITE_NEAR = 50;

function faceBiasClipPerUnit(): number {
  const match = /#define FACE_BIAS_CLIP_PER_UNIT \(1\.0 \/ ([0-9.]+)\)/.exec(sceneBaseVertSource);
  if (!match) throw new Error('scene-base.vert.glsl defines no FACE_BIAS_CLIP_PER_UNIT');
  return 1 / Number(match[1]);
}

/**
 * RuneLite's GPU plugin (runelite-client/src/main/java/net/runelite/client/plugins/gpu/Mat4.java
 * `projection` and resources/.../gpu/vert.glsl, BSD-2, commit 31bc6440d20f): clip z is the constant
 * 2n, clip w the view depth in OSRS units, and a face's bias adds bias / 128 to clip z.
 */
function runeliteNdc(depthUnits: number, bias: number): number {
  return (2 * RUNELITE_NEAR + bias / 128) / depthUnits;
}

describe('model face bias depth offset', () => {
  const projection = new Projection3D({ width: 800, height: 600, dpr: 1 }).getProjectionMatrix();
  // A view-space point straight ahead at `depthTiles`: column-major P times (0, 0, -depth, 1).
  const ndc = (depthTiles: number, bias: number) =>
    (projection[10] * -depthTiles + projection[14] + bias * faceBiasClipPerUnit()) / (projection[11] * -depthTiles);
  /** How far toward the camera, in OSRS units, an unbiased face would have to move to reach the biased depth. */
  const pull = (depthNdc: (depth: number, bias: number) => number, depth: number, bias: number) => {
    const target = depthNdc(depth, bias);
    let near = depth / 4;
    let far = depth;
    for (let step = 0; step < 200; step++) {
      const middle = (near + far) / 2;
      if (depthNdc(middle, 0) > target) near = middle;
      else far = middle;
    }
    return depth - (near + far) / 2;
  };

  it('reads the shader constant the bias is applied with', () => {
    expect(sceneBaseVertSource).toContain('gl_Position.z += a_faceBias * FACE_BIAS_CLIP_PER_UNIT;');
    expect(sceneBaseVertSource).not.toContain('a_faceBias / 128.0');
    expect(faceBiasClipPerUnit()).toBe(1 / (128 * TILE));
  });

  it.each([
    [1, 4],
    [5, 15],
    [63, 30],
  ])('moves a face with bias %i at %i tiles as far toward the camera as RuneLite does', (bias, depthTiles) => {
    const ours = pull(ndc, depthTiles, bias) * TILE;
    const runelite = pull(runeliteNdc, depthTiles * TILE, bias);
    // Our projection has a far plane (200 tiles), RuneLite's none: they differ by n / f, under 0.2%.
    expect(ours / runelite).toBeCloseTo(1, 2);
    // At 15 tiles a bias of 5 is bias × depth / 2n = 0.75 OSRS units, not the 96 the tile-unit w gave.
    if (bias === 5) expect(ours).toBeCloseTo(0.75, 2);
  });

  // The default framebuffer's depth (`depth: true`) is 24-bit on the desktop browsers we target.
  it.each([
    5, 15, 30,
  ])('gives a priority layer at %i tiles a clear 24-bit depth margin while moving it under an OSRS unit', (depthTiles) => {
    // Window depth is (ndc + 1) / 2, quantized to 2^24 steps.
    const steps = ((ndc(depthTiles, PRIORITY_LAYER_FACE_BIAS) - ndc(depthTiles, 0)) / 2) * 2 ** 24;
    // Nearly edge-on, coplanar triangles' depths can differ by about a dozen steps.
    expect(steps).toBeGreaterThan(30);
    expect(pull(ndc, depthTiles, PRIORITY_LAYER_FACE_BIAS) * TILE).toBeLessThan(1);
  });

  // A command's `depthBias` is added to NDC z unscaled (`gl_Position.z += u_zBias * gl_Position.w`).
  const commandNdc = (commandBias: number) => (depthTiles: number, bias: number) =>
    ndc(depthTiles, 0) + (bias === 0 ? 0 : commandBias);

  it('makes the ground graphic tie-break 32 D24 steps', () => {
    expect(sceneBaseVertSource).toContain('gl_Position.z += u_zBias * gl_Position.w;');
    expect((GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS / 2) * (2 ** 24 - 1)).toBeCloseTo(32, 9);
  });

  it.each([
    [5, 0.016, 2.04],
    [15, 0.14, 18.4],
    [30, 0.56, 72.6],
  ])('pulls a ground graphic at %i tiles %f OSRS units toward the camera, the legacy floor bias %f', (depthTiles, ground, legacy) => {
    expect(pull(commandNdc(GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS), depthTiles, 1) * TILE).toBeCloseTo(ground, 2);
    expect(pull(commandNdc(FLOOR_EFFECT_DEPTH_BIAS), depthTiles, 1) * TILE).toBeCloseTo(legacy, 0);
  });
});
