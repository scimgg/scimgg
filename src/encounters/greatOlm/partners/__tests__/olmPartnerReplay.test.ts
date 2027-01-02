import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearResolvedArenaConfigs } from '../../../../core/constants';
import { isGreatOlmSnapshot } from '../../../../core/encounters/snapshot';
import { partnerRole } from '../../../../core/partners/partner';
import { type PartnerSetup, recordPartner } from '../../../../core/players/partnerSetup';
import { type ReplayFrame, ReplayRecorder } from '../../../../core/ReplayRecorder';
import type { SimulationEngine } from '../../../../core/SimulationEngine';
import { canonical, fnv1a } from '../../../../test/helpers/canonicalDigest';
import type { Coordinate, SimulationState } from '../../../../types/simulation';
import { createPartnerEngine, type FightRole } from '../../../partnerFight';
import { recordedPartners, requestedPartners } from '../../../partnerRoster';
import { reconstructReplayPrefix } from '../../../simulationEngineFactory';
import { createOlmTestObjTypeLoader, restoreArenaGlobalsAfterEach } from '../../__tests__/olmTestHelpers';
import { GREAT_OLM_KIND, OLM_BARRIER_APPROACH_Y, OLM_BARRIER_KEY, OLM_ENTRANCE_Y } from '../../constants';
import type { GreatOlmPublicState } from '../../snapshot';
import { olmCertification } from '../certification';
import { olmHeadRunner } from '../headRunner';
import { olmPartners } from '../index';
import { olmMeleeHand } from '../meleeHand';

/**
 * What Olm's roles do in a recorded fight, held to a reviewed baseline. A recording keeps no input of a
 * partner's, so a takeover has it decide everything again: when a digest here moves, recordings made before
 * the change can no longer be taken over, and the epoch that owns the change must move with it
 * (`docs/agent-reference.md`, "Replay compatibility").
 */

vi.setConfig({ testTimeout: 60_000 });
restoreArenaGlobalsAfterEach();
beforeEach(() => clearResolvedArenaConfigs());

const LANCE = 22978;
const SHADOW = 27275;
const MAUL = 21003;

const sets: FightRole = { roleId: olmHeadRunner.id, options: { setsHead: true } };
const crosses: FightRole = { roleId: olmHeadRunner.id, options: { setsHead: false } };
const meleeHand: FightRole = { roleId: olmMeleeHand.id };

interface Scenario {
  readonly phase: '1' | '2' | '3' | 'head';
  readonly team: readonly FightRole[];
  readonly ticks: number;
  /** One hitpoint and nothing to eat or drink, so that the first hit kills it. */
  readonly frail?: boolean;
  /** The ticks worth taking over on, found in the recorded states. */
  readonly handoffs: (states: readonly SimulationState[]) => readonly number[];
}

const partnersIn = ({ partners }: SimulationState) => {
  if (partners === undefined || partners.length === 0) throw new Error('the partners are gone');
  return partners;
};
const olmIn = ({ encounter }: SimulationState): GreatOlmPublicState => {
  if (!isGreatOlmSnapshot(encounter)) throw new Error('not a Great Olm fight');
  return encounter.state;
};
const firstWhere = (states: readonly SimulationState[], holds: (state: SimulationState) => boolean): number => {
  const tick = states.findIndex(holds);
  if (tick === -1) throw new Error('what this fight is here for never happened');
  return tick;
};
const turnedLeft = (state: SimulationState) => olmIn(state).headDirection === 'LEFT';

const SCENARIOS: Readonly<Record<string, Scenario>> = {
  'one who sets the head, from the barrier': {
    ...{ phase: '1', team: [sets], ticks: 230 },
    handoffs: (states) => [
      // As it waits, then on the attack it stays for.
      firstWhere(states, (state) => partnersIn(state)[0].position[1] >= OLM_ENTRANCE_Y) - 2,
      firstWhere(states, turnedLeft) + 3,
    ],
  },
  'three, two of whom would set it': {
    ...{ phase: '2', team: [sets, sets, crosses], ticks: 110 },
    // The second look LEFT is where one of the two has taken it over.
    handoffs: (states) => {
      const first = firstWhere(states, turnedLeft);
      const away = firstWhere(states, (state) => state.currentTick > first && !turnedLeft(state));
      return [firstWhere(states, (state) => state.currentTick > away && turnedLeft(state)) + 2];
    },
  },
  'one who crosses at once, through a change of hands': {
    ...{ phase: '3', team: [crosses], ticks: 220 },
    handoffs: (states) => [firstWhere(states, (state) => partnersIn(state)[0].equipment.weapon === LANCE)],
  },
  'one who dies': {
    ...{ phase: 'head', team: [sets], ticks: 90, frail: true },
    handoffs: (states) => {
      const died = firstWhere(states, (state) => !partnersIn(state)[0].alive);
      return [died - 1, died];
    },
  },
  'one on the Melee Hand beside a runner, through a clench': {
    ...{ phase: '2', team: [sets, meleeHand], ticks: 200 },
    // While it helps at the Mage Hand.
    handoffs: (states) => [firstWhere(states, (state) => partnersIn(state)[1].equipment.weapon === SHADOW) + 3],
  },
  'one told to leave the Melee Hand for last, beside a runner': {
    ...{ phase: '2', team: [sets, { ...meleeHand, options: { meleeHandFirst: false } }], ticks: 150 },
    // As it turns to the Melee Hand, which it has yet to open on.
    handoffs: (states) => {
      const holds = (weapon: number) => (state: SimulationState) => partnersIn(state)[1].equipment.weapon === weapon;
      const from = firstWhere(states, holds(SHADOW));
      return [firstWhere(states, (state) => state.currentTick > from && holds(MAUL)(state))];
    },
  },
  'one on the Melee Hand with nobody to lead him, through an Auto-Heal': {
    ...{ phase: '3', team: [meleeHand], ticks: 130 },
    handoffs: (states) => {
      expect(states.some((state) => olmIn(state).leftClaw.autoHealTicks > 0)).toBe(true);
      // Once it has seen nobody cross for three loops, and crosses itself.
      return [70];
    },
  },
};

/** Add a line under a bumped epoch; never edit one. */
const REVIEWED: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'one who sets the head, from the barrier': {
    'engine=39,great_olm=10,partners=1': '443cda83',
    'engine=40,great_olm=10,partners=1': '443cda83',
    'engine=41,great_olm=10,partners=1': '443cda83',
    'engine=42,great_olm=10,partners=1': '443cda83',
    'engine=43,great_olm=10,partners=1': '443cda83',
    'engine=44,great_olm=10,partners=1': '443cda83',
    // The claws' Magic grows with the raid as their Defence does.
    'engine=45,great_olm=10,partners=1': '136780d1',
    'engine=45,great_olm=10,partners=2': '136780d1',
  },
  'three, two of whom would set it': {
    'engine=39,great_olm=10,partners=1': '1cee7947',
    'engine=40,great_olm=10,partners=1': '1cee7947',
    'engine=41,great_olm=10,partners=1': '1cee7947',
    'engine=42,great_olm=10,partners=1': '1cee7947',
    'engine=43,great_olm=10,partners=1': '1cee7947',
    'engine=44,great_olm=10,partners=1': '1cee7947',
    'engine=45,great_olm=10,partners=1': '1cee7947',
    'engine=45,great_olm=10,partners=2': '1cee7947',
  },
  'one who crosses at once, through a change of hands': {
    'engine=39,great_olm=10,partners=1': '4519f540',
    // Poison hits a tick after its counter steps.
    'engine=40,great_olm=10,partners=1': '3510f66e',
    'engine=41,great_olm=10,partners=1': '3510f66e',
    'engine=42,great_olm=10,partners=1': '3510f66e',
    'engine=43,great_olm=10,partners=1': '3510f66e',
    'engine=44,great_olm=10,partners=1': '3510f66e',
    'engine=45,great_olm=10,partners=1': '3510f66e',
    'engine=45,great_olm=10,partners=2': '3510f66e',
  },
  'one who dies': {
    'engine=39,great_olm=10,partners=1': '3c124717',
    'engine=40,great_olm=10,partners=1': '3c124717',
    'engine=41,great_olm=10,partners=1': '3c124717',
    'engine=42,great_olm=10,partners=1': '3c124717',
    'engine=43,great_olm=10,partners=1': '3c124717',
    'engine=44,great_olm=10,partners=1': '3c124717',
    'engine=45,great_olm=10,partners=1': '3c124717',
    'engine=45,great_olm=10,partners=2': '3c124717',
  },
  'one on the Melee Hand beside a runner, through a clench': {
    'engine=39,great_olm=10,partners=1': 'ef3df798',
    'engine=40,great_olm=10,partners=1': 'ef3df798',
    'engine=41,great_olm=10,partners=1': 'ef3df798',
    'engine=42,great_olm=10,partners=1': 'ef3df798',
    'engine=43,great_olm=10,partners=1': 'ef3df798',
    'engine=44,great_olm=10,partners=1': 'ef3df798',
    'engine=45,great_olm=10,partners=1': 'ef3df798',
    // It opens with the Elder maul.
    'engine=45,great_olm=10,partners=2': '3bf79d12',
  },
  'one told to leave the Melee Hand for last, beside a runner': {
    'engine=45,great_olm=10,partners=2': 'a816302d',
  },
  'one on the Melee Hand with nobody to lead him, through an Auto-Heal': {
    'engine=39,great_olm=10,partners=1': '4df2460a',
    // Poison hits a tick after its counter steps.
    'engine=40,great_olm=10,partners=1': '2faccbf1',
    'engine=41,great_olm=10,partners=1': '2faccbf1',
    'engine=42,great_olm=10,partners=1': '2faccbf1',
    'engine=43,great_olm=10,partners=1': '2faccbf1',
    'engine=44,great_olm=10,partners=1': '2faccbf1',
    'engine=45,great_olm=10,partners=1': '2faccbf1',
    // In a duo it hits the Mage Hand first.
    'engine=45,great_olm=10,partners=2': '204e9436',
  },
};

function start(
  { phase, team, frail = false }: Scenario,
  createController?: PartnerSetup['createController'],
): SimulationEngine {
  const switches = (olmHeadRunner.switchesTo?.() ?? []).flatMap(({ worn }) => Object.values(worn));
  const partners = requestedPartners(
    GREAT_OLM_KIND,
    team.map((role, index) => ({ slot: index + 1, ...role })),
  ).map((setup): PartnerSetup => {
    if (!frail) return createController === undefined ? setup : { ...setup, createController };
    // What it switches to must be there; what would keep it alive is taken away.
    const inventory = setup.loadout.inventory.map((item) =>
      item !== null && switches.includes(item.id) ? item : null,
    );
    return {
      ...setup,
      stats: { ...setup.stats, hitpoints: { current: 1, max: 1 } },
      loadout: { ...setup.loadout, inventory },
    };
  });
  return createPartnerEngine({
    ...{ certification: olmCertification, roleId: olmHeadRunner.id, seed: 11, itemStats: createOlmTestObjTypeLoader() },
    // The user's alone: it stands in every mechanic and must not end the run.
    mechanics: { infiniteHealth: true, olmStartPhase: phase, olmSide: 'east' },
    partners,
  });
}

/** The user goes in, and otherwise stands still. */
function playOn(engine: SimulationEngine, ticks: number, recorder?: ReplayRecorder): string[] {
  const trace: string[] = [];
  while (engine.currentTick < ticks) {
    const [x, y] = engine.playerPosition;
    const outside = y < OLM_ENTRANCE_Y;
    const input: Coordinate = [x, outside ? OLM_BARRIER_APPROACH_Y : y];
    if (engine.currentTick === 12 && outside) {
      const action = { type: 'locInteraction', key: OLM_BARRIER_KEY } as const;
      engine.applyAction(action);
      recorder?.recordAction(action);
    }
    engine.advanceTick(input);
    recorder?.recordFrame(engine.currentTick, input, engine.getState(), engine.getLastTickEvents());
    trace.push(canonical({ state: engine.getState(), events: engine.getLastTickEvents() }));
  }
  return trace;
}

/** Gameplay alone, so that a change to how a tick looks moves no digest. */
function gameplay(state: SimulationState): unknown {
  const olm = olmIn(state);
  return {
    tick: state.currentTick,
    user: [state.playerPosition, state.playerHP],
    partners: partnersIn(state).map(({ hp, alive, position, equipment, activePrayer, attackTarget }) => ({
      ...{ hp, alive, position, equipment, activePrayer, attackTarget },
    })),
    npcs: state.npcs.map((npc) => [npc.id, npc.hp]),
    head: [olm.phase, olm.side, olm.headDirection, olm.cycleStep],
  };
}

describe('the gear a role switches to', () => {
  const ROLES = [olmHeadRunner, olmMeleeHand];
  const pieces = ROLES.flatMap((role) =>
    (role.switchesTo?.() ?? []).flatMap(({ worn }) =>
      Object.entries(worn).map(([slot, itemId]) => ({ roleId: role.id, slot, itemId })),
    ),
  );

  it('names every weapon it fights with', () => {
    const weapons = (roleId: string) =>
      pieces.flatMap((piece) => (piece.roleId === roleId && piece.slot === 'weapon' ? [piece.itemId] : []));
    expect(weapons(olmHeadRunner.id)).toEqual([22323, LANCE, 20997]);
    expect(weapons(olmMeleeHand.id)).toEqual([MAUL, 22325, SHADOW, 20997]);
  });

  it.each(pieces)('must all be there when the fight starts, new or recorded: $roleId, $slot $itemId', (piece) => {
    const { roleId, slot, itemId } = piece;
    const role = partnerRole(olmPartners, roleId);
    const { loadout } = role;
    const { [slot as keyof typeof loadout.equipment]: worn, ...others } = loadout.equipment;
    const without = {
      ...loadout,
      equipment: worn === itemId ? others : loadout.equipment,
      inventory: loadout.inventory.map((item) => (item?.id === itemId ? null : item)),
    };
    const message = `no item ${itemId} to switch to (${slot})`;
    const [setup] = requestedPartners(GREAT_OLM_KIND, [{ slot: 1, roleId }]);
    const recorded = recordPartner(setup, {});
    expect(recordedPartners(GREAT_OLM_KIND, [recorded], {})).toHaveLength(1);
    expect(() => recordedPartners(GREAT_OLM_KIND, [{ ...recorded, loadout: without }], {})).toThrow(message);

    const inPlace = { configurable: true, enumerable: true, writable: true };
    Object.defineProperty(role, 'loadout', { ...inPlace, value: without });
    try {
      expect(() => requestedPartners(GREAT_OLM_KIND, [{ slot: 1, roleId }])).toThrow(message);
    } finally {
      Object.defineProperty(role, 'loadout', { ...inPlace, value: loadout });
    }
  });
});

describe('what partners are called', () => {
  const labels = (team: readonly FightRole[], slots = team.map((_, index) => index + 1)) =>
    requestedPartners(
      GREAT_OLM_KIND,
      team.map((role, index) => ({ slot: slots[index], ...role })),
    ).map(({ label }) => label);

  it('is their role, with the slot the setup shows where two share one', () => {
    expect(labels([sets, meleeHand])).toEqual(['Head Runner', 'Melee Hand']);
    expect(labels([sets, crosses])).toEqual(['Head Runner 1', 'Head Runner 2']);
    expect(labels([sets, meleeHand, crosses])).toEqual(['Head Runner 1', 'Melee Hand', 'Head Runner 3']);
    // One gone, the others keep theirs.
    expect(labels([meleeHand, meleeHand], [2, 3])).toEqual(['Melee Hand 2', 'Melee Hand 3']);
    expect(labels([meleeHand], [3])).toEqual(['Melee Hand']);
  });

  it('is the same in the fight’s own texts and over their heads, live and taken over', () => {
    // Until the first text that names one of them. What they do makes no odds to it: they stand where he sees them.
    const scenario: Scenario = { phase: '2', team: [sets, meleeHand, crosses], ticks: 110, handoffs: () => [] };
    const idle = () => ({ observe: () => {}, decide: () => [{ kind: 'walk', to: [33, 44] } as const] });
    const names = ['Head Runner 1', 'Melee Hand', 'Head Runner 3'];
    const engine = start(scenario, idle);
    const recorder = new ReplayRecorder();
    recorder.startRun(engine.getRunConfig());
    recorder.recordFrame(0, engine.playerPosition, engine.getState(), []);
    const texts = playOn(engine, scenario.ticks, recorder)
      .flatMap((line) => JSON.stringify(JSON.parse(line).events).match(/Head Runner[^"]*|Melee Hand[^"]*/g) ?? [])
      .join('\n');
    expect(partnersIn(engine.getState()).map(({ label }) => label)).toEqual(names);
    expect(texts).toMatch(/Head Runner [13]/);
    expect(texts).not.toMatch(/Head Runner(?! [13])/);

    const data = JSON.parse(JSON.stringify(recorder.exportData())) as ReturnType<ReplayRecorder['exportData']>;
    const loaded = new ReplayRecorder();
    loaded.load(data);
    const runConfig = loaded.getRunConfig();
    if (runConfig === null) throw new Error('the run was recorded without its configuration');
    const rebuilt = reconstructReplayPrefix(
      runConfig,
      loaded.getReconstructionFrames(),
      20,
      createOlmTestObjTypeLoader(),
    );
    expect(rebuilt?.getState().partners?.map(({ label }) => label)).toEqual(names);
  });
});

/** How far a takeover is played on: two of his loops. */
const PLAYED_ON = 32;

describe.each(Object.keys(SCENARIOS))('a recorded fight: %s', (name) => {
  const scenario = SCENARIOS[name];

  it('goes as it always has, and goes on the same when taken over', () => {
    const engine = start(scenario);
    const recorder = new ReplayRecorder();
    recorder.startRun(engine.getRunConfig());
    recorder.recordFrame(0, engine.playerPosition, engine.getState(), []);
    const trace = playOn(engine, scenario.ticks, recorder);
    // As a file holds it.
    const data = JSON.parse(JSON.stringify(recorder.exportData())) as ReturnType<ReplayRecorder['exportData']>;
    const loaded = new ReplayRecorder();
    loaded.load(data);
    const runConfig = loaded.getRunConfig();
    if (runConfig === null) throw new Error('the run was recorded without its configuration');
    const frames: readonly ReplayFrame[] = loaded.getReconstructionFrames();

    for (const tick of scenario.handoffs(frames.map(({ state }) => state))) {
      const rebuilt = reconstructReplayPrefix(runConfig, frames, tick, createOlmTestObjTypeLoader());
      if (rebuilt === null) throw new Error(`tick ${tick} could not be taken over`);
      rebuilt.releaseReplayTakeoverLimits();
      // The run above may have ended with a Flame Wall up.
      rebuilt.reapplyArenaConfig();
      const until = Math.min(scenario.ticks, tick + PLAYED_ON);
      const continued = playOn(rebuilt, until);
      // By index: a whole tick's text says nothing a reader can use.
      expect(continued.findIndex((line, index) => line !== trace[tick + index])).toBe(-1);
      expect(continued).toHaveLength(until - tick);
    }

    if (scenario.frail) expect(partnersIn(frames[frames.length - 1].state)[0]).toMatchObject({ alive: false, hp: 0 });
    const { version, encounterVersion, partnerVersion } = runConfig.bootstrap ?? {};
    const digest = fnv1a(canonical(frames.map(({ state }) => gameplay(state))));
    const epoch = `engine=${version},great_olm=${encounterVersion},partners=${partnerVersion}`;
    expect(REVIEWED[name][epoch], epoch).toBe(digest);
  });
});
