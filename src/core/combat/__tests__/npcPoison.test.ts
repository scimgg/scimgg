import { describe, expect, it } from 'vitest';
import type { NpcActor } from '../../actors/NpcActor';
import type { NpcFormulaStats } from '../../actors/types';
import { VENOM_THRESHOLD } from '../../poison';
import { advanceNpcPoison, applyNpcPoison, POISON_PERIOD_TICKS } from '../npcPoison';

const FORMULA_STATS: NpcFormulaStats = {
  levels: { attack: 100, strength: 100, defence: 100, ranged: 100, magic: 100 },
  offensive: { atk: 100, str: 100, ranged: 100, rangedStr: 100, magic: 100, magicStr: 100 },
  defensive: { stab: 80, slash: 80, crush: 80, rangedLight: 80, rangedStandard: 80, rangedHeavy: 80, magic: 80 },
};

function makeNpc(formulaStats: NpcFormulaStats = FORMULA_STATS): NpcActor {
  return {
    id: 'target',
    kind: 'npc',
    alive: true,
    position: [10, 10],
    previousPosition: [10, 10],
    facing: 0,
    size: 1,
    vitals: { hp: 500, maxHp: 500 },
    npcTypeId: 1,
    archetypeId: 'test',
    history: new Map(),
    combat: {
      attackSpeed: 4,
      attackRange: 6,
      attackStyle: 'range',
      nextActionTick: 0,
      lastAttackTick: null,
      targetId: null,
      animations: { idle: null, walk: null, run: null, attack: null, death: null },
    },
    formulaStats,
  };
}

/** Every pulse a poison of this severity deals, in order, by running the clock to exhaustion. */
function pulseDamages(severity: number): number[] {
  const target = makeNpc();
  applyNpcPoison({ target, sourceId: 'player', severity, tick: 0 });

  const damages: number[] = [];
  for (let tick = 0; tick <= severity * POISON_PERIOD_TICKS + POISON_PERIOD_TICKS; tick++) {
    const pulse = advanceNpcPoison(target, tick);
    if (pulse !== null) damages.push(pulse.damage);
  }
  return damages;
}

describe('NPC poison', () => {
  // /w/Smoke_spells: severity 10 runs ten applications for 15 damage, severity 20 runs twenty for
  // 50. Those totals are the whole reason the severity is tracked rather than the damage.
  it('steps damage down one per five pulses and spends exactly one severity per pulse', () => {
    const weak = pulseDamages(10);
    const strong = pulseDamages(20);

    expect(weak).toEqual([2, 2, 2, 2, 2, 1, 1, 1, 1, 1]);
    expect(weak.reduce((total, damage) => total + damage, 0)).toBe(15);
    expect(strong).toEqual([4, 4, 4, 4, 4, 3, 3, 3, 3, 3, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1]);
    expect(strong.reduce((total, damage) => total + damage, 0)).toBe(50);
  });

  it('pulses one full period after the hit and every period after that', () => {
    const target = makeNpc();
    applyNpcPoison({ target, sourceId: 'player', severity: 10, tick: 100 });

    const pulseTicks: number[] = [];
    for (let tick = 100; tick <= 220; tick++) {
      if (advanceNpcPoison(target, tick) !== null) pulseTicks.push(tick - 100);
    }

    // A poison applied on the hit's tick must not also pulse on it.
    expect(pulseTicks).toEqual([30, 60, 90, 120]);
  });

  it('keeps the greater severity and does not restart the cadence when re-poisoned', () => {
    const target = makeNpc();
    applyNpcPoison({ target, sourceId: 'player', severity: 10, tick: 0 });
    applyNpcPoison({ target, sourceId: 'player', severity: 20, tick: 25 });

    // Stronger poison wins; the pulse clock stays on its original 30, so re-casting cannot be used
    // to drag the next pulse forward (/w/Poison: poison does not stack).
    expect(target.poison).toEqual({ sourceId: 'player', severity: 20, nextPulseTick: 30 });

    applyNpcPoison({ target, sourceId: 'player', severity: 10, tick: 28 });
    expect(target.poison?.severity).toBe(20);
  });

  it.each([
    ['a stronger poison', 'second', 20],
    ['venom', 'second', VENOM_THRESHOLD],
    ['the same poison', 'first', 10],
    ['a weaker poison', 'first', 4],
  ])('credits the severity in force: %s from another player leaves the pulses with the %s', (_what, owner, severity) => {
    const target = makeNpc();
    applyNpcPoison({ target, sourceId: 'first', severity: 10, tick: 0 });
    applyNpcPoison({ target, sourceId: 'second', severity, tick: 10 });
    expect(advanceNpcPoison(target, 30)?.sourceId).toBe(owner);
  });

  it("does not hand one player's venom to another's weak poison", () => {
    const target = makeNpc();
    applyNpcPoison({ target, sourceId: 'first', severity: VENOM_THRESHOLD, tick: 0 });
    applyNpcPoison({ target, sourceId: 'second', severity: 10, tick: 10 });
    expect(advanceNpcPoison(target, 30)).toEqual({ sourceId: 'first', kind: 'venom', damage: 6 });
  });

  it('refuses a fully poison-resistant target', () => {
    const target = makeNpc({ ...FORMULA_STATS, poisonResistance: 100 });

    expect(applyNpcPoison({ target, sourceId: 'player', severity: 20, tick: 0 })).toBe(false);
    expect(target.poison).toBeUndefined();
  });

  it('clears poison off a dead target instead of pulsing it', () => {
    const target = makeNpc();
    applyNpcPoison({ target, sourceId: 'player', severity: 20, tick: 0 });
    target.alive = false;

    expect(advanceNpcPoison(target, 30)).toBeNull();
    expect(target.poison).toBeUndefined();
  });

  // /w/Venom: "one hit of 6 per 18 seconds and increases by 2 each time it hits, capping at 20".
  it('hits 6 and 2 more each pulse up to 20 with venom, which more venom does not restart', () => {
    const target = makeNpc();
    applyNpcPoison({ target, sourceId: 'player', severity: 20, tick: 0 });
    applyNpcPoison({ target, sourceId: 'player', severity: VENOM_THRESHOLD, tick: 10 });
    const pulses = [];
    for (let tick = 11; tick <= 300; tick++) {
      const pulse = advanceNpcPoison(target, tick);
      if (pulse !== null) pulses.push([tick, pulse.kind, pulse.damage]);
      applyNpcPoison({ target, sourceId: 'player', severity: tick % 2 === 0 ? VENOM_THRESHOLD : 30, tick });
    }
    expect(pulses).toEqual(
      [6, 8, 10, 12, 14, 16, 18, 20, 20, 20].map((damage, index) => [30 * (index + 1), 'venom', damage]),
    );
  });

  it('refuses venom on an immune target that can still be poisoned', () => {
    const target = makeNpc({ ...FORMULA_STATS, venomResistance: 100 });
    expect(applyNpcPoison({ target, sourceId: 'player', severity: VENOM_THRESHOLD, tick: 0 })).toBe(false);
    expect(applyNpcPoison({ target, sourceId: 'player', severity: 20, tick: 0 })).toBe(true);
  });

  it('turns venom into poison where the target data says so: 6 once, then 5', () => {
    const target = makeNpc({ ...FORMULA_STATS, venomResistance: 'Poison' });
    applyNpcPoison({ target, sourceId: 'player', severity: VENOM_THRESHOLD, tick: 0 });
    const pulses = [30, 60, 90].map((tick) => advanceNpcPoison(target, tick));
    expect(pulses.map((pulse) => [pulse?.kind, pulse?.damage])).toEqual([
      ['poison', 6],
      ['poison', 5],
      ['poison', 5],
    ]);
    const immune = makeNpc({ ...FORMULA_STATS, venomResistance: 'Poison', poisonResistance: 100 });
    expect(applyNpcPoison({ target: immune, sourceId: 'player', severity: VENOM_THRESHOLD, tick: 0 })).toBe(false);
  });
});
