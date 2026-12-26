import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  setArenaConfig,
} from '../../core/constants';
import { characterizeRun } from '../../test/helpers/runCharacterization';
import { SOLO_CHARACTERIZATIONS } from './fixtures/soloCharacterizations';
import { FIGHTS, SCRIPTED, scriptedEngine, seededFight, seededHand } from './fixtures/soloRuns';

/**
 * What a fight with one character does, pinned whole: state, damage history, every event in order, the
 * event log and the number of combat rolls. A change to how the engine holds its characters must leave
 * all of it alone. These are not replay baselines ({@link file://./replayCompatibility.test.ts}): a
 * deliberate change to what a fight shows updates them, once the diff is understood.
 */

describe('a fight with one character', () => {
  const arena = { config: getArenaConfig(), unbounded: getArenaAllowUnboundedFallback() };
  beforeEach(() => {
    clearResolvedArenaConfigs();
  });
  afterEach(() => {
    clearResolvedArenaConfigs();
    setArenaConfig(arena.config, arena.unbounded);
  });

  it.each(Object.entries(SCRIPTED))('%s', (name, run) => {
    const { summary } = characterizeRun(scriptedEngine(run), run.ticks, (tick) => run.inputs[tick]);
    expect(summary).toEqual(SOLO_CHARACTERIZATIONS[name]);
  });

  it.each(Object.keys(FIGHTS))('%s, played by a seeded hand', (kind) => {
    const { summary } = characterizeRun(seededFight(kind, 0xf00d), 90, seededHand(0xbeef));
    expect(summary).toEqual(SOLO_CHARACTERIZATIONS[kind]);
  });
});
