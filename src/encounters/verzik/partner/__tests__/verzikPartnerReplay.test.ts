import { describe, expect, it, vi } from 'vitest';
import { recordPartner } from '../../../../core/players/partnerSetup';
import { ReplayRecorder } from '../../../../core/ReplayRecorder';
import type { SimulationEngine } from '../../../../core/SimulationEngine';
import { canonical, fnv1a } from '../../../../test/helpers/canonicalDigest';
import type { SimulationState } from '../../../../types/simulation';
import { createOlmTestObjTypeLoader } from '../../../greatOlm/__tests__/olmTestHelpers';
import { createPartnerEngine } from '../../../partnerFight';
import { recordedPartners, requestedPartners } from '../../../partnerRoster';
import { reconstructReplayPrefix } from '../../../simulationEngineFactory';
import { installRoomForEachTest } from '../../__tests__/verzikTeamHelpers';
import type { VerzikPracticePhase } from '../../commands';
import { VERZIK_ATHANATOS_NPC_ID } from '../../constants';
import { VERZIK_START_KEY } from '../../VerzikEncounter';
import { verzikCertification } from '../certification';
import { verzikMelee } from '../melee';
import { teamOf } from './verzikPartnerFight';

/**
 * What Verzik's partners do in a recorded fight, held to a reviewed baseline. A recording keeps no input of a partner's,
 * so a takeover has it decide everything again: when a digest here moves, recordings made before the change can no
 * longer be taken over, and the epoch that owns the change must move with it (`docs/agent-reference.md`, "Replay
 * compatibility").
 */

vi.setConfig({ testTimeout: 60_000 });
installRoomForEachTest();

interface Scenario {
  readonly start: string;
  readonly team: number;
  readonly ticks: number;
  /** She picks her tank rather than going for the user. */
  readonly picksTank?: boolean;
  /** A practice jump, and the tick it is made before. */
  readonly jump?: readonly [tick: number, phase: VerzikPracticePhase];
  /** One hitpoint and nothing to eat, so that the first hit kills partner 1. */
  readonly frail?: boolean;
  readonly handoffs: (states: readonly SimulationState[]) => readonly number[];
}

const partnersIn = ({ partners }: SimulationState) => partners ?? [];
const firstWhere = (states: readonly SimulationState[], holds: (state: SimulationState) => boolean): number => {
  const tick = states.findIndex(holds);
  if (tick === -1) throw new Error('what this fight is here for never happened');
  return tick;
};

const SCENARIOS: Readonly<Record<string, Scenario>> = {
  'two through Phase 2 and its Reds': {
    ...{ start: 'phase-two-entry', team: 2, ticks: 140, jump: [90, 'reds'] },
    // In the middle of the Reds, past an Athanatos and the jump.
    handoffs: (states) => {
      firstWhere(states, ({ npcs }) => npcs.some(({ npcTypeId }) => npcTypeId === VERZIK_ATHANATOS_NPC_ID));
      return [105];
    },
  },
  'two that tank her in turn, from Phase 3 into the webs': {
    ...{ start: 'phase-three', team: 2, ticks: 120, picksTank: true },
    handoffs: () => [40],
  },
  'four through the web spin and into her enrage': {
    ...{ start: 'webs', team: 4, ticks: 50 },
    handoffs: () => [14],
  },
  'one who dies': {
    ...{ start: 'enrage', team: 1, ticks: 60, frail: true },
    handoffs: (states) => {
      const died = firstWhere(states, (state) => !partnersIn(state)[0].alive);
      return [died - 1, died];
    },
  },
};

/** Add a line under a bumped epoch; never edit one. */
const REVIEWED: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'two through Phase 2 and its Reds': {
    'engine=39,verzik=5,partners=1': 'db738b48',
    'engine=40,verzik=5,partners=1': 'db738b48',
    'engine=40,verzik=6,partners=1': 'db738b48',
    'engine=41,verzik=6,partners=1': 'db738b48',
    'engine=42,verzik=6,partners=1': 'db738b48',
    'engine=43,verzik=6,partners=1': 'db738b48',
    'engine=44,verzik=6,partners=1': 'db738b48',
    'engine=45,verzik=6,partners=1': 'db738b48',
    'engine=46,verzik=6,partners=1': 'db738b48',
  },
  'two that tank her in turn, from Phase 3 into the webs': {
    'engine=39,verzik=5,partners=1': '016223d3',
    'engine=40,verzik=5,partners=1': '016223d3',
    'engine=40,verzik=6,partners=1': '016223d3',
    'engine=41,verzik=6,partners=1': '016223d3',
    'engine=42,verzik=6,partners=1': '016223d3',
    'engine=43,verzik=6,partners=1': '016223d3',
    'engine=44,verzik=6,partners=1': '016223d3',
    'engine=45,verzik=6,partners=1': '016223d3',
    'engine=46,verzik=6,partners=1': '016223d3',
  },
  'four through the web spin and into her enrage': {
    'engine=39,verzik=5,partners=1': '30c34e2c',
    'engine=40,verzik=5,partners=1': '30c34e2c',
    'engine=40,verzik=6,partners=1': '30c34e2c',
    'engine=41,verzik=6,partners=1': '30c34e2c',
    'engine=42,verzik=6,partners=1': '30c34e2c',
    'engine=43,verzik=6,partners=1': '30c34e2c',
    'engine=44,verzik=6,partners=1': '30c34e2c',
    'engine=45,verzik=6,partners=1': '30c34e2c',
    'engine=46,verzik=6,partners=1': '30c34e2c',
  },
  'one who dies': {
    'engine=39,verzik=5,partners=1': '3798db35',
    'engine=40,verzik=5,partners=1': '3798db35',
    'engine=40,verzik=6,partners=1': '3798db35',
    'engine=41,verzik=6,partners=1': '3798db35',
    'engine=42,verzik=6,partners=1': '3798db35',
    'engine=43,verzik=6,partners=1': '3798db35',
    'engine=44,verzik=6,partners=1': '3798db35',
    'engine=45,verzik=6,partners=1': '3798db35',
    'engine=46,verzik=6,partners=1': '3798db35',
  },
};

function begin({ start, team, picksTank = false, frail = false }: Scenario): SimulationEngine {
  return createPartnerEngine({
    ...{
      certification: verzikCertification,
      roleId: verzikMelee.id,
      seed: 11,
      itemStats: createOlmTestObjTypeLoader(),
    },
    // The user's alone: it stands there and must not end the run.
    mechanics: { infiniteHealth: true, [VERZIK_START_KEY]: start, verzikWebsHp: '40', verzikTargetsUser: !picksTank },
    partners: teamOf(team).map((setup) =>
      frail
        ? {
            ...setup,
            stats: { ...setup.stats, hitpoints: { current: 1, max: 1 } },
            loadout: {
              ...setup.loadout,
              inventory: setup.loadout.inventory.map((item) => (item?.id === 5698 ? item : null)),
            },
          }
        : setup,
    ),
  });
}

/** The user stands still. One digest of everything each tick left behind. */
function playOn(engine: SimulationEngine, { ticks, jump }: Scenario, recorder?: ReplayRecorder): string[] {
  const trace: string[] = [];
  while (engine.currentTick < ticks) {
    if (jump !== undefined && engine.currentTick === jump[0]) {
      const action = {
        type: 'encounterCommand',
        command: { encounter: 'verzik', type: 'jump-to-phase', phase: jump[1] },
      } as const;
      engine.applyAction(action);
      recorder?.recordAction(action);
    }
    const [input, before] = [engine.playerPosition, engine.currentTick];
    engine.advanceTick(input);
    if (engine.currentTick === before) throw new Error(`The fight was over on tick ${before}`);
    recorder?.recordFrame(engine.currentTick, input, engine.getState(), engine.getLastTickEvents());
    // Both only grow, and hold nothing that the state and the tick's events have not shown.
    const { eventLog: _log, damageHistory: _damage, ...state } = engine.getState();
    trace.push(fnv1a(canonical({ state, events: engine.getLastTickEvents() })));
  }
  return trace;
}

/** Gameplay alone, so that a change to how a tick looks moves no digest. */
const gameplay = (state: SimulationState): unknown => ({
  tick: state.currentTick,
  user: [state.playerPosition, state.playerHP],
  partners: partnersIn(state).map(({ hp, alive, position, equipment, activePrayer, attackTarget }) => ({
    ...{ hp, alive, position, equipment, activePrayer, attackTarget },
  })),
  npcs: state.npcs.map((npc) => [npc.id, npc.hp, npc.position]),
});

describe('the gear they switch to', () => {
  const { id, loadout, switchesTo } = verzikMelee;
  const weapons = (switchesTo?.() ?? []).map(({ worn }) => worn.weapon);

  it.each(weapons)('must all be there in a recorded fight: %s', (itemId) => {
    const [setup] = requestedPartners('verzik', [{ slot: 1, roleId: id }]);
    const recorded = recordPartner(setup, {});
    expect(recordedPartners('verzik', [recorded], {})).toHaveLength(1);
    const { weapon, ...others } = loadout.equipment;
    const without = {
      ...loadout,
      equipment: weapon === itemId ? others : loadout.equipment,
      inventory: loadout.inventory.map((item) => (item?.id === itemId ? null : item)),
    };
    expect(() => recordedPartners('verzik', [{ ...recorded, loadout: without }], {})).toThrow(
      `no item ${itemId} to switch to (weapon)`,
    );
  });
});

/** How far a takeover is played on: longer than anything of hers or a partner's is under way. */
const PLAYED_ON = 40;

describe.each(Object.entries(SCENARIOS))('%s', (name, scenario) => {
  it('plays as reviewed, and is taken over exactly', () => {
    const engine = begin(scenario);
    const recorder = new ReplayRecorder();
    recorder.startRun(engine.getRunConfig());
    recorder.recordFrame(0, engine.playerPosition, engine.getState(), []);
    const trace = playOn(engine, scenario, recorder);
    const data = JSON.parse(JSON.stringify(recorder.exportData())) as ReturnType<ReplayRecorder['exportData']>;
    const loaded = new ReplayRecorder();
    loaded.load(data);
    const frames = loaded.getReconstructionFrames();
    const states = frames.map(({ state }) => state);

    const config = loaded.getRunConfig();
    if (config === null) throw new Error('Expected a run config');
    const { version, encounterVersion, partnerVersion } = config.bootstrap ?? {};
    const epoch = `engine=${version},verzik=${encounterVersion},partners=${partnerVersion}`;
    expect({ [epoch]: fnv1a(canonical(states.map(gameplay))) }).toEqual({ [epoch]: REVIEWED[name][epoch] });

    for (const handoff of scenario.handoffs(states)) {
      const rebuilt = reconstructReplayPrefix(config, frames, handoff, createOlmTestObjTypeLoader());
      if (rebuilt === null) throw new Error(`Expected a takeover on tick ${handoff}`);
      rebuilt.releaseReplayTakeoverLimits();
      rebuilt.reapplyArenaConfig();
      const until = Math.min(scenario.ticks, handoff + PLAYED_ON);
      const continued = playOn(rebuilt, { ...scenario, ticks: until });
      const wrong = continued.findIndex((line, index) => line !== trace[handoff + index]);
      expect(wrong, `from tick ${handoff}`).toBe(-1);
      expect(continued).toHaveLength(until - handoff);
    }
  });
});
