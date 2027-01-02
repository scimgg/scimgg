import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  setArenaConfig,
} from '../../../../core/constants';
import { type PartnerSetup, recordPartner } from '../../../../core/players/partnerSetup';
import { type ReplayFrame, ReplayRecorder } from '../../../../core/ReplayRecorder';
import type { SimulationEngine } from '../../../../core/SimulationEngine';
import { canonical, fnv1a } from '../../../../test/helpers/canonicalDigest';
import type { Coordinate, SimulationState } from '../../../../types/simulation';
import { createPartnerEngine } from '../../../partnerFight';
import { recordedPartners, requestedPartners } from '../../../partnerRoster';
import { reconstructReplayPrefix } from '../../../simulationEngineFactory';
import { XARPUS_KIND } from '../../constants';
import { XARPUS_START_KEY } from '../../controls';
import type { XarpusPublicState } from '../../snapshot';
import { xarpusCertification } from '../certification';
import { xarpusMelee } from '../melee';
import { xarpusRanged } from '../ranged';
import { weaponStats } from './weaponStats';

/**
 * What the real roles do in a recorded fight, held to a reviewed baseline. A recording keeps no input of a
 * partner's, so a takeover has it decide everything again: when a digest here moves, recordings made before
 * the change can no longer be taken over, and the epoch that owns the change must move with it
 * (`docs/agent-reference.md`, "Replay compatibility").
 */

vi.setConfig({ testTimeout: 60_000 });
const arena = getArenaConfig();
const unbounded = getArenaAllowUnboundedFallback();
beforeEach(() => clearResolvedArenaConfigs());
afterEach(() => {
  clearResolvedArenaConfigs();
  setArenaConfig(arena, unbounded);
});

const ROLES = { m: xarpusMelee.id, r: xarpusRanged.id } as const;

interface Scenario {
  readonly start: 'base' | 'enrage';
  /** A letter for each partner. */
  readonly team: string;
  readonly ticks: number;
  /** One hitpoint, nothing to eat or drink and a heavy load: once out of breath, the first acid it cannot outrun kills it. */
  readonly frail?: boolean;
  readonly seed?: number;
  /** The ticks worth taking over on, found in the recorded states. */
  readonly handoffs: (states: readonly SimulationState[]) => readonly number[];
}

const partnersIn = ({ partners }: SimulationState) => {
  if (partners === undefined || partners.length === 0) throw new Error('the partners are gone');
  return partners;
};
const xarpusIn = ({ encounter }: SimulationState): { state: XarpusPublicState; pools: number } => {
  if (encounter.kind !== XARPUS_KIND) throw new Error('not a Xarpus fight');
  return { state: encounter.state, pools: encounter.visuals.pools.length };
};
const firstWhere = (states: readonly SimulationState[], holds: (state: SimulationState) => boolean): number => {
  const tick = states.findIndex(holds);
  if (tick === -1) throw new Error('what this fight is here for never happened');
  return tick;
};
const poolsPast = (count: number) => (state: SimulationState) => xarpusIn(state).pools > count;

const SCENARIOS: Readonly<Record<string, Scenario>> = {
  'one of each, while he spits': {
    ...{ start: 'base', team: 'mr', ticks: 130 },
    // Between an aim and its spit, with acid in the air.
    handoffs: () => [60],
  },
  'four, while he spits': {
    ...{ start: 'base', team: 'mmrr', ticks: 90 },
    handoffs: (states) => [firstWhere(states, poolsPast(8))],
  },
  'one of each, while he stares': {
    ...{ start: 'enrage', team: 'mr', ticks: 90 },
    handoffs: (states) => [firstWhere(states, (state) => xarpusIn(state).state.stare !== undefined)],
  },
  'one who dies': {
    ...{ start: 'base', team: 'm', ticks: 300, frail: true, seed: 4 },
    handoffs: (states) => {
      const died = firstWhere(states, (state) => !partnersIn(state)[0].alive);
      return [died - 1, died];
    },
  },
};

/** Add a line under a bumped epoch; never edit one. */
const REVIEWED: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'one of each, while he spits': {
    'engine=39,xarpus=2,partners=1': '9a7b7be8',
    'engine=39,xarpus=2,partners=2': 'd79a6f44',
    'engine=39,xarpus=2,partners=3': '01f6a428',
    'engine=40,xarpus=2,partners=1': '9a7b7be8',
    'engine=40,xarpus=2,partners=3': '01f6a428',
    'engine=40,xarpus=2,partners=4': '21592523',
    'engine=40,xarpus=2,partners=5': 'cc767d44',
    'engine=40,xarpus=2,partners=6': 'cc767d44',
    'engine=40,xarpus=2,partners=7': 'a82bb82a',
    'engine=40,xarpus=2,partners=8': 'a82bb82a',
    'engine=40,xarpus=2,partners=9': 'a82bb82a',
    'engine=40,xarpus=2,partners=10': 'a82bb82a',
    'engine=41,xarpus=2,partners=10': 'a82bb82a',
    'engine=42,xarpus=2,partners=10': 'a82bb82a',
    'engine=43,xarpus=2,partners=10': 'a82bb82a',
    'engine=44,xarpus=2,partners=10': 'a82bb82a',
    // The Ranged's blowpipe rolls for venom, which moves every roll after it.
    'engine=45,xarpus=2,partners=10': '426f6ce1',
    'engine=46,xarpus=2,partners=10': '426f6ce1',
  },
  'four, while he spits': {
    'engine=39,xarpus=2,partners=1': 'f77ab7f9',
    'engine=39,xarpus=2,partners=2': '9d726bc6',
    'engine=39,xarpus=2,partners=3': '1d556652',
    'engine=40,xarpus=2,partners=1': 'f77ab7f9',
    'engine=40,xarpus=2,partners=3': '1d556652',
    'engine=40,xarpus=2,partners=4': 'a5725d1d',
    'engine=40,xarpus=2,partners=5': 'dcf554ba',
    'engine=40,xarpus=2,partners=6': 'dcf554ba',
    'engine=40,xarpus=2,partners=7': '64716f91',
    'engine=40,xarpus=2,partners=8': '64716f91',
    'engine=40,xarpus=2,partners=9': '5531af3b',
    'engine=40,xarpus=2,partners=10': '64716f91',
    'engine=41,xarpus=2,partners=10': '64716f91',
    'engine=42,xarpus=2,partners=10': '64716f91',
    'engine=43,xarpus=2,partners=10': '64716f91',
    'engine=44,xarpus=2,partners=10': '64716f91',
    // The Ranged's blowpipe rolls for venom, which moves every roll after it.
    'engine=45,xarpus=2,partners=10': '97670bb3',
    'engine=46,xarpus=2,partners=10': '97670bb3',
  },
  'one of each, while he stares': {
    'engine=39,xarpus=2,partners=1': '8ad1ba57',
    'engine=39,xarpus=2,partners=2': 'c5d9c5e1',
    'engine=39,xarpus=2,partners=3': 'c5d9c5e1',
    'engine=40,xarpus=2,partners=1': '8ad1ba57',
    'engine=40,xarpus=2,partners=3': 'c5d9c5e1',
    'engine=40,xarpus=2,partners=4': 'e4495dc3',
    'engine=40,xarpus=2,partners=5': 'e4495dc3',
    'engine=40,xarpus=2,partners=6': 'e4495dc3',
    'engine=40,xarpus=2,partners=7': 'e4495dc3',
    'engine=40,xarpus=2,partners=8': '2830dec7',
    'engine=40,xarpus=2,partners=9': '2830dec7',
    'engine=40,xarpus=2,partners=10': '2830dec7',
    'engine=41,xarpus=2,partners=10': '2830dec7',
    'engine=42,xarpus=2,partners=10': '2830dec7',
    'engine=43,xarpus=2,partners=10': '2830dec7',
    'engine=44,xarpus=2,partners=10': '2830dec7',
    // The Ranged's blowpipe rolls for venom, which moves every roll after it.
    'engine=45,xarpus=2,partners=10': '269168c7',
    'engine=46,xarpus=2,partners=10': '269168c7',
  },
  'one who dies': {
    'engine=39,xarpus=2,partners=1': '3573605a',
    'engine=39,xarpus=2,partners=2': '3573605a',
    'engine=39,xarpus=2,partners=3': '3573605a',
    'engine=40,xarpus=2,partners=1': '3573605a',
    'engine=40,xarpus=2,partners=3': '3573605a',
    'engine=40,xarpus=2,partners=4': 'dd830f80',
    'engine=40,xarpus=2,partners=5': 'd6f4ab7b',
    'engine=40,xarpus=2,partners=6': '3b25bd75',
    'engine=40,xarpus=2,partners=7': 'f3a866c1',
    'engine=40,xarpus=2,partners=8': 'f3a866c1',
    'engine=40,xarpus=2,partners=9': 'a2319c40',
    'engine=40,xarpus=2,partners=10': 'e838c63c',
    'engine=41,xarpus=2,partners=10': 'e838c63c',
    'engine=42,xarpus=2,partners=10': 'e838c63c',
    'engine=43,xarpus=2,partners=10': 'e838c63c',
    'engine=44,xarpus=2,partners=10': 'e838c63c',
    'engine=45,xarpus=2,partners=10': 'e838c63c',
    'engine=46,xarpus=2,partners=10': 'e838c63c',
  },
};

/** What a Melee cannot begin without. */
const OPENS_WITH: ReadonlySet<number> = new Set([21003, 11804, 28922]);
/** Everything it wears weighs it down, so that it is soon out of breath. */
const heavy = {
  ...weaponStats,
  load: (id: number) => ({ ...weaponStats.load(id), weight: 20_000 }),
} as unknown as typeof weaponStats;
const statsFor = ({ frail = false }: Scenario) => (frail ? heavy : weaponStats);

function start(scenario: Scenario): SimulationEngine {
  const { start: opens, team, frail = false, seed = 11 } = scenario;
  const partners = requestedPartners(
    XARPUS_KIND,
    [...team].map((letter, index) => ({ slot: index + 1, roleId: ROLES[letter as keyof typeof ROLES] })),
  ).map((setup): PartnerSetup => {
    if (!frail) return setup;
    return {
      ...setup,
      stats: { ...setup.stats, hitpoints: { current: 1, max: 1 }, agility: { current: 1, max: 1 } },
      loadout: {
        ...setup.loadout,
        inventory: setup.loadout.inventory.map((item) => (item && OPENS_WITH.has(item.id) ? item : null)),
      },
    };
  });
  return createPartnerEngine({
    ...{ certification: xarpusCertification, roleId: xarpusMelee.id, seed, itemStats: statsFor(scenario) },
    // The user's alone: it stands in every mechanic and must not end the run.
    mechanics: { infiniteHealth: true, [XARPUS_START_KEY]: opens },
    partners,
  });
}

/** The user walks a little, under him once, and otherwise stands still. */
const USER_WALKS: Readonly<Record<number, Coordinate>> = { 20: [30, 31], 41: [34, 35], 47: [38, 38], 75: [31, 40] };

function playOn(engine: SimulationEngine, ticks: number, walk: Coordinate, recorder?: ReplayRecorder): string[] {
  const trace: string[] = [];
  let input = walk;
  while (engine.currentTick < ticks) {
    input = USER_WALKS[engine.currentTick + 1] ?? input;
    engine.advanceTick(input);
    recorder?.recordFrame(engine.currentTick, input, engine.getState(), engine.getLastTickEvents());
    trace.push(canonical({ state: engine.getState(), events: engine.getLastTickEvents() }));
  }
  return trace;
}

/** Gameplay alone, so that a change to how a tick looks moves no digest. */
function gameplay(state: SimulationState): unknown {
  const { state: boss, pools } = xarpusIn(state);
  return {
    tick: state.currentTick,
    user: [state.playerPosition, state.playerHP],
    partners: partnersIn(state).map(({ hp, alive, position, activePrayer, attackTarget }) => ({
      ...{ hp, alive, position, activePrayer, attackTarget },
    })),
    npcs: state.npcs.map((npc) => [npc.id, npc.hp]),
    boss: [boss.stage, boss.stare, pools],
  };
}

describe.each(Object.keys(SCENARIOS))('a recorded fight: %s', (name) => {
  const scenario = SCENARIOS[name];

  it('goes as it always has, and goes on the same when taken over', () => {
    const engine = start(scenario);
    const opening = engine.playerPosition;
    const recorder = new ReplayRecorder();
    recorder.startRun(engine.getRunConfig());
    recorder.recordFrame(0, opening, engine.getState(), []);
    const trace = playOn(engine, scenario.ticks, opening, recorder);
    // As a file holds it.
    const data = JSON.parse(JSON.stringify(recorder.exportData())) as ReturnType<ReplayRecorder['exportData']>;
    const loaded = new ReplayRecorder();
    loaded.load(data);
    const runConfig = loaded.getRunConfig();
    if (runConfig === null) throw new Error('the run was recorded without its configuration');
    const frames: readonly ReplayFrame[] = loaded.getReconstructionFrames();

    for (const tick of scenario.handoffs(frames.map(({ state }) => state))) {
      const rebuilt = reconstructReplayPrefix(runConfig, frames, tick, statsFor(scenario));
      if (rebuilt === null) throw new Error(`tick ${tick} could not be taken over`);
      rebuilt.releaseReplayTakeoverLimits();
      const { input } = frames[tick];
      // Longer than acid is in the air or he stares one way.
      const until = Math.min(scenario.ticks, tick + 40);
      const continued = playOn(rebuilt, until, [input[0], input[1]]);
      // By index: a whole tick's text says nothing a reader can use.
      expect(continued.findIndex((line, index) => line !== trace[tick + index])).toBe(-1);
      expect(continued).toHaveLength(until - tick);
    }

    const { version, encounterVersion, partnerVersion } = runConfig.bootstrap ?? {};
    const digest = fnv1a(canonical(frames.map(({ state }) => gameplay(state))));
    const epoch = `engine=${version},xarpus=${encounterVersion},partners=${partnerVersion}`;
    expect(REVIEWED[name][epoch], epoch).toBe(digest);
  });
});

it('a recording keeps both roles with the gear they opened with', () => {
  const setups = requestedPartners(XARPUS_KIND, [
    { slot: 1, roleId: xarpusMelee.id },
    { slot: 4, roleId: xarpusRanged.id },
  ]);
  const recorded = setups.map((setup) => recordPartner(setup, {}));
  const rebuilt = recordedPartners(XARPUS_KIND, JSON.parse(JSON.stringify(recorded)) as typeof recorded, {});
  expect(rebuilt.map(({ label, loadout }) => [label, loadout.equipment.weapon])).toEqual([
    ['Melee', 22325],
    ['Ranged', 12926],
  ]);
});
