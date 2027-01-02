import { beforeEach, describe, expect, it } from 'vitest';
import { TickEvents } from '../../../core/events/TickEvents';
import {
  applyVardorvisScaling,
  createVardorvis,
  healVardorvis,
  scaledVardorvisLevels,
  VARDORVIS_AWAKENED_MAX_HP,
} from '../vardorvis';

describe('Vardorvis health-scaled levels', () => {
  it('matches the Wiki infobox ranges at full, half and zero health, rounding Defence down', () => {
    expect(scaledVardorvisLevels(1400)).toEqual({ strength: 391, defence: 268 });
    // 224.5 between the two ends.
    expect(scaledVardorvisLevels(700)).toEqual({ strength: 457, defence: 224 });
    expect(scaledVardorvisLevels(0)).toEqual({ strength: 522, defence: 181 });
  });

  it('rises in strength and falls in defence as health drops', () => {
    for (let hp = 1; hp <= VARDORVIS_AWAKENED_MAX_HP; hp++) {
      expect(scaledVardorvisLevels(hp - 1).strength).toBeGreaterThanOrEqual(scaledVardorvisLevels(hp).strength);
      expect(scaledVardorvisLevels(hp - 1).defence).toBeLessThanOrEqual(scaledVardorvisLevels(hp).defence);
    }
  });

  it('writes the scaled levels into the actor and leaves attack and magic alone', () => {
    const actor = createVardorvis([41, 26], null);
    actor.vitals.hp = 0;
    applyVardorvisScaling(actor);
    expect(actor.formulaStats?.levels).toMatchObject({ strength: 522, defence: 181, attack: 420, magic: 215 });
    actor.vitals.hp = 1400;
    applyVardorvisScaling(actor);
    expect(actor.formulaStats?.levels).toMatchObject({ strength: 391, defence: 268, attack: 420, magic: 215 });
  });

  it('starts at full health with the Awakened bonuses', () => {
    const actor = createVardorvis([41, 26], null);
    expect(actor.vitals).toEqual({ hp: 1400, maxHp: 1400 });
    expect(actor.formulaStats?.levels).toMatchObject({ strength: 391, defence: 268, attack: 420, magic: 215 });
    expect(actor.formulaStats?.defensive).toMatchObject({ stab: 215, slash: 65, crush: 85, magic: 580 });
  });
});

describe('Vardorvis healing', () => {
  // A fresh queue per test: a shared one carries other tests' unflushed heal splats.
  let events: TickEvents;
  beforeEach(() => {
    events = new TickEvents();
  });

  it('heals half the damage dealt, rounded down, with a heal splat', () => {
    const actor = createVardorvis([41, 26], null);
    actor.vitals.hp = 1000;
    expect(healVardorvis(actor, 45, events)).toBe(22);
    expect(actor.vitals.hp).toBe(1022);
    expect(events.flush()).toMatchObject([
      { type: 'hitsplat_spawned', targetId: actor.id, amount: 22, hitsplatType: 'heal' },
    ]);
    expect(healVardorvis(actor, 1, events)).toBe(0);
    expect(actor.vitals.hp).toBe(1022);
  });

  it('does not heal a dead actor', () => {
    const actor = createVardorvis([41, 26], null);
    actor.vitals.hp = 0;
    actor.alive = false;
    expect(healVardorvis(actor, 45, events)).toBe(0);
    expect(actor.vitals.hp).toBe(0);
    actor.alive = true;
    expect(healVardorvis(actor, 45, events)).toBe(0);
    expect(actor.vitals.hp).toBe(0);
  });

  it('does not heal a dying actor', () => {
    const actor = createVardorvis([41, 26], null);
    actor.vitals.hp = 500;
    actor.death = { status: 'pending' } as NonNullable<typeof actor.death>;
    expect(healVardorvis(actor, 45, events)).toBe(0);
    expect(actor.vitals.hp).toBe(500);
  });

  it('re-applies the health scaling after a heal', () => {
    const actor = createVardorvis([41, 26], null);
    actor.vitals.hp = 700;
    applyVardorvisScaling(actor);
    healVardorvis(actor, 200, events);
    expect(actor.formulaStats?.levels).toMatchObject(scaledVardorvisLevels(800));
  });

  it('never heals above the maximum', () => {
    const actor = createVardorvis([41, 26], null);
    actor.vitals.hp = 1395;
    expect(healVardorvis(actor, 45, events)).toBe(5);
    expect(actor.vitals.hp).toBe(1400);
    expect(healVardorvis(actor, 45, events)).toBe(0);
  });
});
