import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NpcActor } from '../../../core/actors/NpcActor';
import { calculatePlayerNpcRollDetails, npcAttackRoll } from '../../../core/combat/accuracy';
import type { PlayerFormulaActor } from '../../../core/combat/formulaTypes';
import { npcFormulaActor } from '../../../core/combat/npcAttackRequest';
import {
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  isWalkableTile,
  setArenaConfig,
} from '../../../core/constants';
import { type EncounterVisualEvent, isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { type ReplayFrame, ReplayRecorder } from '../../../core/ReplayRecorder';
import { type EngineAction, SimulationEngine } from '../../../core/SimulationEngine';
import { createThrallActor } from '../../../core/thralls/thrall';
import { THRALL_VARIANTS } from '../../../core/thralls/thrallData';
import {
  TUMEKENS_WARDEN_NPC_ID,
  WARDEN_BASE_STATS,
  WARDEN_REMAINS_NPC_ID,
  WARDENS_PHANTOM_SPOTANIMS,
} from '../../../npcs/wardens/constants';
import type { ZebakPhantomState } from '../../../npcs/wardens/phantoms';
import { scaleRaidDamage, wardenFormulaStats, wardenMaxHp, zebakFormulaStats } from '../../../npcs/wardens/raidScaling';
import { diffResumableState } from '../../../replay/resumableState';
import { createEmptyStats } from '../../../types/equipmentStats';
import { createEmptyInventory } from '../../../types/inventory';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../../types/simulation';
import { WARDENS_AUDIO_EVENT } from '../../../types/wardens';
import { createSimulationEngineFromRunConfig, reconstructReplayPrefix } from '../../simulationEngineFactory';
import {
  AMASCUT_PHANTOM_ACTOR_ID,
  BABA_PHANTOM_ACTOR_ID,
  FALLING_TILE_PUSH_SEQ,
  FALLING_TILE_ROLL,
  WARDEN_ACTOR_ID,
  WARDENS_SPOTANIMS,
  ZEBAK_PHANTOM_ACTOR_ID,
} from '../constants';
import { resolveWardensSetup, WARDENS_CONTROLS } from '../controls';
import {
  BABA_ROCK_DAMAGE_SOURCE,
  FALLING_FLOOR_DAMAGE_SOURCE,
  LIGHTNING_DAMAGE_SOURCE,
  WardensEncounter,
} from '../WardensEncounter';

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
      engine.advanceTick(walk ?? engine.playerPosition);
      ticks.push({
        tick: engine.currentTick,
        visuals: engine.getLastTickEvents().filter(isEncounterVisualEvent),
        position: engine.playerPosition,
        clock: publicState(engine).clock,
      });
    }
  };
  return { encounter, engine, ticks, step };
}

function publicState(engine: SimulationEngine) {
  const encounter = engine.getEncounterSnapshot();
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

  it('heals into the enrage under Infinite Boss Health too, and stays there', () => {
    const { engine, step } = run({ wardensStart: 'enrage', wardensRaidLevel: '450', infiniteBossHealth: true });
    step(2);
    expect(npc(engine, WARDEN_ACTOR_ID).vitals.hp).toBe(123 + 492);
    step(150);
    expect(npc(engine, WARDEN_ACTOR_ID).vitals.hp).toBe(123 + 492);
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
    const paths = (zebak?: string, baba?: string) => {
      const setup = resolveWardensSetup({ wardensZebakPathLevel: zebak, wardensBabaPathLevel: baba });
      return [setup.zebakPathLevel, setup.babaPathLevel];
    };
    expect([paths(), paths('7', 'x'), paths('6', '1')]).toEqual([
      [0, 0],
      [0, 0],
      [6, 1],
    ]);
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
        appliesLater?.({ config: saved, encounterSnapshot: engine?.getEncounterSnapshot() }),
      ]),
    );
  const NONE = {
    wardensStart: null,
    wardensRaidLevel: null,
    wardensZebakPathLevel: null,
    wardensBabaPathLevel: null,
    wardensInsanity: null,
    wardensDehydration: null,
    wardensFallingFloor: null,
  };

  it('says it waits for a restart, until it is changed back or the run restarts with it', () => {
    const { engine, step } = run();
    step(30);
    expect(notes({}, engine)).toEqual(NONE);
    for (const saved of [
      { wardensStart: '5' },
      { wardensRaidLevel: '450' },
      { wardensZebakPathLevel: '4' },
      { wardensBabaPathLevel: '1' },
      { wardensInsanity: true },
      { wardensDehydration: true },
      { wardensFallingFloor: false },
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

  it('takes a recording from before path levels as fought at level 0', () => {
    const { engine } = run();
    const recorded = engine.getEncounterSnapshot();
    if (recorded.kind !== 'wardens') throw new Error('expected a Wardens snapshot');
    const { zebakPathLevel, babaPathLevel, ...state } = recorded.state;
    expect([zebakPathLevel, babaPathLevel]).toEqual([0, 0]);
    const old = { ...recorded, state };
    const pathNotes = (config: Partial<MechanicsConfig>) =>
      WARDENS_CONTROLS.mechanicsToggles
        .filter(({ key }) => key === 'wardensZebakPathLevel' || key === 'wardensBabaPathLevel')
        .map(({ appliesLater }) => appliesLater?.({ config, encounterSnapshot: old }));
    expect(pathNotes({})).toEqual([null, null]);
    expect(pathNotes({ wardensZebakPathLevel: '3' })).toEqual(['On restart', null]);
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
      engine.advanceTick(engine.playerPosition);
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
    const hits = engine.getDamageHistory().filter(({ source }) => source === LIGHTNING_DAMAGE_SOURCE);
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
      const at = engine.playerPosition;
      const next = graphics(ticks, WARDENS_SPOTANIMS.shadow).get(engine.currentTick - 1) ?? [];
      const near = next
        .map((tile) => tile.split(',').map(Number) as Coordinate)
        .find(([x]) => Math.abs(x - at[0]) <= 2);
      step(1, near ?? at);
    }
    const hits = engine.getDamageHistory().filter(({ source }) => source === LIGHTNING_DAMAGE_SOURCE);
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
    expect(engine.playerPosition).toEqual(target);
    step(1, target[0] > 32 ? [target[0] - 1, 37] : [target[0] + 1, 37]);
    expect(engine.currentTick).toBe(firstShadow! + 3);
    const hits = engine.getDamageHistory().filter(({ source }) => source === LIGHTNING_DAMAGE_SOURCE);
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
  it('is hurt and pushed a tile south-west the same tick', () => {
    const { engine, ticks, step } = run({ wardensStart: 'enrage', infiniteHealth: false });
    // Reach the middle of the back row, which always goes on the row's first tick: H + 6, tick 8.
    step(5, [32, 45]);
    step(2);
    expect(engine.playerPosition).toEqual([32, 45]);
    step(1);
    expect(ticks.at(-1)!.clock).toBe(6);
    expect(engine.playerPosition).toEqual([31, 44]);
    expect(isWalkableTile(32, 45)).toBe(false);
    const hits = engine.getDamageHistory().filter(({ tick, targetId }) => tick === 8 && targetId === 'player');
    expect(hits.map(({ source }) => source)).toEqual([FALLING_FLOOR_DAMAGE_SOURCE]);
    const [least, most] = FALLING_TILE_ROLL.map((roll) => scaleRaidDamage(roll, 300));
    expect(hits[0]!.baseDamage).toBeGreaterThanOrEqual(least!);
    expect(hits[0]!.baseDamage).toBeLessThanOrEqual(most!);
    expect(engine.getLastTickEvents().find(({ type }) => type === 'player_forced_move')).toMatchObject({
      from: [32, 45],
      to: [31, 44],
      sequenceId: FALLING_TILE_PUSH_SEQ,
      stumble: true,
    });
  });

  it("draws Ba-Ba's rock to the tile they began the tick on, not the one they were moved to", () => {
    const { engine, ticks, step } = run({ wardensStart: 'enrage' }, 0);
    step(8, [32, 45]);
    expect(engine.playerPosition).toEqual([31, 44]);
    expect(graphics(ticks, WARDENS_PHANTOM_SPOTANIMS.babaRock).get(8)).toEqual(['32,45']);
  });

  it('is hit by the push and then by a rock landing that tick on the tile they are pushed off', () => {
    const { engine, ticks, step } = run(
      { wardensStart: 'enrage', wardensZebakAttacks: false, wardensLightning: false },
      2,
    );
    // The middle of the second row goes on tick 26, six ticks after a rock was thrown at it.
    step(25, [32, 44]);
    expect(engine.playerPosition).toEqual([32, 44]);
    expect(graphics(ticks, WARDENS_PHANTOM_SPOTANIMS.babaRock).get(20)).toEqual(['32,44']);
    step(1);
    expect(engine.playerPosition).toEqual([31, 43]);
    const hits = engine.getDamageHistory().filter(({ tick, targetId }) => tick === 26 && targetId === 'player');
    expect(hits.map(({ source }) => source)).toEqual([FALLING_FLOOR_DAMAGE_SOURCE, BABA_ROCK_DAMAGE_SOURCE]);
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
    expect(thrall.position).toEqual([31, 44]);
    expect(isWalkableTile(...thrall.position)).toBe(true);
  });

  it('cannot walk back out onto the collapsed floor', () => {
    const { engine, step } = run();
    step(6, [32, 42]);
    expect(engine.playerPosition[1]).toBe(37);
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
    const rocks = engine.getDamageHistory().filter(({ source }) => source === BABA_ROCK_DAMAGE_SOURCE);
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
      .getDamageHistory()
      .find(({ tick, source }) => tick === launch + 8 && source === "Zebak's phantom");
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
    const hit = engine.getDamageHistory().find(({ tick, source }) => tick === 12 && source === "Zebak's phantom")!;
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

  it('changes Zebak’s style by a roll under the chance fitted to how long he has had it', () => {
    const { encounter, engine, ticks, step } = run();
    const zebak = engine['worldState'].getNpc(ZEBAK_PHANTOM_ACTOR_ID)!;
    const state = zebak.state as ZebakPhantomState;
    expect(Reflect.get(encounter, 'phantomRandom')).toBeTypeOf('function');
    /** What he throws on his next turn, having attacked as `streak` says, when his every roll is `roll`. */
    const throws = (streak: ZebakPhantomState['streak'], roll: number) => {
      Reflect.set(encounter, 'phantomRandom', () => roll);
      state.streak = streak;
      zebak.combat.nextActionTick = engine.currentTick + 1;
      step();
      const ids = ticks.at(-1)!.visuals.flatMap(({ projectiles }) => projectiles.map(({ spotAnimId }) => spotAnimId));
      return ids.includes(WARDENS_PHANTOM_SPOTANIMS.zebakMagic) ? 'magic' : 'range';
    };
    // Held against the recorded changes in `capture.test.ts`. After six the chance stays as it is.
    [0.2, 0.23, 0.26, 0.29, 0.34, 0.41, 0.41, 0.41].forEach((chance, index) => {
      const attacks = index + 1;
      for (const [style, other] of [
        ['magic', 'range'],
        ['range', 'magic'],
      ] as const) {
        expect(throws({ style, attacks }, chance - 1e-9), `after ${attacks}`).toBe(other);
        expect(state.streak).toEqual({ style: other, attacks: 1 });
        expect(throws({ style, attacks }, chance), `after ${attacks}`).toBe(style);
        expect(state.streak).toEqual({ style, attacks: attacks + 1 });
      }
    });
    expect([throws(null, 0.5 - 1e-9), throws(null, 0.5)]).toEqual(['magic', 'range']);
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

describe('path levels', () => {
  const spots = WARDENS_PHANTOM_SPOTANIMS;
  const FIRST_PAIR: readonly number[] = [spots.zebakMagic, spots.zebakRanged];
  const SECOND_PAIR: readonly number[] = [spots.zebakMagicSecond, spots.zebakRangedSecond];
  const levels = (zebak: number, baba: number) => ({
    wardensZebakPathLevel: String(zebak),
    wardensBabaPathLevel: String(baba),
  });
  const hitsFrom = (engine: SimulationEngine, from: string) =>
    engine.getDamageHistory().filter(({ source }) => source === from);
  /** Zebak's shots: the tick, what he threw, and when it burst, reached the player and was drawn doing so. */
  const shots = (ticks: ReturnType<typeof run>['ticks']) =>
    ticks.flatMap(({ tick, visuals }) =>
      visuals
        .filter((v) => v.animations.some(({ actorId }) => actorId === ZEBAK_PHANTOM_ACTOR_ID))
        .map(({ projectiles: [shot, split], graphics: [burst, impact] }) => ({
          tick,
          id: shot!.spotAnimId,
          flights: [shot!, split!].map((flight) => [flight.startDelayCycles, flight.endDelayCycles]),
          graphics: [burst!.delayCycles, impact!.delayCycles],
          rest: [split!.spotAnimId, burst!.spotAnimId, impact!.spotAnimId],
        })),
    );

  it('are 0 unless chosen, and then change nothing', () => {
    const [absent, zero] = [run(), run(levels(0, 0))];
    for (const { step } of [absent, zero]) step(60);
    expect(zero.ticks).toEqual(absent.ticks);
    expect(zero.engine.getState().damageHistory).toEqual(absent.engine.getState().damageHistory);
    expect(publicState(absent.engine)).toMatchObject({ zebakPathLevel: 0, babaPathLevel: 0 });
  });

  it('take effect when chosen before the first tick, and are published', () => {
    const { engine, ticks, step } = run();
    engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), ...levels(4, 3) });
    expect(publicState(engine)).toMatchObject({ zebakPathLevel: 4, babaPathLevel: 3 });
    step(20);
    expect(shots(ticks).every(({ id }) => SECOND_PAIR.includes(id))).toBe(true);
  });

  it.each([
    { level: 1, pair: FIRST_PAIR, flights: [30, 120, 210], delay: 8 },
    { level: 2, pair: SECOND_PAIR, flights: [30, 120, 210], delay: 8 },
    { level: 3, pair: SECOND_PAIR, flights: [30, 120, 210], delay: 8 },
    { level: 4, pair: SECOND_PAIR, flights: [30, 90, 150], delay: 6 },
    { level: 6, pair: SECOND_PAIR, flights: [30, 90, 150], delay: 6 },
  ])("give Zebak's shot its look and its flight (level $level)", ({ level, pair, flights, delay }) => {
    const base = run();
    const { engine, ticks, step } = run(levels(level, 0));
    for (const fight of [base, { step }]) fight.step(60);
    const thrown = shots(ticks);
    expect(new Set(thrown.map(({ id }) => id))).toEqual(new Set(pair));
    const [launch, burst, impact] = flights;
    for (const shot of thrown) {
      expect(shot.flights).toEqual([
        [launch, burst],
        [burst, impact],
      ]);
      expect(shot.graphics).toEqual([burst, impact]);
    }
    // The styles, what the shot splits into and where it bursts and lands are the same at every level.
    const styles = (list: ReturnType<typeof shots>, [magic]: readonly number[]) => list.map(({ id }) => id === magic);
    const atZero = shots(base.ticks);
    expect(styles(thrown, pair)).toEqual(styles(atZero, FIRST_PAIR));
    expect(thrown.map(({ rest }) => rest)).toEqual(atZero.map(({ rest }) => rest));
    expect(hitsFrom(engine, "Zebak's phantom").map(({ tick }) => tick)).toEqual(
      thrown.map(({ tick }) => tick + delay).filter((tick) => tick <= 60),
    );
  });

  it.each([
    { clicked: 5, blocked: true },
    { clicked: 6, blocked: false },
  ])('read the prayer as the sixth tick starts at level 4 (click on tick +$clicked)', ({ clicked, blocked }) => {
    const { engine, ticks, step } = run(levels(4, 0));
    while (shots(ticks).length === 0) step();
    const [{ tick: launch, id }] = shots(ticks) as [ReturnType<typeof shots>[number]];
    step(clicked - 1);
    const prayer = id === spots.zebakMagicSecond ? PrayerType.ProtectMagic : PrayerType.ProtectRange;
    engine.applyAction({ type: 'protectionPrayer', prayer });
    step(7 - clicked);
    const hit = hitsFrom(engine, "Zebak's phantom")[0];
    expect(hit).toMatchObject({ tick: launch + 6, prayedCorrectly: blocked });
    expect(hit?.effectiveDamage).toBe(blocked ? 0 : hit?.baseDamage);
  });

  it.each([
    { wardensInsanity: false, zebak: 5, baba: 5, rock: spots.babaRock, delay: 6 },
    { wardensInsanity: true, zebak: 4, baba: 3, rock: spots.babaFastRock, delay: 4 },
  ])("leave the pace and Ba-Ba's rock alone (Insanity $wardensInsanity)", ({
    wardensInsanity,
    zebak,
    baba,
    rock,
    delay,
  }) => {
    const { engine, ticks, step } = run({ wardensInsanity, ...levels(6, 6) });
    step(50);
    const gaps = (values: number[]) => new Set(values.slice(1).map((value, index) => value - values[index]!));
    const rocks = [...graphics(ticks, rock).keys()];
    expect(gaps(shots(ticks).map(({ tick }) => tick))).toEqual(new Set([zebak]));
    expect(gaps(rocks)).toEqual(new Set([baba]));
    expect(hitsFrom(engine, BABA_ROCK_DAMAGE_SOURCE).map(({ tick }) => tick)).toEqual(
      rocks.map((tick) => tick + delay).filter((tick) => tick <= 50),
    );
  });

  it('scale only their own phantom, not the lightning, the falling tiles or the Warden', () => {
    const fight = (zebak: number, baba: number) => {
      const { engine, step } = run({ wardensStart: 'enrage', wardensRaidLevel: '175', ...levels(zebak, baba) });
      step(5, [32, 45]);
      step(150);
      const dealt = (source: string) => hitsFrom(engine, source).map(({ baseDamage }) => baseDamage);
      return {
        zebak: dealt("Zebak's phantom"),
        rocks: dealt(BABA_ROCK_DAMAGE_SOURCE),
        others: [dealt(LIGHTNING_DAMAGE_SOURCE), dealt(FALLING_FLOOR_DAMAGE_SOURCE)],
        warden: [npc(engine, WARDEN_ACTOR_ID).vitals.maxHp, npc(engine, WARDEN_ACTOR_ID).formulaStats],
        accuracy: npc(engine, ZEBAK_PHANTOM_ACTOR_ID).formulaStats,
      };
    };
    const [base, crondis, apmeken] = [fight(0, 0), fight(3, 0), fight(0, 4)];
    expect(base.others.every((hits) => hits.length > 0)).toBe(true);
    // The rolls are the same, so each rock is the same roll scaled further.
    const roll = (hit: number) => [13, 14, 15, 16, 17].find((value) => scaleRaidDamage(value, 175) === hit)!;
    expect(apmeken).toEqual({ ...base, rocks: base.rocks.map((hit) => scaleRaidDamage(roll(hit), 175, 4)) });
    expect(Math.max(...apmeken.rocks)).toBeGreaterThan(scaleRaidDamage(17, 175));
    expect(crondis).toEqual({ ...base, zebak: expect.anything() });
    expect(Math.max(...crondis.zebak)).toBeGreaterThan(Math.max(...base.zebak));
    expect(Math.max(...crondis.zebak)).toBeLessThanOrEqual(scaleRaidDamage(16, 175, 3));
  });
});

describe('the practice switches', () => {
  /** What each mechanic showed on every tick it did something: its graphics, projectiles and clips as drawn. */
  const shown = (ticks: ReturnType<typeof run>['ticks']) => {
    const attack = (id: string) =>
      ticks.flatMap(({ tick, visuals }) =>
        visuals
          .filter((v) => v.animations.some((a) => a.actorId === id))
          .map((v) => [tick, JSON.stringify([v.projectiles, v.graphics])] as const),
      );
    return {
      zebak: attack(ZEBAK_PHANTOM_ACTOR_ID),
      baba: attack(BABA_PHANTOM_ACTOR_ID),
      shadows: [...graphics(ticks, WARDENS_SPOTANIMS.shadow)],
      bolts: [...graphics(ticks, WARDENS_SPOTANIMS.bolt)],
      tiles: ticks.flatMap(({ tick, visuals }) =>
        visuals
          .flatMap((v) => v.projectiles)
          .filter(({ spotAnimId }) => spotAnimId === WARDENS_SPOTANIMS.fallenTile)
          .map(({ sourcePosition }) => [tick, String(sourcePosition)] as const),
      ),
      flashes: [...graphics(ticks, WARDENS_SPOTANIMS.amascutFlash).keys()],
    };
  };
  const SOURCES = { zebak: "Zebak's phantom", baba: BABA_ROCK_DAMAGE_SOURCE, lightning: LIGHTNING_DAMAGE_SOURCE };
  const hitTicks = (engine: SimulationEngine, source: string) =>
    engine
      .getDamageHistory()
      .filter((hit) => hit.source === source)
      .map(({ tick }) => tick);
  const allOn = () => {
    const fight = run({ wardensStart: 'enrage' });
    fight.step(90);
    return shown(fight.ticks);
  };

  it('are all on unless switched off, and change nothing then', () => {
    const switches = ['wardensZebakAttacks', 'wardensBabaAttacks', 'wardensLightning', 'wardensFallingFloor'];
    for (const key of switches) expect(WARDENS_CONTROLS.defaultMechanicsConfig[key]).toBe(true);
    const absent = run({ wardensStart: 'enrage' });
    const on = run({ wardensStart: 'enrage', ...Object.fromEntries(switches.map((key) => [key, true])) });
    for (const { step } of [absent, on]) step(120);
    const outcome = ({ engine }: typeof on) => {
      const { encounter, damageHistory } = engine.getState();
      return { encounter, hits: damageHistory };
    };
    expect(outcome(on)).toEqual(outcome(absent));
    expect(shown(on.ticks)).toEqual(shown(absent.ticks));
    expect(publicState(on.engine)).not.toHaveProperty('floorHeld');
  });

  it.each([
    { key: 'wardensZebakAttacks', source: SOURCES.zebak, off: ['zebak'] },
    { key: 'wardensBabaAttacks', source: SOURCES.baba, off: ['baba'] },
    { key: 'wardensLightning', source: SOURCES.lightning, off: ['shadows', 'bolts'] },
  ])('$key off stops that alone, and leaves every other draw where it was', ({ key, source, off }) => {
    const { engine, ticks, step } = run({ wardensStart: 'enrage', [key]: false });
    step(90);
    const expected = allOn();
    expect(shown(ticks)).toEqual({ ...expected, ...Object.fromEntries(off.map((part) => [part, []])) });
    expect(hitTicks(engine, source)).toEqual([]);
  });

  it.each([
    { key: 'wardensZebakAttacks', part: 'zebak', source: SOURCES.zebak, wardensInsanity: false },
    { key: 'wardensZebakAttacks', part: 'zebak', source: SOURCES.zebak, wardensInsanity: true },
    { key: 'wardensBabaAttacks', part: 'baba', source: SOURCES.baba, wardensInsanity: false },
    { key: 'wardensBabaAttacks', part: 'baba', source: SOURCES.baba, wardensInsanity: true },
  ] as const)('$key off mid-fight drops what is in the air, and on again keeps his cadence (Insanity $wardensInsanity)', ({
    key,
    part,
    source,
    wardensInsanity,
  }) => {
    const usual = run({ wardensInsanity });
    usual.step(80);
    const cadence = shown(usual.ticks)[part].map(([tick]) => tick);

    // Off at each place in the cadence, on again at each.
    for (let shift = 0; shift < 5; shift++) {
      const { engine, ticks, step } = run({ wardensInsanity });
      step(20 + shift);
      engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), [key]: false });
      step(23);
      engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), [key]: true });
      step(80 - engine.currentTick);
      const attacks = shown(ticks)[part].map(([tick]) => tick);
      expect(attacks).toEqual(cadence.filter((tick) => tick <= 20 + shift || tick > 43 + shift));
      const hits = hitTicks(engine, source);
      expect(hits.some((tick) => tick <= 20 + shift)).toBe(true);
      const firstBack = attacks.find((tick) => tick > 43 + shift)!;
      expect(hits.filter((tick) => tick > 20 + shift && tick <= firstBack)).toEqual([]);
      expect(hits.some((tick) => tick > firstBack)).toBe(true);
    }
  });

  it('lightning off mid-fight drops its bolts, and on again waits for a whole wave', () => {
    const usual = run({ wardensStart: 'enrage' });
    usual.step(80);
    const expected = shown(usual.ticks);
    const waveStarts = expected.shadows.map(([tick]) => tick).filter((tick) => (tick - 7) % 6 === 0);
    for (let shift = 0; shift < 6; shift++) {
      const { engine, ticks, step } = run({ wardensStart: 'enrage' });
      step(25 + shift);
      engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), wardensLightning: false });
      step(12);
      engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), wardensLightning: true });
      step(80 - engine.currentTick);
      const back = waveStarts.find((tick) => tick > 37 + shift)!;
      const kept = (tick: number) => tick <= 25 + shift || tick >= back;
      const { shadows, bolts } = shown(ticks);
      expect(shadows).toEqual(expected.shadows.filter(([tick]) => kept(tick)));
      expect(bolts).toEqual(expected.bolts.filter(([tick]) => tick <= 25 + shift || tick >= back + 3));
    }
  });

  it.each([
    { wardensStart: 'enrage', rows: 9, wardensInsanity: false },
    { wardensStart: '4', rows: 4, wardensInsanity: false },
    { wardensStart: '4', rows: 4, wardensInsanity: true },
  ])('a floor that never falls keeps its $rows rows and its lightning, with no cue of a fall (Insanity $wardensInsanity)', ({
    wardensStart,
    rows,
    wardensInsanity,
  }) => {
    const usual = run({ wardensStart, wardensInsanity });
    usual.step(600);
    // Opened after the other is done: the arena is one for all engines.
    const { engine, ticks, step } = run({ wardensStart, wardensInsanity, wardensFallingFloor: false });
    const opened = publicState(engine).fallenTiles;
    const cues: unknown[] = [];
    for (let tick = 0; tick < 600; tick++) {
      step();
      cues.push(...engine.getLastTickEvents().filter(({ type }) => type === WARDENS_AUDIO_EVENT));
    }
    expect(publicState(engine)).toMatchObject({ rowsStanding: rows, fallenTiles: opened, floorHeld: true });
    expect(isWalkableTile(32, 36 + rows)).toBe(true);
    const held = shown(ticks);
    expect([held.tiles, held.flashes, cues]).toEqual([[], [], []]);
    // The phantoms take no notice.
    const falling = shown(usual.ticks);
    expect([held.zebak, held.baba]).toEqual([falling.zebak, falling.baba]);
    // It opens as the fight's own does, and from there on neither thickens nor strikes a fallen tile.
    expect(held.shadows[0]).toEqual(falling.shadows[0]);
    for (const [, tiles] of held.shadows) {
      for (const tile of tiles) expect(isWalkableTile(...(tile.split(',').map(Number) as Coordinate)), tile).toBe(true);
    }
    const mean = (waves: typeof held.shadows) => waves.reduce((sum, [, tiles]) => sum + tiles.length, 0) / waves.length;
    expect(Math.abs(mean(held.shadows.slice(-100)) - mean(held.shadows.slice(0, 100)))).toBeLessThan(0.75);
  });

  it('keeps the floor of the run through a change, until the next one', () => {
    const { engine, step } = run({ wardensStart: 'enrage' });
    step(12);
    engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), wardensFallingFloor: false });
    step(18);
    expect(publicState(engine).rowsStanding).toBe(7);
    engine.reset();
    step(30);
    expect(publicState(engine).rowsStanding).toBe(9);
  });

  it('replays and takes over a recorded fight with switches changed at setup and during it, state for state', () => {
    const changes: Record<number, Partial<MechanicsConfig>> = {
      18: { wardensZebakAttacks: false },
      25: { wardensLightning: false, wardensBabaAttacks: false },
      // Only the next run would take this one up.
      33: { wardensFallingFloor: true },
      39: { wardensLightning: true },
      46: { wardensZebakAttacks: true, wardensBabaAttacks: true },
    };
    const LAST = 60;
    const { engine } = run({ wardensStart: 'enrage', wardensFallingFloor: false });
    const recorder = new ReplayRecorder();
    recorder.startRun(engine.getRunConfig());
    recorder.recordFrame(0, engine.playerPosition, engine.getState(), []);
    for (let tick = 1; tick <= LAST; tick++) {
      if (changes[tick]) engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), ...changes[tick] });
      if (tick === 5) {
        const action: EngineAction = { type: 'attackTarget', targetId: WARDEN_ACTOR_ID };
        recorder.recordAction(action);
        engine.applyAction(action);
      }
      const input = engine.playerPosition;
      engine.advanceTick(input);
      recorder.recordFrame(engine.currentTick, input, engine.getState(), engine.getLastTickEvents());
    }
    expect(publicState(engine)).toMatchObject({ rowsStanding: 9, floorHeld: true });

    const frames = recorder.getReconstructionFrames();
    expect(frames).toHaveLength(LAST + 1);
    // The opening, mid-fight, just after each kind of change, and the end.
    for (const handoff of [0, 26, 34, 47, LAST]) {
      const rebuilt = reconstructReplayPrefix(recorder.getRunConfig()!, frames, handoff, null)!;
      expect(diffResumableState(recorder.getFrame(handoff)!.state, rebuilt.getState()), `handoff ${handoff}`).toEqual(
        [],
      );
      // Taken over there and played on as it was, it stays the same fight. Its setup is the run's own from
      // there on (`keepRunStartSetup`), so it does not take up the change saved for the next one.
      const { wardensFallingFloor } = rebuilt.getMechanicsConfig();
      for (let tick = handoff + 1; tick <= LAST; tick++) {
        const frame = frames[tick]!;
        rebuilt.setMechanicsConfig(frame.state.mechanicsConfig);
        for (const action of frame.actions) rebuilt.applyAction(action);
        rebuilt.advanceTick(frame.input);
        const recorded = recorder.getFrame(tick)!.state;
        const expected = { ...recorded, mechanicsConfig: { ...recorded.mechanicsConfig, wardensFallingFloor } };
        expect(diffResumableState(expected, rebuilt.getState()), `handoff ${handoff}, tick ${tick}`).toEqual([]);
      }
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
    const hitsAtKill = engine.getDamageHistory().length;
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
    const encounter = engine.getEncounterSnapshot();
    expect(structuredClone(encounter)).toEqual(encounter);
  });
});

const ATTACKER: PlayerFormulaActor = {
  kind: 'player',
  levels: { attack: 99, strength: 99, defence: 99, ranged: 99, magic: 99 },
  stance: 'Accurate',
};

describe('raid level', () => {
  it('scales his Hitpoints to the recorded heals', () => {
    expect([0, 340, 350, 355, 440].map(wardenMaxHp)).toEqual([880, 2080, 2110, 2130, 2430]);
    expect([340, 350, 355, 440].map((level) => Math.floor(wardenMaxHp(level) / 5))).toEqual([416, 422, 426, 486]);
  });

  it('caps the damage increase at 150% and scales the whole defence roll', () => {
    expect(scaleRaidDamage(10, 300)).toBe(22);
    expect(scaleRaidDamage(10, 375)).toBe(25);
    expect(scaleRaidDamage(10, 600)).toBe(25);
    expect(wardenFormulaStats(500).levels.defence).toBe(180);
  });

  it('scales his defence roll in whole numbers at every raid level, Defence and bonus', () => {
    const wrong: string[] = [];
    for (let raidLevel = 0; raidLevel <= 600; raidLevel += 5) {
      const stats = wardenFormulaStats(raidLevel);
      const { stab, slash, crush } = WARDEN_BASE_STATS.defensive;
      for (const [style, bonus] of [
        ['melee_stab', stab],
        ['melee_slash', slash],
        ['melee_crush', crush],
      ] as const) {
        for (let defence = 0; defence <= 180; defence++) {
          const target = { kind: 'npc' as const, ...stats, levels: { ...stats.levels, defence } };
          const { defenceRoll } = calculatePlayerNpcRollDetails(ATTACKER, target, style, createEmptyStats());
          const exact = (BigInt(defence + 9) * BigInt(bonus + 64) * BigInt(250 + raidLevel)) / 250n;
          if (BigInt(defenceRoll) !== exact)
            wrong.push(`${raidLevel} ${style} ${defence}: ${defenceRoll}, not ${exact}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it("scales Zebak's attack roll in whole numbers at every raid level", () => {
    for (let raidLevel = 0; raidLevel <= 600; raidLevel += 5) {
      const roll = npcAttackRoll({ kind: 'npc', ...zebakFormulaStats(raidLevel) }, 'magic');
      expect(roll, String(raidLevel)).toBe(Number((159n * 214n * BigInt(250 + raidLevel)) / 250n));
    }
  });

  // Soul Rend takes off the infobox's bonus of 20; what is left still grows with the raid level.
  it('keeps the raid level on a defence roll whose Magic Defence is drained', () => {
    const warden = { npcTypeId: 1, formulaStats: wardenFormulaStats(500), debuffs: { magicDefenceDrain: 99 } };
    const actor = npcFormulaActor(warden);
    if (actor === null) throw new Error('Expected formula stats');
    expect(calculatePlayerNpcRollDetails(ATTACKER, actor, 'magic', createEmptyStats()).defenceRoll).toBe(159 * 64 * 3);
  });

  it('keeps his freeze immunity, which differs from the infobox', () => {
    expect(wardenFormulaStats(0).freezeResistance).toBe(100);
  });

  // A Twisted bow reads the higher of his Magic level, 150, and his magic attack bonus.
  it.each([0, 300, 600])("has the infobox's magic attack bonus at raid level %i", (raidLevel) => {
    expect(wardenFormulaStats(raidLevel).offensive.magic).toBe(230);
  });
});

describe('path level damage', () => {
  it('adds 8% for the first level and 5% for each after it, on top of the capped raid level', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((level) => scaleRaidDamage(100, 0, level))).toEqual([
      100, 108, 113, 118, 123, 128, 133,
    ]);
    expect(scaleRaidDamage(100, 600, 6)).toBe(332);
  });

  it('gives the recorded rocks', () => {
    expect(scaleRaidDamage(16, 170, 4)).toBe(33);
    expect(scaleRaidDamage(15, 320, 2)).toBe(38);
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
      for (let tick = 0; tick < count; tick++) engine.advanceTick(engine.playerPosition);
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
