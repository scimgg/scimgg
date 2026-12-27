import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PartnerTick } from '../../../core/partners/observation';
import { ReplayRecorder, type ReplayRecorderData } from '../../../core/ReplayRecorder';
import { mulberry32 } from '../../../core/rng';
import type { SimulationEngine } from '../../../core/SimulationEngine';
import {
  athanatosHp,
  matomenosHp,
  VERZIK_MAX_RAID_SCALE,
  verzikMaxHp,
  verzikNylocasHp,
  verzikWebHp,
} from '../../../npcs/verzik/scaling';
import { canonical, fnv1a } from '../../../test/helpers/canonicalDigest';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../types/inventory';
import { createDefaultStats } from '../../../types/playerState';
import type { Coordinate, MechanicsConfig } from '../../../types/simulation';
import { RAID_SCALE_KEY } from '../../raidScale';
import { composeRouteQuery, encounterRouteMechanics } from '../../routeQuery';
import { createSimulationEngineForNewRun, reconstructReplayPrefix } from '../../simulationEngineFactory';
import { VERZIK_ROOM } from '../arena';
import type { VerzikPracticePhase } from '../commands';
import {
  VERZIK_ACTOR_ID,
  VERZIK_FOOTPRINT,
  VERZIK_PHASE_THREE_ID,
  VERZIK_TORNADO_ID,
  VERZIK_TORNADO_NPC_ID,
  verzikTornadoId,
} from '../constants';
import { verzikMelee } from '../partner/melee';
import { verzikFacts } from '../partner/view';
import { VERZIK_MAX_PARTNERS } from '../players';
import { VERZIK_PHASE_JUMPS, VERZIK_START_KEY, VERZIK_WEBS_HP_KEY } from '../VerzikEncounter';
import { EVERYONE, FOUR, installRoomForEachTest, ONE, Team, THREE, TWO, USER } from './verzikTeamHelpers';

/** A team's run from its start to its end: size, starts, jumps, deaths, restarts and replays. */

vi.setConfig({ testTimeout: 60_000 });
installRoomForEachTest();

const STARTS = ['phase-two-entry', 'phase-three', 'webs', 'enrage'] as const;
const SIZES = [1, 2, 3, 4, 5] as const;
const MAX_HP = [2625, 2625, 2625, 3062, 3500];

describe('raid scale', () => {
  const boss = (team: Team) =>
    team.world.getNpc(VERZIK_ACTOR_ID) ?? team.world.getNpc(VERZIK_PHASE_THREE_ID) ?? expect.fail('Expected her');
  const openingHp = (start: string, maxHp: number) =>
    start === 'webs' ? Math.round(maxHp * 0.27) : start === 'enrage' ? Math.floor(maxHp / 5) : maxHp;

  it.each(STARTS)('is the party’s on Auto and never below it, from %s', (start) => {
    for (const size of SIZES) {
      for (const chosen of [undefined, ...SIZES]) {
        const team = new Team(size, { start, mechanics: { [RAID_SCALE_KEY]: chosen?.toString() } });
        if (start === 'phase-two-entry') team.to(13);
        const maxHp = MAX_HP[Math.max(size, chosen ?? 0) - 1];
        expect(boss(team).vitals, `${size} at ${chosen}`).toEqual({ hp: openingHp(start, maxHp), maxHp });
      }
    }
  });

  it('gives everything of hers the five-player hitpoints times 75%, 87.5% or 100%, rounded down', () => {
    const rows = [verzikMaxHp, matomenosHp, athanatosHp, verzikNylocasHp, verzikWebHp].map((hp) => SIZES.map(hp));
    expect(rows).toEqual([
      MAX_HP,
      [150, 150, 150, 175, 200],
      [135, 135, 135, 157, 180],
      [18, 18, 18, 21, 25],
      [7, 7, 7, 8, 10],
    ]);
  });

  it('sizes the adds, and leaves counts and targets to who is there', () => {
    for (const [scale, red, purple] of [
      [3, 150, 135],
      [4, 175, 157],
      [5, 200, 180],
    ]) {
      const team = new Team(1, { start: 'phase-two-combat', mechanics: { [RAID_SCALE_KEY]: String(scale) } });
      team.hold();
      team.step();
      team.phaseTwo['hazards'].push({ kind: 'purple', tile: [24, 20], tick: 2 });
      team.bossTwo.vitals.hp = 900;
      team.bossTwo.combat.nextActionTick = 3;
      team.step(2);
      const adds = team.world.getNpcs().filter(({ role }) => role === 'minion');
      expect(adds.map(({ vitals }) => vitals.maxHp)).toEqual([purple, red]);
    }
  });

  it('is kept through deaths, the change of phase and practice jumps', () => {
    const team = new Team(4, { start: 'phase-two-combat' });
    team.killNextTick(TWO);
    team.step();
    team.killNextTick(THREE);
    team.step();
    expect(boss(team).vitals.maxHp).toBe(3062);
    for (const [phase, hp] of [
      ['phase-two-combat', 3062],
      ['reds', 1071],
      ['phase-three', 3062],
      ['webs', 827],
      ['enrage', 612],
    ] as const) {
      team.engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase });
      team.step();
      expect(boss(team).vitals, phase).toEqual({ hp, maxHp: 3062 });
    }
  });

  it('is the chosen one through the change of phase, a jump and a restart too', () => {
    const team = new Team(2, { start: 'phase-two-combat', mechanics: { [RAID_SCALE_KEY]: '4' } });
    team.to(3);
    team.bossTwo.vitals.hp = 1;
    team.engine['applyNpcImpact']({
      attackerId: VERZIK_ACTOR_ID,
      targetId: VERZIK_ACTOR_ID,
      attackKind: 'typeless',
      style: 'typeless',
      rolledDamage: 50,
      accuracySucceeded: true,
      sourceDeathPolicy: 'persist',
    });
    team.step(8);
    expect(team.bossThree.vitals).toEqual({ hp: 3062, maxHp: 3062 });
    team.engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'webs' });
    team.step();
    expect(boss(team).vitals).toEqual({ hp: 827, maxHp: 3062 });
    team.engine.reset(undefined, team.engine.getRunConfig());
    team.step();
    expect(team.bossTwo.vitals).toEqual({ hp: 3062, maxHp: 3062 });
  });

  it('is for the partners to read as this fight has it, not as the next is set up', () => {
    const team = new Team(2, { mechanics: { [RAID_SCALE_KEY]: '4' } });
    team.step();
    team.engine.setMechanicsConfig({ ...team.engine.getMechanicsConfig(), [RAID_SCALE_KEY]: '5' });
    team.step();
    const state = team.engine.getState();
    const self = { actor: team.actor(ONE) } as unknown as PartnerTick['self'];
    expect(verzikFacts({ state, events: [], self }).settings.raidScale).toBe(4);
  });

  it('sets where the reds and her enrage begin', () => {
    const reds = new Team(5, { start: 'phase-two-combat' });
    const spawned = (hp: number) => {
      reds.engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'phase-two-combat' });
      reds.step();
      reds.bossTwo.vitals.hp = hp;
      reds.step(4);
      return reds.clips(VERZIK_ACTOR_ID).at(-1)?.[1] === 'reds';
    };
    expect(spawned(1226)).toBe(false);
    expect(spawned(1225)).toBe(true);
    const enrage = new Team(5);
    enrage.to(6);
    enrage.hold();
    enrage.bossThree.vitals.hp = 701;
    expect(enrage.step().encounter['enraged']).toBe(false);
    enrage.bossThree.vitals.hp = 700;
    expect(enrage.step().encounter['enraged']).toBe(true);
  });

  it('is in a link beside her own choices', () => {
    const mechanics = { [VERZIK_START_KEY]: 'webs', [VERZIK_WEBS_HP_KEY]: '40', [RAID_SCALE_KEY]: '5' };
    const written = (of: Partial<MechanicsConfig>) => composeRouteQuery('verzik', of, { params: [], query: '' }).query;
    expect(written(mechanics)).toBe('phase=webs&hp=40&scale=5');
    expect(encounterRouteMechanics('verzik', '?phase=webs&hp=40&scale=5')).toEqual(mechanics);
    expect(written({ [RAID_SCALE_KEY]: '4' })).toBe('scale=4');
    expect(encounterRouteMechanics('verzik', '?phase=enrage')).not.toHaveProperty(RAID_SCALE_KEY);
    expect(VERZIK_MAX_RAID_SCALE).toBe(1 + VERZIK_MAX_PARTNERS);
  });
});

describe('the start', () => {
  it.each(STARTS)('gives everyone a tile of their own on the floor, from %s', (start) => {
    for (const size of SIZES) {
      const team = new Team(size, { start });
      const tiles = team.ids.map((id) => team.tileOf(id));
      expect(new Set(tiles.map(String)).size).toBe(size);
      for (const [x, y] of tiles) {
        expect(x >= VERZIK_ROOM.minX && x <= VERZIK_ROOM.maxX && y >= VERZIK_ROOM.minY && y <= VERZIK_ROOM.maxY).toBe(
          true,
        );
        const [herX, herY] = VERZIK_FOOTPRINT.position;
        expect(x >= herX && x < herX + 3 && y >= herY && y < herY + 3).toBe(false);
      }
    }
  });

  it('is rebuilt when the setup changes before the first tick', () => {
    const team = new Team(5, { start: 'phase-two-entry' });
    const setTo = (start: string) =>
      team.engine.setMechanicsConfig({ [VERZIK_START_KEY]: start, infiniteHealth: true });
    setTo('enrage');
    expect(team.ids.map((id) => team.tileOf(id))).toEqual([
      [32, 20],
      [33, 20],
      [31, 20],
      [34, 20],
      [30, 20],
    ]);
    const tornadoes = () => team.world.getNpcs().filter(({ npcTypeId }) => npcTypeId === VERZIK_TORNADO_NPC_ID);
    expect(tornadoes().map(({ id }) => id)).toEqual(EVERYONE.map(verzikTornadoId));
    setTo('phase-three');
    expect(tornadoes()).toEqual([]);
    expect(team.world.getNpcs().map(({ id }) => id)).toEqual([VERZIK_PHASE_THREE_ID]);
    setTo('phase-two-entry');
    expect(team.tileOf(USER)).toEqual([35, 26]);
    expect(team.tileOf(ONE)).toEqual([35, 27]);
  });

  it.each(SIZES)('at Enrage has a tornado for each of %i, three tiles off', (size) => {
    const team = new Team(size, { start: 'enrage' });
    for (const id of team.ids) {
      const [x, y] = team.tileOf(id);
      expect(team.npc(verzikTornadoId(id)).position).toEqual([x, y + 3]);
    }
    expect(verzikTornadoId(USER)).toBe(VERZIK_TORNADO_ID);
  });

  it('gives the enrage start’s tornadoes to who is there, with a slot left empty, and again after a restart', () => {
    const team = new Team(3, { start: 'enrage', slots: [2, 4] });
    const expected = [USER, TWO, FOUR].map((id) => {
      const [x, y] = team.tileOf(id);
      return [verzikTornadoId(id), [x, y + 3]];
    });
    const opening = () =>
      team.world
        .getNpcs()
        .filter(({ npcTypeId }) => npcTypeId === VERZIK_TORNADO_NPC_ID)
        .map(({ id, position }) => [id, [...position]]);
    expect(opening()).toEqual(expected);
    team.to(20);
    team.engine.reset(undefined, team.engine.getRunConfig());
    expect(opening()).toEqual(expected);
  });
});

describe('from Phase 2 to Phase 3', () => {
  it.each([2, 5])('takes a team of %i across, and picks a tank there', (size) => {
    const team = new Team(size, { start: 'phase-two-combat' });
    team.hold();
    team.to(3);
    team.bossTwo.vitals.hp = 1;
    team.engine['applyNpcImpact']({
      attackerId: VERZIK_ACTOR_ID,
      targetId: VERZIK_ACTOR_ID,
      attackKind: 'typeless',
      style: 'typeless',
      rolledDamage: 50,
      accuracySucceeded: true,
      sourceDeathPolicy: 'persist',
    });
    team.step(8);
    expect(team.bossThree.vitals).toEqual({ hp: MAX_HP[size - 1], maxHp: MAX_HP[size - 1] });
    expect(team.bossThree.combat.targetId).toBeNull();
    team.step(6);
    expect(team.ids).toContain(team.bossThree.combat.targetId);
  });
});

describe('a practice jump', () => {
  const jump = (team: Team, phase: VerzikPracticePhase) => {
    team.engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase });
    return team.step();
  };

  it('frees four partners from the webs and starts everyone’s fight afresh', () => {
    const walkOff = { 14: [{ kind: 'walk', to: [20, 16] }] } as const;
    const team = new Team(5, { inputs: { 1: walkOff, 2: walkOff, 3: walkOff, 4: walkOff } });
    const tile: Coordinate = [40, 20];
    team.putAll([tile, tile, tile, tile, tile]);
    team.to(8);
    team.encounter['webFlights'] = [{ tile, landTick: 9 }];
    team.encounter['greenBall'] = { recipientId: ONE, landTick: 12, passedBy: null, legs: 1 };
    team.step(3);
    const bound = () => team.ids.map((id) => team.encounter['players'].of(id).boundWeb !== null);
    expect(bound()).toEqual([true, true, true, true, true]);
    jump(team, 'enrage');
    expect(bound()).toEqual([false, false, false, false, false]);
    expect(team.world.getNpcs().filter(({ npcTypeId }) => npcTypeId === VERZIK_TORNADO_NPC_ID)).toHaveLength(5);
    expect(team.encounter['greenBall']).toBeNull();
    team.to(14);
    for (const id of EVERYONE.slice(1)) expect(team.tileOf(id), id).not.toEqual(tile);
  });

  it.each(Object.keys(VERZIK_PHASE_JUMPS) as VerzikPracticePhase[])('to %s goes on without the dead', (phase) => {
    const team = new Team(3);
    team.to(3);
    team.killNextTick(TWO);
    team.step(2);
    jump(team, phase);
    team.step(40);
    const partners = team.engine.getEncounterSnapshot().state;
    expect(partners).toMatchObject({ partners: [{ id: ONE }, { id: TWO, bodyLastTick: 12 }] });
    expect(team.world.getNpc(verzikTornadoId(TWO))).toBeNull();
    expect(team.engine.getDamageHistory().filter(({ targetId, tick }) => targetId === TWO && tick > 5)).toEqual([]);
  });
});

describe('the end', () => {
  it('is the user’s death, whoever else is alive', () => {
    const team = new Team(3, { mechanics: { infiniteHealth: false } });
    team.to(2);
    team.killNextTick(USER);
    team.step();
    expect(team.actor(USER).alive).toBe(false);
    team.engine.advanceTick([32, 20]);
    expect(team.engine.currentTick).toBe(3);
  });

  it('is not any partner’s, nor all of them', () => {
    const team = new Team(5);
    for (const id of EVERYONE.slice(1)) {
      team.killNextTick(id);
      team.step();
    }
    team.step(200);
    expect(team.tick).toBe(204);
    expect(team.bossThree.alive).toBe(true);
    expect(team.bossThree.combat.targetId === null || team.bossThree.combat.targetId === USER).toBe(true);
  });

  it('is hers as ever: everyone wins, and whoever is stuck is freed as she goes', () => {
    const team = new Team(2, { start: 'enrage' });
    team.to(8);
    team.putAll([
      [40, 20],
      [22, 20],
    ]);
    team.encounter['webFlights'] = [{ tile: [22, 20], landTick: 9 }];
    team.step();
    expect(team.encounter['players'].of(ONE).boundWeb).not.toBeNull();
    team.bossThree.vitals.hp = 1;
    team.engine['applyNpcImpact']({
      attackerId: VERZIK_PHASE_THREE_ID,
      targetId: VERZIK_PHASE_THREE_ID,
      attackKind: 'typeless',
      style: 'typeless',
      rolledDamage: 50,
      accuracySucceeded: true,
      sourceDeathPolicy: 'persist',
    });
    while (team.encounter.getOutcome().phase !== 'victory' && team.tick < 60) {
      team.engine.advanceTick([...team.tileOf(USER)]);
    }
    expect(team.encounter.getOutcome().phase).toBe('victory');
    expect(team.encounter['players'].of(ONE).boundWeb).toBeNull();
    expect(team.world.getNpcs().filter(({ npcTypeId }) => npcTypeId === VERZIK_TORNADO_NPC_ID)).toEqual([]);
  });
});

describe('a recorded fight with four partners', () => {
  beforeEach(() => {
    // A new run draws its encounter's seed here.
    vi.spyOn(Math, 'random').mockImplementation(mulberry32(0x01a5eed));
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function newRun(mechanics: Partial<MechanicsConfig>): SimulationEngine {
    return createSimulationEngineForNewRun({
      encounterConfig: { kind: 'verzik', mechanics: { infiniteHealth: true, ...mechanics } },
      enableIntro: false,
      stats: createDefaultStats(),
      inventory: createEmptyInventory(),
      equipment: {},
      combatSupplies: createEmptyCombatSupplies(),
      attackStylePerCategory: {},
      combatSeed: 0x1234abcd,
      partners: [
        { slot: 1, roleId: verzikMelee.id },
        { slot: 2, roleId: verzikMelee.id },
        { slot: 3, roleId: verzikMelee.id },
        { slot: 4, roleId: verzikMelee.id },
      ],
    });
  }

  /** Everything a tick left behind that the rest of the fight depends on, or anyone sees. */
  function traceOf(engine: SimulationEngine): string {
    const { eventLog: _log, damageHistory, ...state } = engine.getState();
    const world = engine['worldState'];
    return fnv1a(
      canonical({
        state,
        damage: damageHistory.length,
        players: world.getPlayers(),
        hits: world.pendingHits,
        // Their ids count on through a restart.
        events: engine.getLastTickEvents().map((event) => ({ ...event, eventId: undefined })),
      }),
    );
  }

  function playOn(engine: SimulationEngine, ticks: number, recorder?: ReplayRecorder): string[] {
    const trace: string[] = [];
    while (engine.currentTick < ticks) {
      const input = engine.playerPosition;
      const before = engine.currentTick;
      engine.advanceTick(input);
      if (engine.currentTick === before) throw new Error(`The fight stopped on tick ${before}`);
      recorder?.recordFrame(engine.currentTick, input, engine.getState(), engine.getLastTickEvents());
      trace.push(traceOf(engine));
    }
    return trace;
  }

  function record(engine: SimulationEngine) {
    const recorder = new ReplayRecorder();
    recorder.startRun(engine.getRunConfig());
    recorder.recordFrame(0, engine.playerPosition, engine.getState(), []);
    return recorder;
  }

  function takeOver(data: ReplayRecorderData, tick: number): SimulationEngine {
    const loaded = new ReplayRecorder();
    loaded.load(JSON.parse(JSON.stringify(data)) as ReplayRecorderData);
    const config = loaded.getRunConfig();
    if (config === null) throw new Error('Expected a run config');
    const rebuilt = reconstructReplayPrefix(config, loaded.getReconstructionFrames(), tick, null);
    if (rebuilt === null) throw new Error(`Expected a takeover on tick ${tick}`);
    rebuilt.releaseReplayTakeoverLimits();
    // As the app does: the rebuild leaves the arena as it found it.
    rebuilt.reapplyArenaConfig();
    return rebuilt;
  }

  const TICKS = 60;
  const HANDOFF = 33;

  it.each(STARTS)('is taken over exactly, from %s', (start) => {
    const engine = newRun({ [VERZIK_START_KEY]: start });
    const recorder = record(engine);
    const trace = playOn(engine, TICKS, recorder);
    const continued = playOn(takeOver(recorder.exportData(), HANDOFF), TICKS);
    expect(continued.findIndex((line, index) => line !== trace[HANDOFF + index])).toBe(-1);
    expect(continued).toHaveLength(TICKS - HANDOFF);
  });

  it('is taken over exactly around a jump made with someone in the webs', () => {
    const engine = newRun({ [VERZIK_START_KEY]: 'webs' });
    const recorder = record(engine);
    const trace = playOn(engine, 24, recorder);
    const encounter = engine['encounter'] as Team['encounter'];
    const bound = () => EVERYONE.filter((id) => encounter['players'].of(id).boundWeb !== null).length;
    while (bound() === 0 && engine.currentTick < 60) trace.push(...playOn(engine, engine.currentTick + 1, recorder));
    expect(bound()).toBeGreaterThan(0);
    const jumpedFrom = engine.currentTick;
    const jump = { encounter: 'verzik', type: 'jump-to-phase', phase: 'enrage' } as const;
    recorder.recordAction({ type: 'encounterCommand', command: jump });
    engine.applyAction({ type: 'encounterCommand', command: jump });
    trace.push(...playOn(engine, jumpedFrom + 1, recorder));
    expect(bound()).toBe(0);
    trace.push(...playOn(engine, jumpedFrom + 25, recorder));
    for (const handoff of [jumpedFrom, jumpedFrom + 10]) {
      const rebuilt = takeOver(recorder.exportData(), handoff);
      if (handoff === jumpedFrom) rebuilt.applyAction({ type: 'encounterCommand', command: jump });
      const continued = playOn(rebuilt, jumpedFrom + 25);
      expect(continued, `from tick ${handoff}`).toEqual(trace.slice(handoff));
    }
  });

  it.each(STARTS)('restarts as the same party and the same fight, from %s', (start) => {
    const engine = newRun({ [VERZIK_START_KEY]: start });
    const first = playOn(engine, 25);
    engine.reset(undefined, engine.getRunConfig());
    expect(playOn(engine, 25)).toEqual(first);
  });
});
