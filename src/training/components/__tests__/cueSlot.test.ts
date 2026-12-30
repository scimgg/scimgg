import { describe, expect, it } from 'vitest';
import { cueSlot } from '../cueSlot';

const window = { left: 4, top: 4, right: 1276, bottom: 716 };
const floor = { left: 496, top: 216, right: 784, bottom: 720 };

describe('the training book yields to the workspace', () => {
  it('keeps the bottom-left anchor when Menu takes only empty space above it', () => {
    const wide = { ...window, right: 1596, bottom: 896 };
    const ground = { ...floor, left: 620, right: 980, bottom: 900 };
    const row = { left: 4, top: 4, right: 443, bottom: 32 };
    const chat = { left: 0, top: 735, right: 519, bottom: 900 };
    const menu = { left: 4, top: 36, right: 196, bottom: 171 };
    const closed = cueSlot(wide, ground, [row, chat], false);
    const open = cueSlot(wide, ground, [row, chat, menu], false);
    expect(closed).toEqual({ left: 4, top: 36, width: 336, height: 695 });
    expect(open).toEqual({ left: 4, top: 175, width: 336, height: 556 });
  });
  it('keeps a short cue below Menu but slides a taller one only far enough to clear it', () => {
    const short = { ...window, right: 1362, bottom: 536 };
    const ground = { ...floor, left: 575, right: 791, bottom: 540 };
    const menu = { left: 4, top: 36, right: 196, bottom: 171 };
    const chat = { left: 0, top: 375, right: 519, bottom: 540 };
    const resting = { left: 4, top: 248, right: 340, bottom: 371 };
    expect(cueSlot(short, ground, [chat, menu], false, resting)).toEqual({
      left: 4,
      top: 175,
      width: 336,
      height: 196,
    });
    const taller = { ...resting, top: 150 };
    const moved = cueSlot(short, ground, [chat, menu], false, taller);
    expect(moved).toEqual({ left: menu.right + 4, top: 4, width: 336, height: 367 });
  });
  it('yields rather than squeezing the Mobile controls into a 175px gap beside a drawer', () => {
    const drawer = { ...window, right: floor.left - 179 };
    expect(
      cueSlot(window, floor, [drawer, { ...window, left: floor.right }, { ...floor, top: window.top }], true),
    ).toBeNull();
  });
  it('fits under an open launcher pane rather than covering it or shifting the fight', () => {
    const pane = { left: 4, top: 4, right: 244, bottom: 198 };
    const slot = cueSlot(window, floor, [pane], false);
    expect(slot?.top).toBeGreaterThanOrEqual(pane.bottom + 4);
    expect(slot && slot.left + slot.width).toBeLessThan(floor.left);
  });
  it('uses the opposite edge when the left column is entirely occupied, and stops before controls below it', () => {
    const left = { ...window, right: floor.left };
    const lower = { ...window, left: floor.right, top: 508 };
    const slot = cueSlot(window, floor, [left, lower], false);
    expect(slot?.left).toBeGreaterThan(floor.right);
    expect(slot && slot.top + slot.height).toBeLessThan(lower.top);
  });
  it('uses only space above the protected ground if neither edge fits, or yields when that is occupied too', () => {
    const narrow = { ...window, left: 420, right: 840 };
    const slot = cueSlot(narrow, floor, [], false);
    expect(slot && slot.top + slot.height).toBeLessThan(floor.top);
    expect(cueSlot(narrow, floor, [{ ...narrow, bottom: floor.top }], false)).toBeNull();
  });
});
