import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { encounterInterfaceBlocksGameView } from '../../../components/EncounterInterfaceOverlaySlot';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { type EncounterVisualEvent, isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { CHAT_HIGHLIGHT_COLORS } from '../../../core/events/gameMessages';
import { mulberry32 } from '../../../core/rng';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { AXE_WAVE_INTERVAL_TICKS } from '../../../npcs/vardorvis/axe';
import { getVardorvisState, VARDORVIS_ATTACK_SPEED, VARDORVIS_ID } from '../../../npcs/vardorvis/vardorvis';
import { createEmptyInventory } from '../../../types/inventory';
import { type Coordinate, PrayerType } from '../../../types/simulation';
import { BESIDE_BOSS_TILE } from '../arena';
import { VARDORVIS_NPC_IDS } from '../constants';
import type { VardorvisState } from '../snapshot';
import { waveGivesWayToStrangle } from '../specials';
import {
  AXES_RESUME_AFTER_STRANGLE_TICKS,
  layoutSpores,
  SPORE_GRID,
  SPORE_PRESS_AFTER_OPEN_TICKS,
  SPORE_SIZE,
  STRANGLE_CLIPS,
  STRANGLE_CLOSE_AFTER_RESOLVE_TICKS,
  STRANGLE_DAMAGE_SOURCE,
  STRANGLE_HIDDEN_SWING_TICKS,
  STRANGLE_INTERFACE_ID,
  STRANGLE_MAX_HIT,
  STRANGLE_MESSAGES,
  STRANGLE_OPEN_AFTER_START_TICKS,
  STRANGLE_PANEL,
  STRANGLE_PLAYER_SPOTANIMS,
  STRANGLE_START_HP,
  STRANGLE_WINDOW_TICKS,
  sporeCount,
} from '../strangle';
import { VardorvisEncounter } from '../VardorvisEncounter';
import { SPORE_BOX_SCENE_CLICKS, STRANGLE_DESTROY_TIMELINES } from './fixtures/strangleInterfaceCapture';
import {
  VARDORVIS_AXE_WAVES,
  VARDORVIS_HEALS,
  VARDORVIS_MELEE_SWINGS,
  VARDORVIS_PLAYER_HITS,
  VARDORVIS_STRANGLES,
} from './fixtures/vardorvisCapture';

let arena = getArenaConfig();
let allowUnbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  arena = getArenaConfig();
  allowUnbounded = getArenaAllowUnboundedFallback();
});
afterEach(() => {
  setArenaConfig(arena, allowUnbounded);
});

const ATTEMPTS = ['A1', 'A2'] as const;
const ANGLERFISH = 13441;
// A tile in the arena far from the start tile, to walk toward while bound.
const FAR_TILE: Coordinate = [BESIDE_BOSS_TILE[0] - 4, BESIDE_BOSS_TILE[1] - 3];

type StrangleSnapshot = NonNullable<VardorvisState['strangle']>;

function createRun(seed: number): SimulationEngine {
  const inventory = createEmptyInventory();
  for (let slot = 0; slot < 4; slot++) inventory[slot] = { id: ANGLERFISH };
  const engine = new SimulationEngine({
    encounter: new VardorvisEncounter(seed),
    mechanics: { infiniteHealth: true },
    combatSeed: 42,
    startPos: BESIDE_BOSS_TILE,
    initialInventory: inventory,
  });
  engine.setEquipment({ weapon: 22325 }); // Scythe of vitur
  return engine;
}

function world(engine: SimulationEngine) {
  return engine['worldState'];
}

function player(engine: SimulationEngine) {
  const actor = world(engine).getPlayer();
  if (!actor) throw new TypeError('missing player');
  return actor;
}

function strangleOf(engine: SimulationEngine): StrangleSnapshot | null {
  const snapshot = engine.getEncounterSnapshot();
  if (snapshot.kind !== 'vardorvis') throw new TypeError('not a Vardorvis snapshot');
  return snapshot.state.strangle;
}

const pinnedHp = new WeakMap<SimulationEngine, number>();

/** Attacks until he wakes, then stops attacking and pins his health. Returns his first swing tick. */
function wakeAt(engine: SimulationEngine, hp: number): number {
  engine.setAttackTarget(VARDORVIS_ID);
  for (let guard = 0; guard < 30; guard++) {
    engine.advanceTick(BESIDE_BOSS_TILE);
    const boss = world(engine).getNpc(VARDORVIS_ID);
    const first = boss ? getVardorvisState(boss)?.firstActionTick : null;
    if (first !== null && first !== undefined) {
      engine.setAttackTarget(null);
      engine.setBossHp(hp);
      pinnedHp.set(engine, hp);
      return first;
    }
  }
  throw new Error('Vardorvis never woke');
}

interface Seen {
  /** Ticks his Strangle starts, from his Strangle start clip. */
  starts: number[];
  /** Ticks his melee clip plays. */
  swings: number[];
  /** Ticks a tendril wave spawns. */
  waves: number[];
  /** Ticks a melee hit of his lands on the player. */
  meleeHits: number[];
  visuals: { tick: number; event: EncounterVisualEvent }[];
  messages: { tick: number; text: string }[];
  /** The Strangle snapshot first seen on each open tick. */
  opened: { tick: number; strangle: StrangleSnapshot }[];
}

function emptySeen(): Seen {
  return { starts: [], swings: [], waves: [], meleeHits: [], visuals: [], messages: [], opened: [] };
}

/** Advances one tick toward `target`, pinning his health first, and records what happened. */
function step(engine: SimulationEngine, seen: Seen, target: Coordinate = BESIDE_BOSS_TILE): void {
  const hp = pinnedHp.get(engine);
  if (hp !== undefined && world(engine).getNpc(VARDORVIS_ID)?.alive) engine.setBossHp(hp);
  engine.advanceTick(target);
  const tick = engine.currentTick;
  for (const event of engine.getLastTickEvents()) {
    if (event.type === 'game_message') {
      const text = (event as unknown as { segments: { text: string }[] }).segments.map((s) => s.text).join('');
      seen.messages.push({ tick, text });
    }
    if (!isEncounterVisualEvent(event)) continue;
    seen.visuals.push({ tick, event });
    for (const cue of event.animations) {
      if (cue.actorId !== VARDORVIS_ID) continue;
      if (cue.clipId === STRANGLE_CLIPS.start) seen.starts.push(tick);
      if (cue.clipId === 'attack') seen.swings.push(tick);
    }
  }
  for (const npc of world(engine).getNpcs()) {
    if (npc.npcTypeId === VARDORVIS_NPC_IDS.tendril && npc.spawnTick === tick && !seen.waves.includes(tick)) {
      seen.waves.push(tick);
    }
  }
  for (const hit of engine.getDamageHistory()) {
    if (hit.tick === tick && hit.targetId === 'player' && hit.sourceNpcTypeId === VARDORVIS_NPC_IDS.boss) {
      if (!seen.meleeHits.includes(tick)) seen.meleeHits.push(tick);
    }
  }
  const strangle = strangleOf(engine);
  if (strangle && strangle.openTick === tick) seen.opened.push({ tick, strangle });
}

/** Wakes him at `hp` and steps until his Strangle opens; tries seeds from `seed` until one does within `limit` ticks. */
function untilOpen(hp = 1000, seed = 1, limit = 400) {
  for (let tries = 0; tries < 20; tries++) {
    const engine = createRun(seed + tries);
    wakeAt(engine, hp);
    const seen = emptySeen();
    while (engine.currentTick < limit && seen.opened.length === 0) step(engine, seen);
    if (seen.opened.length > 0) return { engine, seen, strangle: seen.opened[0].strangle };
  }
  throw new Error('No Strangle opened');
}

/** As {@link untilOpen}, for his `nth` Strangle of the run; the ones before it are cleared as soon as their spores take clicks. */
function untilNthOpen(nth: number, hp = 1000, seed = 1, limit = 600) {
  for (let tries = 0; tries < 20; tries++) {
    const engine = createRun(seed + tries);
    wakeAt(engine, hp);
    const seen = emptySeen();
    while (engine.currentTick < limit && seen.opened.length < nth) {
      const open = strangleOf(engine);
      if (open && open.resolvedTick === undefined) {
        open.spores.forEach((_, index) => {
          if (accepts(engine, index)) engine.queueInterfaceClick(STRANGLE_INTERFACE_ID, index);
        });
      }
      step(engine, seen);
    }
    if (seen.opened.length === nth) return { engine, seen, strangle: seen.opened[nth - 1].strangle };
  }
  throw new Error(`No Strangle ${nth} opened`);
}

function accepts(engine: SimulationEngine, component: number): boolean {
  return engine.acceptsEncounterInput({ kind: 'interfaceClick', interfaceId: STRANGLE_INTERFACE_ID, component });
}

function strangleHits(engine: SimulationEngine) {
  return engine.getDamageHistory().filter((hit) => hit.source === STRANGLE_DAMAGE_SOURCE);
}

/** Clicks every spore as a player would, on the first tick they take clicks (the tick after the open). */
function clickAll(engine: SimulationEngine, strangle: StrangleSnapshot, seen: Seen): void {
  while (engine.currentTick < strangle.openTick + SPORE_PRESS_AFTER_OPEN_TICKS) step(engine, seen);
  strangle.spores.forEach((_, index) => {
    expect(
      engine.acceptsEncounterInput({ kind: 'interfaceClick', interfaceId: STRANGLE_INTERFACE_ID, component: index }),
    ).toBe(true);
    engine.queueInterfaceClick(STRANGLE_INTERFACE_ID, index);
  });
}

describe('Strangle: recorded facts', () => {
  it('opens the interface 2 ticks after his entangle clip, for 4 ticks, with clicks landing in the 3 ticks after it opens', () => {
    for (const attempt of ATTEMPTS) {
      for (const strangle of VARDORVIS_STRANGLES[attempt]) {
        expect(strangle.open - strangle.animTick).toBe(STRANGLE_OPEN_AFTER_START_TICKS);
        // Every recorded Strangle resolved on the window's last tick and closed a tick later.
        expect(strangle.close - strangle.open).toBe(STRANGLE_WINDOW_TICKS + STRANGLE_CLOSE_AFTER_RESOLVE_TICKS);
        const inWindow = strangle.clicks.filter((tick) => tick <= strangle.open + STRANGLE_WINDOW_TICKS);
        expect(inWindow.length).toBeGreaterThanOrEqual(
          strangle.spores - (attempt === 'A1' && strangle.animTick === 155 ? 1 : 0),
        );
        expect(Math.min(...strangle.clicks)).toBeGreaterThan(strangle.open);
      }
    }
  });

  it('replaces the axe wave that was due before it, and the next wave comes 8 ticks after the entangle clip', () => {
    for (const attempt of ATTEMPTS) {
      const waves = VARDORVIS_AXE_WAVES[attempt].map((wave) => wave.tendrilTick);
      for (const { animTick } of VARDORVIS_STRANGLES[attempt]) {
        const before = Math.max(...waves.filter((tick) => tick < animTick));
        const after = Math.min(...waves.filter((tick) => tick > animTick));
        const replaced = before + AXE_WAVE_INTERVAL_TICKS;
        expect(after).toBe(animTick + AXES_RESUME_AFTER_STRANGLE_TICKS);
        // The entangle clip comes on his first swing at or after the replaced wave's tick.
        const swingsAfter = VARDORVIS_MELEE_SWINGS[attempt].filter((tick) => tick >= replaced);
        expect(swingsAfter[0]).toBeGreaterThan(animTick);
        const previousSwing = Math.max(...VARDORVIS_MELEE_SWINGS[attempt].filter((tick) => tick < animTick));
        expect(previousSwing).toBeLessThan(replaced);
        expect(animTick - previousSwing).toBe(VARDORVIS_ATTACK_SPEED);
      }
    }
  });

  it('keeps hitting through it: the entangle swing lands, then a swing 3 ticks later with no clip, then his melee 8 ticks after the entangle', () => {
    for (const attempt of ATTEMPTS) {
      const hits = VARDORVIS_PLAYER_HITS[attempt];
      for (const { animTick } of VARDORVIS_STRANGLES[attempt]) {
        expect(hits.some((hit) => hit.tick === animTick + 1)).toBe(true);
        expect(hits.some((hit) => hit.tick === animTick + STRANGLE_HIDDEN_SWING_TICKS + 1)).toBe(true);
        const next = VARDORVIS_MELEE_SWINGS[attempt].find((tick) => tick > animTick);
        // A2 168 is a dash, which delays his swing at 168 by one tick.
        expect([animTick + 8, animTick + 9]).toContain(next);
      }
    }
  });

  it('fails A1 for 31 through Protect from Melee, without healing him', () => {
    const failed = VARDORVIS_STRANGLES.A1[1];
    const hit = VARDORVIS_PLAYER_HITS.A1.find((entry) => entry.tick === failed.open + STRANGLE_WINDOW_TICKS);
    expect(hit?.amount).toBe(31);
    expect(hit?.prayers).toContain('PROTECT_FROM_MELEE');
    expect(hit?.amount).toBeLessThanOrEqual(STRANGLE_MAX_HIT);
    const after = failed.open + STRANGLE_WINDOW_TICKS;
    expect(VARDORVIS_HEALS.A1.filter((heal) => heal.tick === after || heal.tick === after + 1)).toEqual([]);
  });

  it('lays every recorded spore on its own cell of the 4 by 3 grid', () => {
    for (const attempt of ATTEMPTS) {
      for (const { layout } of VARDORVIS_STRANGLES[attempt]) {
        const cells = layout.map(([x, y]) => {
          const column = Math.floor((x - SPORE_GRID.x) / SPORE_GRID.columnPitch);
          const row = Math.floor((y - SPORE_GRID.y) / SPORE_GRID.rowPitch);
          expect(x - SPORE_GRID.x - column * SPORE_GRID.columnPitch).toBeLessThanOrEqual(SPORE_GRID.jitterX);
          expect(y - SPORE_GRID.y - row * SPORE_GRID.rowPitch).toBeLessThanOrEqual(SPORE_GRID.jitterY);
          expect(column).toBeGreaterThanOrEqual(0);
          expect(column).toBeLessThan(SPORE_GRID.columns);
          expect(row).toBeGreaterThanOrEqual(0);
          expect(row).toBeLessThan(SPORE_GRID.rows);
          return column * SPORE_GRID.rows + row;
        });
        expect(new Set(cells).size).toBe(cells.length);
      }
    }
  });
});

describe('Strangle: spores', () => {
  it('counts 4 spores, then 5, then 6 for every later Strangle', () => {
    expect([0, 1, 2, 3, 7].map(sporeCount)).toEqual([4, 5, 6, 6, 6]);
  });

  it('lays out spores inside the panel, each on its own grid cell, overlapping no more than the recorded layouts', () => {
    const random = mulberry32(7);
    for (let run = 0; run < 300; run++) {
      const count = 4 + (run % 3);
      const spores = layoutSpores(count, random);
      expect(spores).toHaveLength(count);
      for (const [x, y] of spores) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(x + SPORE_SIZE).toBeLessThanOrEqual(STRANGLE_PANEL.width);
        expect(y + SPORE_SIZE).toBeLessThanOrEqual(STRANGLE_PANEL.height);
      }
      // Boxes may overlap, as recorded (OQ 38), but only a neighbour's edge: never more than 12 of the 48 rows, and never sideways.
      for (let a = 0; a < spores.length; a++) {
        for (let b = a + 1; b < spores.length; b++) {
          const dx = Math.abs(spores[a][0] - spores[b][0]);
          const dy = Math.abs(spores[a][1] - spores[b][1]);
          if (dx < SPORE_SIZE) expect(dy).toBeGreaterThanOrEqual(SPORE_SIZE - 12);
          else expect(dx).toBeGreaterThanOrEqual(SPORE_SIZE);
        }
      }
    }
  });

  it('spreads its spores over every cell of the recorded grid', () => {
    const random = mulberry32(11);
    const cells = new Set<string>();
    for (let run = 0; run < 200; run++) {
      for (const [x, y] of layoutSpores(4, random)) {
        cells.add(
          `${Math.floor((x - SPORE_GRID.x) / SPORE_GRID.columnPitch)},${Math.floor((y - SPORE_GRID.y) / SPORE_GRID.rowPitch)}`,
        );
      }
    }
    expect(cells.size).toBe(SPORE_GRID.columns * SPORE_GRID.rows);
  });
});

describe('Strangle: choice', () => {
  it('never gives a wave to a Strangle at or above the start threshold, or right after one', () => {
    const always = () => 0;
    expect(waveGivesWayToStrangle(STRANGLE_START_HP, false, always)).toBe(false);
    expect(waveGivesWayToStrangle(1140, false, always)).toBe(false);
    expect(waveGivesWayToStrangle(STRANGLE_START_HP - 1, true, always)).toBe(false);
    expect(waveGivesWayToStrangle(STRANGLE_START_HP - 1, false, always)).toBe(true);
    expect(waveGivesWayToStrangle(STRANGLE_START_HP - 1, false, () => 1 / 8 - 1e-9)).toBe(true);
    expect(waveGivesWayToStrangle(STRANGLE_START_HP - 1, false, () => 1 / 8)).toBe(false);
  });

  it('starts no Strangle at 1,140 health or above', () => {
    for (const hp of [1140, STRANGLE_START_HP]) {
      // Some 25 waves, one in 8 of which would be a Strangle a hitpoint lower (`waveGivesWayToStrangle`, above).
      const engine = createRun(1);
      wakeAt(engine, hp);
      const seen = emptySeen();
      while (engine.currentTick < 200) step(engine, seen);
      expect(seen.starts).toEqual([]);
      expect(seen.opened).toEqual([]);
    }
  });

  it('never starts two in a row: an axe wave always comes between two Strangles', () => {
    let pairs = 0;
    // 480 attack slots of `specials.test.ts` ask the same of the picker; here it is his published Strangles.
    for (let seed = 1; seed <= 6 && pairs <= 5; seed++) {
      const engine = createRun(seed);
      wakeAt(engine, 1000);
      const seen = emptySeen();
      while (engine.currentTick < 900) step(engine, seen);
      for (let i = 1; i < seen.starts.length; i++) {
        pairs++;
        expect(seen.waves.some((tick) => tick > seen.starts[i - 1] && tick < seen.starts[i])).toBe(true);
      }
    }
    expect(pairs).toBeGreaterThan(5);
  });

  it('starts on his swing in place of the wave that was due, and the next wave comes 8 ticks later', () => {
    const { seen } = untilOpen();
    const start = seen.starts[0];
    const before = Math.max(...seen.waves.filter((tick) => tick < start));
    expect(start).toBeGreaterThanOrEqual(before + AXE_WAVE_INTERVAL_TICKS);
    expect(start).toBeLessThan(before + AXE_WAVE_INTERVAL_TICKS + VARDORVIS_ATTACK_SPEED);
    expect(seen.opened[0].tick).toBe(start + STRANGLE_OPEN_AFTER_START_TICKS);
  });
});

describe('Strangle: in the fight', () => {
  it('opens 2 ticks after his entangle clip with 4, then 5, then 6 spores', () => {
    const engine = createRun(3);
    wakeAt(engine, 1000);
    const seen = emptySeen();
    while (engine.currentTick < 1500 && seen.opened.length < 3) {
      const strangle = strangleOf(engine);
      if (strangle && strangle.openTick === engine.currentTick) clickAll(engine, strangle, seen);
      step(engine, seen);
    }
    expect(seen.opened.map((entry) => entry.strangle.spores.length)).toEqual([4, 5, 6]);
    seen.opened.forEach((entry, index) => {
      expect(entry.tick).toBe(seen.starts[index] + STRANGLE_OPEN_AFTER_START_TICKS);
      expect(entry.strangle.spores.every((spore) => spore.destroyedCycle === null)).toBe(true);
    });
    const opens = seen.messages.filter((message) => message.text === STRANGLE_MESSAGES.start).map((m) => m.tick);
    expect(opens).toEqual(seen.opened.map((entry) => entry.tick));
  });

  it('pauses the axe waves from the wave it replaced until 8 ticks after it starts', () => {
    const { engine, seen } = untilOpen();
    const start = seen.starts[0];
    while (engine.currentTick < start + AXES_RESUME_AFTER_STRANGLE_TICKS) step(engine, seen);
    const before = Math.max(...seen.waves.filter((tick) => tick < start));
    expect(seen.waves.filter((tick) => tick > before)).toEqual([start + AXES_RESUME_AFTER_STRANGLE_TICKS]);
  });

  it('frees the player with no damage when every spore is clicked within 3 ticks', () => {
    const { engine, seen, strangle } = untilOpen();
    // Left out until it resolves, so a snapshot recorded before the field existed still matches a reconstruction.
    expect(strangleOf(engine)).not.toHaveProperty('resolvedTick');
    clickAll(engine, strangle, seen);
    step(engine, seen);
    const destroyed = strangleOf(engine);
    expect(destroyed?.resolvedTick).toBe(engine.currentTick);
    expect(destroyed?.spores.every((spore) => spore.destroyedCycle === engine.currentTick * 30)).toBe(true);
    const escaped = engine.currentTick;
    expect(escaped).toBe(strangle.openTick + 2);
    expect(seen.messages.some((m) => m.tick === escaped && m.text === STRANGLE_MESSAGES.escape)).toBe(true);
    step(engine, seen);
    expect(strangleOf(engine)).toBeNull();
    expect(engine.currentTick).toBe(escaped + STRANGLE_CLOSE_AFTER_RESOLVE_TICKS);
    while (engine.currentTick < strangle.openTick + 8) step(engine, seen);
    expect(strangleHits(engine)).toEqual([]);
    // Free from the tick after the escape.
    const before = [...player(engine).position];
    step(engine, seen, FAR_TILE);
    expect(player(engine).position).not.toEqual(before);
  });

  it('sends the start as a red game message and the escape as a green spam message, as all 9 of each in the packet logs', () => {
    const { engine, seen, strangle } = untilOpen();
    const sent = (text: string) =>
      engine
        .getLastTickEvents()
        .filter(
          (event) =>
            event.type === 'game_message' &&
            (event as { segments: readonly { text: string }[] }).segments.some((segment) => segment.text === text),
        );
    expect(sent(STRANGLE_MESSAGES.start)).toEqual([
      expect.objectContaining({
        kind: 'game',
        segments: [{ text: STRANGLE_MESSAGES.start, color: CHAT_HIGHLIGHT_COLORS.red }],
      }),
    ]);
    clickAll(engine, strangle, seen);
    step(engine, seen);
    expect(sent(STRANGLE_MESSAGES.escape)).toEqual([
      expect.objectContaining({
        kind: 'spam',
        segments: [{ text: STRANGLE_MESSAGES.escape, color: CHAT_HIGHLIGHT_COLORS.green }],
      }),
    ]);
  });

  it('accepts a click on a spore over the window, one at a time, and clears on the last', () => {
    const { engine, seen, strangle } = untilOpen();
    const count = strangle.spores.length;
    step(engine, seen);
    for (let index = 0; index < count; index++) {
      expect(accepts(engine, index)).toBe(true);
      engine.queueInterfaceClick(STRANGLE_INTERFACE_ID, index);
      if (index === 1 || index === count - 1) step(engine, seen);
    }
    expect(engine.currentTick).toBe(strangle.openTick + 3);
    expect(seen.messages.some((m) => m.text === STRANGLE_MESSAGES.escape)).toBe(true);
    expect(strangleHits(engine)).toEqual([]);
  });

  it('deals up to 40 to a player who misses a spore, when the window ends, and does not heal him', () => {
    const totals: number[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const { engine, seen, strangle } = untilOpen(1000, seed * 50);
      engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMelee });
      for (let index = 1; index < strangle.spores.length; index++)
        engine.queueInterfaceClick(STRANGLE_INTERFACE_ID, index);
      const healTicks: number[] = [];
      const watchHeals = () => {
        for (const event of engine.getLastTickEvents()) {
          if (event.type === 'hitsplat_spawned' && event.targetId === VARDORVIS_ID && event.hitsplatType === 'heal') {
            healTicks.push(engine.currentTick);
          }
        }
      };
      while (engine.currentTick < strangle.openTick + STRANGLE_WINDOW_TICKS - 1) step(engine, seen);
      expect(strangleHits(engine)).toEqual([]);
      step(engine, seen);
      watchHeals();
      const hits = strangleHits(engine);
      expect(hits).toHaveLength(1);
      expect(hits[0].tick).toBe(strangle.openTick + STRANGLE_WINDOW_TICKS);
      expect(hits[0].effectiveDamage).toBeLessThanOrEqual(STRANGLE_MAX_HIT);
      expect(hits[0].effectiveDamage).toBeGreaterThanOrEqual(0);
      totals.push(hits[0].effectiveDamage);
      expect(seen.messages.some((m) => m.tick === hits[0].tick && m.text === STRANGLE_MESSAGES.fail)).toBe(true);
      // None of his melee lands on these two ticks, so any heal would be the Strangle's.
      step(engine, seen);
      watchHeals();
      expect(healTicks).toEqual([]);
      expect(strangleOf(engine)).toBeNull();
    }
    // Rolled, not fixed, and through Protect from Melee.
    expect(new Set(totals).size).toBeGreaterThan(3);
    expect(Math.max(...totals)).toBeGreaterThan(20);
  });

  it('keeps the player from walking while it is open, but lets them pray, eat and attack', () => {
    const { engine, seen, strangle } = untilOpen();
    const held = [...player(engine).position];
    step(engine, seen, FAR_TILE);
    expect(player(engine).position).toEqual(held);
    player(engine).vitals.hp = 50;
    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMagic });
    engine.applyAction({ type: 'itemAction', inventoryIndex: 0 });
    step(engine, seen, FAR_TILE);
    expect(player(engine).position).toEqual(held);
    expect(player(engine).activePrayer).toBe(PrayerType.ProtectMagic);
    expect(player(engine).vitals.hp).toBeGreaterThan(50);
    expect(engine.getState().inventory[0]).toBeNull();
    expect(engine.currentTick).toBeLessThan(strangle.openTick + STRANGLE_WINDOW_TICKS);
    // He is next to the player, so an attack starts without a step.
    engine.setAttackTarget(VARDORVIS_ID);
    let attacked = false;
    while (engine.currentTick < strangle.openTick + STRANGLE_WINDOW_TICKS) {
      step(engine, seen, held as Coordinate);
      attacked ||= engine
        .getLastTickEvents()
        .some((event) => event.type === 'attack_started' && event.sourceId === 'player');
      expect(player(engine).position).toEqual(held);
    }
    expect(attacked).toBe(true);
  });

  it('ignores a click on a spore once it has resolved', () => {
    const { engine, seen, strangle } = untilOpen();
    clickAll(engine, strangle, seen);
    step(engine, seen);
    expect(
      engine.acceptsEncounterInput({ kind: 'interfaceClick', interfaceId: STRANGLE_INTERFACE_ID, component: 0 }),
    ).toBe(false);
    // Forced through anyway, it changes nothing.
    engine.queueInterfaceClick(STRANGLE_INTERFACE_ID, 0);
    const before = strangleOf(engine);
    step(engine, seen);
    expect(strangleOf(engine)).toBeNull();
    expect(before?.spores.every((spore) => spore.destroyedCycle !== null)).toBe(true);
    expect(strangleHits(engine)).toEqual([]);
    // And a failed one takes no clicks either.
    const failed = untilOpen(1000, 200);
    while (failed.engine.currentTick < failed.strangle.openTick + STRANGLE_WINDOW_TICKS)
      step(failed.engine, failed.seen);
    expect(
      failed.engine.acceptsEncounterInput({ kind: 'interfaceClick', interfaceId: STRANGLE_INTERFACE_ID, component: 0 }),
    ).toBe(false);
  });

  it('takes no click before it opens, on another interface or past its spores', () => {
    const { engine } = untilOpen();
    const accepts = (interfaceId: string, component: number) =>
      engine.acceptsEncounterInput({ kind: 'interfaceClick', interfaceId, component });
    expect(accepts('other', 0)).toBe(false);
    expect(accepts(STRANGLE_INTERFACE_ID, 99)).toBe(false);
    expect(accepts(STRANGLE_INTERFACE_ID, -1)).toBe(false);
    expect(
      createRun(1).acceptsEncounterInput({ kind: 'interfaceClick', interfaceId: STRANGLE_INTERFACE_ID, component: 0 }),
    ).toBe(false);
  });

  it('closes with no damage and lifts the bind when he dies mid-Strangle', () => {
    const { engine, seen, strangle } = untilOpen();
    pinnedHp.delete(engine);
    engine.setBossHp(0);
    step(engine, seen, FAR_TILE);
    expect(strangleOf(engine)).toBeNull();
    const before = [...player(engine).position];
    step(engine, seen, FAR_TILE);
    expect(player(engine).position).not.toEqual(before);
    while (engine.currentTick < strangle.openTick + 6 && engine.canAdvance()) step(engine, seen, FAR_TILE);
    expect(strangleHits(engine)).toEqual([]);
  });

  it('closes with no damage and lifts the bind when the run restarts mid-Strangle', () => {
    const { engine } = untilOpen();
    engine.reset();
    expect(strangleOf(engine)).toBeNull();
    const seen = emptySeen();
    const before = [...player(engine).position];
    step(engine, seen, FAR_TILE);
    expect(player(engine).position).not.toEqual(before);
    for (let tick = 0; tick < 8; tick++) step(engine, seen, FAR_TILE);
    expect(strangleHits(engine)).toEqual([]);
    expect(seen.opened).toEqual([]);
  });

  it('swings through it as recorded: the entangle swing, a swing 3 ticks later with no clip, then his melee clip 8 ticks after the entangle', () => {
    const { engine, seen } = untilOpen();
    const start = seen.starts[0];
    while (engine.currentTick < start + 10) step(engine, seen);
    // His melee resolves on the swing tick here; the client shows the splat a tick later, as recorded.
    expect(seen.meleeHits.filter((tick) => tick >= start && tick <= start + 8)).toEqual([
      start,
      start + STRANGLE_HIDDEN_SWING_TICKS,
      start + 8,
    ]);
    expect(seen.swings.filter((tick) => tick > start && tick <= start + 8)).toEqual([start + 8]);
  });

  it('holds him in place while it runs', () => {
    const { engine, seen, strangle } = untilOpen();
    const boss = world(engine).getNpc(VARDORVIS_ID);
    const spot = [...(boss?.position ?? [])];
    // Walk away: bound, the player stays, and he has no reason to move; but he must not chase either way.
    while (engine.currentTick < strangle.openTick + STRANGLE_WINDOW_TICKS) {
      step(engine, seen, FAR_TILE);
      expect(world(engine).getNpc(VARDORVIS_ID)?.position).toEqual(spot);
    }
  });

  it('plays his entangle, hold and release clips and the tendrils on the player', () => {
    const { engine, seen, strangle } = untilOpen();
    clickAll(engine, strangle, seen);
    step(engine, seen);
    step(engine, seen);
    const clipsAt = (tick: number) =>
      seen.visuals
        .filter((entry) => entry.tick === tick)
        .flatMap((entry) => entry.event.animations)
        .filter((cue) => cue.actorId === VARDORVIS_ID)
        .map((cue) => cue.clipId);
    const graphicsAt = (tick: number) =>
      seen.visuals
        .filter((entry) => entry.tick === tick)
        .flatMap((entry) => entry.event.graphics)
        .filter((cue) => cue.target.kind === 'attached' && cue.target.actorId === 'player')
        .map((cue) => cue.spotAnimId);
    const open = strangle.openTick;
    expect(clipsAt(open - STRANGLE_OPEN_AFTER_START_TICKS)).toEqual([STRANGLE_CLIPS.start]);
    expect(clipsAt(open)).toEqual([STRANGLE_CLIPS.hold]);
    expect(graphicsAt(open)).toEqual([STRANGLE_PLAYER_SPOTANIMS.entangle]);
    expect(clipsAt(open + 1)).toEqual([STRANGLE_CLIPS.hold]);
    expect(graphicsAt(open + 1)).toEqual([STRANGLE_PLAYER_SPOTANIMS.hold]);
    expect(clipsAt(open + 2)).toEqual([STRANGLE_CLIPS.end]);
    expect(graphicsAt(open + 2)).toEqual([STRANGLE_PLAYER_SPOTANIMS.release]);
  });
});

describe('Strangle: how fast it can be cleared', () => {
  // The display tick of a press: tick i since the open is shown from the tick record at ticks[i - 1].
  const shownTick = (ticks: readonly number[], cycle: number) => ticks.filter((at) => at <= cycle).length;

  it('took no recorded Destroy on the open tick, and the open-tick Attacks inside a spore came from a menu, not through it', () => {
    for (const click of SPORE_BOX_SCENE_CLICKS) {
      expect(click.cycle, click.name).toBeLessThan(30);
      expect(click.option, click.name).toBe('Attack');
    }
    const timelines = STRANGLE_DESTROY_TIMELINES;
    expect(timelines).toHaveLength(18);
    for (const { name, ticks, presses } of timelines) {
      for (const [cycle] of presses) expect(shownTick(ticks, cycle), `${name} +${cycle}`).toBeGreaterThanOrEqual(1);
    }
  });

  it('cleared every spore the server reached on the first tick record at least 5 cycles after its press, with no cap per tick', () => {
    let mostOnOneTick = 0;
    let fastestEscape = Number.POSITIVE_INFINITY;
    for (const { name, ticks, presses, resolved, escaped } of STRANGLE_DESTROY_TIMELINES) {
      const perTick = new Map<number, number>();
      for (const [cycle, , landed] of presses) {
        if (landed === null) continue;
        // The press's own latency: the next tick record if it came 5 or more cycles later, else the one after.
        expect(landed, `${name} +${cycle}`).toBe(ticks.findIndex((at) => at - cycle >= 5) + 1);
        expect(landed, `${name} +${cycle}`).toBeGreaterThanOrEqual(SPORE_PRESS_AFTER_OPEN_TICKS + 1);
        perTick.set(landed, (perTick.get(landed) ?? 0) + 1);
      }
      mostOnOneTick = Math.max(mostOnOneTick, ...perTick.values());
      if (escaped) {
        // The escape is on the tick the last spore cleared.
        expect(resolved, name).toBe(Math.max(...perTick.keys()));
        fastestEscape = Math.min(fastestEscape, resolved);
      }
    }
    expect(mostOnOneTick).toBe(3);
    // No recorded player escaped sooner than open + 3, though the rule allows open + 2.
    expect(fastestEscape).toBe(3);
  });

  it('takes no click on the open tick, so the fastest clicking possible clears it on open + 2, never sooner', () => {
    for (const nth of [1, 2, 3]) {
      const { engine, seen, strangle } = untilNthOpen(nth);
      expect(engine.currentTick).toBe(strangle.openTick);
      const clicked: number[] = [];
      // Every spore that takes a click is clicked, on every tick from the open.
      while (strangleOf(engine)?.resolvedTick === undefined) {
        const open = strangleOf(engine);
        open?.spores.forEach((_, index) => {
          const taken = accepts(engine, index);
          if (engine.currentTick === strangle.openTick) expect(taken).toBe(false);
          if (taken) {
            clicked.push(engine.currentTick);
            engine.queueInterfaceClick(STRANGLE_INTERFACE_ID, index);
          }
        });
        step(engine, seen);
      }
      expect(Math.min(...clicked)).toBe(strangle.openTick + SPORE_PRESS_AFTER_OPEN_TICKS);
      const resolved = strangleOf(engine);
      expect(resolved?.resolvedTick).toBe(strangle.openTick + 2);
      for (const spore of resolved?.spores ?? []) expect(spore.destroyedCycle).toBe((strangle.openTick + 2) * 30);
      expect(seen.messages.some((m) => m.tick === strangle.openTick + 2 && m.text === STRANGLE_MESSAGES.escape)).toBe(
        true,
      );
    }
  });

  it('gives each recorded Awakened click timeline its recorded destroys and result', () => {
    const awakened = STRANGLE_DESTROY_TIMELINES.filter(({ name }) => name.startsWith('A'));
    expect(awakened.map(({ name }) => name)).toEqual(['A1 17359', 'A1 18889', 'A2 33633', 'A2 35884']);
    for (const { name, spores, ticks, presses, resolved, escaped } of awakened) {
      const { engine, seen, strangle } = untilNthOpen(spores === 4 ? 1 : 2);
      expect(strangle.spores, name).toHaveLength(spores);
      const open = strangle.openTick;
      // Each click is sent on the tick before the one it landed on: the recording's latency stands in for the sim's input lag. A press that never cleared a spore is sent on the tick it was shown.
      const sends = presses.map(([cycle, component, landed]) => ({
        tick: open + (landed === null ? shownTick(ticks, cycle) : landed - 1),
        spore: component - (12 - spores),
        landed,
      }));
      const destroyed = new Map<number, number>();
      let resolvedTick: number | undefined;
      while (engine.currentTick < open + STRANGLE_WINDOW_TICKS + 1) {
        for (const send of sends) {
          if (send.tick !== engine.currentTick) continue;
          const taken = accepts(engine, send.spore);
          if (send.landed !== null) expect(taken, `${name} spore ${send.spore}`).toBe(true);
          if (taken) engine.queueInterfaceClick(STRANGLE_INTERFACE_ID, send.spore);
        }
        step(engine, seen);
        const now = strangleOf(engine);
        now?.spores.forEach((spore, index) => {
          if (spore.destroyedCycle !== null && !destroyed.has(index))
            destroyed.set(index, spore.destroyedCycle / 30 - open);
        });
        resolvedTick ??= now?.resolvedTick;
      }
      const recorded = new Map(sends.filter((send) => send.landed !== null).map((send) => [send.spore, send.landed]));
      expect(destroyed, name).toEqual(recorded);
      expect(resolvedTick, name).toBe(open + resolved);
      const message = escaped ? STRANGLE_MESSAGES.escape : STRANGLE_MESSAGES.fail;
      expect(
        seen.messages.some((m) => m.tick === open + resolved && m.text === message),
        name,
      ).toBe(true);
    }
  });
});

describe('Strangle: the game view behind it', () => {
  it('blocks the game view from the open until the interface closes, through the presentation row', () => {
    const { engine, seen, strangle } = untilOpen();
    const blocked = () => encounterInterfaceBlocksGameView(engine.getEncounterSnapshot());
    const ticks: number[] = [];
    if (blocked()) ticks.push(engine.currentTick);
    clickAll(engine, strangle, seen);
    while (engine.currentTick < strangle.openTick + 6) {
      if (blocked()) ticks.push(engine.currentTick);
      step(engine, seen);
    }
    // Cleared on open + 2, closed a tick later.
    expect(ticks).toEqual([strangle.openTick, strangle.openTick + 1, strangle.openTick + 2]);
    expect(createRun(1).getEncounterSnapshot().kind).toBe('vardorvis');
    expect(encounterInterfaceBlocksGameView(createRun(1).getEncounterSnapshot())).toBe(false);
  });

  it("takes the ordinary attack action during it, the one a pre-opened menu's Attack sends, on the attack cooldown as usual", () => {
    const { engine, seen, strangle } = untilOpen();
    const attacks: number[] = [];
    const advance = () => {
      step(engine, seen);
      if (engine.getLastTickEvents().some((event) => event.type === 'attack_started' && event.sourceId === 'player'))
        attacks.push(engine.currentTick);
    };
    // The menu's Attack, chosen on the open tick, is the ordinary attack action; his cooldown is long over, so it swings at once.
    engine.applyAction({ type: 'attackTarget', targetId: VARDORVIS_ID });
    while (attacks.length === 0) advance();
    const first = attacks[0];
    expect(first).toBe(strangle.openTick + 1);
    // Chosen again from a menu a tick later, it waits for the weapon's cooldown rather than swinging at once.
    engine.setAttackTarget(null);
    advance();
    engine.applyAction({ type: 'attackTarget', targetId: VARDORVIS_ID });
    expect(engine.currentTick).toBeLessThan(strangle.openTick + STRANGLE_WINDOW_TICKS);
    const speed = engine.getPlayerAttackSpeed('player');
    while (engine.currentTick < first + 2 * speed) advance();
    expect(attacks).toEqual([first, first + speed, first + 2 * speed]);
  });
});
