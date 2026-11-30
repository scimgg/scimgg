import { afterEach, describe, expect, it, vi } from 'vitest';
import { selectInfoboxes } from '../../components/InfoBox/selectInfoboxes';
import { INFOBOX_ITEM_IDS } from '../../data/infoboxItemIds';
import { getPrepotEffects, ITEM_ACTIONS } from '../../data/itemEffects';
import { YamaEncounter } from '../../encounters/yamaP3/YamaEncounter';
import {
  COMBAT_SKILLS,
  createDefaultPoisonState,
  createDefaultSpecialAttack,
  createDefaultStats,
  createDefaultTimers,
} from '../../types/playerState';
import { createDefaultPrayerState, EventType, PrayerType } from '../../types/simulation';
import { isCoreEvent } from '../events/types';
import { applyEffects, type ItemActionState } from '../itemActions';
import { SimulationEngine } from '../SimulationEngine';

const START_POS: [number, number] = [31, 37];
const OVERLOAD_4 = 20996;
const OVERLOAD_3 = 20995;
const OVERLOAD_2 = 20994;
const SARADOMIN_BREW_4 = 6685;
const ANGLERFISH = 13441;
const WORN_OFF = 'The effects of overload have worn off, and you feel normal again.';

function createEngine(startHp = 99) {
  return new SimulationEngine({
    encounter: new YamaEncounter(undefined, 100),
    startPos: START_POS,
    startHp,
    mechanics: {
      infiniteHealth: false,
      yamaMageRange: false,
      yamaMelee: false,
      waves: false,
      fireballs: false,
      voidFlares: false,
      autoPrepot: true,
    },
    combatSeed: 100,
  });
}

function makeActionState(overrides: Partial<ItemActionState> = {}): ItemActionState {
  return {
    playerHP: 99,
    maxHP: 99,
    stats: createDefaultStats(),
    poisonState: createDefaultPoisonState(),
    prayerState: createDefaultPrayerState(),
    runEnergy: { energy: 10000 },
    specialAttack: createDefaultSpecialAttack(),
    combatTimers: createDefaultTimers(),
    cooldownTracks: { food: 0, potion: 0, combo_food: 0 },
    activeEffects: [],
    currentTick: 10,
    ...overrides,
  };
}

type TickRecord = { tick: number; hp: number; splats: number[]; wornOff: boolean };

/** Advances `ticks` ticks, recording the player's hitsplats and the overload's end message on each. */
function advanceRecording(engine: SimulationEngine, ticks: number): TickRecord[] {
  const records: TickRecord[] = [];
  for (let i = 0; i < ticks; i++) {
    engine.advanceTick(START_POS);
    const events = engine.getLastTickEvents();
    records.push({
      tick: engine.currentTick,
      hp: engine.getState().playerHP,
      splats: events.flatMap((event) =>
        isCoreEvent(event, 'hitsplat_spawned') && event.targetId === 'player' ? [event.amount] : [],
      ),
      wornOff: events.some(
        (event) => isCoreEvent(event, 'game_message') && event.segments.some((segment) => segment.text === WORN_OFF),
      ),
    });
  }
  return records;
}

function splatTicks(records: readonly TickRecord[]): Array<[number, number]> {
  return records.flatMap((record) => record.splats.map((amount): [number, number] => [record.tick, amount]));
}

describe('Overload (+) potion (20996..20993)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('refuses drinking below 51 HP without consuming a dose', () => {
    const engine = createEngine(50);
    engine.setInventory([{ id: OVERLOAD_4 }, ...Array(27).fill(null)]);
    engine.queueItemAction(0);
    engine.advanceTick(START_POS);

    const state = engine.getState();
    expect(state.inventory[0]?.id).toBe(OVERLOAD_4);
    expect(state.playerHP).toBe(50);
    expect(state.overloadTicksRemaining).toBeUndefined();
  });

  it('deals 5x10 hitsplats on T, T+2, T+4, T+6, T+8, preserves snapshots across reboost and expiry, and heals 50 HP on expiry', () => {
    const engine = createEngine(99);
    engine.setInventory([{ id: OVERLOAD_4 }, { id: SARADOMIN_BREW_4 }, ...Array(26).fill(null)]);

    // Drink Overload(+) on tick T = 1 and capture every player hitsplat across T..T+9.
    engine.queueItemAction(0);
    const damageHitTicks: number[] = [];
    for (let tick = 1; tick <= 10; tick++) {
      engine.advanceTick(START_POS);
      const splats = engine
        .getLastTickEvents()
        .filter(
          (event) =>
            isCoreEvent(event, 'hitsplat_spawned') &&
            event.targetId === 'player' &&
            event.amount === 10 &&
            event.hitsplatType === 'damage',
        );
      if (splats.length > 0) damageHitTicks.push(engine.currentTick);

      if (tick === 1) {
        const afterDrink = engine.getState();
        expect(afterDrink.inventory[0]?.id).toBe(OVERLOAD_3); // Decanted 4 -> 3
        expect(afterDrink.overloadTicksRemaining).toBe(500);
        for (const skill of COMBAT_SKILLS) {
          expect(afterDrink.stats[skill].current).toBe(120);
        }
        const boxes = selectInfoboxes(afterDrink);
        expect(boxes.some((b) => b.id === 'overload-plus' && b.itemId === INFOBOX_ITEM_IDS.overloadPlus)).toBe(true);
      }
    }

    expect(damageHitTicks).toEqual([1, 3, 5, 7, 9]);
    expect(engine.getState().playerHP).toBe(49);

    // Drain combat stats with a single Saradomin brew, hold a pre-reboost snapshot on tick 25,
    // and check that the tick-26 reboost updates the engine without mutating the prior snapshot.
    engine.queueItemAction(1);
    engine.advanceTick(START_POS);
    while (engine.currentTick < 25) {
      engine.advanceTick(START_POS);
    }
    const beforeReboost = engine.getState();
    expect(beforeReboost.stats.attack.current).toBe(106);

    engine.advanceTick(START_POS); // Tick 26: first 25-tick reboost pulse
    expect(engine.currentTick).toBe(26);
    const afterReboost = engine.getState();
    expect(afterReboost.stats.attack.current).toBe(120);
    expect(afterReboost.stats.magic.current).toBe(120);
    expect(afterReboost.stats.ranged.current).toBe(120);
    expect(beforeReboost.stats.attack.current).toBe(106);

    // Advance to the tick immediately before expiry, snapshot it, then expire.
    const ticksUntilBeforeExpiry = (afterReboost.overloadTicksRemaining ?? 0) - 1;
    for (let i = 0; i < ticksUntilBeforeExpiry; i++) {
      engine.advanceTick(START_POS);
    }
    const beforeExpiry = engine.getState();
    expect(beforeExpiry.overloadTicksRemaining).toBe(1);
    expect(beforeExpiry.stats.attack.current).toBe(120);

    engine.advanceTick(START_POS);
    const afterExpiry = engine.getState();
    expect(afterExpiry.overloadTicksRemaining).toBeUndefined();
    expect(afterExpiry.stats.attack.current).toBe(99);
    expect(afterExpiry.stats.magic.current).toBe(99);
    expect(afterExpiry.stats.ranged.current).toBe(99);
    expect(afterExpiry.playerHP).toBe(99);
    expect(beforeExpiry.stats.attack.current).toBe(120);
  });

  it('lets a second dose at 51+ HP restart the timer and deal five more hits, with one 50 HP heal at the restarted expiry', () => {
    const engine = createEngine(99);
    engine.setInventory([{ id: OVERLOAD_4 }, { id: ANGLERFISH }, ...Array(26).fill(null)]);

    engine.queueItemAction(0); // Tick 1: first dose
    const firstDose = advanceRecording(engine, 10);
    expect(engine.getState().playerHP).toBe(49);

    engine.queueItemAction(1); // Tick 11: Anglerfish back above 51 HP, potion delay long over
    firstDose.push(...advanceRecording(engine, 1));
    expect(engine.getState().playerHP).toBeGreaterThanOrEqual(51);

    engine.queueItemAction(0); // Tick 12: second dose
    const rest = advanceRecording(engine, 1);
    const secondDoseTick = rest[0].tick;
    expect(secondDoseTick).toBe(12);
    const afterSecondDose = engine.getState();
    expect(afterSecondDose.inventory[0]?.id).toBe(OVERLOAD_2);
    expect(afterSecondDose.overloadTicksRemaining).toBe(500);
    expect(afterSecondDose.cooldownTracks.potion).toBe(15);
    expect(engine.getLastTickEvents().some((event) => isCoreEvent(event, 'item_consumed'))).toBe(true);
    rest.push(...advanceRecording(engine, 500));

    const run = [...firstDose, ...rest];
    expect(splatTicks(rest)).toEqual([
      [12, 10],
      [14, 10],
      [16, 10],
      [18, 10],
      [20, 10],
    ]);

    // Nothing at the first dose's original end (tick 501); one heal when the restarted timer ends.
    const firstDoseEnd = run.findIndex((record) => record.tick === 501);
    expect(run[firstDoseEnd].hp - run[firstDoseEnd - 1].hp).toBeLessThanOrEqual(1);
    expect(run.filter((record) => record.wornOff).map((record) => record.tick)).toEqual([secondDoseTick + 500]);
    const end = run.length - 1;
    expect(run[end].tick).toBe(secondDoseTick + 500);
    expect(run[end].hp).toBe(run[end - 1].hp + 50);
    expect(engine.getState().overloadTicksRemaining).toBeUndefined();
  });

  it("drops the first dose's pending hits when a second dose lands mid-sequence (simulator policy)", () => {
    const engine = createEngine(99);
    engine.setInventory([{ id: OVERLOAD_4 }, ...Array(27).fill(null)]);

    engine.queueItemAction(0); // Tick 1
    const records = advanceRecording(engine, 3);
    engine.queueItemAction(0); // Tick 4, the first tick the potion delay allows
    records.push(...advanceRecording(engine, 12));

    expect(splatTicks(records)).toEqual([
      [1, 10],
      [3, 10],
      [4, 10],
      [6, 10],
      [8, 10],
      [10, 10],
      [12, 10],
    ]);
    expect(engine.getState().playerHP).toBe(29);
  });

  it('uses the same incremental boost rule for initial drink and 25-tick reboosts on drained stats', () => {
    const drained = makeActionState();
    drained.stats.attack = { current: 60, max: 99 };
    const drunk = applyEffects(ITEM_ACTIONS[OVERLOAD_4].effects, drained);
    expect(drunk.stats.attack.current).toBe(81); // 60 + (floor(99 * 0.16) + 6 = 21)

    const engine = createEngine(99);
    engine.setInventory([
      { id: OVERLOAD_4 },
      { id: SARADOMIN_BREW_4 },
      { id: SARADOMIN_BREW_4 },
      ...Array(25).fill(null),
    ]);
    engine.queueItemAction(0); // Tick 1: Attack -> 120
    engine.advanceTick(START_POS);

    // Drink 6 Saradomin brew doses spaced 3 ticks apart (ticks 2, 5, 8, 11, 14, 17) to drain Attack well below base.
    const brewTicks = [2, 5, 8, 11, 14, 17];
    let brewIndex = 0;
    while (engine.currentTick < 25) {
      if (brewTicks.includes(engine.currentTick + 1)) {
        engine.queueItemAction(brewIndex < 4 ? 1 : 2);
        brewIndex++;
      }
      engine.advanceTick(START_POS);
    }

    const drainedBeforePulse = engine.getState().stats.attack.current;
    expect(drainedBeforePulse).toBeLessThan(99);

    engine.advanceTick(START_POS); // Tick 26: first 25-tick reboost lifts by +21 instead of jumping to 120
    expect(engine.getState().stats.attack.current).toBe(drainedBeforePulse + 21);
  });

  it.each([
    { label: 'exact 10 HP lethal hit with Redemption active', hpBeforeFinalTick: 10, expectedHitsplat: 10 },
    {
      label: 'sub-10 HP lethal hit capped at current HP with Redemption active',
      hpBeforeFinalTick: 7,
      expectedHitsplat: 7,
    },
  ])('kills cleanly on $label with one Death event and no Redemption heal', ({
    hpBeforeFinalTick,
    expectedHitsplat,
  }) => {
    const engine = createEngine(51);
    engine.setInventory([{ id: OVERLOAD_4 }, ...Array(27).fill(null)]);

    // Tick 1: Drink Overload(+) at 51 HP (51 -> 41).
    engine.queueItemAction(0);
    engine.advanceTick(START_POS);
    expect(engine.getState().playerHP).toBe(41);

    // Tick 2: Drop player to target HP via environmental hazard before Overload hit #2 lands on tick 3.
    vi.spyOn(engine['encounter'], 'resolveHazards').mockReturnValueOnce([
      { baseDamage: 41 - hpBeforeFinalTick, attackType: 'typeless', source: 'Poison' },
    ]);
    engine.advanceTick(START_POS);
    expect(engine.getState().playerHP).toBe(hpBeforeFinalTick);

    // Tick 3: Light Redemption before timer band; Overload hit #2 reduces HP to 0 and kills without proccing Redemption.
    engine.queueProtectionPrayer(PrayerType.Redemption);
    engine.advanceTick(START_POS);

    const state = engine.getState();
    const events = engine.getLastTickEvents();
    expect(state.isAlive).toBe(false);
    expect(state.playerHP).toBe(0);
    expect(state.stats.hitpoints.current).toBe(0);
    expect(state.failedCondition).toBe('Death');
    expect(state.prayerState.points).toBe(99);
    expect(events.filter((event) => isCoreEvent(event, 'hitsplat_spawned'))).toEqual([
      expect.objectContaining({ targetId: 'player', amount: expectedHitsplat, hitsplatType: 'damage' }),
    ]);
    expect(events.filter((event) => isCoreEvent(event, 'actor_died'))).toEqual([
      expect.objectContaining({ actorId: 'player' }),
    ]);
    expect(engine.getEventLog().filter((event) => event.type === EventType.DEATH)).toEqual([
      expect.objectContaining({ tick: 3, type: EventType.DEATH, cause: 'Overload' }),
    ]);

    // Subsequent ticks must not emit extra deaths or heal the dead player.
    engine.advanceTick(START_POS);
    expect(engine.getState().playerHP).toBe(0);
    expect(engine.getEventLog().filter((event) => event.type === EventType.DEATH)).toHaveLength(1);
  });

  it('auto-prepots Overload (+) with full combat boosts and zero self-damage, including direct getPrepotEffects calls', () => {
    const state = makeActionState();
    const prepotState = applyEffects(getPrepotEffects(ITEM_ACTIONS[OVERLOAD_4].effects), state);
    expect(prepotState.playerHP).toBe(99);
    for (const skill of COMBAT_SKILLS) {
      expect(prepotState.stats[skill].current).toBe(120);
    }
    expect(prepotState.activeEffects).toEqual([
      expect.objectContaining({
        type: 'overload',
        ticksRemaining: 500,
        data: expect.objectContaining({ selfDamageHitsRemaining: 0 }),
      }),
    ]);

    const engine = createEngine(99);
    engine.setInventory([{ id: OVERLOAD_4 }, ...Array(27).fill(null)]);
    engine.applyPrepotEffects();

    for (let i = 0; i < 12; i++) engine.advanceTick(START_POS);
    const engineState = engine.getState();
    expect(engineState.playerHP).toBe(99);
    expect(engineState.inventory[0]?.id).toBe(OVERLOAD_4); // Prepot does not consume inventory dose
    expect(engineState.stats.attack.current).toBe(120);
    expect(engineState.stats.magic.current).toBe(120);
    expect(engineState.overloadTicksRemaining).toBeGreaterThan(480);
  });
});
