import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../../../core/SimulationEngine';
import type { Coordinate } from '../../../types/simulation';
import { GreatOlmEncounter } from '../GreatOlmEncounter';

function runSeededOlm(seed: number, ticks = 60) {
  const engine = new SimulationEngine({
    encounter: new GreatOlmEncounter(seed),
    startPos: [33, 44],
    mechanics: {
      infiniteHealth: true,
      olmAttacks: true,
      olmSpecials: true,
      olmSide: 'random',
    },
    combatSeed: seed,
  });

  const frames: unknown[] = [];
  for (let i = 0; i < ticks; i++) {
    const target: Coordinate = i % 8 < 4 ? [33, 48] : [33, 40];
    engine.advanceTick(target);
    const snap = engine.getEncounterSnapshot();
    expect(() => structuredClone(snap)).not.toThrow();
    frames.push(structuredClone(snap));
  }
  return frames;
}

describe('Great Olm snapshot cloneability and seeded determinism', () => {
  it('produces structuredClone-safe snapshots that replay identically on the same seed', () => {
    const runA = runSeededOlm(0x5eed1234, 60);
    const runB = runSeededOlm(0x5eed1234, 60);
    expect(runB).toEqual(runA);
  });

  it('reproduces an identical run when reset with captured encounter seeds', () => {
    const first = new GreatOlmEncounter(0xabcdef01);
    const second = new GreatOlmEncounter(1);
    second.reset(first.getSeeds());

    const engineA = new SimulationEngine({
      encounter: first,
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmSide: 'random' },
      combatSeed: 9001,
    });
    const engineB = new SimulationEngine({
      encounter: second,
      startPos: [32, 44],
      mechanics: { infiniteHealth: true, olmSide: 'random' },
      combatSeed: 9001,
    });

    for (let i = 0; i < 40; i++) {
      engineA.advanceTick([32, 44]);
      engineB.advanceTick([32, 44]);
      expect(engineB.getEncounterSnapshot()).toEqual(engineA.getEncounterSnapshot());
    }
  });
});
