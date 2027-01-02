import { describe, expect, it } from 'vitest';
import { DEFAULT_ZORYAS_TOME_STACKS_OPTIONS as DEFAULTS, zoryasTomeItemText } from '../zoryasTomeStacks';

describe('zoryasTomeItemText', () => {
  it('writes the count and the time left in the chosen unit, seconds rounded up', () => {
    const at = (ticksRemaining: number, options = {}) =>
      zoryasTomeItemText({ attacks: 4, ticksRemaining }, { ...DEFAULTS, ...options });
    expect(at(50)).toEqual({ count: '4', timer: '50' });
    expect(at(50, { timerUnit: 'seconds' })).toEqual({ count: '4', timer: '30' });
    expect(at(1, { timerUnit: 'seconds' })).toEqual({ count: '4', timer: '1' });
    expect(at(50, { showTimer: false })).toEqual({ count: '4', timer: null });
  });

  it('writes nothing while the plugin is off or nothing is stored', () => {
    expect(zoryasTomeItemText({ attacks: 4, ticksRemaining: 50 }, null)).toBeNull();
    expect(zoryasTomeItemText(undefined, DEFAULTS)).toBeNull();
  });
});
