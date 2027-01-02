import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  setArenaConfig,
} from '../../../../core/constants';
import { isYamaSnapshot } from '../../../../core/encounters/snapshot';
import { partnerRole } from '../../../../core/partners/partner';
import type { PartnerSetup } from '../../../../core/players/partnerSetup';
import { type ReplayFrame, ReplayRecorder } from '../../../../core/ReplayRecorder';
import type { SimulationEngine } from '../../../../core/SimulationEngine';
import { canonical, fnv1a } from '../../../../test/helpers/canonicalDigest';
import type { Coordinate, SimulationState } from '../../../../types/simulation';
import { log } from '../../../../util/Logger';
import { createPartnerEngine } from '../../../partnerFight';
import { requestedPartners } from '../../../partnerRoster';
import { reconstructReplayPrefix } from '../../../simulationEngineFactory';
import { yamaCertification } from '../certification';
import { yamaPartners } from '../index';
import { yamaMage } from '../mage';
import { yamaMelee } from '../melee';

/**
 * What the real roles do in a recorded fight, held to a reviewed baseline. A recording keeps no input of a
 * partner's, so a takeover has it decide everything again: when a digest here moves, recordings made before
 * the change can no longer be taken over, and the epoch that owns the change must move with it
 * (`docs/agent-reference.md`, "Replay compatibility").
 */

const arena = getArenaConfig();
const unbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  clearResolvedArenaConfigs();
  setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
});
afterEach(() => {
  clearResolvedArenaConfigs();
  setArenaConfig(arena, unbounded);
});

const PARTNER = 'partner:1';
const IN_PLACE = { configurable: true, enumerable: true, writable: true };
const PURGING_STAFF = 29594;
const ANGLERFISH = 13441;

interface Scenario {
  readonly roleId: string;
  readonly ticks: number;
  /** One hitpoint and nothing to eat, so that the first hit to get past its prayer kills it. */
  readonly frail?: boolean;
  /** The ticks worth taking over on, found in the recorded states. */
  readonly handoffs: (states: readonly SimulationState[]) => readonly number[];
}

const partnerIn = (state: SimulationState) => {
  const partner = state.partners?.[0];
  if (partner === undefined) throw new Error('the partner is gone');
  return partner;
};
const crashesIn = ({ encounter }: SimulationState) => {
  if (!isYamaSnapshot(encounter)) throw new Error('not a Yama fight');
  return encounter.visuals.fireballStates;
};
const firstWhere = (states: readonly SimulationState[], holds: (state: SimulationState) => boolean): number => {
  const tick = states.findIndex(holds);
  if (tick === -1) throw new Error('what this fight is here for never happened');
  return tick;
};
const ownCrash = (state: SimulationState) => crashesIn(state).some(({ targetId }) => targetId === PARTNER);

const SCENARIOS: Readonly<Record<string, Scenario>> = {
  mage: {
    roleId: yamaMage.id,
    ticks: 80,
    handoffs: (states) => [firstWhere(states, ownCrash)],
  },
  'melee, through a flare switch': {
    roleId: yamaMelee.id,
    ticks: 90,
    handoffs: (states) => {
      const switched = firstWhere(states, (state) => partnerIn(state).equipment.weapon === PURGING_STAFF);
      // It is back in its own before the end.
      expect(partnerIn(states[states.length - 1]).equipment.weapon).not.toBe(PURGING_STAFF);
      return [switched];
    },
  },
  'mage that dies': {
    roleId: yamaMage.id,
    ticks: 60,
    frail: true,
    handoffs: (states) => {
      const died = firstWhere(states, (state) => !partnerIn(state).alive);
      return [died - 1, died];
    },
  },
};

/** Add a line under a bumped epoch; never edit one. */
const REVIEWED: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  mage: {
    'engine=39,yama=4,partners=1': '8d541fb5',
    'engine=40,yama=4,partners=1': '8d541fb5',
    'engine=41,yama=4,partners=1': '8d541fb5',
    'engine=42,yama=4,partners=1': '8d541fb5',
    'engine=43,yama=4,partners=1': '8d541fb5',
    'engine=44,yama=4,partners=1': '8d541fb5',
    'engine=43,yama=5,partners=1': '8d541fb5',
    'engine=44,yama=5,partners=1': '8d541fb5',
    // Mark of Darkness adds to the damage rolled, not to the max hit: a 24 is a 23.
    'engine=45,yama=5,partners=1': '6881af6a',
    'engine=46,yama=5,partners=1': '6881af6a',
  },
  'melee, through a flare switch': {
    'engine=39,yama=4,partners=1': 'd09a6777',
    'engine=40,yama=4,partners=1': 'd09a6777',
    'engine=41,yama=4,partners=1': 'd09a6777',
    'engine=42,yama=4,partners=1': 'd09a6777',
    'engine=43,yama=4,partners=1': 'd09a6777',
    'engine=44,yama=4,partners=1': 'd09a6777',
    'engine=43,yama=5,partners=1': 'd09a6777',
    'engine=44,yama=5,partners=1': 'd09a6777',
    'engine=45,yama=5,partners=1': 'd09a6777',
    'engine=46,yama=5,partners=1': 'd09a6777',
  },
  'mage that dies': {
    'engine=39,yama=4,partners=1': '00b84180',
    'engine=40,yama=4,partners=1': '00b84180',
    'engine=41,yama=4,partners=1': '00b84180',
    'engine=42,yama=4,partners=1': '00b84180',
    'engine=43,yama=4,partners=1': '00b84180',
    'engine=44,yama=4,partners=1': '00b84180',
    'engine=43,yama=5,partners=1': '00b84180',
    'engine=44,yama=5,partners=1': '00b84180',
    // Mark of Darkness adds to the damage rolled, not to the max hit: a 24 is a 23.
    'engine=45,yama=5,partners=1': 'ecaed1cf',
    'engine=46,yama=5,partners=1': 'ecaed1cf',
  },
};

function start({ roleId, frail = false }: Scenario): SimulationEngine {
  const partners = requestedPartners('yama_p3', [{ slot: 1, roleId }]).map((setup): PartnerSetup => {
    if (!frail) return setup;
    const inventory = setup.loadout.inventory.map((item) => (item?.id === ANGLERFISH ? null : item));
    return {
      ...setup,
      stats: { ...setup.stats, hitpoints: { current: 1, max: 1 } },
      loadout: { ...setup.loadout, inventory },
    };
  });
  // The user's alone: it stands in every mechanic and must not end the run.
  const mechanics = { infiniteHealth: true };
  return createPartnerEngine({
    ...{ certification: yamaCertification, roleId: yamaMage.id, seed: 11, itemStats: null },
    ...{ mechanics, partners },
  });
}

/** The user walks a little and otherwise stands still. */
const USER_WALKS: Readonly<Record<number, Coordinate>> = { 9: [34, 39], 40: [30, 38] };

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
  const { hp, alive, position, equipment, activePrayer, attackTarget } = partnerIn(state);
  return {
    tick: state.currentTick,
    user: [state.playerPosition, state.playerHP],
    partner: { hp, alive, position, equipment, activePrayer, attackTarget },
    npcs: state.npcs.map((npc) => [npc.id, npc.hp, npc.position, npc.combatTargetId]),
    crashes: crashesIn(state).map(({ targetId, angle, centerPosition }) => [targetId, angle, centerPosition]),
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
      const rebuilt = reconstructReplayPrefix(runConfig, frames, tick, null);
      if (rebuilt === null) throw new Error(`tick ${tick} could not be taken over`);
      rebuilt.releaseReplayTakeoverLimits();
      const { input } = frames[tick];
      const continued = playOn(rebuilt, scenario.ticks, [input[0], input[1]]);
      // By index: a whole tick's text says nothing a reader can use.
      expect(continued.findIndex((line, index) => line !== trace[tick + index])).toBe(-1);
      expect(continued).toHaveLength(scenario.ticks - tick);
    }

    const { version, encounterVersion, partnerVersion } = runConfig.bootstrap ?? {};
    const digest = fnv1a(canonical(frames.map(({ state }) => gameplay(state))));
    const epoch = `engine=${version},yama=${encounterVersion},partners=${partnerVersion}`;
    expect(REVIEWED[name][epoch], epoch).toBe(digest);
  });
});

describe('the gear the melee switches to for flares', () => {
  const PIECES = [
    ['weapon', PURGING_STAFF],
    ['amulet', 12002],
    ['hands', 31106],
  ] as const;
  type Loadout = PartnerSetup['loadout'];
  const without = (loadout: Loadout, itemId: number): Loadout => ({
    ...loadout,
    inventory: loadout.inventory.map((item) => (item?.id === itemId ? null : item)),
  });

  /** A takeover, before its first tick, of a melee recorded with its loadout changed. */
  function takeOver(change: (loadout: Loadout) => Loadout, clearsFlares = true): SimulationEngine | null {
    const partners = requestedPartners('yama_p3', [{ slot: 1, roleId: yamaMelee.id, options: { clearsFlares } }]);
    const engine = createPartnerEngine({
      ...{ certification: yamaCertification, roleId: yamaMage.id, seed: 11, itemStats: null },
      partners: partners.map((setup) => ({ ...setup, loadout: change(setup.loadout) })),
    });
    const recorder = new ReplayRecorder();
    recorder.startRun(engine.getRunConfig());
    recorder.recordFrame(0, engine.playerPosition, engine.getState(), []);
    const runConfig = recorder.getRunConfig();
    if (runConfig === null) throw new Error('the run was recorded without its configuration');
    return reconstructReplayPrefix(runConfig, recorder.getReconstructionFrames(), 0, null);
  }

  it.each(PIECES)('must be there when the fight starts, new or recorded: %s', (slot, itemId) => {
    const refused = vi.spyOn(log, 'warn').mockImplementation(() => {});
    expect(takeOver((loadout) => without(loadout, itemId))).toBeNull();
    const message = expect.stringContaining(`no item ${itemId} to switch to (${slot})`);
    expect(refused.mock.lastCall?.[2]).toMatchObject({ error: { message } });
    refused.mockRestore();

    const role = partnerRole(yamaPartners, yamaMelee.id);
    const { loadout } = role;
    Object.defineProperty(role, 'loadout', { ...IN_PLACE, value: without(loadout, itemId) });
    try {
      expect(() => requestedPartners('yama_p3', [{ slot: 1, roleId: role.id }])).toThrow(`no item ${itemId}`);
    } finally {
      Object.defineProperty(role, 'loadout', { ...IN_PLACE, value: loadout });
    }
  });

  it.each(PIECES)('may be worn from the start, and is not missed when flares are left alone: %s', (slot, itemId) => {
    const worn = (loadout: Loadout): Loadout => ({
      ...without(loadout, itemId),
      equipment: { ...loadout.equipment, [slot]: itemId },
    });
    expect(takeOver(worn)).not.toBeNull();
    expect(takeOver((loadout) => without(loadout, itemId), false)).not.toBeNull();
  });
});
