import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NpcActor } from '../../../core/actors/NpcActor';
import {
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  isWalkableTile,
  setArenaConfig,
} from '../../../core/constants';
import { type EncounterVisualEvent, isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import type { ReplayFrame } from '../../../core/ReplayRecorder';
import { type EngineAction, SimulationEngine } from '../../../core/SimulationEngine';
import { createThrallActor } from '../../../core/thralls/thrall';
import { THRALL_VARIANTS } from '../../../core/thralls/thrallData';
import {
  TUMEKENS_WARDEN_NPC_ID,
  WARDEN_REMAINS_NPC_ID,
  WARDENS_PHANTOM_SPOTANIMS,
} from '../../../npcs/wardens/constants';
import { scaleRaidDamage, wardenFormulaStats, wardenMaxHp } from '../../../npcs/wardens/raidScaling';
import { createEmptyInventory } from '../../../types/inventory';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../../types/simulation';
import { WARDENS_AUDIO_EVENT } from '../../../types/wardens';
import { createSimulationEngineFromRunConfig, reconstructReplayPrefix } from '../../simulationEngineFactory';
import {
  AMASCUT_PHANTOM_ACTOR_ID,
  BABA_PHANTOM_ACTOR_ID,
  WARDEN_ACTOR_ID,
  WARDENS_SPOTANIMS,
  ZEBAK_PHANTOM_ACTOR_ID,
} from '../constants';
import { resolveWardensSetup, WARDENS_CONTROLS } from '../controls';
import { BABA_ROCK_DAMAGE_SOURCE, LIGHTNING_DAMAGE_SOURCE, WardensEncounter } from '../WardensEncounter';

const SEED = 77;
let arena = getArenaConfig();
let allowUnbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  arena = getArenaConfig();
  allowUnbounded = getArenaAllowUnboundedFallback();
});
afterEach(() => setArenaConfig(arena, allowUnbounded));

function run(mechanics: Partial<MechanicsConfig> = {}, seed = SEED) {
  const encounter = new WardensEncounter(seed);
  const engine = new SimulationEngine({
    encounter,
    combatSeed: 5,
    mechanics: { infiniteHealth: true, ...mechanics },
  });
  const ticks: { tick: number; visuals: EncounterVisualEvent[]; position: Coordinate; clock: number }[] = [];
  const step = (count = 1, walk?: Coordinate): void => {
    for (let index = 0; index < count; index++) {
      engine.advanceTick(walk ?? engine.getState().playerPosition);
      ticks.push({
        tick: engine.currentTick,
        visuals: engine.getLastTickEvents().filter(isEncounterVisualEvent),
        position: engine.getState().playerPosition,
        clock: publicState(engine).clock,
      });
    }
  };
  return { encounter, engine, ticks, step };
}

function publicState(engine: SimulationEngine) {
  const { encounter } = engine.getState();
  if (encounter.kind !== 'wardens') throw new Error('expected a Wardens snapshot');
  return encounter.state;
}

function npc(engine: SimulationEngine, id: string): NpcActor {
  const actor = Reflect.get(engine, 'worldState').getNpc(id);
  if (!actor) throw new Error(`no ${id}`);
  return actor;
}

/** The tiles of one graphic, by the tick it was shown. */
function graphics(ticks: ReturnType<typeof run>['ticks'], spotAnimId: number): Map<number, string[]> {
  const byTick = new Map<number, string[]>();
  for (const { tick, visuals } of ticks) {
    const tiles = visuals
      .flatMap((batch) => batch.graphics)
      .filter((cue) => cue.spotAnimId === spotAnimId)
      .map(({ target }) => (target.kind === 'tile' ? target.position.join(',') : 'not a tile'));
    if (tiles.length > 0) byTick.set(tick, tiles.sort());
  }
  return byTick;
}

describe('starts', () => {
  it('opens on the last row by default, with the player in front of the Warden', () => {
    const { engine } = run();
    const state = engine.getState();
    expect(state.playerPosition).toEqual([32, 37]);
    expect(publicState(engine)).toMatchObject({ stage: 'enrage', rowsStanding: 1 });
    expect(state.npcs.map(({ id }) => id)).toEqual([
      WARDEN_ACTOR_ID,
      ZEBAK_PHANTOM_ACTOR_ID,
      BABA_PHANTOM_ACTOR_ID,
      AMASCUT_PHANTOM_ACTOR_ID,
    ]);
    expect(isWalkableTile(28, 37)).toBe(true);
    expect(isWalkableTile(36, 37)).toBe(true);
    expect(isWalkableTile(27, 37)).toBe(false);
    expect(isWalkableTile(32, 38)).toBe(false);
  });

  it('opens with the chosen rows, and drops the next one on its own schedule', () => {
    const { engine, step } = run({ wardensStart: '3' });
    expect(publicState(engine).rowsStanding).toBe(3);
    expect(isWalkableTile(32, 39)).toBe(true);
    expect(isWalkableTile(32, 40)).toBe(false);
    step(20);
    expect(publicState(engine).rowsStanding).toBe(2);
    expect(isWalkableTile(32, 39)).toBe(false);
  });

  it('opens every start past the heal on the 25% it leaves him', () => {
    const opening = (mechanics: Partial<MechanicsConfig>) => npc(run(mechanics).engine, WARDEN_ACTOR_ID).vitals;
    expect(opening({})).toEqual({ hp: 485, maxHp: 1940 });
    expect(opening({ wardensStart: '5' }).hp).toBe(485);
    expect(opening({ wardensStart: 'enrage' }).hp).toBe(97);
  });

  it('opens the enrage at 5% and heals a fifth of his Hitpoints', () => {
    const { engine, step } = run({ wardensStart: 'enrage', wardensRaidLevel: '450' });
    expect(npc(engine, WARDEN_ACTOR_ID).vitals).toEqual({ hp: 123, maxHp: 2460 });
    npc(engine, WARDEN_ACTOR_ID).debuffs = { defenceDrain: 60 };
    step(2);
    expect(publicState(engine).clock).toBe(0);
    expect(npc(engine, WARDEN_ACTOR_ID).vitals.hp).toBe(123 + 492);
    expect(npc(engine, WARDEN_ACTOR_ID).debuffs?.defenceDrain ?? 0).toBe(0);
    step(20);
    // Once only.
    expect(npc(engine, WARDEN_ACTOR_ID).vitals.hp).toBeLessThanOrEqual(123 + 492 + 1);
  });

  it('rebuilds the opening when the setup changes before the first tick', () => {
    const { engine } = run();
    engine.setMechanicsConfig({ ...engine.getState().mechanicsConfig, wardensStart: 'enrage', wardensRaidLevel: '0' });
    expect(publicState(engine)).toMatchObject({ rowsStanding: 9, raidLevel: 0, clock: -2 });
    expect(npc(engine, WARDEN_ACTOR_ID).vitals).toEqual({ hp: 44, maxHp: 880 });
    expect(isWalkableTile(32, 45)).toBe(true);
  });

  it('reads an unknown setup as the default and a route query as the start it names', () => {
    expect(resolveWardensSetup({ wardensStart: 'x', wardensRaidLevel: '310' })).toEqual(resolveWardensSetup({}));
    expect(resolveWardensSetup(WARDENS_CONTROLS.defaultMechanicsConfig)).toEqual(resolveWardensSetup({}));
    const { read, write } = WARDENS_CONTROLS.routeQuery!;
    expect(read(new URLSearchParams(''))).toBeNull();
    expect(read(new URLSearchParams('start=rows&rows=3'))).toEqual({ wardensStart: '3' });
    expect(read(new URLSearchParams('start=rows&rows=9'))).toEqual({ wardensStart: 'last-row' });
    expect(write({ wardensStart: '3' })).toBe('start=rows&rows=3');
    expect(write({})).toBe('');
  });
});

describe('a setup choice changed during a run', () => {
  /** What each control says under `saved` settings while `engine` runs. */
  const notes = (saved: Partial<MechanicsConfig>, engine?: SimulationEngine) =>
    Object.fromEntries(
      WARDENS_CONTROLS.mechanicsToggles.map(({ key, appliesLater }) => [
        key,
        appliesLater?.({ config: saved, encounterSnapshot: engine?.getState().encounter }),
      ]),
    );
  const NONE = { wardensStart: null, wardensRaidLevel: null, wardensInsanity: null, wardensDehydration: null };

  it('says it waits for a restart, until it is changed back or the run restarts with it', () => {
    const { engine, step } = run();
    step(30);
    expect(notes({}, engine)).toEqual(NONE);
    for (const saved of [
      { wardensStart: '5' },
      { wardensRaidLevel: '450' },
      { wardensInsanity: true },
      { wardensDehydration: true },
    ]) {
      engine.setMechanicsConfig(saved);
      const [key] = Object.keys(saved);
      expect(notes(saved, engine)).toEqual({ ...NONE, [key!]: 'On restart' });
      engine.setMechanicsConfig({});
      expect(notes({}, engine)).toEqual(NONE);
    }
    engine.setMechanicsConfig({ wardensStart: '5', wardensInsanity: true });
    engine.reset();
    expect(notes({ wardensStart: '5', wardensInsanity: true }, engine)).toEqual(NONE);
    // Rows fall during the run; the start they are compared with does not.
    step(40);
    expect(publicState(engine).rowsStanding).toBeLessThan(5);
    expect(notes({ wardensStart: '5', wardensInsanity: true }, engine)).toEqual(NONE);
  });

  it('says nothing before a fight', () => {
    expect(notes({ wardensStart: 'enrage', wardensInsanity: true })).toEqual(NONE);
  });
});

describe('a row falling', () => {
  it.each([
    { wardensInsanity: false, interval: 18 },
    { wardensInsanity: true, interval: 12 },
  ])('is warned of two ticks before, and heard after (every $interval ticks)', ({ wardensInsanity, interval }) => {
    const { engine } = run({ wardensStart: 'enrage', wardensInsanity });
    const heard: Record<string, number[]> = { rowWarning: [], rowDown: [], rowSettled: [] };
    const flashes: number[] = [];
    while (publicState(engine).clock < 160) {
      engine.advanceTick(engine.getState().playerPosition);
      const { clock } = publicState(engine);
      for (const event of engine.getLastTickEvents()) {
        if (event.type === WARDENS_AUDIO_EVENT && 'cue' in event) heard[String(event.cue)]!.push(clock);
        if (!isEncounterVisualEvent(event)) continue;
        if (event.graphics.some((cue) => cue.spotAnimId === WARDENS_SPOTANIMS.amascutFlash)) flashes.push(clock);
      }
    }
    const falls = Array.from({ length: 8 }, (_, index) => 6 + index * interval);
    expect(heard.rowWarning).toEqual(falls.map((fall) => fall - 2));
    expect(heard.rowDown).toEqual(falls.map((fall) => fall + 4));
    expect(heard.rowSettled).toEqual(wardensInsanity ? [] : falls.map((fall) => fall + 10));
    // The phantom does not flash for the first row.
    expect(flashes).toEqual(falls.slice(1).map((fall) => fall - 2));
  });
});

describe('lightning', () => {
  it('lands every bolt on its shadow tile three ticks later', () => {
    const { ticks, step } = run({ wardensStart: 'enrage' });
    step(60);
    const shadows = graphics(ticks, WARDENS_SPOTANIMS.shadow);
    const bolts = graphics(ticks, WARDENS_SPOTANIMS.bolt);
    // H is tick 2, so the first shadows are on tick 7.
    expect([...shadows.keys()].slice(0, 6)).toEqual([7, 8, 9, 13, 14, 15]);
    const due = [...shadows].filter(([tick]) => tick + 3 <= 60);
    expect([...bolts]).toEqual(due.map(([tick, tiles]) => [tick + 3, tiles]));
  });

  it('hits a player on the tile at most once a wave, on the tick its bolt lands', () => {
    const { engine, ticks, step } = run({ wardensRaidLevel: '0' });
    step(36);
    const under = [...graphics(ticks, WARDENS_SPOTANIMS.bolt)].filter(([, tiles]) => tiles.includes('32,37'));
    const hits = engine.getState().damageHistory.filter(({ source }) => source === LIGHTNING_DAMAGE_SOURCE);
    expect(hits.length).toBeGreaterThan(3);
    expect(hits.map(({ tick }) => tick)).toEqual(under.map(([tick]) => tick));
    for (const { baseDamage } of hits) {
      expect(baseDamage).toBeGreaterThanOrEqual(7);
      expect(baseDamage).toBeLessThanOrEqual(11);
    }
  });

  it('leaves a player two ticks of grace after a hit, wherever they go', () => {
    const { engine, ticks, step } = run();
    // Chase the bolts: stand on a tile about to be struck on every tick the row allows.
    for (let tick = 0; tick < 120; tick++) {
      const at = engine.getState().playerPosition;
      const next = graphics(ticks, WARDENS_SPOTANIMS.shadow).get(engine.currentTick - 1) ?? [];
      const near = next
        .map((tile) => tile.split(',').map(Number) as Coordinate)
        .find(([x]) => Math.abs(x - at[0]) <= 2);
      step(1, near ?? at);
    }
    const hits = engine.getState().damageHistory.filter(({ source }) => source === LIGHTNING_DAMAGE_SOURCE);
    const gaps = hits.slice(1).map(({ tick }, index) => tick - hits[index]!.tick);
    expect(gaps.length).toBeGreaterThan(5);
    expect(Math.min(...gaps)).toBeGreaterThan(2);
  });

  it('judges a bolt against the tile the player began the tick on', () => {
    const { engine, ticks, step } = run();
    step(5);
    const [firstShadow] = graphics(ticks, WARDENS_SPOTANIMS.shadow).keys();
    const struck = graphics(ticks, WARDENS_SPOTANIMS.shadow).get(firstShadow!)!;
    // Land on a struck tile the tick before its bolt, then step off on the bolt's own tick: too late.
    const target = struck
      .map((tile) => tile.split(',').map(Number) as Coordinate)
      .sort((a, b) => Math.abs(a[0] - 32) - Math.abs(b[0] - 32))[0]!;
    step(1, target);
    expect(engine.getState().playerPosition).toEqual(target);
    step(1, target[0] > 32 ? [target[0] - 1, 37] : [target[0] + 1, 37]);
    expect(engine.currentTick).toBe(firstShadow! + 3);
    const hits = engine.getState().damageHistory.filter(({ source }) => source === LIGHTNING_DAMAGE_SOURCE);
    expect(hits.map(({ tick }) => tick)).toEqual([firstShadow! + 3]);
  });
});

describe('edits before the first tick', () => {
  /** The Warden of `engine`, and of the run a takeover rebuilds from its recording on tick 1. */
  const liveAndRebuilt = (edit: (engine: SimulationEngine) => void, actions: readonly EngineAction[]) => {
    const { engine } = run({ infiniteHealth: false });
    const recorded = engine.getRunConfig();
    edit(engine);
    const frame = (tick: number) =>
      ({
        tick,
        input: [32, 37],
        actions: tick === 1 ? actions : [],
        events: [],
        state: { mechanicsConfig: engine.getMechanicsConfig() },
      }) as unknown as ReplayFrame;
    const frames = [frame(0), frame(1)];
    engine.advanceTick([32, 37]);
    const rebuilt = reconstructReplayPrefix(recorded, frames, 1, null)!;
    return [engine, rebuilt].map((one) => ({
      warden: { ...npc(one, WARDEN_ACTOR_ID).vitals, alive: npc(one, WARDEN_ACTOR_ID).alive },
      outcome: one.getEncounterOutcome().phase,
      stage: publicState(one).stage,
    }));
  };
  const setHp = (hp: number): EngineAction => ({ type: 'setBossHp', hp });

  it('keep a health edit through a setup change, as a rebuilt run has it', () => {
    const [live, rebuilt] = liveAndRebuilt(
      (engine) => {
        engine.applyAction(setHp(20));
        engine.setMechanicsConfig({ wardensRaidLevel: '450' });
      },
      [setHp(20)],
    );
    expect(live).toMatchObject({ warden: { hp: 20, maxHp: 2460 } });
    expect(rebuilt).toEqual(live);
  });

  it('cap a health edit at the new maximum', () => {
    const { engine } = run();
    engine.applyAction(setHp(1900));
    engine.setMechanicsConfig({ wardensRaidLevel: '0' });
    expect(npc(engine, WARDEN_ACTOR_ID).vitals).toEqual({ hp: 880, maxHp: 880 });
    engine.setMechanicsConfig({ wardensRaidLevel: '300' });
    expect(npc(engine, WARDEN_ACTOR_ID).vitals).toEqual({ hp: 1900, maxHp: 1940 });
    engine.reset();
    expect(npc(engine, WARDEN_ACTOR_ID).vitals).toEqual({ hp: 485, maxHp: 1940 });
  });

  it('leave a Warden set to 0 dead through a setup change, and the win his', () => {
    const [live, rebuilt] = liveAndRebuilt(
      (engine) => {
        engine.applyAction(setHp(0));
        engine.setMechanicsConfig({ wardensRaidLevel: '450' });
      },
      [setHp(0)],
    );
    expect(live).toMatchObject({ warden: { hp: 0, maxHp: 2460, alive: false }, stage: 'defeated' });
    expect(rebuilt).toEqual(live);
  });
});

describe('a player on a falling tile', () => {
  it('is put on the nearest standing tile the same tick, unhurt', () => {
    const { engine, ticks, step } = run({ wardensStart: 'enrage', infiniteHealth: false });
    // Reach the middle of the back row, which always goes on the row's first tick: H + 6, tick 8.
    step(5, [32, 45]);
    step(2);
    expect(engine.getState().playerPosition).toEqual([32, 45]);
    step(1);
    expect(ticks.at(-1)!.clock).toBe(6);
    expect(engine.getState().playerPosition).toEqual([32, 44]);
    expect(isWalkableTile(32, 45)).toBe(false);
    expect(engine.getState().damageHistory.filter(({ tick, targetId }) => tick === 8 && targetId === 'player')).toEqual(
      [],
    );
  });

  it("draws Ba-Ba's rock to the tile they began the tick on, not the one they were moved to", () => {
    const { engine, ticks, step } = run({ wardensStart: 'enrage' }, 0);
    step(8, [32, 45]);
    expect(engine.getState().playerPosition).toEqual([32, 44]);
    expect(graphics(ticks, WARDENS_PHANTOM_SPOTANIMS.babaRock).get(8)).toEqual(['32,45']);
  });

  it('is joined by their thrall, which moves off the same way', () => {
    const { engine, step } = run({ wardensStart: 'enrage' });
    const thrall = createThrallActor({
      variant: THRALL_VARIANTS[0]!,
      position: [32, 45],
      tick: 0,
      durationTicks: 500,
      ownerId: 'player',
    });
    (Reflect.get(engine, 'spawnEncounterNpc') as (actor: NpcActor) => void).call(engine, thrall);
    // It stands still until the row falls, not wandering off the tile first.
    Reflect.set(thrall.state!, 'firstAttackTick', 100);
    step(7);
    expect(thrall.position).toEqual([32, 45]);
    step(1);
    expect(thrall.position).toEqual([32, 44]);
    expect(isWalkableTile(...thrall.position)).toBe(true);
  });

  it('cannot walk back out onto the collapsed floor', () => {
    const { engine, step } = run();
    step(6, [32, 42]);
    expect(engine.getState().playerPosition[1]).toBe(37);
  });
});

describe('the phantoms', () => {
  const attackTicks = (ticks: ReturnType<typeof run>['ticks'], id: string) =>
    ticks.filter(({ visuals }) => visuals.some((v) => v.animations.some((a) => a.actorId === id))).map((t) => t.tick);
  const gaps = (values: number[]) => new Set(values.slice(1).map((value, index) => value - values[index]!));

  it.each([
    { wardensInsanity: false, zebak: 5, baba: 5 },
    { wardensInsanity: true, zebak: 4, baba: 3 },
  ])('attack every $zebak and $baba ticks (Insanity $wardensInsanity)', ({ wardensInsanity, zebak, baba }) => {
    const { ticks, step } = run({ wardensInsanity });
    step(50);
    expect(gaps(attackTicks(ticks, ZEBAK_PHANTOM_ACTOR_ID))).toEqual(new Set([zebak]));
    expect(gaps(attackTicks(ticks, BABA_PHANTOM_ACTOR_ID))).toEqual(new Set([baba]));
  });

  it("drops Ba-Ba's rock where the player stands as it attacks", () => {
    const { ticks, step } = run();
    step(12);
    const rocks = [...graphics(ticks, WARDENS_PHANTOM_SPOTANIMS.babaRock)];
    expect(rocks.length).toBeGreaterThan(0);
    for (const [, tiles] of rocks) expect(tiles).toEqual(['32,37']);
  });

  it.each([
    { wardensInsanity: false, delay: 6 },
    { wardensInsanity: true, delay: 4 },
  ])('lands the rock $delay ticks later, whatever the player prays (Insanity $wardensInsanity)', ({
    wardensInsanity,
    delay,
  }) => {
    const { engine, ticks, step } = run({ wardensRaidLevel: '0', wardensInsanity });
    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMelee });
    step(20);
    const thrown = attackTicks(ticks, BABA_PHANTOM_ACTOR_ID);
    const rocks = engine.getState().damageHistory.filter(({ source }) => source === BABA_ROCK_DAMAGE_SOURCE);
    expect(rocks.map(({ tick }) => tick)).toEqual(thrown.map((tick) => tick + delay).filter((tick) => tick <= 20));
    for (const { effectiveDamage } of rocks) {
      expect(effectiveDamage).toBeGreaterThanOrEqual(13);
      expect(effectiveDamage).toBeLessThanOrEqual(17);
    }
  });

  it.each([
    { clicked: 7, blocked: true },
    { clicked: 8, blocked: false },
  ])("reads the prayer against Zebak's shot as its hit tick starts (click on tick +$clicked)", ({
    clicked,
    blocked,
  }) => {
    const { engine, ticks, step } = run();
    while (attackTicks(ticks, ZEBAK_PHANTOM_ACTOR_ID).length === 0) step();
    const launch = engine.currentTick;
    const shot = ticks.at(-1)!.visuals.flatMap((batch) => batch.projectiles)[0]!;
    const magic = shot.spotAnimId === WARDENS_PHANTOM_SPOTANIMS.zebakMagic;
    step(clicked - 1);
    engine.applyAction({ type: 'protectionPrayer', prayer: magic ? PrayerType.ProtectMagic : PrayerType.ProtectRange });
    step(9 - clicked);
    const hit = engine
      .getState()
      .damageHistory.find(({ tick, source }) => tick === launch + 8 && source === "Zebak's phantom");
    expect(hit?.prayedCorrectly).toBe(blocked);
    expect(hit?.effectiveDamage).toBe(blocked ? 0 : hit?.baseDamage);
  });

  it('does not count a prayer that ran out on the tick before the hit', () => {
    const { engine, step } = run();
    engine.setEquipment({ weapon: 27291 }); // Keris partisan of the sun
    const player = Reflect.get(engine, 'worldState').getPlayer();
    player.prayerState.points = 51;
    engine.queueSpecialAttackToggle();
    step(5);
    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMagic });
    step(6);
    expect([player.prayerState.points, player.activePrayer]).toEqual([0, null]);
    step(1);
    const hit = engine
      .getState()
      .damageHistory.find(({ tick, source }) => tick === 12 && source === "Zebak's phantom")!;
    expect(hit.prayedCorrectly).toBe(false);
    expect(hit.effectiveDamage).toBe(hit.baseDamage);
  });

  it('take no recoil', () => {
    const { engine, step } = run();
    engine.setEquipment({ ring: 2550 });
    step(40);
    const zebak = npc(engine, ZEBAK_PHANTOM_ACTOR_ID);
    expect(zebak.alive).toBe(true);
    const history = engine.getState().damageHistory;
    expect(history.some(({ source, effectiveDamage }) => source === "Zebak's phantom" && effectiveDamage > 0)).toBe(
      true,
    );
    expect(history.filter(({ targetId }) => targetId === ZEBAK_PHANTOM_ACTOR_ID)).toEqual([]);
  });

  it("keeps Zebak's style about three times in four", () => {
    const { ticks, step } = run();
    step(3000);
    const styles = ticks
      .flatMap(({ visuals }) => visuals.flatMap((batch) => batch.projectiles))
      .map(({ spotAnimId }) => spotAnimId)
      .filter((id) => id === WARDENS_PHANTOM_SPOTANIMS.zebakMagic || id === WARDENS_PHANTOM_SPOTANIMS.zebakRanged);
    const kept = styles.slice(1).filter((id, index) => id === styles[index]).length / (styles.length - 1);
    expect(kept).toBeGreaterThan(0.69);
    expect(kept).toBeLessThan(0.81);
  });

  it('keep one cadence per run, so a later start finds them where the enrage would have them', () => {
    const phase = (wardensStart: string, id: string) => {
      const { ticks, step } = run({ wardensStart });
      step(20);
      const first = ticks.find(({ visuals }) => visuals.some((v) => v.animations.some((a) => a.actorId === id)))!;
      return first.clock % 5;
    };
    for (const id of [ZEBAK_PHANTOM_ACTOR_ID, BABA_PHANTOM_ACTOR_ID]) {
      expect(phase('last-row', id)).toBe(phase('enrage', id));
    }
  });
});

describe('the kill', () => {
  it('ends every attack, swaps the Warden for his remains, clears the phantoms and wins', () => {
    const { encounter, engine, ticks, step } = run();
    step(8);
    npc(engine, WARDEN_ACTOR_ID).vitals.hp = 1;
    engine.applyAction({ type: 'attackTarget', targetId: WARDEN_ACTOR_ID });
    while (publicState(engine).stage === 'enrage' && engine.currentTick < 200) step();
    const killTick = engine.currentTick;
    expect(killTick).toBeLessThan(200);
    const { clock } = publicState(engine);
    const hitsAtKill = engine.getState().damageHistory.length;
    step(3);
    const npcs = engine.getState().npcs;
    expect(npcs.map(({ npcTypeId }) => npcTypeId)).not.toContain(TUMEKENS_WARDEN_NPC_ID);
    const remains = npcs.filter(({ npcTypeId }) => npcTypeId === WARDEN_REMAINS_NPC_ID);
    // Clip 9691 plays where he stood and each later one five tiles further back, as recorded.
    expect(remains.map(({ position }) => position)).toEqual([32, 27, 22, 17, 12].map((y) => [30, y]));
    expect(publicState(engine)).toMatchObject({ stage: 'defeated', clock });
    step(1);
    const left = engine.getState().npcs.map(({ id }) => id);
    expect(left).not.toContain(ZEBAK_PHANTOM_ACTOR_ID);
    expect(left).not.toContain(BABA_PHANTOM_ACTOR_ID);
    expect(left).toContain(AMASCUT_PHANTOM_ACTOR_ID);
    step(4);
    expect(encounter.getOutcome()).toMatchObject({ phase: 'victory', decisiveTick: killTick });
    expect(engine.getState().damageHistory).toHaveLength(hitsAtKill);
    const after = ticks.filter(({ tick }) => tick > killTick).flatMap(({ visuals }) => visuals);
    expect(after.flatMap(({ graphics: cues, projectiles }) => [...cues, ...projectiles])).toEqual([]);
    expect(after.flatMap(({ animations }) => animations).map(({ clipId }) => clipId)).toEqual(
      [0, 1, 2, 3, 4].map((index) => `collapse${index}`),
    );
  });
});

describe('a kill with the health slider', () => {
  it('leaves the remains and clears the phantoms once, as any other does', () => {
    const { encounter, engine, ticks, step } = run();
    step(8);
    engine.applyAction({ type: 'setBossHp', hp: 0 });
    step(10);
    const npcs = engine.getState().npcs.map(({ npcTypeId }) => npcTypeId);
    expect(npcs.filter((id) => id === WARDEN_REMAINS_NPC_ID)).toHaveLength(5);
    expect(npcs).not.toContain(TUMEKENS_WARDEN_NPC_ID);
    expect(engine.getState().npcs.map(({ id }) => id)).not.toContain(BABA_PHANTOM_ACTOR_ID);
    const collapses = ticks
      .flatMap(({ visuals }) => visuals.flatMap(({ animations }) => animations))
      .filter(({ clipId }) => clipId === 'collapse0');
    expect(collapses).toHaveLength(1);
    expect(encounter.getOutcome().phase).toBe('victory');
  });
});

describe('determinism', () => {
  const trace = (seed: number, reset = false) => {
    const { engine, ticks, step } = run({ wardensStart: 'enrage' }, seed);
    if (reset) {
      const recorded = engine.getRunConfig();
      step(25);
      expect(isWalkableTile(32, 45)).toBe(false);
      engine.reset(undefined, recorded);
      expect(isWalkableTile(32, 45)).toBe(true);
      ticks.length = 0;
    }
    step(80);
    return JSON.stringify(
      ticks.map(({ tick, clock, visuals, position }) => [tick, clock, visuals.map(strip), position]),
    );
  };
  const strip = ({ animations, projectiles, graphics: cues }: EncounterVisualEvent) => [animations, projectiles, cues];

  it('plays the same fight from the same seed, and another from another', () => {
    expect(trace(SEED)).toBe(trace(SEED));
    expect(trace(SEED)).not.toBe(trace(SEED + 1));
  });

  it('starts over completely on a reset', () => {
    expect(trace(SEED, true)).toBe(trace(SEED));
  });

  it('publishes a snapshot the recorder can clone', () => {
    const { engine, step } = run();
    step(3);
    const { encounter } = engine.getState();
    expect(structuredClone(encounter)).toEqual(encounter);
  });
});

describe('raid level', () => {
  it('scales his Hitpoints to the recorded heals', () => {
    expect([0, 340, 350, 355, 440].map(wardenMaxHp)).toEqual([880, 2080, 2110, 2130, 2430]);
    expect([340, 350, 355, 440].map((level) => Math.floor(wardenMaxHp(level) / 5))).toEqual([416, 422, 426, 486]);
  });

  it('caps the damage increase at 150% and scales the whole defence roll', () => {
    expect(scaleRaidDamage(10, 300)).toBe(22);
    expect(scaleRaidDamage(10, 375)).toBe(25);
    expect(scaleRaidDamage(10, 600)).toBe(25);
    const { levels, defensive } = wardenFormulaStats(500);
    expect(levels.defence).toBe(180);
    expect(defensive.crush + 64).toBeCloseTo((20 + 64) * 3);
  });
});

describe('rules', () => {
  it('names the raid and blocks healing potions under Dehydration', () => {
    const plain = run().encounter.getEngineRules();
    expect(plain.raid).toBe('tombs_of_amascut');
    expect(plain.itemRestrictions).toBeUndefined();
    expect(run({ wardensDehydration: true }).encounter.getEngineRules().itemRestrictions).toEqual({
      blockHealingPotions: true,
    });
  });
});

describe('supplies', () => {
  const AMBROSIA_2 = 27347;
  const AMBROSIA_1 = 27349;
  const LIQUID_ADRENALINE_2 = 27339;
  const LIQUID_ADRENALINE_1 = 27341;
  const SUN_KERIS = 27291;
  /** A quiet opening on 40 Hitpoints: the first bolt lands on tick 7, a rock on tick 7 at the soonest. */
  const stocked = (mechanics: Partial<MechanicsConfig> = {}) => {
    const initialInventory = createEmptyInventory();
    [AMBROSIA_2, AMBROSIA_2, LIQUID_ADRENALINE_2].forEach((id, slot) => {
      initialInventory[slot] = { id };
    });
    const engine = new SimulationEngine({
      encounter: new WardensEncounter(SEED),
      combatSeed: 5,
      mechanics,
      initialInventory,
      startHp: 40,
    });
    engine.setEquipment({ weapon: SUN_KERIS });
    const step = (count = 1): void => {
      for (let tick = 0; tick < count; tick++) engine.advanceTick(engine.getState().playerPosition);
    };
    const use = (slot: number): void => {
      engine.queueItemAction(slot);
      step();
    };
    const carried = () =>
      engine
        .getState()
        .inventory.slice(0, 3)
        .map((item) => item?.id);
    return { engine, step, use, carried };
  };

  it('come back in full on a restart from the loadout', () => {
    const { engine, step, use, carried } = stocked();
    const recorded = engine.getRunConfig();
    use(0);
    step(3);
    use(2);
    expect(carried()).toEqual([AMBROSIA_1, AMBROSIA_2, LIQUID_ADRENALINE_1]);
    const rebuilt = createSimulationEngineFromRunConfig(recorded, null);
    expect(
      rebuilt
        ?.getState()
        .inventory.slice(0, 3)
        .map((item) => item?.id),
    ).toEqual([AMBROSIA_2, AMBROSIA_2, LIQUID_ADRENALINE_2]);
  });

  it('refuse ambrosia under Dehydration, where the Sun Keris still heals', () => {
    const { engine, step, use, carried } = stocked({ wardensDehydration: true });
    const { maxHP } = engine.getState();
    use(0);
    expect(carried()).toEqual([AMBROSIA_2, AMBROSIA_2, LIQUID_ADRENALINE_2]);
    expect(engine.getState().playerHP).toBe(40);
    engine.queueSpecialAttackToggle();
    step();
    expect(engine.getState().playerHP).toBe(maxHP + Math.floor(maxHP / 5));
  });
});
