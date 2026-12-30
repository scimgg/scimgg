import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { SimulationEngine } from '../../../core/SimulationEngine';
import {
  AXE_DELAY_AFTER_TENDRIL_TICKS,
  AXE_TRAVEL_TICKS,
  AXE_WAVE_INTERVAL_TICKS,
  FIRST_AXE_WAVE_AFTER_SWING_TICKS,
} from '../../../npcs/vardorvis/axe';
import { HEAD_FLIGHT_TICKS } from '../../../npcs/vardorvis/head';
import { getVardorvisState, VARDORVIS_ID } from '../../../npcs/vardorvis/vardorvis';
import type { Coordinate, MechanicsConfig } from '../../../types/simulation';
import {
  VARDORVIS_AXE_TRUE_TILES_KEY,
  VARDORVIS_AXES_KEY,
  VARDORVIS_HEADS_KEY,
  VARDORVIS_START_PHASE_KEY,
  VARDORVIS_STRANGLE_KEY,
} from '../../../types/vardorvis';
import { BESIDE_BOSS_TILE } from '../arena';
import { VARDORVIS_NPC_IDS } from '../constants';
import { VARDORVIS_CONTROLS } from '../controls';
import type { VardorvisState } from '../snapshot';
import { HEAD_SINGLE_GAP_TICKS } from '../specials';
import { DASH_CLIP } from '../spikes';
import {
  AXES_RESUME_AFTER_STRANGLE_TICKS,
  SPORE_PRESS_AFTER_OPEN_TICKS,
  STRANGLE_CLIPS,
  STRANGLE_CLOSE_AFTER_RESOLVE_TICKS,
  STRANGLE_DAMAGE_SOURCE,
  STRANGLE_INTERFACE_ID,
  STRANGLE_OPEN_AFTER_START_TICKS,
  STRANGLE_WINDOW_TICKS,
} from '../strangle';
import { AXE_BLEED_SOURCE, AXE_DAMAGE_SOURCE, HEAD_DAMAGE_SOURCE, VardorvisEncounter } from '../VardorvisEncounter';

let arena = getArenaConfig();
let allowUnbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  arena = getArenaConfig();
  allowUnbounded = getArenaAllowUnboundedFallback();
});
afterEach(() => {
  setArenaConfig(arena, allowUnbounded);
});

const AXES_OFF = { [VARDORVIS_AXES_KEY]: false };
const HEADS_OFF = { [VARDORVIS_HEADS_KEY]: false };
const STRANGLE_OFF = { [VARDORVIS_STRANGLE_KEY]: false };
const SINGLES_HP = 1000;
const PAIRS_HP = 650;
const ENRAGE_HP = 279;
const AXE_NPC_IDS: readonly number[] = [
  VARDORVIS_NPC_IDS.tendril,
  VARDORVIS_NPC_IDS.staticAxe,
  VARDORVIS_NPC_IDS.travellingAxe,
];
const FAR_TILE: Coordinate = [BESIDE_BOSS_TILE[0] - 4, BESIDE_BOSS_TILE[1] - 3];

type Switches = Partial<MechanicsConfig>;

/** A seeded run with his health pinned, so heals never change his phase, and everything he starts recorded by tick. */
class Run {
  readonly engine: SimulationEngine;
  readonly firstSwing: number;
  readonly waves: number[] = [];
  readonly heads: number[] = [];
  readonly entangles: number[] = [];
  readonly dashes: number[] = [];
  readonly swings: number[] = [];

  constructor(
    seed: number,
    private readonly hp: number,
    switches: Switches = {},
  ) {
    this.engine = new SimulationEngine({
      encounter: new VardorvisEncounter(seed),
      mechanics: { infiniteHealth: true, ...switches },
      combatSeed: 42,
      startPos: BESIDE_BOSS_TILE,
    });
    this.engine.setEquipment({ weapon: 22325 }); // Scythe of vitur
    this.engine.setAttackTarget(VARDORVIS_ID);
    let first: number | null | undefined = null;
    while (first == null) {
      if (this.tick > 30) throw new Error('Vardorvis never woke');
      this.engine.advanceTick(BESIDE_BOSS_TILE);
      const boss = this.engine['worldState'].getNpc(VARDORVIS_ID);
      first = boss ? getVardorvisState(boss)?.firstActionTick : null;
    }
    this.engine.setAttackTarget(null);
    this.firstSwing = first;
  }

  get tick(): number {
    return this.engine.currentTick;
  }

  get state(): VardorvisState {
    const snapshot = this.engine.getEncounterSnapshot();
    if (snapshot.kind !== 'vardorvis') throw new TypeError('not a Vardorvis snapshot');
    return snapshot.state;
  }

  get playerTile(): readonly number[] {
    return this.engine['worldState'].getPlayer()?.position ?? [];
  }

  set(switches: Switches): this {
    this.engine.setMechanicsConfig({ infiniteHealth: true, ...switches });
    return this;
  }

  step(target: Coordinate = BESIDE_BOSS_TILE): void {
    this.engine.setBossHp(this.hp);
    this.engine.advanceTick(target);
    for (const npc of this.engine['worldState'].getNpcs()) {
      if (npc.spawnTick !== this.tick) continue;
      if (npc.npcTypeId === VARDORVIS_NPC_IDS.head) this.heads.push(this.tick);
      if (npc.npcTypeId === VARDORVIS_NPC_IDS.tendril && this.waves.at(-1) !== this.tick) this.waves.push(this.tick);
    }
    for (const event of this.engine.getLastTickEvents()) {
      if (!isEncounterVisualEvent(event)) continue;
      for (const { actorId, clipId } of event.animations) {
        if (actorId !== VARDORVIS_ID) continue;
        if (clipId === STRANGLE_CLIPS.start) this.entangles.push(this.tick);
        if (clipId === DASH_CLIP) this.dashes.push(this.tick);
        if (clipId === 'attack') this.swings.push(this.tick);
      }
    }
  }

  to(endTick: number): this {
    while (this.tick < endTick) this.step();
    return this;
  }

  /** Steps until `done`, which must come within 600 ticks. */
  until(done: (run: Run) => boolean): this {
    const limit = this.tick + 600;
    while (!done(this)) {
      if (this.tick >= limit) throw new Error('never happened');
      this.step();
    }
    return this;
  }

  /** The axes standing, by type and tile. */
  axes(): string[] {
    return this.engine['worldState']
      .getNpcs()
      .filter((npc) => AXE_NPC_IDS.includes(npc.npcTypeId ?? -1))
      .map((npc) => `${npc.npcTypeId}@${npc.position.join(',')}`);
  }

  hits(...sources: string[]): [number, string, number][] {
    return this.engine
      .getDamageHistory()
      .filter((hit) => hit.targetId === 'player' && sources.includes(hit.source ?? ''))
      .map((hit) => [hit.tick, hit.source ?? '', hit.effectiveDamage]);
  }

  /** Everything the last tick left and did. */
  trace(): string {
    const { playerHP, npcs } = this.engine.getState();
    return JSON.stringify([this.tick, playerHP, npcs, this.state, this.engine.getLastTickEvents()]);
  }
}

/** Ticks from `first` to `end`, an axe wave apart. */
function clockFrom(first: number, end: number): number[] {
  const ticks: number[] = [];
  for (let tick = first; tick <= end; tick += AXE_WAVE_INTERVAL_TICKS) ticks.push(tick);
  return ticks;
}

/** The first tick of each volley: a pair's second head comes a tick after its first. */
const volleysOf = (heads: readonly number[]) => heads.filter((tick, i) => heads[i - 1] !== tick - 1);

describe('Vardorvis practice switches: controls', () => {
  it('lists Axes, Heads and Strangle after the start and before the aid, all on', () => {
    const { mechanicsToggles, defaultMechanicsConfig } = VARDORVIS_CONTROLS;
    expect(mechanicsToggles.map(({ key, label }) => [key, label])).toEqual([
      [VARDORVIS_START_PHASE_KEY, 'Start at'],
      [VARDORVIS_AXES_KEY, 'Axes'],
      [VARDORVIS_HEADS_KEY, 'Heads'],
      [VARDORVIS_STRANGLE_KEY, 'Strangle'],
      [VARDORVIS_AXE_TRUE_TILES_KEY, 'Axe true tiles'],
    ]);
    for (const key of [VARDORVIS_AXES_KEY, VARDORVIS_HEADS_KEY, VARDORVIS_STRANGLE_KEY]) {
      expect(defaultMechanicsConfig[key]).toBe(true);
      const toggle = mechanicsToggles.find((entry) => entry.key === key);
      // Live in a run, among the fight's mechanics.
      expect([toggle?.group ?? 'mechanics', toggle?.setup ?? false]).toEqual(['mechanics', false]);
    }
  });

  it.each([
    SINGLES_HP,
    PAIRS_HP,
    ENRAGE_HP,
  ])('runs the same fight at %i health with the switches on or absent', (hp) => {
    // The engine fills an absent key from the defaults, so the encounter is also given none.
    const absent = {
      [VARDORVIS_AXES_KEY]: undefined,
      [VARDORVIS_HEADS_KEY]: undefined,
      [VARDORVIS_STRANGLE_KEY]: undefined,
    };
    const on = { [VARDORVIS_AXES_KEY]: true, [VARDORVIS_HEADS_KEY]: true, [VARDORVIS_STRANGLE_KEY]: true };
    const runs = [new Run(3, hp), new Run(3, hp, on), new Run(3, hp, absent)];
    while (runs[0].entangles.length === 0 || runs[0].heads.length === 0 || runs[0].tick < 100) {
      expect(runs[0].tick).toBeLessThan(250);
      for (const run of runs) run.step();
      expect(runs[1].trace()).toBe(runs[0].trace());
      expect(runs[2].trace()).toBe(runs[0].trace());
    }
    expect(runs[0].waves.length).toBeGreaterThan(0);
    expect(runs[0].heads.length).toBeGreaterThan(0);
    expect(runs[0].entangles.length).toBeGreaterThan(0);
  });
});

describe('Vardorvis practice switches: Axes', () => {
  it('throws no axes and leaves the wave clock, his heads, Strangles, dashes and swings on their ticks', () => {
    let strangles = 0;
    for (const hp of [SINGLES_HP, PAIRS_HP, ENRAGE_HP]) {
      for (const seed of [1, 2]) {
        const on = new Run(seed, hp).to(170);
        const off = new Run(seed, hp, AXES_OFF);
        while (off.tick < 170) {
          off.step();
          expect(off.axes()).toEqual([]);
        }
        expect(off.hits(AXE_DAMAGE_SOURCE, AXE_BLEED_SOURCE)).toEqual([]);
        expect(on.waves.length).toBeGreaterThan(10);
        expect(off.state.nextAxeWaveTick).toBe(on.state.nextAxeWaveTick);
        expect([off.heads, off.entangles, off.dashes, off.swings]).toEqual([
          on.heads,
          on.entangles,
          on.dashes,
          on.swings,
        ]);
        strangles += off.entangles.length;
      }
    }
    expect(strangles).toBeGreaterThan(3);
  });

  it.each([
    ['the tendrils are up', 0],
    ['the axes travel', AXE_DELAY_AFTER_TENDRIL_TICKS + 1],
  ])('switched off while %s, lets that wave, its hits and its bleed finish, and brings the next on the clock when back on', (_when, after) => {
    let hits = 0;
    let bleeds = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      // Strangle off in both, so the clock is a plain 8 ticks.
      const control = new Run(seed, SINGLES_HP, STRANGLE_OFF);
      const run = new Run(seed, SINGLES_HP, STRANGLE_OFF);
      const wave = run.firstSwing + FIRST_AXE_WAVE_AFTER_SWING_TICKS;
      control.to(wave + after);
      run.to(wave + after).set({ ...STRANGLE_OFF, ...AXES_OFF });
      while (run.tick < wave + AXE_WAVE_INTERVAL_TICKS - 1) {
        control.step();
        run.step();
        expect(run.trace()).toBe(control.trace());
      }
      // The wave's last contact check and despawn come as the next wave would.
      expect(AXE_DELAY_AFTER_TENDRIL_TICKS + AXE_TRAVEL_TICKS).toBe(AXE_WAVE_INTERVAL_TICKS);
      run.step();
      expect(run.axes()).toEqual([]);
      run.to(wave + 3 * AXE_WAVE_INTERVAL_TICKS + 3);
      expect(run.waves).toEqual([wave]);
      const axeHits = run.hits(AXE_DAMAGE_SOURCE);
      hits += axeHits.length;
      for (const [tick] of axeHits) expect(tick).toBeLessThanOrEqual(wave + AXE_WAVE_INTERVAL_TICKS);
      const lastHit = axeHits.at(-1)?.[0] ?? 0;
      const bled = run.hits(AXE_BLEED_SOURCE).map(([tick]) => tick);
      // A spawn hit starts no bleed; a travelling one's bleed runs to its last hit though no axes follow.
      if (bled.length > 0) {
        expect(bled).toEqual([lastHit + 6, lastHit + 11, lastHit + 16].filter((tick) => tick <= run.tick));
        bleeds++;
      }
      run.set(STRANGLE_OFF).to(wave + 6 * AXE_WAVE_INTERVAL_TICKS);
      expect(run.waves).toEqual([wave, ...clockFrom(wave + 4 * AXE_WAVE_INTERVAL_TICKS, run.tick)]);
    }
    expect(hits).toBeGreaterThan(0);
    expect(bleeds).toBeGreaterThan(0);
  });
});

describe('Vardorvis practice switches: Heads', () => {
  it('sends no first volley, wave volley or enrage pair, and keeps his axes, Strangles and dashes', () => {
    for (const hp of [SINGLES_HP, PAIRS_HP, ENRAGE_HP]) {
      const run = new Run(3, hp, HEADS_OFF);
      while (run.tick < 300) {
        run.step();
        expect(run.state.nextHeadTick).toBeNull();
      }
      expect(run.heads).toEqual([]);
      expect(run.hits(HEAD_DAMAGE_SOURCE)).toEqual([]);
      expect(run.waves.length).toBeGreaterThan(20);
      expect(run.dashes.length).toBeGreaterThan(5);
      expect(run.entangles.length).toBeGreaterThan(0);
    }
  });

  it.each([
    PAIRS_HP,
    ENRAGE_HP,
  ])('switched off between the heads of a pair at %i, still sends and lands the second', (hp) => {
    const run = new Run(71, hp).until(({ heads }) => heads.length === 1);
    const launch = run.tick;
    run.set(HEADS_OFF).to(launch + 80);
    expect(run.heads).toEqual([launch, launch + 1]);
    expect(run.hits(HEAD_DAMAGE_SOURCE).map(([tick]) => tick)).toEqual([
      launch + HEAD_FLIGHT_TICKS,
      launch + 1 + HEAD_FLIGHT_TICKS,
    ]);
    expect(run.state.headsInFlight).toBe(0);
  });

  it('drops a volley waiting for his swing, which does not come back when switched on before that swing', () => {
    let checked = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const run = new Run(seed, SINGLES_HP, STRANGLE_OFF);
      const control = new Run(seed, SINGLES_HP, STRANGLE_OFF);
      run.until(() => run.state.nextHeadTick !== null);
      control.to(run.tick);
      const sent = run.heads.length;
      const nextWave = run.state.nextAxeWaveTick ?? 0;
      control.to(nextWave - 1);
      run.set({ ...STRANGLE_OFF, ...HEADS_OFF }).step();
      expect(run.state.nextHeadTick).toBeNull();
      run.set(STRANGLE_OFF).to(nextWave - 1);
      expect(run.heads).toHaveLength(sent);
      // Left on, that volley came in the same window.
      if (control.heads.length > sent) checked++;
      // The waves carry them again.
      run.until(() => run.heads.length > sent);
      expect(run.swings).toContain(run.tick);
      expect(run.tick).toBeGreaterThanOrEqual(nextWave);
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('brings them back one at a time: the first volley on his next swing, the later ones by the usual spacing', () => {
    // Off from the start, so the first volley is still to come.
    const singles = new Run(71, SINGLES_HP, { ...STRANGLE_OFF, ...HEADS_OFF }).to(100).set(STRANGLE_OFF).to(200);
    expect(singles.heads[0]).toBe(singles.swings.find((tick) => tick > 100));
    for (const [i, tick] of singles.heads.slice(1).entries())
      expect(tick - singles.heads[i]).toBeGreaterThanOrEqual(HEAD_SINGLE_GAP_TICKS);
    expect(singles.heads.length).toBeGreaterThan(2);
    // In his enrage pairs ride his swings again.
    const enrage = new Run(71, ENRAGE_HP, STRANGLE_OFF)
      .to(40)
      .set({ ...STRANGLE_OFF, ...HEADS_OFF })
      .to(100);
    const before = enrage.heads.length;
    expect(enrage.heads.at(-1)).toBeLessThanOrEqual(41);
    enrage.set(STRANGLE_OFF).to(160);
    const volleys = volleysOf(enrage.heads.slice(before));
    expect(volleys.length).toBeGreaterThan(5);
    for (const tick of volleys) expect(enrage.swings).toContain(tick);
  });
});

describe('Vardorvis practice switches: Strangle', () => {
  it('makes every wave an ordinary one, 8 ticks apart', () => {
    for (const seed of [1, 2, 3]) {
      const run = new Run(seed, SINGLES_HP, STRANGLE_OFF).to(300);
      expect(run.entangles).toEqual([]);
      expect(run.waves).toEqual(clockFrom(run.firstSwing + FIRST_AXE_WAVE_AFTER_SWING_TICKS, 300));
      expect(run.heads.length).toBeGreaterThan(5);
    }
  });

  /** A run and its untouched twin, stepped until `when` for the run. */
  function twins(when: (run: Run) => boolean): [Run, Run] {
    const run = new Run(3, SINGLES_HP).until(when);
    return [run, new Run(3, SINGLES_HP).to(run.tick)];
  }

  it.each<[string, (run: Run) => boolean]>([
    [
      'a wave has given way but he has not entangled',
      (run) => run.waves.length > 0 && run.state.nextAxeWaveTick === null,
    ],
    ['he has just entangled', (run) => run.entangles.length > 0],
    ['the interface is open', (run) => run.state.strangle !== null],
  ])('switched off when %s, runs that Strangle to its end and frees the player', (_when, when) => {
    const [run, control] = twins(when);
    expect(run.entangles.length).toBeLessThanOrEqual(1);
    run.set(STRANGLE_OFF);
    // The same fight as if left on, to the wave after the Strangle, its volley included.
    const same = () => {
      control.step();
      run.step();
      expect(run.trace()).toBe(control.trace());
    };
    while (run.entangles.length === 0) same();
    const start = run.entangles[0];
    const open = start + STRANGLE_OPEN_AFTER_START_TICKS;
    const failed = open + STRANGLE_WINDOW_TICKS;
    while (run.tick < failed) same();
    expect(run.hits(STRANGLE_DAMAGE_SOURCE).map(([tick]) => tick)).toEqual([failed]);
    while (run.tick < failed + STRANGLE_CLOSE_AFTER_RESOLVE_TICKS) same();
    expect(run.state.strangle).toBeNull();
    while (run.tick < start + AXES_RESUME_AFTER_STRANGLE_TICKS) same();
    expect(run.waves.at(-1)).toBe(start + AXES_RESUME_AFTER_STRANGLE_TICKS);
    // The wave after a Strangle always carries a volley.
    expect(run.state.nextHeadTick).not.toBeNull();
    // Then only ordinary waves.
    run.to(run.tick + 200);
    expect(run.entangles).toEqual([start]);
    expect(run.waves.filter((tick) => tick > start)).toEqual(
      clockFrom(start + AXES_RESUME_AFTER_STRANGLE_TICKS, run.tick),
    );
    // Back on, they come again.
    run.set({}).until(() => run.entangles.length === 2);
  });

  it('switched off mid-Strangle, binds the player until it is cleared and not after', () => {
    const [run] = twins((r) => r.state.strangle !== null);
    const strangle = run.state.strangle;
    if (!strangle) throw new Error('no Strangle');
    run.set(STRANGLE_OFF);
    const held = [...run.playerTile];
    while (run.tick < strangle.openTick + SPORE_PRESS_AFTER_OPEN_TICKS) run.step(FAR_TILE);
    expect(run.playerTile).toEqual(held);
    for (const index of strangle.spores.keys()) run.engine.queueInterfaceClick(STRANGLE_INTERFACE_ID, index);
    run.step(FAR_TILE);
    expect(run.state.strangle?.resolvedTick).toBe(run.tick);
    run.step(FAR_TILE);
    run.step(FAR_TILE);
    expect(run.state.strangle).toBeNull();
    expect(run.playerTile).not.toEqual(held);
    expect(run.hits(STRANGLE_DAMAGE_SOURCE)).toEqual([]);
  });
});

describe('Vardorvis practice switches: together', () => {
  it.each([SINGLES_HP, PAIRS_HP, ENRAGE_HP])('leaves only what is on at %i health', (hp) => {
    const kinds = (switches: Switches) => {
      const run = new Run(3, hp, switches).to(300);
      expect(run.swings.length).toBeGreaterThan(20);
      expect(run.dashes.length).toBeGreaterThan(5);
      // The clock runs on whatever is off.
      expect(run.state.nextAxeWaveTick === null || run.state.nextAxeWaveTick > run.tick).toBe(true);
      return [run.waves, run.heads, run.entangles].map((ticks) => ticks.length > 0);
    };
    expect(kinds({ ...HEADS_OFF, ...STRANGLE_OFF })).toEqual([true, false, false]);
    expect(kinds({ ...AXES_OFF, ...STRANGLE_OFF })).toEqual([false, true, false]);
    expect(kinds({ ...AXES_OFF, ...HEADS_OFF })).toEqual([false, false, true]);
    expect(kinds({ ...AXES_OFF, ...HEADS_OFF, ...STRANGLE_OFF })).toEqual([false, false, false]);
  });

  it('switches all three off mid-Strangle and back on: the Strangle ends, then he only swings and dashes until they return', () => {
    const run = new Run(3, PAIRS_HP).until(({ state }) => state.strangle !== null);
    const open = run.tick;
    run.set({ ...AXES_OFF, ...HEADS_OFF, ...STRANGLE_OFF });
    const started = [run.waves.length, run.heads.length, run.entangles.length];
    run.to(open + 120);
    expect(run.state.strangle).toBeNull();
    expect([run.waves.length, run.heads.length, run.entangles.length]).toEqual(started);
    const nextWave = run.state.nextAxeWaveTick;
    run.set({}).until(() => run.waves.length > started[0] || run.state.nextAxeWaveTick === null);
    expect(run.tick).toBe(nextWave);
    run.until(() => run.heads.length > started[1] && run.entangles.length > started[2]);
  });
});
