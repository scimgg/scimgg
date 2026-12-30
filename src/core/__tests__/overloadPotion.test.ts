import { afterEach, describe, expect, it, vi } from 'vitest';
import { selectInfoboxes } from '../../components/InfoBox/selectInfoboxes';
import { INFOBOX_ITEM_IDS } from '../../data/infoboxItemIds';
import {
  getPrepotEffects,
  ITEM_ACTIONS,
  OVERLOAD_SHOCK_SEQ_ID,
  OVERLOAD_SHOCK_SPOTANIM_ID,
} from '../../data/itemEffects';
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
import {
  type CapturedOverloadDrink,
  DAMAGE_ME_HITSPLAT,
  OVERLOAD_DRINKS,
  RECORDED_OVERLOAD_HIT,
} from './fixtures/overloadCapture';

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

type TickRecord = { tick: number; hp: number; splats: number[]; shocks: number; wornOff: boolean };

/** Advances `ticks` ticks, recording the player's hitsplats, shocks and the overload's end message on each. */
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
      shocks: events.filter((event) => isCoreEvent(event, 'player_graphic_applied')).length,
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

function shockTicks(records: readonly TickRecord[]): number[] {
  return records.flatMap((record) => Array<number>(record.shocks).fill(record.tick));
}

/** Shock and hit offsets from the drink tick (`fixtures/overloadCapture.ts`). */
const SHOCK_OFFSETS = [2, 4, 6, 8, 10];
const HIT_OFFSETS = [3, 5, 7, 9, 11];
/** The recorded window, `T` through `T + 14`. */
const RECORDED_TICKS = 15;

/** `offsets` as a delayed player sees them: the ones still due at the delay wait it out. */
function afterDelay(offsets: readonly number[], drink: CapturedOverloadDrink): number[] {
  const delay = drink.playerDelay;
  return delay ? offsets.map((offset) => (offset >= delay.offset ? offset + delay.ticks : offset)) : [...offsets];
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

  describe('recorded shocks and hits (fixtures/overloadCapture.ts)', () => {
    it.each(OVERLOAD_DRINKS)('$source shocks on T + 2..10 and hits on T + 3..11', (drink) => {
      const shocks = afterDelay(SHOCK_OFFSETS, drink);
      const hits = afterDelay(HIT_OFFSETS, drink);
      const offsetsOf = (list: readonly (readonly number[])[], id: number) =>
        list.flatMap(([offset, value]) => (value === id ? [offset] : []));
      const graphicOffsets = offsetsOf(drink.spotanims, OVERLOAD_SHOCK_SPOTANIM_ID);
      const seqOffsets = offsetsOf(drink.seqs, OVERLOAD_SHOCK_SEQ_ID);
      expect(shocks).toEqual(expect.arrayContaining([...graphicOffsets, ...seqOffsets]));
      for (const offset of shocks) {
        // A shock tick missing either half sent another graphic or sequence in its place.
        expect(drink.spotanims.some(([at]) => at === offset)).toBe(true);
        expect(drink.seqs.some(([at]) => at === offset)).toBe(true);
      }
      const hitOffsets = drink.splats.flatMap(([offset, type, amount]) =>
        type === DAMAGE_ME_HITSPLAT && amount === RECORDED_OVERLOAD_HIT ? [offset] : [],
      );
      expect(hitOffsets).toEqual(expect.arrayContaining(hits));
      expect(hitOffsets.filter((offset) => offset < hits[0] || offset > hits[hits.length - 1])).toEqual([]);
    });

    it('replays the undelayed schedule: the boost and no hit on T, a shock on T + 2..10, a 10 on T + 3..11', () => {
      expect(OVERLOAD_DRINKS.filter((drink) => !drink.playerDelay)).toHaveLength(20);
      const engine = createEngine(99);
      engine.setInventory([{ id: OVERLOAD_4 }, ...Array(27).fill(null)]);
      engine.queueItemAction(0);
      const shocks: number[] = [];
      const hits: number[] = [];
      for (let offset = 0; offset < RECORDED_TICKS; offset++) {
        engine.advanceTick(START_POS);
        const events = engine.getLastTickEvents();
        if (offset === 0) {
          const state = engine.getState();
          expect(state.playerHP).toBe(99);
          for (const skill of COMBAT_SKILLS) expect(state.stats[skill].current).toBe(120);
        }
        for (const event of events) {
          if (isCoreEvent(event, 'player_graphic_applied')) {
            expect(event).toMatchObject({ spotAnimId: OVERLOAD_SHOCK_SPOTANIM_ID, sequenceId: OVERLOAD_SHOCK_SEQ_ID });
            shocks.push(offset);
          }
          if (isCoreEvent(event, 'hitsplat_spawned') && event.targetId === 'player') {
            expect(event).toMatchObject({ amount: 10, hitsplatType: 'damage' });
            hits.push(offset);
          }
          // The shock is not an attack on the player: no flinch.
          expect(isCoreEvent(event, 'hit_applied')).toBe(false);
        }
      }
      expect(shocks).toEqual(SHOCK_OFFSETS);
      expect(hits).toEqual(HIT_OFFSETS);
      expect(engine.getState().playerHP).toBe(49);
    });
  });

  it('deals 5x10 hitsplats on T+3, T+5, T+7, T+9, T+11, preserves snapshots across reboost and expiry, and heals 50 HP on expiry', () => {
    const engine = createEngine(99);
    engine.setInventory([{ id: OVERLOAD_4 }, { id: SARADOMIN_BREW_4 }, ...Array(26).fill(null)]);

    // Drink Overload(+) on tick T = 1 and capture every player hitsplat across T..T+11.
    engine.queueItemAction(0);
    const damageHitTicks: number[] = [];
    for (let tick = 1; tick <= 12; tick++) {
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

    expect(damageHitTicks).toEqual([4, 6, 8, 10, 12]);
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
    const firstDose = advanceRecording(engine, 12);
    expect(engine.getState().playerHP).toBe(49);

    engine.queueItemAction(1); // Tick 13: Anglerfish back above 51 HP, potion delay long over
    firstDose.push(...advanceRecording(engine, 1));
    expect(engine.getState().playerHP).toBeGreaterThanOrEqual(51);

    engine.queueItemAction(0); // Tick 14: second dose
    const rest = advanceRecording(engine, 1);
    const secondDoseTick = rest[0].tick;
    expect(secondDoseTick).toBe(14);
    const afterSecondDose = engine.getState();
    expect(afterSecondDose.inventory[0]?.id).toBe(OVERLOAD_2);
    expect(afterSecondDose.overloadTicksRemaining).toBe(500);
    expect(afterSecondDose.cooldownTracks.potion).toBe(17);
    expect(engine.getLastTickEvents().some((event) => isCoreEvent(event, 'item_consumed'))).toBe(true);
    rest.push(...advanceRecording(engine, 500));

    const run = [...firstDose, ...rest];
    expect(shockTicks(rest)).toEqual([16, 18, 20, 22, 24]);
    expect(splatTicks(rest)).toEqual([
      [17, 10],
      [19, 10],
      [21, 10],
      [23, 10],
      [25, 10],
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

  it("drops the first dose's pending shocks and hits when a second dose lands mid-sequence (simulator policy)", () => {
    const engine = createEngine(99);
    engine.setInventory([{ id: OVERLOAD_4 }, ...Array(27).fill(null)]);

    engine.queueItemAction(0); // Tick 1
    const records = advanceRecording(engine, 6);
    engine.queueItemAction(0); // Tick 7, after the first dose's second hit and before its third shock
    records.push(...advanceRecording(engine, 12));

    expect(shockTicks(records)).toEqual([3, 5, 9, 11, 13, 15, 17]);
    expect(splatTicks(records)).toEqual([
      [4, 10],
      [6, 10],
      [10, 10],
      [12, 10],
      [14, 10],
      [16, 10],
      [18, 10],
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

    // Tick 1: Drink Overload(+) at 51 HP; hit #1 lands on tick 4 (51 -> 41).
    engine.queueItemAction(0);
    for (let tick = 1; tick <= 4; tick++) engine.advanceTick(START_POS);
    expect(engine.getState().playerHP).toBe(41);

    // Tick 5: Drop player to target HP via environmental hazard before Overload hit #2 lands on tick 6.
    vi.spyOn(engine['encounter'], 'resolveHazards').mockReturnValueOnce([
      { baseDamage: 41 - hpBeforeFinalTick, attackType: 'typeless', source: 'Poison' },
    ]);
    engine.advanceTick(START_POS);
    expect(engine.getState().playerHP).toBe(hpBeforeFinalTick);

    // Tick 6: Light Redemption before timer band; Overload hit #2 reduces HP to 0 and kills without proccing Redemption.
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
      expect.objectContaining({ tick: 6, type: EventType.DEATH, cause: 'Overload' }),
    ]);

    // Subsequent ticks must not emit extra deaths, shock or heal the dead player.
    engine.advanceTick(START_POS);
    expect(engine.getLastTickEvents().some((event) => isCoreEvent(event, 'player_graphic_applied'))).toBe(false);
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

    const records = advanceRecording(engine, 12);
    expect(shockTicks(records)).toEqual([]);
    expect(splatTicks(records)).toEqual([]);
    const engineState = engine.getState();
    expect(engineState.playerHP).toBe(99);
    expect(engineState.inventory[0]?.id).toBe(OVERLOAD_4); // Prepot does not consume inventory dose
    expect(engineState.stats.attack.current).toBe(120);
    expect(engineState.stats.magic.current).toBe(120);
    expect(engineState.overloadTicksRemaining).toBeGreaterThan(480);
  });
});
