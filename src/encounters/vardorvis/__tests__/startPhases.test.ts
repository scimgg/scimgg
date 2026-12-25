import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { isArenaFootprintWalkable } from '../../../core/npcMovementCollision';
import { ReplayRecorder } from '../../../core/ReplayRecorder';
import { type EngineAction, SimulationEngine } from '../../../core/SimulationEngine';
import { AXE_WAVE_INTERVAL_TICKS, FIRST_AXE_WAVE_AFTER_SWING_TICKS } from '../../../npcs/vardorvis/axe';
import { HEAD_PAIR_HP, HEAD_START_HP } from '../../../npcs/vardorvis/head';
import {
  createVardorvis,
  getVardorvisState,
  scaledVardorvisLevels,
  VARDORVIS_AWAKENED_MAX_HP,
  VARDORVIS_FIRST_SWING_AFTER_HIT_TICKS,
  VARDORVIS_ID,
} from '../../../npcs/vardorvis/vardorvis';
import { diffResumableState } from '../../../replay/resumableState';
import { type Coordinate, PrayerType } from '../../../types/simulation';
import { VARDORVIS_START_PHASE_KEY, VARDORVIS_STRANGLE_KEY } from '../../../types/vardorvis';
import { createSimulationEngineFromRunConfig, reconstructReplayPrefix } from '../../simulationEngineFactory';
import { BESIDE_BOSS_TILE } from '../arena';
import { VARDORVIS_NPC_IDS } from '../constants';
import { VARDORVIS_CONTROLS, VARDORVIS_START_PHASES, vardorvisStartHp } from '../controls';
import type { VardorvisState } from '../snapshot';
import { ENRAGE_BELOW_HP } from '../specials';
import { DASH_CLIP } from '../spikes';
import { STRANGLE_DAMAGE_SOURCE, STRANGLE_INTERFACE_ID } from '../strangle';
import { EXIT_ROCK, TENDRIL_WALL, TENDRIL_WALL_FALL_AFTER_KILL_TICKS } from '../tendrilWall';
import { VardorvisEncounter } from '../VardorvisEncounter';

let arena = getArenaConfig();
let allowUnbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  arena = getArenaConfig();
  allowUnbounded = getArenaAllowUnboundedFallback();
});
afterEach(() => {
  setArenaConfig(arena, allowUnbounded);
});

type Phase = (typeof VARDORVIS_START_PHASES)[number]['value'];

function createRun(phase: string, seed = 71): SimulationEngine {
  const engine = new SimulationEngine({
    encounter: new VardorvisEncounter(seed),
    mechanics: { infiniteHealth: true, [VARDORVIS_START_PHASE_KEY]: phase },
    combatSeed: 42,
    startPos: BESIDE_BOSS_TILE,
  });
  engine.setEquipment({ weapon: 22325 }); // Scythe of vitur
  return engine;
}

function world(engine: SimulationEngine) {
  return engine['worldState'];
}

function boss(engine: SimulationEngine) {
  const npc = world(engine).getNpc(VARDORVIS_ID);
  if (!npc) throw new Error('Vardorvis is missing');
  return npc;
}

/** Attacks until he wakes, then stops attacking. Returns the tick of his first swing and of the hit that woke him. */
function wake(engine: SimulationEngine): { swing: number; hitTick: number } {
  engine.setAttackTarget(VARDORVIS_ID);
  for (let guard = 0; guard < 30; guard++) {
    engine.advanceTick(BESIDE_BOSS_TILE);
    const first = getVardorvisState(boss(engine))?.firstActionTick;
    if (first !== null && first !== undefined) {
      engine.setAttackTarget(null);
      return { swing: first, hitTick: engine.currentTick };
    }
  }
  throw new Error('Vardorvis never woke');
}

/**
 * Tendril and head spawns per tick, while standing on the start tile, until `endTick`. `pinHp` sets his health again before each tick: his heals off the player, however small through Protect from Melee, would otherwise lift a start one below its threshold back over it.
 */
function watchSpawns(engine: SimulationEngine, endTick: number, pinHp?: number) {
  const seen = new Set<string>();
  const tendrils = new Map<number, number>();
  const heads = new Map<number, number>();
  while (engine.currentTick < endTick) {
    if (pinHp !== undefined) engine.setBossHp(pinHp);
    engine.advanceTick(BESIDE_BOSS_TILE);
    const tick = engine.currentTick;
    for (const npc of world(engine).getNpcs()) {
      if (seen.has(npc.id)) continue;
      seen.add(npc.id);
      const counts =
        npc.npcTypeId === VARDORVIS_NPC_IDS.tendril
          ? tendrils
          : npc.npcTypeId === VARDORVIS_NPC_IDS.head
            ? heads
            : null;
      counts?.set(tick, (counts.get(tick) ?? 0) + 1);
    }
  }
  return { tendrils, heads };
}

describe('Awakened Vardorvis start phases', () => {
  it('derives each phase health from the fight thresholds', () => {
    expect(VARDORVIS_START_PHASES.map(({ value, label, hp }) => ({ value, label, hp }))).toEqual([
      { value: 'full', label: 'Full', hp: VARDORVIS_AWAKENED_MAX_HP },
      { value: 'heads', label: 'Heads', hp: HEAD_START_HP - 1 },
      { value: 'pairs', label: 'Pairs', hp: HEAD_PAIR_HP - 1 },
      { value: 'enrage', label: 'Enrage', hp: ENRAGE_BELOW_HP - 1 },
    ]);
    expect(VARDORVIS_START_PHASES.map(({ hp }) => hp)).toEqual([1400, 1133, 699, 279]);
  });

  it('offers the phases as the start screen choice and the practice presets', () => {
    expect(VARDORVIS_CONTROLS.defaultMechanicsConfig[VARDORVIS_START_PHASE_KEY]).toBe('full');
    const toggle = VARDORVIS_CONTROLS.mechanicsToggles.find(({ key }) => key === VARDORVIS_START_PHASE_KEY);
    expect(toggle).toMatchObject({ label: 'Start at', setup: true });
    expect(toggle?.choices?.map(({ value }) => value)).toEqual(['full', 'heads', 'pairs', 'enrage']);
    expect(VARDORVIS_CONTROLS.bossHpPresets).toEqual(VARDORVIS_START_PHASES.map(({ label, hp }) => ({ label, hp })));
  });

  it('reads a phase, an HP percent, or falls back to full health', () => {
    expect(vardorvisStartHp('enrage')).toBe(279);
    expect(vardorvisStartHp('25%')).toBe(350);
    expect(vardorvisStartHp('1%')).toBe(14);
    expect(vardorvisStartHp('100%')).toBe(1400);
    for (const bad of [undefined, null, '', 'bogus', '0%', '101%', '2.5%', 7, true]) {
      expect(vardorvisStartHp(bad)).toBe(VARDORVIS_AWAKENED_MAX_HP);
    }
  });

  it.each(
    VARDORVIS_START_PHASES.map(({ value, hp }) => [value, hp] as const),
  )('opens %s at %i health with his levels scaled to it, waiting to be attacked', (phase, hp) => {
    const engine = createRun(phase);
    const npc = boss(engine);
    expect(npc.vitals).toEqual({ hp, maxHp: VARDORVIS_AWAKENED_MAX_HP });
    const { strength, defence } = scaledVardorvisLevels(hp);
    expect(npc.formulaStats?.levels).toMatchObject({ strength, defence });
    expect(getVardorvisState(npc)?.firstActionTick).toBeNull();
    // Untouched, he never wakes, so no wave comes.
    const { tendrils } = watchSpawns(engine, 40);
    expect(tendrils.size).toBe(0);
    expect(getVardorvisState(boss(engine))?.firstActionTick).toBeNull();
  });

  it('keeps the recorded opening: first swing one tick after his first hit, first wave 8 ticks after that', () => {
    const engine = createRun('enrage');
    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMelee });
    const { swing, hitTick } = wake(engine);
    expect(swing).toBe(hitTick + VARDORVIS_FIRST_SWING_AFTER_HIT_TICKS);
    expect(engine.getEncounterSnapshot()).toMatchObject({
      state: { nextAxeWaveTick: null },
    });
    engine.advanceTick(BESIDE_BOSS_TILE);
    const snapshot = engine.getEncounterSnapshot();
    expect(snapshot?.kind === 'vardorvis' && snapshot.state.nextAxeWaveTick).toBe(
      swing + FIRST_AXE_WAVE_AFTER_SWING_TICKS,
    );
  });

  it('applies a phase picked at tick zero, as the start screen does before the run starts', () => {
    const engine = createRun('full');
    engine.setMechanicsConfig({ infiniteHealth: true, [VARDORVIS_START_PHASE_KEY]: 'pairs' });
    expect(boss(engine).vitals.hp).toBe(699);
    engine.setMechanicsConfig({ infiniteHealth: true, [VARDORVIS_START_PHASE_KEY]: '25%' });
    expect(boss(engine).vitals.hp).toBe(350);
    expect(boss(engine).formulaStats?.levels.strength).toBe(scaledVardorvisLevels(350).strength);
  });

  it('throws three or four axes on every wave of an enrage start, the first included, never the two of a fresh fight', () => {
    for (const seed of [71, 72, 73, 74, 75, 76]) {
      const engine = createRun('enrage', seed);
      engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMelee });
      wake(engine);
      const { tendrils } = watchSpawns(engine, 120, vardorvisStartHp('enrage'));
      expect(tendrils.size, `seed ${seed}`).toBeGreaterThan(0);
      for (const [tick, count] of tendrils) expect([3, 4], `seed ${seed} wave ${tick}`).toContain(count);
    }
  });

  it('opens an enrage start with the first head pair on his first swing and pairs on nearly every swing after it', () => {
    for (const seed of [71, 72, 73]) {
      const engine = createRun('enrage', seed);
      engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMelee });
      const { swing } = wake(engine);
      const end = swing + 40;
      const { heads } = watchSpawns(engine, end, vardorvisStartHp('enrage'));
      // His first swing is his first below 1,134, so it carries the first volley, though not yet enraged; from his next attack a pair rides each swing on a draw of 8/9. A pair launched on the last tick watched has its second head after it.
      expect([heads.get(swing), heads.get(swing + 1)], `seed ${seed}`).toEqual([1, 1]);
      const ticks = [...heads.keys()].sort((a, b) => a - b);
      expect(ticks.length, `seed ${seed}`).toBeGreaterThanOrEqual(5);
      for (const tick of ticks.slice(1).filter((tick) => tick < end))
        expect(heads.has(tick + 1) || heads.has(tick - 1), `seed ${seed} ${tick}`).toBe(true);
    }
  });

  it('throws three or four axes from the first wave of a heads start, as he has taken over 20 damage', () => {
    for (const seed of [71, 72, 73, 74]) {
      const engine = createRun('heads', seed);
      engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMelee });
      wake(engine);
      const { tendrils } = watchSpawns(engine, 60, vardorvisStartHp('heads'));
      expect(tendrils.size, `seed ${seed}`).toBeGreaterThan(0);
      for (const count of tendrils.values()) expect([3, 4]).toContain(count);
    }
  });

  it('sends heads from the first waves of a heads start, singles above 700 and pairs below it', () => {
    const cases: [Phase, number][] = [
      ['heads', 1],
      ['pairs', 2],
      ['enrage', 2],
    ];
    for (const [phase, perVolley] of cases) {
      for (const seed of [71, 72, 73, 74]) {
        const engine = createRun(phase, seed);
        engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMelee });
        const { swing } = wake(engine);
        // His first swing below 1,134 carries the first volley.
        const { heads } = watchSpawns(engine, swing + FIRST_AXE_WAVE_AFTER_SWING_TICKS + 30, vardorvisStartHp(phase));
        expect(heads.size, `${phase} seed ${seed}`).toBeGreaterThan(0);
        const ticks = [...heads.keys()].sort((a, b) => a - b);
        if (perVolley === 1) {
          expect([...heads.values()].every((count) => count === 1)).toBe(true);
          expect(ticks.every((tick, i) => i === 0 || tick - ticks[i - 1] > 1)).toBe(true);
        } else {
          expect(ticks[1], `${phase} seed ${seed}`).toBe(ticks[0] + 1);
        }
      }
    }
  });

  it('sends no head and no Strangle from a full start before he drops below 1,134', () => {
    const engine = createRun('full');
    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMelee });
    wake(engine);
    const { heads } = watchSpawns(engine, 120);
    expect(boss(engine).vitals.hp).toBeGreaterThanOrEqual(HEAD_START_HP);
    expect(heads.size).toBe(0);
  });

  it.each(
    VARDORVIS_START_PHASES.map(({ value }) => value),
  )('reproduces the first 200 ticks of a %s start from a fixed seed', (phase) => {
    const trace = () => {
      const engine = createRun(phase, 4242);
      engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMelee });
      engine.setAttackTarget(VARDORVIS_ID);
      const lines: string[] = [];
      while (engine.currentTick < 200) {
        engine.advanceTick(BESIDE_BOSS_TILE);
        const state = engine.getState();
        lines.push(
          JSON.stringify([
            engine.currentTick,
            state.playerHP,
            state.npcs.map(({ id, position, hp }) => [id, position, hp]),
            engine.getEncounterSnapshot(),
          ]),
        );
      }
      return lines;
    };
    const first = trace();
    expect(first).toHaveLength(200);
    expect(trace()).toEqual(first);
  });

  it('rescales his levels when a practice preset sets his health', () => {
    const engine = createRun('full');
    engine.applyBossHpPreset(279);
    const npc = boss(engine);
    expect(npc.vitals.hp).toBe(279);
    const { strength, defence } = scaledVardorvisLevels(279);
    expect(npc.formulaStats?.levels).toMatchObject({ strength, defence });
  });
});

const HP = Object.fromEntries(VARDORVIS_START_PHASES.map(({ value, hp }) => [value, hp])) as Record<Phase, number>;
const FAR_TILE: Coordinate = [BESIDE_BOSS_TILE[0] - 4, BESIDE_BOSS_TILE[1] - 3];

/** The encounter's fields a phase jump keeps; every other one must read as in a new run. */
const RUN_FIELDS: ReadonlySet<string> = new Set([
  'arena',
  'arenaBase',
  'axeRandom',
  'cueCutBeforeTick',
  'encounterSeed',
  'headRandom',
  'outcome',
  'random',
  'rockRestoreTick',
  'spikeRandom',
  'startHp',
  'strangleRandom',
  'switchedOn',
  'wallBlocking',
  'wallFallTick',
  'wallRaisedTick',
]);

const sequenceOf = (encounter: VardorvisEncounter) =>
  Object.fromEntries(Object.entries(encounter).filter(([field]) => !RUN_FIELDS.has(field)));
const runFieldsOf = (encounter: VardorvisEncounter) =>
  Object.fromEntries(
    Object.entries(encounter).filter(([field]) => RUN_FIELDS.has(field) && field !== 'cueCutBeforeTick'),
  );

function stateOf(engine: SimulationEngine): VardorvisState {
  const snapshot = engine.getEncounterSnapshot();
  if (snapshot.kind !== 'vardorvis') throw new TypeError('not a Vardorvis snapshot');
  return snapshot.state;
}

function wallTiles(engine: SimulationEngine): number {
  const snapshot = engine.getEncounterSnapshot();
  return snapshot.kind === 'vardorvis' ? snapshot.visuals.tendrilWall.length : 0;
}

const playerTile = (engine: SimulationEngine) => [...(world(engine).getPlayer()?.position ?? [])];

/** The clips he was cued on the last tick. */
const clipsOf = (engine: SimulationEngine) =>
  engine
    .getLastTickEvents()
    .filter(isEncounterVisualEvent)
    .flatMap((event) => event.animations)
    .filter(({ actorId }) => actorId === VARDORVIS_ID)
    .map(({ clipId }) => clipId);

const damageAfter = (engine: SimulationEngine, tick: number) =>
  engine.getDamageHistory().filter((hit) => hit.targetId === 'player' && hit.tick > tick);

/** A woken run with his health pinned at `hp`, stepped until `when`, over seeds until one gets there. */
function runUntil(hp: number, when: (engine: SimulationEngine, encounter: VardorvisEncounter) => boolean) {
  for (let seed = 1; seed <= 20; seed++) {
    const engine = createRun('full', seed);
    const encounter = engine['encounter'] as VardorvisEncounter;
    wake(engine);
    while (engine.currentTick < 300) {
      engine.setBossHp(hp);
      engine.advanceTick(BESIDE_BOSS_TILE);
      if (when(engine, encounter)) return { engine, encounter };
    }
  }
  throw new Error('never happened');
}

const holds = (engine: SimulationEngine, npcTypeId: number) =>
  world(engine)
    .getNpcs()
    .some((npc) => npc.npcTypeId === npcTypeId);

const SITUATIONS: [string, number, (engine: SimulationEngine, encounter: VardorvisEncounter) => boolean][] = [
  ['a Strangle is due', 1000, (_engine, encounter) => encounter['strangleDue']],
  ['he has just entangled', 1000, (_engine, encounter) => encounter['strangle'] !== null],
  ['a Strangle is open', 1000, (engine) => stateOf(engine).strangle !== null],
  ['tendrils are up', 1000, (engine) => holds(engine, VARDORVIS_NPC_IDS.tendril)],
  ['axes are in flight', 1000, (engine) => holds(engine, VARDORVIS_NPC_IDS.travellingAxe)],
  ['the player bleeds', 1000, (engine) => stateOf(engine).bleedHitsLeft > 0],
  ['heads are in flight', 650, (engine) => stateOf(engine).headsInFlight > 0],
  ['a dash attack is under way', 650, (_engine, encounter) => encounter['dartsLeft'] > 0],
  ['cracks have still to land', 1000, (_engine, encounter) => encounter['spikes'].length > 0],
];

describe('Vardorvis phase jumps', () => {
  it.each(
    SITUATIONS.flatMap(([when, hp, reached]) =>
      VARDORVIS_START_PHASES.map(({ value }) => [when, value, hp, reached] as const),
    ),
  )('while %s, %s starts the combat sequence over where he stands and keeps the run', (_when, phase, hp, reached) => {
    const { engine, encounter } = runUntil(hp, reached);
    const before = boss(engine);
    const { facing } = before;
    const position = [...before.position];
    const kept = runFieldsOf(encounter);
    const wall = wallTiles(engine);
    expect(wall).toBeGreaterThan(0);
    const tile = playerTile(engine);
    const vitals = { ...world(engine).getPlayer()?.vitals };
    const tick = engine.currentTick;
    expect(sequenceOf(encounter)).not.toEqual(sequenceOf(new VardorvisEncounter(1)));

    engine.applyAction({ type: 'applyBossHpPreset', hp: HP[phase] });

    expect(sequenceOf(encounter)).toEqual(sequenceOf(new VardorvisEncounter(1)));
    // The same functions, so the live streams run on.
    expect(runFieldsOf(encounter)).toEqual(kept);
    for (const [field, value] of Object.entries(runFieldsOf(encounter))) expect(value, field).toBe(kept[field]);
    const npc = boss(engine);
    expect(world(engine).getNpcs()).toEqual([npc]);
    const fresh = createVardorvis(BESIDE_BOSS_TILE, 'player', HP[phase]);
    expect(npc).toMatchObject({ position, facing, vitals: fresh.vitals, formulaStats: fresh.formulaStats });
    expect(npc.combat).toEqual(fresh.combat);
    expect(getVardorvisState(npc)).toEqual({
      ...getVardorvisState(fresh),
      firstActionTick: tick + VARDORVIS_FIRST_SWING_AFTER_HIT_TICKS,
    });
    expect(playerTile(engine)).toEqual(tile);
    expect(world(engine).getPlayer()?.vitals).toEqual(vitals);
    expect(stateOf(engine)).toMatchObject({ strangle: null, bleedHitsLeft: 0, headsInFlight: 0, phase: 'fighting' });
    expect(wallTiles(engine)).toBe(wall);

    // The opening of a start in that phase: his swing now, and the first wave 8 ticks after it (which a Strangle could take).
    engine.setMechanicsConfig({ infiniteHealth: true, [VARDORVIS_STRANGLE_KEY]: false });
    const swing = tick + VARDORVIS_FIRST_SWING_AFTER_HIT_TICKS;
    engine.advanceTick(BESIDE_BOSS_TILE);
    expect(clipsOf(engine)).toEqual(['attack']);
    const { tendrils, heads } = watchSpawns(engine, swing + FIRST_AXE_WAVE_AFTER_SWING_TICKS);
    expect([...tendrils.keys()]).toEqual([swing + FIRST_AXE_WAVE_AFTER_SWING_TICKS]);
    // Nothing of the replaced fight lands: on a full start only his melee can before that wave.
    if (phase !== 'full') return;
    expect(heads.size).toBe(0);
    const others = damageAfter(engine, tick).filter(
      (hit) => hit.tick < swing + FIRST_AXE_WAVE_AFTER_SWING_TICKS && hit.sourceNpcTypeId !== VARDORVIS_NPC_IDS.boss,
    );
    expect(others).toEqual([]);
  });

  it('closes an open Strangle at once and frees the player on the next tick', () => {
    const { engine } = runUntil(1000, (run) => stateOf(run).strangle !== null);
    const held = playerTile(engine);
    const tick = engine.currentTick;
    const press = { kind: 'interfaceClick', interfaceId: STRANGLE_INTERFACE_ID, component: 0 } as const;
    engine.advanceTick(FAR_TILE);
    expect(playerTile(engine)).toEqual(held);
    expect(engine.acceptsEncounterInput(press)).toBe(true);
    engine.applyBossHpPreset(HP.full);
    expect(stateOf(engine).strangle).toBeNull();
    expect(engine.acceptsEncounterInput(press)).toBe(false);
    engine.advanceTick(FAR_TILE);
    expect(playerTile(engine)).not.toEqual(held);
    while (engine.currentTick < tick + 8) engine.advanceTick(FAR_TILE);
    expect(damageAfter(engine, tick).filter((hit) => hit.source === STRANGLE_DAMAGE_SOURCE)).toEqual([]);
  });

  it('leaves his enrage for a full fight: no heads, and two darts a dash', () => {
    const { engine, encounter } = runUntil(HP.enrage, (_run, fight) => fight['enraged']);
    engine.applyBossHpPreset(HP.full);
    const end = engine.currentTick + 45;
    let darts = 0;
    const dashes: number[] = [];
    while (engine.currentTick < end) {
      engine.setBossHp(HP.full);
      engine.advanceTick(BESIDE_BOSS_TILE);
      expect(encounter['enraged']).toBe(false);
      expect(encounter['heads']).toEqual([]);
      if (clipsOf(engine).includes(DASH_CLIP)) darts++;
      else if (darts > 0) {
        dashes.push(darts);
        darts = 0;
      }
    }
    expect(dashes.length).toBeGreaterThan(0);
    for (const count of dashes) expect(count).toBeLessThanOrEqual(2);
  });

  it('opens the enrage as an enrage start does: a pair on an ordinary first swing, enraged from the next', () => {
    const { engine, encounter } = runUntil(HP.full, (run) => run.currentTick === 40);
    engine.applyBossHpPreset(HP.enrage);
    const swing = engine.currentTick + 1;
    expect(encounter['enraged']).toBe(false);
    const { heads } = watchSpawns(engine, swing + 1, HP.enrage);
    expect([...heads]).toEqual([
      [swing, 1],
      [swing + 1, 1],
    ]);
    // Set by that first attack, for the ones after it.
    expect(encounter['enraged']).toBe(true);
  });

  it.each(
    VARDORVIS_START_PHASES.map(({ value }) => value),
  )('before the first hit, %s sets his phase and he keeps waiting', (phase) => {
    const engine = createRun('full');
    while (engine.currentTick < 5) engine.advanceTick(BESIDE_BOSS_TILE);
    engine.applyBossHpPreset(HP[phase]);
    while (engine.currentTick < 45) engine.advanceTick(BESIDE_BOSS_TILE);
    expect(getVardorvisState(boss(engine))?.firstActionTick).toBeNull();
    expect(boss(engine).vitals.hp).toBe(HP[phase]);
    expect([stateOf(engine).phase, wallTiles(engine), stateOf(engine).exitRockLocId]).toEqual([
      'waiting',
      0,
      EXIT_ROCK.idle,
    ]);
    const { swing, hitTick } = wake(engine);
    expect(swing).toBe(hitTick + VARDORVIS_FIRST_SWING_AFTER_HIT_TICKS);
    const { tendrils } = watchSpawns(engine, swing + FIRST_AXE_WAVE_AFTER_SWING_TICKS);
    expect([...tendrils.keys()]).toEqual([swing + FIRST_AXE_WAVE_AFTER_SWING_TICKS]);
  });

  it('lands on the same mechanical state and opening each time a chip is picked', () => {
    const { engine, encounter } = runUntil(1000, (run) => holds(run, VARDORVIS_NPC_IDS.travellingAxe));
    engine.setMechanicsConfig({ infiniteHealth: true, [VARDORVIS_STRANGLE_KEY]: false });
    const openings = Array.from({ length: 3 }, () => {
      engine.applyBossHpPreset(HP.heads);
      const picked = engine.currentTick;
      const { state, combat, vitals } = boss(engine);
      const landed = {
        state: { ...(state as object), firstActionTick: null },
        combat: { ...combat },
        vitals: { ...vitals },
      };
      const sequence = structuredClone(sequenceOf(encounter));
      const cues: [number, string[]][] = [];
      const waves: number[] = [];
      while (engine.currentTick < picked + 1 + FIRST_AXE_WAVE_AFTER_SWING_TICKS + AXE_WAVE_INTERVAL_TICKS) {
        engine.advanceTick(BESIDE_BOSS_TILE);
        const at = engine.currentTick - picked;
        const clips = clipsOf(engine);
        if (clips.length > 0) cues.push([at, clips]);
        if (
          world(engine)
            .getNpcs()
            .some((npc) => npc.npcTypeId === VARDORVIS_NPC_IDS.tendril && npc.spawnTick === engine.currentTick)
        )
          waves.push(at);
      }
      return { landed, sequence, firstCue: cues[0], waves };
    });
    expect(openings[1]).toEqual(openings[0]);
    expect(openings[2]).toEqual(openings[0]);
    expect(openings[0]).toMatchObject({ firstCue: [1, ['attack']], waves: [9, 17] });
  });

  it('drops a hit still in flight to him, and the attack behind it', () => {
    const engine = createRun('full');
    wake(engine);
    engine.setEquipment({ weapon: 22323 }); // Sanguinesti staff
    engine.setAttackTarget(VARDORVIS_ID);
    while (!world(engine).pendingHits.some((hit) => hit.targetId === VARDORVIS_ID)) {
      if (engine.currentTick > 60) throw new Error('nothing in flight');
      engine.advanceTick(BESIDE_BOSS_TILE);
    }
    engine.applyBossHpPreset(HP.pairs);
    const picked = engine.currentTick;
    while (engine.currentTick < picked + 12) engine.advanceTick(BESIDE_BOSS_TILE);
    const taken = engine.getDamageHistory().filter((hit) => hit.targetId === VARDORVIS_ID && hit.tick > picked);
    expect(taken).toEqual([]);
    expect(boss(engine).vitals.hp).toBeGreaterThanOrEqual(HP.pairs);
  });

  it('brings back a boss the slider just killed, with the wall still up and the exit still shut', () => {
    const { engine } = runUntil(1000, (run) => holds(run, VARDORVIS_NPC_IDS.travellingAxe));
    engine.applyAction({ type: 'setBossHp', hp: 0 });
    expect(boss(engine).alive).toBe(false);
    engine.applyAction({ type: 'applyBossHpPreset', hp: HP.pairs });
    const picked = engine.currentTick;
    expect(boss(engine)).toMatchObject({ alive: true, vitals: { hp: HP.pairs } });
    while (engine.currentTick < picked + TENDRIL_WALL_FALL_AFTER_KILL_TICKS + 3) {
      engine.advanceTick(BESIDE_BOSS_TILE);
      expect(engine.getState().encounterOutcome.phase).toBe('active');
      expect(wallTiles(engine)).toBe(TENDRIL_WALL.length);
      expect(stateOf(engine).exitRockLocId).toBe(EXIT_ROCK.fighting);
    }
    expect(isArenaFootprintWalkable(TENDRIL_WALL[0].tile, 1)).toBe(false);
  });

  it('does nothing once his defeat is adjudicated: the wall still falls and the fight is won', () => {
    const { engine, encounter } = runUntil(1000, (run) => run.currentTick === 40);
    engine.setBossHp(0);
    engine.advanceTick(BESIDE_BOSS_TILE);
    const before = sequenceOf(encounter);
    engine.applyBossHpPreset(HP.full);
    expect(sequenceOf(encounter)).toEqual(before);
    expect(boss(engine).alive).toBe(false);
    expect(stateOf(engine).cueCutBeforeTick).toBeUndefined();
    for (let guard = 0; guard < 10 && engine.canAdvance(); guard++) engine.advanceTick(BESIDE_BOSS_TILE);
    expect(wallTiles(engine)).toBe(0);
    expect(engine.getState().encounterOutcome.phase).toBe('victory');
  });

  it('keeps the configured start health for the next restart', () => {
    const engine = createRun('heads');
    wake(engine);
    engine.applyBossHpPreset(HP.enrage);
    expect(stateOf(engine).cueCutBeforeTick).toBe(engine.currentTick + 1);
    engine.reset();
    expect(boss(engine).vitals.hp).toBe(HP.heads);
    expect(stateOf(engine).cueCutBeforeTick).toBeUndefined();
  });

  it.each([
    ['the chip then the setup', ['chip', 'setup']],
    ['the setup then the chip', ['setup', 'chip']],
  ] as const)('before the first tick, the chip opens the run and the setup its restart: %s', (_order, inputs) => {
    const engine = createRun('full', 3);
    const config = engine.getRunConfig();
    const recorder = new ReplayRecorder();
    recorder.startRun(config);
    recorder.recordFrame(0, engine.getState().playerPosition, engine.getState(), []);
    for (const input of inputs) {
      if (input === 'setup') {
        engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), [VARDORVIS_START_PHASE_KEY]: 'heads' });
        continue;
      }
      const chip: EngineAction = { type: 'applyBossHpPreset', hp: HP.enrage };
      recorder.recordAction(chip);
      engine.applyAction(chip);
    }
    expect(boss(engine).vitals.hp).toBe(HP.enrage);
    for (let tick = 1; tick <= 5; tick++) {
      engine.advanceTick(BESIDE_BOSS_TILE);
      recorder.recordFrame(tick, BESIDE_BOSS_TILE, engine.getState(), engine.getLastTickEvents());
      const rebuilt = reconstructReplayPrefix(config, recorder.exportData().frames, tick, null);
      if (!rebuilt) throw new TypeError('Missing Vardorvis reconstruction');
      expect(boss(rebuilt).vitals.hp).toBe(HP.enrage);
      expect(diffResumableState(engine.getState(), rebuilt.getState()), `tick ${tick}`).toEqual([]);
    }
    engine.reset();
    expect(boss(engine).vitals.hp).toBe(HP.heads);
    // The chip went with its run: a setup edit opens the new one again.
    engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), [VARDORVIS_START_PHASE_KEY]: 'pairs' });
    expect(boss(engine).vitals.hp).toBe(HP.pairs);
  });

  it('rebuilds the same fight from the recorded chips', () => {
    const engine = createRun('full', 3);
    const config = engine.getRunConfig();
    const recorder = new ReplayRecorder();
    recorder.startRun(config);
    recorder.recordFrame(0, engine.getState().playerPosition, engine.getState(), []);
    const preset = (phase: Phase): EngineAction => ({ type: 'applyBossHpPreset', hp: HP[phase] });
    const attack: EngineAction = { type: 'attackTarget', targetId: VARDORVIS_ID };
    const actions = new Map<number, EngineAction[]>([
      [1, [preset('heads')]],
      [3, [attack]],
      [25, [preset('enrage')]],
      [26, [attack]],
      [47, [{ type: 'setBossHp', hp: 0 }, preset('pairs')]],
      [48, [preset('pairs')]],
      [90, [preset('full'), attack]],
    ]);
    for (let tick = 1; tick <= 120; tick++) {
      for (const action of actions.get(tick) ?? []) {
        recorder.recordAction(action);
        engine.applyAction(action);
      }
      engine.advanceTick(BESIDE_BOSS_TILE);
      recorder.recordFrame(tick, BESIDE_BOSS_TILE, engine.getState(), engine.getLastTickEvents());
    }
    const rebuilt = createSimulationEngineFromRunConfig(config, null);
    if (!rebuilt) throw new TypeError('Missing Vardorvis reconstruction');
    for (const frame of recorder.exportData().frames.slice(1)) {
      const recorded = recorder.getFrame(frame.tick);
      if (!recorded) throw new TypeError('Missing recorded frame');
      for (const action of frame.actions) rebuilt.applyAction(action);
      rebuilt.advanceTick(frame.input);
      expect(diffResumableState(recorded.state, rebuilt.getState()), `tick ${frame.tick}`).toEqual([]);
      expect(rebuilt.getLastTickEvents().map(({ eventId: _id, ...event }) => event)).toEqual(
        frame.events.map(({ eventId: _id, ...event }) => event),
      );
    }
  });
});
