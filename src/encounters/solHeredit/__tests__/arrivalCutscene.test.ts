import { describe, expect, it } from 'vitest';
import {
  SOL_ARRIVAL_CUTSCENE,
  SOL_ARRIVAL_ORBIT_ANGLE,
  solArrivalFrame,
  solSeatedJumpTick,
  solSeatedOnThrone,
  solThroneShown,
} from '../arrivalCutscene';

const C = 400;
/** A presentation tick `cycles` client cycles (20 ms) after `offset` ticks from C. */
const at = (offset: number, cycles = 0) => C + offset + cycles / 30;

describe('solArrivalFrame', () => {
  it('shows nothing outside C-5..C+4, before wave 12 starts, or on a direct start', () => {
    expect(solArrivalFrame(null, 100)).toBeNull();
    expect(solArrivalFrame(C, at(-6))).toBeNull();
    expect(solArrivalFrame(C, at(-5, -1))).toBeNull();
    expect(solArrivalFrame(C, at(4))).toBeNull();
    expect(solArrivalFrame(C, at(20))).toBeNull();
    // A direct start is C = 0 and never shows an earlier tick.
    for (let tick = 0; tick < 6; tick += 0.25) expect(solArrivalFrame(0, tick)).toBeNull();
  });

  it('fades to black over 50 cycles from C-5 and back over 50 cycles from C (5/5 fade_overlay)', () => {
    const fade = (offset: number, cycles = 0) => solArrivalFrame(C, at(offset, cycles))?.fadeOpacity;
    expect(fade(-5)).toBe(0);
    expect(fade(-5, 25)).toBeCloseTo(0.5);
    expect(fade(-5, 50)).toBeCloseTo(1, 9);
    expect(fade(-3)).toBe(1);
    expect(fade(-1, 29)).toBe(1);
    expect(fade(0)).toBe(1);
    expect(fade(0, 25)).toBeCloseTo(0.5);
    expect(fade(0, 50)).toBeCloseTo(0, 9);
    expect(fade(2)).toBe(0);
    expect(fade(3, 29)).toBe(0);
  });

  it('turns the player camera north at pitch 181 only through C-1 (cam_forceangle(181, 0))', () => {
    expect(SOL_ARRIVAL_ORBIT_ANGLE.yaw).toBe(0);
    expect(SOL_ARRIVAL_ORBIT_ANGLE.pitch).toBeCloseTo((-181 * 360) / 2048);
    expect(solArrivalFrame(C, at(-2, 29))?.orbitAngle).toBeNull();
    for (const tick of [at(-1), at(-1, 15), at(-1, 29)])
      expect(solArrivalFrame(C, tick)?.orbitAngle).toBe(SOL_ARRIVAL_ORBIT_ANGLE);
    expect(solArrivalFrame(C, at(0))?.orbitAngle).toBeNull();
  });

  it('shakes the camera from C+1 until cam_reset at C+4, within random 5 on each axis', () => {
    expect(solArrivalFrame(C, at(0, 29))?.shake).toBeNull();
    for (let cycle = 0; cycle < 90; cycle++) {
      const shake = solArrivalFrame(C, at(1, cycle))?.shake;
      expect(shake).toHaveLength(3);
      shake?.forEach((offset, axis) => {
        expect(Number.isInteger(offset)).toBe(true);
        expect(Math.abs(offset)).toBeLessThanOrEqual(SOL_ARRIVAL_CUTSCENE.shake.random[axis] as number);
      });
    }
    expect(solArrivalFrame(C, at(4))).toBeNull();
  });

  it('draws the same shake for the same client cycle, so a replay seek lands on it', () => {
    const shakes = Array.from({ length: 60 }, (_, cycle) => solArrivalFrame(C, at(1, cycle))?.shake);
    expect(shakes).toEqual(Array.from({ length: 60 }, (_, cycle) => solArrivalFrame(C, at(1, cycle))?.shake));
    // Sub-cycle progress does not change it.
    expect(solArrivalFrame(C, at(2, 7.25))?.shake).toEqual(solArrivalFrame(C, at(2, 7.75))?.shake);
    // It moves: not one fixed offset for the whole shake.
    expect(new Set(shakes.map((shake) => JSON.stringify(shake))).size).toBeGreaterThan(1);
  });
});

describe('the seated Sol and his throne', () => {
  it('sits through the waves and every choice before wave 12, the throne LOC hidden', () => {
    for (const tick of [0, 50, 4000]) {
      expect(solSeatedOnThrone(null, tick)).toBe(true);
      expect(solThroneShown(null, tick)).toBe(false);
    }
    expect(solSeatedJumpTick(null)).toBeNull();
  });

  it('jumps at C-6, leaves at C-2, and the empty throne returns at C-1 (A:4970-4975, K:3992-3997)', () => {
    expect(solSeatedJumpTick(C)).toBe(C - 6);
    expect(solSeatedOnThrone(C, C - 6)).toBe(true);
    expect(solSeatedOnThrone(C, C - 3)).toBe(true);
    expect(solSeatedOnThrone(C, C - 2)).toBe(false);
    expect(solThroneShown(C, C - 2)).toBe(false);
    expect(solThroneShown(C, C - 1)).toBe(true);
    expect(solThroneShown(C, C + 500)).toBe(true);
    expect(solSeatedOnThrone(C, C + 500)).toBe(false);
  });

  it('has no seated Sol and an empty throne throughout a direct start', () => {
    for (const tick of [0, 1, 100]) {
      expect(solSeatedOnThrone(0, tick)).toBe(false);
      expect(solThroneShown(0, tick)).toBe(true);
    }
    expect(solSeatedJumpTick(0)).toBeNull();
  });
});
