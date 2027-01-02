import { describe, expect, it } from 'vitest';
import { selectInfoboxes } from '../components/InfoBox/selectInfoboxes';
import { THRALL_VARIANTS } from '../core/thralls/thrallData';
import { yamaSnapshot } from '../test/helpers/encounterSnapshot';
import { type ArceuusTimersOptions, DEFAULT_ARCEUUS_TIMERS_OPTIONS } from '../types/arceuusTimers';
import { createEmptyCombatSupplies } from '../types/encounterLoadout';
import { createEmptyStats as createEmptyEquipmentStats } from '../types/equipmentStats';
import { createEmptyInventory } from '../types/inventory';
import {
  type CombatTimers,
  createDefaultRunEnergy,
  createDefaultSpecialAttack,
  createDefaultStats,
  createDefaultTimers,
  POISON_TICK_INTERVAL,
  SURGE_POTION_COOLDOWN_TICKS,
} from '../types/playerState';
import type { NpcState, SimulationState } from '../types/simulation';
import { createDefaultPrayerState } from '../types/simulation';
import { DEFAULT_ZORYAS_TOME_STACKS_OPTIONS, type ZoryasTomeStacksOptions } from '../types/zoryasTomeStacks';
import { getTickColor } from '../util/tickColor';

const NO_TICK_COUNTER = { showTickCounterInfobox: false } as const;

function heartTimers(ticksRemaining: number): CombatTimers {
  return { ...createDefaultTimers(), statDecayLocks: { magic: { ticksRemaining, source: 'saturated_heart' } } };
}

function createMinimalState(overrides: Partial<SimulationState> = {}): SimulationState {
  return {
    currentTick: 10,
    groundItems: [],
    playerPosition: [31, 25],
    playerPreviousPosition: [31, 25],
    playerMovementPath: [],
    playerFacingAngle: 0,
    playerIsMoving: false,
    playerIsRunning: false,
    primaryNpcPosition: [29, 28],
    primaryNpcPreviousPosition: [29, 28],
    primaryNpcFacingAngle: 0,
    primaryNpcSize: 5,
    npcs: [],
    encounter: yamaSnapshot({ state: { firstRangeMageType: 'magic' } }),
    isAlive: true,
    markOfDarknessActive: false,
    markOfDarknessTicksRemaining: 0,
    activePrayer: null,
    boostPrayers: [],
    independentPrayers: [],
    failedCondition: null,
    playerHistory: new Map(),
    primaryNpcHistory: new Map(),
    playerHP: 99,
    maxHP: 99,
    damageHistory: [],
    eventLog: [],
    stats: createDefaultStats(),
    specialAttack: createDefaultSpecialAttack(),
    combatTimers: createDefaultTimers(),
    inventory: createEmptyInventory(),
    isRunEnabled: true,
    isSpecialAttackActive: false,
    pendingSpecialAttackToggles: 0,
    pendingProtectionPrayer: [false, null],
    pendingBoostPrayers: [false, []],
    pendingIndependentPrayers: [false, []],
    quickPrayersActive: false,
    runEnergy: createDefaultRunEnergy(),
    equipmentStats: createEmptyEquipmentStats(),
    prayerState: createDefaultPrayerState(),
    playerEquipment: {},
    playerCombatSupplies: createEmptyCombatSupplies(),
    cooldownTracks: { food: 0, potion: 0, combo_food: 0 },
    mechanicsConfig: { yamaMageRange: true, waves: true, fireballs: true, infiniteHealth: true },
    attackTarget: null,
    lastAttackTarget: null,
    selectedAttackStyleIndex: 0,
    playerAttackCooldown: 0,
    playerNextAttackTick: -1,
    playerAttackSpeed: 4,
    introActive: false,
    poisonVarp: 0,
    poisonTickCounter: POISON_TICK_INTERVAL,
    ...overrides,
    encounterOutcome: overrides.encounterOutcome ?? { phase: 'active' },
  };
}

describe('selectInfoboxes', () => {
  it('should return empty array when no effects are active and tick counter disabled', () => {
    const state = createMinimalState();
    const result = selectInfoboxes(state, { showTickCounterInfobox: false });
    expect(result).toEqual([]);
  });

  it('should show saturated heart infobox when active ticks > 0', () => {
    const state = createMinimalState({
      combatTimers: heartTimers(500),
    });

    const result = selectInfoboxes(state, NO_TICK_COUNTER);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('saturated-heart');
    expect(result[0].itemId).toBe(27641);
  });

  it('should format timer as M:SS', () => {
    const state = createMinimalState({
      combatTimers: heartTimers(500),
    });

    const result = selectInfoboxes(state, NO_TICK_COUNTER);
    // 500 ticks * 0.6 = 300 seconds = 5:00
    expect(result[0].text).toBe('5:00');
  });

  it('should format partial time correctly', () => {
    const state = createMinimalState({
      combatTimers: heartTimers(250),
    });

    const result = selectInfoboxes(state, NO_TICK_COUNTER);
    // 250 ticks * 0.6 = 150 seconds = 2:30
    expect(result[0].text).toBe('2:30');
  });

  it('leaves a countdown uncolored, for the tile to paint in the shared timer color', () => {
    // Every urgency level the heart timer spans: none of them colors the timer.
    for (const ticksRemaining of [300, 75, 49, 1]) {
      const state = createMinimalState({ combatTimers: heartTimers(ticksRemaining) });
      const [heart] = selectInfoboxes(state, NO_TICK_COUNTER);
      expect(heart.ticksRemaining).toBe(ticksRemaining);
      expect(heart.textColor).toBeUndefined();
    }
  });

  it('shows the live Magic boost in the tooltip, not the heart formula', () => {
    const state = createMinimalState({ combatTimers: heartTimers(300) });
    state.stats.magic.current = 108;

    const result = selectInfoboxes(state, NO_TICK_COUNTER);
    expect(result[0].tooltipTitle).toBe('Saturated heart');
    expect(result[0].tooltipDetail).toBe('Magic +9 (3:00 remaining)');
  });

  it('omits the amount once Magic has been drained to or below base', () => {
    const state = createMinimalState({ combatTimers: heartTimers(300) });
    state.stats.magic.current = 90;

    expect(selectInfoboxes(state, NO_TICK_COUNTER)[0].tooltipDetail).toBe('3:00 remaining');
  });

  it('shows no heart timer for a divine lock', () => {
    const state = createMinimalState({
      combatTimers: {
        ...createDefaultTimers(),
        statDecayLocks: { attack: { ticksRemaining: 300, source: 'divine' } },
      },
    });

    expect(selectInfoboxes(state, NO_TICK_COUNTER)).toEqual([]);
  });

  it('should not show infobox without a heart lock', () => {
    const state = createMinimalState({ combatTimers: createDefaultTimers() });

    const result = selectInfoboxes(state, NO_TICK_COUNTER);
    expect(result).toEqual([]);
  });

  it('should handle 1 tick remaining', () => {
    const state = createMinimalState({
      combatTimers: heartTimers(1),
    });

    const result = selectInfoboxes(state, NO_TICK_COUNTER);
    expect(result).toHaveLength(1);
    // 1 tick = 0.6s left, and a timer with time on it must not read 0:00. Ceil
    // matches OSRS timers, which count 0:01 right up to expiry and then
    // disappear.
    expect(result[0].text).toBe('0:01');
    expect(result[0].ticksRemaining).toBe(1);
  });

  it('should show stat boost infobox when magic is boosted', () => {
    const state = createMinimalState();
    state.stats.magic.current = 112; // 99 + 13

    const result = selectInfoboxes(state, NO_TICK_COUNTER);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('stat-magic');
    expect(result[0].text).toBe('112');
    expect(result[0].tone).toBe('boost');
    expect(result[0].textColor).toBeUndefined();
    expect(result[0].tooltipDetail).toBe('Magic: 112/99 (+13)');
  });

  it('should show stat drain infobox when defence is drained', () => {
    const state = createMinimalState();
    state.stats.defence.current = 90; // 99 - 9

    const result = selectInfoboxes(state, NO_TICK_COUNTER);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('stat-defence');
    expect(result[0].text).toBe('90');
    expect(result[0].tone).toBe('drain');
    expect(result[0].textColor).toBeUndefined();
    expect(result[0].tooltipDetail).toBe('Defence: 90/99 (-9)');
  });

  it('should show multiple stat infoboxes for super combat potion', () => {
    const state = createMinimalState();
    state.stats.attack.current = 118;
    state.stats.strength.current = 118;
    state.stats.defence.current = 118;

    const result = selectInfoboxes(state, NO_TICK_COUNTER);

    expect(result).toHaveLength(3);
    expect(result[0].id).toBe('stat-attack');
    expect(result[1].id).toBe('stat-strength');
    expect(result[2].id).toBe('stat-defence');
  });

  it('should show both saturated heart timer and magic boost infobox', () => {
    const state = createMinimalState({
      combatTimers: heartTimers(500),
    });
    state.stats.magic.current = 112;

    const result = selectInfoboxes(state, NO_TICK_COUNTER);

    expect(result).toHaveLength(2);
    expect(result[0].id).toBe('saturated-heart');
    expect(result[1].id).toBe('stat-magic');
    expect(result[1].text).toBe('112');
  });

  describe('tick counter infobox', () => {
    it('should show tick counter when enabled (default)', () => {
      const state = createMinimalState({ currentTick: 1 });
      const result = selectInfoboxes(state, { showTickCounterInfobox: true, tickCounterMax: 4 });
      const tc = result.find((r) => r.id === 'tick-counter');
      expect(tc).toBeDefined();
      expect(tc!.text).toBe('1');
      expect(tc!.tooltipDetail).toBe('Tick 1 of 4');
    });

    it('should cycle 1 → 2 → 3 → 4 → 1', () => {
      const values = [1, 2, 3, 4, 5, 6, 7, 8].map((tick) => {
        const state = createMinimalState({ currentTick: tick });
        const result = selectInfoboxes(state, { showTickCounterInfobox: true, tickCounterMax: 4 });
        return result.find((r) => r.id === 'tick-counter')!.text;
      });
      expect(values).toEqual(['1', '2', '3', '4', '1', '2', '3', '4']);
    });

    it('should respect custom tickCounterMax', () => {
      const values = [1, 2, 3, 4, 5, 6].map((tick) => {
        const state = createMinimalState({ currentTick: tick });
        const result = selectInfoboxes(state, { showTickCounterInfobox: true, tickCounterMax: 3 });
        return result.find((r) => r.id === 'tick-counter')!.text;
      });
      expect(values).toEqual(['1', '2', '3', '1', '2', '3']);
    });

    it('counts from the tick the player reset it on', () => {
      const values = [7, 8, 9, 10, 11].map((currentTick) => {
        const result = selectInfoboxes(createMinimalState({ currentTick }), {
          tickCounterMax: 4,
          tickCounterOrigin: 7,
        });
        return result.find((r) => r.id === 'tick-counter')!.text;
      });
      expect(values).toEqual(['1', '2', '3', '4', '1']);
    });

    it('shows a lesson’s count in place of its cycle, and an empty box while there is none', () => {
      const box = (tickCounterNumber: { value: number | null; max: number }, show = true) =>
        selectInfoboxes(createMinimalState({ currentTick: 50 }), {
          showTickCounterInfobox: show,
          tickCounterMax: 3,
          tickCounterOrigin: 49,
          tickCounterColors: { '6': '#00ff00' },
          tickCounterNumber,
        }).find((r) => r.id === 'tick-counter');
      expect(box({ value: 6, max: 7 })).toMatchObject({
        text: '6',
        textColor: '#00ff00',
        tooltipDetail: 'Tick 6 of 7',
      });
      expect(box({ value: 7, max: 7 })).toMatchObject({ text: '7', textColor: getTickColor(7, 7) });
      expect(box({ value: null, max: 7 })).toMatchObject({ text: '-', tooltipDetail: 'Not counting right now' });
      expect(box({ value: 6, max: 7 }, false)).toBeUndefined();
    });

    it('should not show tick counter when disabled', () => {
      const state = createMinimalState({ currentTick: 5 });
      const result = selectInfoboxes(state, { showTickCounterInfobox: false, tickCounterMax: 4 });
      const tc = result.find((r) => r.id === 'tick-counter');
      expect(tc).toBeUndefined();
    });

    it('should default to showing tick counter with max 4 when no settings provided', () => {
      const state = createMinimalState({ currentTick: 3 });
      const result = selectInfoboxes(state);
      const tc = result.find((r) => r.id === 'tick-counter');
      expect(tc).toBeDefined();
      expect(tc!.text).toBe('3');
      expect(tc!.tooltipDetail).toBe('Tick 3 of 4');
    });
  });

  it('should NOT show infobox for hitpoints or prayer changes', () => {
    const state = createMinimalState();
    state.playerHP = 50;
    state.stats.hitpoints.current = 50;
    state.stats.prayer.current = 10;

    const result = selectInfoboxes(state, NO_TICK_COUNTER);

    expect(result).toHaveLength(0);
  });

  it('should show antipoison infobox when poison immunity is active', () => {
    const state = createMinimalState({ poisonVarp: -20, poisonTickCounter: 15 });

    const result = selectInfoboxes(state, NO_TICK_COUNTER);

    const antipoison = result.find((r) => r.id === 'antipoison');
    expect(antipoison).toBeDefined();
    expect(antipoison!.tooltipTitle).toBe('Antipoison');
    // Remaining = (20-1) * 30 + 15 = 585 ticks = 351 seconds = 5:51
    expect(antipoison!.text).toBe('5:51');
  });

  describe('poison and venom immunity, one box at a time as in RuneLite', () => {
    const immunityBoxes = (poisonVarp: number) =>
      selectInfoboxes(createMinimalState({ poisonVarp, poisonTickCounter: 15 }), NO_TICK_COUNTER).filter(
        (box) => box.id === 'antivenom' || box.id === 'antipoison',
      );

    it.each([
      // Anti-venom: the steps left above the -38 cutoff, then the running step's 15 ticks.
      [-41, 'antivenom', 2 * 30 + 15],
      [-39, 'antivenom', 15],
      // Antipoison once venom is no longer blocked: every step left to 0.
      [-38, 'antipoison', 37 * 30 + 15],
      [-1, 'antipoison', 15],
    ] as const)('shows only %i as %s with %i ticks left', (poisonVarp, id, ticks) => {
      const boxes = immunityBoxes(poisonVarp);
      expect(boxes).toHaveLength(1);
      expect(boxes[0]).toMatchObject({ id, ticksRemaining: ticks, sampledAtTick: 10 });
    });

    it('paints the anti-venom box with Anti-venom(4) and says what it blocks', () => {
      const [box] = immunityBoxes(-41);
      expect(box).toMatchObject({
        itemId: 12905, // Anti-venom(4)
        text: '0:45', // 75 ticks * 0.6s
        tooltipTitle: 'Anti-venom',
        tooltipDetail: 'Venom immunity (0:45 remaining)',
      });
    });

    it.each([0, 1, 50, 1_000_000])('shows neither box at %i', (poisonVarp) => {
      expect(immunityBoxes(poisonVarp)).toEqual([]);
    });
  });

  describe('Arceuus Timers', () => {
    const ICONS = '/assets/ui/packs/pack-vanilla/spells/arceuus_spell';
    const thrall = (spellName: string, overrides: Partial<NpcState> = {}): NpcState => ({
      id: 'thrall-1',
      npcTypeId: THRALL_VARIANTS.find((variant) => variant.spellName === spellName)!.npcTypeId,
      archetypeId: 'thrall',
      role: 'npc',
      ownerId: 'player',
      alive: true,
      position: [30, 30],
      previousPosition: [30, 30],
      facingAngle: 0,
      size: 1,
      hp: 1,
      maxHp: 1,
      history: new Map(),
      spawnTick: 1,
      despawnTick: 110,
      ...overrides,
    });
    /** Everything running at once, as straight after three casts. */
    const everything = (npcs = [thrall('Resurrect Greater Ghost')]) =>
      createMinimalState({
        npcs,
        markOfDarknessTicksRemaining: 297,
        combatTimers: {
          ...createDefaultTimers(),
          markOfDarknessCooldownTicks: 10,
          deathChargeActiveTicks: 100,
          deathChargeProcsRemaining: 2,
          deathChargeCooldownTicks: 100,
          resurrectCooldownTicks: 16,
        },
      });
    const boxes = (state: SimulationState, arceuusTimers?: ArceuusTimersOptions | null) =>
      selectInfoboxes(state, { ...NO_TICK_COUNTER, arceuusTimers });
    const BOX_IDS: Readonly<Record<keyof ArceuusTimersOptions, string>> = {
      markOfDarkness: 'mark-of-darkness',
      markOfDarknessCooldown: 'mark-of-darkness-cooldown',
      deathCharge: 'death-charge',
      deathChargeCooldown: 'death-charge-cooldown',
      thrall: 'thrall',
      thrallCooldown: 'thrall-cooldown',
    };

    it('shows each spell, then its cooldown, from the cast', () => {
      expect(boxes(everything())).toEqual([
        {
          id: 'mark-of-darkness',
          spriteUrl: `${ICONS}/mark_of_darkness.png`,
          text: '2:59',
          ticksRemaining: 297,
          sampledAtTick: 10,
          tooltipTitle: 'Mark of Darkness',
          tooltipDetail: 'Demonbane bonus active (2:59 remaining)',
        },
        {
          id: 'mark-of-darkness-cooldown',
          spriteUrl: `${ICONS}/mark_of_darkness_disabled.png`,
          text: '0:06',
          ticksRemaining: 10,
          sampledAtTick: 10,
          tooltipTitle: 'Mark of Darkness',
          tooltipDetail: 'Can be recast in 0:06',
        },
        {
          id: 'death-charge',
          spriteUrl: `${ICONS}/death_charge.png`,
          text: '2',
          tone: 'boost',
          tooltipTitle: 'Death Charge',
          tooltipDetail: '2 kills left to restore 15% special attack (1:00 remaining)',
        },
        {
          id: 'death-charge-cooldown',
          spriteUrl: `${ICONS}/death_charge_disabled.png`,
          text: '1:00',
          ticksRemaining: 100,
          sampledAtTick: 10,
          tooltipTitle: 'Death Charge',
          tooltipDetail: 'Can be recast in 1:00',
        },
        {
          id: 'thrall',
          spriteUrl: `${ICONS}/ressurect_greater_ghost.png`,
          text: '1:00',
          ticksRemaining: 100,
          sampledAtTick: 10,
          tooltipTitle: 'Thrall',
          tooltipDetail: 'Greater Ghost (1:00 remaining)',
        },
        {
          id: 'thrall-cooldown',
          spriteUrl: `${ICONS}/ressurect_greater_ghost_disabled.png`,
          text: '0:10',
          ticksRemaining: 16,
          sampledAtTick: 10,
          tooltipTitle: 'Thrall',
          tooltipDetail: 'Can be recast in 0:10',
        },
      ]);
    });

    it.each(Object.keys(BOX_IDS) as (keyof ArceuusTimersOptions)[])('%s hides its own box alone', (key) => {
      const shown = boxes(everything(), { ...DEFAULT_ARCEUUS_TIMERS_OPTIONS, [key]: false }).map(({ id }) => id);
      expect(shown).toEqual(Object.values(BOX_IDS).filter((id) => id !== BOX_IDS[key]));
    });

    it('shows none of them while the plugin is off', () => {
      expect(boxes(everything(), null)).toEqual([]);
    });

    it.each([
      ['Resurrect Lesser Skeleton', 'skeleton', 'Lesser Skeleton'],
      ['Resurrect Superior Zombie', 'zombie', 'Superior Zombie'],
    ])('draws %s with the icon of its kind', (spellName, kind, name) => {
      const [live, cooldown] = boxes(everything([thrall(spellName)])).slice(-2);
      expect(live).toMatchObject({
        spriteUrl: `${ICONS}/ressurect_greater_${kind}.png`,
        tooltipDetail: `${name} (1:00 remaining)`,
      });
      expect(cooldown.spriteUrl).toBe(`${ICONS}/ressurect_greater_${kind}_disabled.png`);
    });

    it('shows no cooldown a recording from before it was kept does not hold', () => {
      const state = everything([]);
      const { resurrectCooldownTicks: _, ...older } = state.combatTimers;
      const ids = boxes({ ...state, combatTimers: older as typeof state.combatTimers }).map(({ id }) => id);
      expect(ids).toEqual(['mark-of-darkness', 'mark-of-darkness-cooldown', 'death-charge', 'death-charge-cooldown']);
    });

    it.each<[string, Partial<NpcState>]>([
      ["a partner's thrall", { ownerId: 'partner:1' }],
      ['another NPC of theirs', { npcTypeId: 1 }],
      ['a thrall in a recording without its expiry', { despawnTick: undefined }],
    ])('shows no thrall timer for %s', (_name, overrides) => {
      const ids = boxes(everything([thrall('Resurrect Greater Ghost', overrides)])).map(({ id }) => id);
      expect(ids).not.toContain('thrall');
      expect(ids).toContain('thrall-cooldown');
    });
  });

  describe('surge potion cooldown', () => {
    const withSurgeCooldown = (surgePotionCooldownTicks: number) =>
      selectInfoboxes(
        createMinimalState({ combatTimers: { ...createDefaultTimers(), surgePotionCooldownTicks } }),
        NO_TICK_COUNTER,
      );

    it('shows the full five minutes the moment a dose is drunk', () => {
      const [surge] = withSurgeCooldown(SURGE_POTION_COOLDOWN_TICKS);

      expect(surge).toMatchObject({
        id: 'surge-potion-cooldown',
        itemId: 30875, // Surge potion(4)
        text: '5:00', // 500 ticks * 0.6s
        ticksRemaining: SURGE_POTION_COOLDOWN_TICKS,
        sampledAtTick: 10,
        tooltipTitle: 'Surge potion',
        tooltipDetail: 'Cooldown (5:00 remaining)',
      });
      expect(surge.textColor).toBeUndefined();
    });

    it('counts the engine cooldown down to its last tick, then goes', () => {
      expect(withSurgeCooldown(250)[0].text).toBe('2:30');
      expect(withSurgeCooldown(1)[0].text).toBe('0:01');
      expect(withSurgeCooldown(0)).toEqual([]);
    });
  });

  it('should NOT show antipoison infobox when not immune', () => {
    const state = createMinimalState({ poisonVarp: 0 });

    const result = selectInfoboxes(state, NO_TICK_COUNTER);

    expect(result.find((r) => r.id === 'antipoison')).toBeUndefined();
  });

  it('should NOT show antipoison infobox when actively poisoned', () => {
    const state = createMinimalState({ poisonVarp: 50 });

    const result = selectInfoboxes(state, NO_TICK_COUNTER);

    expect(result.find((r) => r.id === 'antipoison')).toBeUndefined();
  });

  describe("Zorya's Tome Stacks", () => {
    const state = createMinimalState({ zoryasFlow: { attacks: 5, ticksRemaining: 50 } });
    const box = (from: SimulationState, zoryasTomeStacks?: ZoryasTomeStacksOptions | null) =>
      selectInfoboxes(from, { ...NO_TICK_COUNTER, zoryasTomeStacks }).filter(({ id }) => id === 'zoryas-tome-stacks');

    it('counts the stored attacks, not their time', () => {
      expect(box(state)).toEqual([
        {
          id: 'zoryas-tome-stacks',
          itemId: 34725,
          text: '5',
          tooltipTitle: "Zorya's tome stacks",
          tooltipDetail: '5 empowered attacks stored (0:30 remaining)',
        },
      ]);
    });

    it('is absent with nothing stored, the box switched off, or the plugin off', () => {
      expect(box(createMinimalState())).toEqual([]);
      expect(box(state, { ...DEFAULT_ZORYAS_TOME_STACKS_OPTIONS, showInfobox: false })).toEqual([]);
      expect(box(state, null)).toEqual([]);
    });
  });
});
