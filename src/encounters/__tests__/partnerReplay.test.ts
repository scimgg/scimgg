import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  setArenaConfig,
} from '../../core/constants';
import { type EngineRunBootstrap, type EngineRunConfig, resolveRunBootstrap } from '../../core/engineRunConfig';
import type { PartnerTick } from '../../core/partners/observation';
import type { OptionChoices, ParamOverrides, PartnerSupport } from '../../core/partners/partner';
import type { PlayerInput } from '../../core/playerInput';
import { type ReplayFrame, ReplayRecorder, type ReplayRecorderData } from '../../core/ReplayRecorder';
import { ReplaySafetyError } from '../../core/replaySafety';
import { ReplayTakeoverWork } from '../../core/replayTakeover';
import type { EngineAction, SimulationEngine } from '../../core/SimulationEngine';
import { diffResumableState } from '../../replay/resumableState';
import { canonical, fnv1a } from '../../test/helpers/canonicalDigest';
import { ScriptedEncounter, scriptedNpc } from '../../test/helpers/scriptedEncounter';
import { createEmptyCombatSupplies } from '../../types/encounterLoadout';
import { createEmptyInventory } from '../../types/inventory';
import { createDefaultStats } from '../../types/playerState';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../types/simulation';
import { encounterPartnerVersion } from '../catalog';
import { ENCOUNTER_CORE_MODULES, type EncounterPartners, encounterModuleForKind, partnersForKind } from '../modules';
import { recordedPartners, requestedPartners } from '../partnerRoster';
import { encounterRegistry } from '../registry';
import {
  createSimulationEngineForNewRun,
  createSimulationEngineFromRunConfig,
  reconstructReplayPrefix,
  type SimulationEngineBuildInput,
} from '../simulationEngineFactory';

const WHIP = 4151;
const DRAGON_CLAWS = 13652;
const SHARK = 385;
const ONE = 'partner:1';
const TWO = 'partner:2';

/** What every controller made was given. */
const made: { readonly params: ParamOverrides; readonly options: OptionChoices }[] = [];

vi.mock('../catalog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../catalog')>();
  return {
    ...actual,
    encounterPartnerVersion: (kind: string) => (kind === 'lobby' ? 1 : actual.encounterPartnerVersion(kind)),
  };
});

const act = (...actions: Extract<PlayerInput, { kind: 'action' }>['action'][]): PlayerInput[] =>
  actions.map((action) => ({ kind: 'action', action }));

/**
 * Plays by everything it has ever been shown: each choice is drawn from a digest of its whole memory, so
 * one tick missed, shown twice or gone differently sends the rest of its fight elsewhere.
 */
function createBrawler(overrides: ParamOverrides = {}, options: OptionChoices = {}) {
  const { stubborn = false } = options;
  const { pace = 4 } = overrides;
  let memory = '';
  let tick = -1;
  let self: PartnerTick['self'] | null = null;
  made.push({ params: overrides, options });
  return {
    observe({ state, self: seen }: PartnerTick): void {
      // Gameplay only, so that a change to how a tick looks moves no digest below.
      const shown = [state.playerPosition, state.playerHP, state.npcs.map(({ hp, position }) => [hp, position])];
      const others = state.partners?.map(({ id, hp, position }) => [id, hp, position]);
      const own = [seen.walkTarget, seen.nextAttackTick, seen.next, seen.actor.inventory];
      memory = fnv1a(memory + canonical([state.currentTick, shown, others, own]));
      tick = state.currentTick;
      self = seen;
    },
    decide(): readonly PlayerInput[] {
      const choice = Number.parseInt(memory, 16) % 97;
      if (tick % pace !== 0) return self?.actor.attackTarget === null && tick % 2 === 1 ? act(attack) : [];
      if (stubborn) return act(attack);
      if (choice % 4 === 0) return [{ kind: 'walk', to: [34 + (choice % 5), 18 + (choice % 3)] }];
      if (choice % 4 === 1) return act({ type: 'itemAction', inventoryIndex: choice % 6 });
      if (choice % 4 === 2) return act({ type: 'protectionPrayer', prayer: PrayerType.ProtectMagic }, attack);
      return act(attack);
    },
  };
}

const attack = { type: 'attackTarget', targetId: 'boss' } as const;

const support: PartnerSupport = {
  kind: 'lobby',
  maxPartners: 2,
  roles: [
    {
      id: 'brawler',
      label: 'Brawler',
      loadout: {
        equipment: { weapon: DRAGON_CLAWS },
        inventory: createEmptyInventory().map((_, slot) => (slot < 6 ? { id: SHARK } : null)),
        supplies: createEmptyCombatSupplies(),
      },
      params: { pace: { default: 4, min: 2, max: 9, about: 'Ticks between changes of mind.' } },
      options: { stubborn: { label: 'Never stops attacking', default: false } },
      create: createBrawler,
    },
  ],
};
/** A setup choice that opens the partners further south. */
const SOUTH = { startsSouth: true } as Partial<MechanicsConfig>;
const partners: EncounterPartners = {
  support,
  startTile: (slot, mechanics) => [31 + 2 * slot, Reflect.get(mechanics, 'startsSouth') === true ? 21 : 25],
};

/** Two partners in trouble: the boss casts at everyone with a hit in the air for three ticks, and kills one. */
function createEncounter(): ScriptedEncounter {
  const casts = () => ({
    npcAttacks: () =>
      ['player', ONE, TWO].map((targetId) => ({
        attackerId: 'boss',
        targetId,
        style: 'magic' as const,
        attackKind: 'magic_fire' as const,
        rolledDamage: [0, 18] as [number, number],
        accuracySucceeded: true,
        impactDelayTicks: 3,
        sourceDeathPolicy: 'persist' as const,
      })),
  });
  return new ScriptedEncounter({
    maxPartners: 2,
    // New each time: a run changes its NPCs, and the next one builds the world again.
    get npcs() {
      return [scriptedNpc({ id: 'boss', position: [31, 26], size: 5, hp: 5000 })];
    },
    ticks: {
      ...Object.fromEntries([6, 12, 18, 24, 30, 36, 42].map((tick) => [tick, casts()])),
      // No prayer answers it.
      29: {
        hazards: () => [{ baseDamage: 200, attackType: 'typeless' as const, source: 'Hazard', targetId: TWO }],
      },
    },
  });
}

const lobby = encounterModuleForKind('lobby');
if (lobby === undefined) throw new Error('Expected the lobby');
/** Some registered encounter that offers no partners today. */
const SOLO_KIND =
  ENCOUNTER_CORE_MODULES.find((module) => module !== lobby && module.partners === undefined)?.kind ?? '';
const arena = { config: getArenaConfig(), unbounded: getArenaAllowUnboundedFallback() };
beforeEach(() => {
  clearResolvedArenaConfigs();
  // The lobby's floor as a fight with partners, registered where the real encounters' are.
  Object.defineProperty(lobby, 'partners', { value: partners, configurable: true });
  const create = encounterRegistry.create.bind(encounterRegistry);
  vi.spyOn(encounterRegistry, 'create').mockImplementation((kind, options) =>
    kind === 'lobby' ? createEncounter() : create(kind, options),
  );
  made.length = 0;
});
afterEach(() => {
  clearResolvedArenaConfigs();
  setArenaConfig(arena.config, arena.unbounded);
  vi.restoreAllMocks();
  Reflect.deleteProperty(lobby, 'partners');
});

const DUO = [
  { slot: 2, roleId: 'brawler', params: { pace: 3 } },
  { slot: 1, roleId: 'brawler' },
];

function newRun(overrides: Partial<SimulationEngineBuildInput> = {}): SimulationEngine {
  return createSimulationEngineForNewRun({
    encounterConfig: { kind: 'lobby', mechanics: {} },
    enableIntro: false,
    stats: createDefaultStats(),
    inventory: createEmptyInventory(),
    equipment: { weapon: WHIP },
    combatSupplies: createEmptyCombatSupplies(),
    attackStylePerCategory: {},
    startPosition: [31, 25],
    combatSeed: 0x1234abcd,
    partners: DUO,
    ...overrides,
  });
}

/** The user's own part: a long walk, and attacks clicked while the last is still cooling down. */
const USER: Readonly<Record<number, { readonly walk?: Coordinate; readonly actions?: readonly EngineAction[] }>> = {
  2: { actions: [attack] },
  9: { walk: [31, 12] },
  17: { actions: [attack] },
  21: { actions: [{ type: 'protectionPrayer', prayer: PrayerType.ProtectMagic }, attack] },
};
const LAST_TICK = 48;

/** Everything a tick left behind, the partners' own characters and memories' consequences included. */
function traceOf(engine: SimulationEngine): string {
  const { eventLog: _log, ...state } = engine.getState();
  const players = (Reflect.get(engine, 'players') as readonly { readonly id: string }[]).map((who) => {
    const { partner, ...own } = who as typeof who & { readonly partner?: { readonly walkTarget: unknown } | null };
    return { ...own, walkTarget: partner?.walkTarget, actor: engine['worldState'].getPlayerById(who.id) };
  });
  return canonical({ state, players, hits: engine['worldState'].pendingHits, events: engine.getLastTickEvents() });
}

interface Played {
  readonly trace: string[];
  walkTarget: Coordinate | null;
}

/** Plays the user's script from the engine's tick on, recording each tick where asked. */
function playOn(engine: SimulationEngine, played: Played, recorder?: ReplayRecorder, until = LAST_TICK): Played {
  while (engine.currentTick < until) {
    const script = USER[engine.currentTick + 1];
    const actions: EngineAction[] = [...(script?.actions ?? [])];
    if (script?.walk) {
      actions.unshift({ type: 'attackTarget', targetId: null });
      played.walkTarget = script.walk;
    } else if (actions.some(({ type }) => type === 'attackTarget')) played.walkTarget = null;
    for (const action of actions) {
      engine.applyAction(action);
      recorder?.recordAction(action);
    }
    const input = played.walkTarget ?? engine.playerPosition;
    engine.advanceTick(input);
    if (engine.didLastTickDiscardWalkTarget()) played.walkTarget = null;
    recorder?.recordFrame(engine.currentTick, input, engine.getState(), engine.getLastTickEvents());
    played.trace.push(traceOf(engine));
  }
  return played;
}

interface Recorded {
  readonly data: ReplayRecorderData;
  readonly trace: readonly string[];
}
/** The duo's whole run as its file holds it: played once, and read anew for each test, which may change what it got. */
let duo: string | null = null;
function recordRun(): Recorded {
  duo ??= JSON.stringify(record(newRun()));
  return JSON.parse(duo) as Recorded;
}
/** A whole run of `engine` as its file holds it. */
function record(engine: SimulationEngine): Recorded {
  const recorder = new ReplayRecorder();
  recorder.startRun(engine.getRunConfig());
  recorder.recordFrame(0, engine.playerPosition, engine.getState(), []);
  const { trace } = playOn(engine, { trace: [traceOf(engine)], walkTarget: null }, recorder);
  return { data: JSON.parse(JSON.stringify(recorder.exportData())) as ReplayRecorderData, trace };
}

function loaded(data: ReplayRecorderData): ReplayRecorder {
  const recorder = new ReplayRecorder();
  recorder.load(data);
  return recorder;
}

function takeOver(
  data: ReplayRecorderData | ReplayRecorder,
  frameIndex: number,
  work?: ReplayTakeoverWork,
): SimulationEngine | null {
  const recorder = data instanceof ReplayRecorder ? data : loaded(data);
  const runConfig = recorder.getRunConfig();
  if (runConfig === null) throw new Error('Expected a run config');
  return reconstructReplayPrefix(runConfig, recorder.getReconstructionFrames(), frameIndex, null, work);
}

describe('the partners an encounter offers', () => {
  it('are the exact kind’s, never a variant’s', () => {
    expect(partnersForKind('lobby')).toBe(partners);
    expect(partnersForKind('yama_p3')?.support.kind).toBe('yama_p3');
    expect(partnersForKind('yama_p3_divine')).toBeUndefined();
    expect(partnersForKind(SOLO_KIND)).toBeUndefined();
    expect(encounterPartnerVersion('yama_p3_divine')).toBeNull();
    expect(() => requestedPartners('yama_p3_divine', DUO)).toThrow('has no simulated partners');
  });

  it('are declared alike by the module, the encounter and the catalog', () => {
    Reflect.deleteProperty(lobby, 'partners');
    for (const { kind, factory, partners: offered } of ENCOUNTER_CORE_MODULES) {
      if (kind === 'lobby') continue;
      expect(encounterPartnerVersion(kind) !== null, kind).toBe(offered !== undefined);
      // An encounter can work with partners before it offers a role to play one.
      if (offered === undefined) continue;
      expect(factory().maxPartners, kind).toBe(offered.support.maxPartners);
      expect(offered.support.kind).toBe(kind);
    }
  });

  it('turns a request into its role’s own character, in slot order', () => {
    expect(requestedPartners('lobby', DUO)).toMatchObject([
      { slot: 1, label: 'Brawler 1', params: { pace: 4 }, loadout: support.roles[0].loadout },
      { slot: 2, label: 'Brawler 2', params: { pace: 3 }, stats: createDefaultStats() },
    ]);
    expect(requestedPartners(SOLO_KIND, [])).toEqual([]);
  });

  it.each([
    ['an unknown role', [{ slot: 1, roleId: 'healer' }], "no 'healer' partner"],
    ['a parameter it lacks', [{ slot: 1, roleId: 'brawler', params: { rage: 1 } }], "no partner parameter 'rage'"],
    ['an option it lacks', [{ slot: 1, roleId: 'brawler', options: { brave: true } }], "no partner option 'brave'"],
    ['a slot past the last', [{ slot: 3, roleId: 'brawler' }], 'from 1 to 2'],
    ['one slot twice', [DUO[0], DUO[0]], 'its own slot'],
    ['too many', [...DUO, { slot: 3, roleId: 'brawler' }], 'at most 2'],
  ])('refuses a new run with %s', (_label, request, message) => {
    expect(() => newRun({ partners: request })).toThrow(message);
  });
});

describe('a recorded run with partners', () => {
  it('names them in its bootstrap, and says nothing of them in a solo one', () => {
    const { bootstrap } = newRun().getRunConfig();
    expect(bootstrap).toMatchObject({
      partnerVersion: 1,
      partners: [
        { slot: 1, roleId: 'brawler', params: { pace: 4 }, options: { stubborn: false }, startPosition: [33, 25] },
        { slot: 2, roleId: 'brawler', params: { pace: 3 }, startPosition: [35, 25] },
      ],
    });
    expect(Object.keys(bootstrap?.partners?.[0] ?? {}).sort()).toEqual(
      ['loadout', 'options', 'params', 'roleId', 'slot', 'startPosition', 'stats'].sort(),
    );
    const solo = newRun({ partners: [] }).getRunConfig().bootstrap;
    expect(solo).not.toHaveProperty('partners');
    expect(solo).not.toHaveProperty('partnerVersion');
  });

  it('is taken over exactly from every tick of it', () => {
    const { data, trace } = recordRun();
    const states = data.frames.map(({ state }) => state);
    const partnerOn = (tick: number, id: string) => states[tick].partners?.find((partner) => partner.id === id);
    const handoffs = Array.from({ length: LAST_TICK }, (_, tick) => tick);
    // The handoffs worth having are among them.
    const walking = handoffs.filter((tick) => partnerOn(tick, ONE)?.isMoving && partnerOn(tick + 1, ONE)?.isMoving);
    const inAir = handoffs.filter((tick) => JSON.parse(trace[tick]).hits.length > 0);
    const queued = handoffs.filter(
      (tick) => partnerOn(tick, ONE)?.attackTarget === 'boss' && states[tick].attackTarget === 'boss',
    );
    const mourning = handoffs.filter((tick) => partnerOn(tick, TWO)?.alive === false);
    for (const found of [walking, inAir, queued, mourning]) expect(found).not.toEqual([]);
    expect(partnerOn(LAST_TICK, TWO)).toMatchObject({ alive: false, diedTick: 29 });
    expect(partnerOn(LAST_TICK, ONE)?.alive).toBe(true);

    const recorded = loaded(data);
    for (const handoff of handoffs) {
      const rebuilt = takeOver(recorded, handoff);
      if (rebuilt === null) throw new Error(`Expected a takeover on tick ${handoff}`);
      expect(diffResumableState(recorded.getFrame(handoff)!.state, rebuilt.getState())).toEqual([]);
      rebuilt.releaseReplayTakeoverLimits();
      const walkTarget = rebuilt.didLastTickDiscardWalkTarget() ? null : data.frames[handoff].input;
      // Long enough for a hit in the air to land, and for each partner to change its mind on all it remembers.
      const until = Math.min(LAST_TICK, handoff + 12);
      const { trace: continued } = playOn(rebuilt, { trace: [], walkTarget }, undefined, until);
      expect(continued.findIndex((line, index) => line !== trace[handoff + 1 + index])).toBe(-1);
      expect(continued).toHaveLength(until - handoff);
    }
  });

  it.each(
    ENCOUNTER_CORE_MODULES.flatMap(({ kind, partners: offered }) =>
      (offered?.support.roles ?? []).map(({ id }) => ({ kind, roleId: id })),
    ),
  )('is taken over exactly beside the $roleId of $kind', ({ kind, roleId }) => {
    const [ticks, handoff] = [40, 20];
    const idle = (engine: SimulationEngine, recorder?: ReplayRecorder): string[] => {
      const trace: string[] = [];
      while (engine.currentTick < ticks) {
        const input = engine.playerPosition;
        engine.advanceTick(input);
        recorder?.recordFrame(engine.currentTick, input, engine.getState(), engine.getLastTickEvents());
        trace.push(traceOf(engine));
      }
      return trace;
    };
    const engine = newRun({
      encounterConfig: { kind, mechanics: { infiniteHealth: true } },
      startPosition: encounterModuleForKind(kind)?.descriptor.playerStart,
      partners: [{ slot: 1, roleId }],
    });
    const recorder = new ReplayRecorder();
    recorder.startRun(engine.getRunConfig());
    recorder.recordFrame(0, engine.playerPosition, engine.getState(), []);
    const trace = idle(engine, recorder);
    // What a role is for differs, so its own encounter's tests say whether it does its job, and take it over on the ticks
    // that matter to it.
    expect(engine.getState().partners).toMatchObject([{ id: ONE, roleId }]);
    const data = JSON.parse(JSON.stringify(recorder.exportData())) as ReplayRecorderData;
    const rebuilt = takeOver(data, handoff);
    if (rebuilt === null) throw new Error(`Expected a takeover on tick ${handoff}`);
    expect(idle(rebuilt).findIndex((line, index) => line !== trace[handoff + index])).toBe(-1);
  });

  it('keeps the same fight across builds', () => {
    // Keyed as `replayCompatibilityDigests.ts` is: never edit a line, add one under the bumped epoch.
    const reviewed: Readonly<Record<string, string>> = {
      'engine=39,partners=1': '489ba02a',
      'engine=40,partners=1': '489ba02a',
      'engine=41,partners=1': '489ba02a',
      'engine=42,partners=1': '489ba02a',
      'engine=43,partners=1': '489ba02a',
      'engine=44,partners=1': '489ba02a',
      'engine=45,partners=1': '489ba02a',
      'engine=46,partners=1': '489ba02a',
    };
    const { bootstrap } = newRun().getRunConfig();
    const played = recordRun().data.frames.map(({ state }) => ({
      tick: state.currentTick,
      hp: state.playerHP,
      position: state.playerPosition,
      partners: state.partners?.map(({ id, hp, alive, position, equipment, activePrayer, attackTarget }) => ({
        ...{ id, hp, alive, position, equipment, activePrayer, attackTarget },
      })),
      npcs: state.npcs.map(({ id, hp, position }) => ({ id, hp, position })),
    }));
    expect(reviewed[`engine=${bootstrap?.version},partners=${bootstrap?.partnerVersion}`]).toBe(
      fnv1a(canonical(played)),
    );
  });

  it('is rebuilt on the options and parameters it was played with', () => {
    const chosen = { params: { pace: 7 }, options: { stubborn: true } };
    const { data } = record(newRun({ partners: [{ slot: 1, roleId: 'brawler', ...chosen }, DUO[0]] }));
    expect(data.runConfig?.bootstrap?.partners?.[0]).toMatchObject(chosen);
    made.length = 0;
    const rebuilt = takeOver(data, LAST_TICK);
    expect(made[0]).toEqual(chosen);
    expect(rebuilt && diffResumableState(loaded(data).getFrame(LAST_TICK)!.state, rebuilt.getState())).toEqual([]);
  });

  it('is rebuilt where countdown positioning left the user, its partners where they were', () => {
    const engine = newRun();
    const recorder = new ReplayRecorder();
    recorder.startRun(engine.getRunConfig());
    recorder.recordFrame(0, engine.playerPosition, engine.getState(), []);
    engine.prepareStartPosition([31, 21]);
    engine.finalizeStartPosition();
    const { playerPosition, playerFacingAngle } = engine.getState();
    expect(playerPosition).not.toEqual([31, 25]);
    recorder.finalizeUnadvancedStart({ position: playerPosition, facingAngle: playerFacingAngle });
    playOn(engine, { trace: [], walkTarget: null }, recorder);
    const rebuilt = takeOver(recorder.exportData(), LAST_TICK);
    expect(rebuilt && diffResumableState(engine.getState(), rebuilt.getState())).toEqual([]);
  });

  it("is rebuilt on its own setup's start tiles, chosen when it is built or before its first tick", () => {
    const southern = newRun({ encounterConfig: { kind: 'lobby', mechanics: SOUTH } });
    const switched = newRun();
    const recorder = new ReplayRecorder();
    recorder.startRun(switched.getRunConfig());
    recorder.recordFrame(0, switched.playerPosition, switched.getState(), []);
    switched.setMechanicsConfig(SOUTH);
    playOn(switched, { trace: [], walkTarget: null }, recorder);
    for (const data of [record(southern).data, recorder.exportData()]) {
      const rebuilt = takeOver(data, LAST_TICK);
      expect(rebuilt && diffResumableState(loaded(data).getFrame(LAST_TICK)!.state, rebuilt.getState())).toEqual([]);
    }
    expect(southern.getRunConfig().bootstrap?.partners?.map(({ startPosition }) => startPosition)).toEqual([
      [33, 21],
      [35, 21],
    ]);
  });

  it("resets to a run config's own start tiles, and to no others", () => {
    const southern = newRun({ encounterConfig: { kind: 'lobby', mechanics: SOUTH } }).getRunConfig();
    const engine = newRun();
    engine.reset(undefined, southern);
    expect(engine.getState().partners?.map(({ position }) => position)).toEqual([
      [33, 21],
      [35, 21],
    ]);
    const elsewhere = structuredClone(southern);
    Object.assign(elsewhere.bootstrap?.partners?.[0] ?? {}, { startPosition: [33, 25] });
    expect(() => engine.reset(undefined, elsewhere)).toThrow('was not built with');
  });

  it('is refused, new or recorded, on parameters its role cannot play together', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // Each is within its own range: only the role's controller knows they contradict each other.
    const params = { eatAtHp: 12, eatNowHp: 60 };
    const fighters = partnersForKind('yama_p3')?.support.roles.filter((role) => 'eatNowHp' in role.params) ?? [];
    expect(fighters).not.toEqual([]);
    for (const { id: roleId } of fighters) {
      const yama: Partial<SimulationEngineBuildInput> = {
        encounterConfig: { kind: 'yama_p3', mechanics: { infiniteHealth: true } },
        startPosition: encounterModuleForKind('yama_p3')?.descriptor.playerStart,
      };
      expect(() => newRun({ ...yama, partners: [{ slot: 1, roleId, params }] })).toThrow("'eatNowHp' (60)");

      const engine = newRun({ ...yama, partners: [{ slot: 1, roleId }] });
      const recorder = new ReplayRecorder();
      recorder.startRun(engine.getRunConfig());
      recorder.recordFrame(0, engine.playerPosition, engine.getState(), []);
      while (engine.currentTick < 5) {
        const input = engine.playerPosition;
        engine.advanceTick(input);
        recorder.recordFrame(engine.currentTick, input, engine.getState(), engine.getLastTickEvents());
      }
      const data = JSON.parse(JSON.stringify(recorder.exportData())) as ReplayRecorderData;
      for (const frame of [0, 5]) expect(takeOver(data, frame), roleId).not.toBeNull();
      Object.assign(data.runConfig?.bootstrap?.partners?.[0].params ?? {}, params);
      for (const frame of [0, 5]) expect(takeOver(data, frame), roleId).toBeNull();
    }
  });

  it('is taken over after its role was renamed, under the new name', () => {
    const { data } = recordRun();
    const [role] = support.roles;
    const renamed = { ...support, roles: [{ ...role, label: 'Bruiser' }] };
    Object.defineProperty(lobby, 'partners', { value: { ...partners, support: renamed }, configurable: true });
    const rebuilt = takeOver(data, 10);
    const recorded = loaded(data).getFrame(10)!.state;
    expect(recorded.partners?.[0].label).toBe('Brawler 1');
    expect(rebuilt?.getState().partners?.[0].label).toBe('Bruiser 1');
    expect(rebuilt && diffResumableState(recorded, rebuilt.getState())).toEqual([]);
  });

  const broken: readonly (readonly [string, (bootstrap: any) => void])[] = [
    ['an unknown role', ({ partners: [one] }) => (one.roleId = 'healer')],
    ['a parameter the role lacks', ({ partners: [one] }) => (one.params.rage = 1)],
    ['a parameter out of range', ({ partners: [one] }) => (one.params.pace = 99)],
    ['a parameter that is no number', ({ partners: [one] }) => (one.params.pace = '4')],
    ['a parameter missing', ({ partners: [one] }) => (one.params = {})],
    ['an option the role lacks', ({ partners: [one] }) => (one.options.brave = true)],
    ['an option neither on nor off', ({ partners: [one] }) => (one.options.stubborn = 1)],
    ['an option missing', ({ partners: [one] }) => (one.options = {})],
    ['one slot twice', ({ partners: [one, two] }) => (two.slot = one.slot)],
    ['a slot past the last', ({ partners: [, two] }) => (two.slot = 3)],
    ['too many', (bootstrap) => bootstrap.partners.push({ ...bootstrap.partners[0], slot: 3 })],
    ['a tile it does not start on', ({ partners: [one] }) => (one.startPosition = [33, 24])],
    ['half a tile', ({ partners: [one] }) => (one.startPosition = [33])],
    ['hitpoints that are no number', ({ partners: [one] }) => (one.stats.hitpoints.current = null)],
    ['a level past 99', ({ partners: [one] }) => (one.stats.strength = { current: 100, max: 100 })],
    ['a level missing', ({ partners: [one] }) => delete one.stats.magic],
    ['a short inventory', ({ partners: [one] }) => one.loadout.inventory.pop()],
    ['equipment that is no item', ({ partners: [one] }) => (one.loadout.equipment.weapon = 'whip')],
    ['malformed supplies', ({ partners: [one] }) => (one.loadout.supplies = {})],
    ['a field nobody knows', ({ partners: [one] }) => (one.controller = 'mine')],
    ['no partner in its list', (bootstrap) => (bootstrap.partners = [])],
    ['a list that is not one', (bootstrap) => (bootstrap.partners = null)],
    ['its list gone', (bootstrap) => delete bootstrap.partners],
    [
      'every trace of the list gone',
      (bootstrap) => {
        delete bootstrap.partners;
        delete bootstrap.partnerVersion;
      },
    ],
    ['no partner epoch', (bootstrap) => delete bootstrap.partnerVersion],
    ['another partner epoch', (bootstrap) => (bootstrap.partnerVersion += 1)],
  ];
  it.each(broken)('plays back but cannot be taken over with %s', (_label, breakIt) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { data } = recordRun();
    breakIt(data.runConfig?.bootstrap);
    for (const frame of [0, 10]) expect(takeOver(data, frame)).toBeNull();
    expect(loaded(data).getFrame(10)?.state.partners).toHaveLength(2);
  });

  it.each(['yama_p3_divine', SOLO_KIND])('cannot be taken over as %s', (kind) => {
    const { data } = recordRun();
    const other = createSimulationEngineForNewRun({
      ...{ enableIntro: false, stats: createDefaultStats(), inventory: createEmptyInventory(), equipment: {} },
      ...{ combatSupplies: createEmptyCombatSupplies(), attackStylePerCategory: {} },
      encounterConfig: { kind, mechanics: {} },
    }).getRunConfig();
    const { partners: roster, partnerVersion } = data.runConfig?.bootstrap as EngineRunBootstrap;
    const bootstrap = { ...(other.bootstrap as EngineRunBootstrap), partners: roster, partnerVersion };
    expect(resolveRunBootstrap(other)).not.toBeNull();
    expect(createSimulationEngineFromRunConfig({ ...other, bootstrap }, null)).toBeNull();
    expect(() => recordedPartners(kind, roster ?? [], bootstrap.mechanicsConfig)).toThrow('has no simulated partners');
  });
});

describe('the work a takeover takes on', () => {
  it('counts a tick for each living partner, and refuses before playing any of it', () => {
    const { data } = recordRun();
    // Both partners alive through tick 29, one after it.
    const work = new ReplayTakeoverWork();
    expect(takeOver(data, LAST_TICK, work)).not.toBeNull();
    expect(work.getStats().partnerTicks).toBe(2 * 29 + (LAST_TICK - 29));

    made.length = 0;
    const limit = work.getStats().partnerTicks;
    expect(takeOver(data, LAST_TICK, new ReplayTakeoverWork({ maxPartnerTicks: limit }))).not.toBeNull();
    made.length = 0;
    expect(() => takeOver(data, LAST_TICK, new ReplayTakeoverWork({ maxPartnerTicks: limit - 1 }))).toThrow(
      ReplaySafetyError,
    );
    expect(made).toEqual([]);
  });

  it('holds to the limit when the frames say nothing of the partners', () => {
    const { data } = recordRun();
    const frames = data.frames.map((frame, index): ReplayFrame => {
      const { partners: _partners, ...state } = frame.state;
      return index === 0 ? frame : { ...frame, state };
    });
    const work = new ReplayTakeoverWork({ maxPartnerTicks: 20 });
    expect(() => takeOver({ ...data, frames }, LAST_TICK, work)).toThrow(ReplaySafetyError);
    expect(work.getStats().ticks).toBe(10);
  });
});

describe('starting over', () => {
  const advance = (engine: SimulationEngine) => engine.advanceTick(engine.playerPosition);
  const rosterOf = (engine: SimulationEngine) => engine.getState().partners?.map(({ id }) => id);

  it('gives every started run controllers of its own, however it was restarted', () => {
    const engine = newRun();
    const starts: [string, () => void][] = [
      ['reset', () => engine.reset()],
      [
        'practice restart',
        () => {
          const { completionOwnership, encounter } = engine.getRunConfig();
          engine.reset([31, 25], { completionOwnership, encounter: { kind: encounter.kind, seeds: {} } }, {});
        },
      ],
      ['its own recording', () => engine.reset(undefined, engine.getRunConfig())],
    ];
    // Choosing them made some too, thrown away once their parameters were checked.
    made.length = 0;
    advance(engine);
    expect(made).toHaveLength(2);
    for (const [label, restart] of starts) {
      advance(engine);
      made.length = 0;
      restart();
      expect(rosterOf(engine), label).toEqual([ONE, TWO]);
      expect(engine.getState().partners, label).toMatchObject([{ position: [33, 25] }, { position: [35, 25] }]);
      advance(engine);
      expect(made, label).toHaveLength(2);
    }
  });

  it('makes them once the setup of an unstarted run has settled', () => {
    const engine = newRun();
    made.length = 0;
    engine.setMechanicsConfig({ infinitePrayer: true });
    engine.setMechanicsConfig({ infiniteHealth: true });
    expect(made).toEqual([]);
    advance(engine);
    expect(made).toHaveLength(2);
    engine.setMechanicsConfig({});
    advance(engine);
    expect(made).toHaveLength(2);
  });

  it('is solo for a solo run config, as training resets with, and whole again for the player’s own', () => {
    const engine = newRun();
    const own = engine.getRunConfig();
    const { partners: _partners, partnerVersion: _version, ...solo } = own.bootstrap as EngineRunBootstrap;
    engine.reset(undefined, { ...own, bootstrap: solo });
    expect(engine.getState()).not.toHaveProperty('partners');
    expect(engine.getRunConfig().bootstrap).not.toHaveProperty('partners');
    advance(engine);
    engine.reset();
    expect(engine.getState()).not.toHaveProperty('partners');
    engine.reset(undefined, { ...own, encounter: { kind: 'lobby', seeds: {} } });
    expect(rosterOf(engine)).toEqual([ONE, TWO]);
    expect(engine.getRunConfig().bootstrap?.partners).toEqual(own.bootstrap?.partners);
  });

  it.each<[string, (bootstrap: any) => void, string]>([
    ['one slot twice', ({ partners: [one, two] }) => (two.slot = one.slot), 'its own slot'],
    ['too many', ({ partners: list }) => list.push({ ...list[0], slot: 3 }), 'at most 2'],
    ['a slot past the last', ({ partners: [, two] }) => (two.slot = 3), 'from 1 to 2'],
    ['other parameters', ({ partners: [one] }) => (one.params.pace = 5), "not built with the 'brawler' partner"],
    ['a list that is not one', (bootstrap) => (bootstrap.partners = null), 'cannot be read'],
    ['an unreadable partner', ({ partners: [one] }) => (one.stats = 'strong'), 'cannot be read'],
    ['its list gone', (bootstrap) => delete bootstrap.partners, 'cannot be read'],
    ['another partner epoch', (bootstrap) => (bootstrap.partnerVersion += 1), 'cannot be read'],
  ])('refuses a run config with %s, and plays on as if never asked', (_label, breakIt, message) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const [engine, untouched] = [newRun(), newRun()];
    for (const each of [engine, untouched]) while (each.currentTick < 8) advance(each);
    const config = structuredClone(engine.getRunConfig());
    breakIt(config.bootstrap);
    expect(() => engine.reset(undefined, config)).toThrow(message);
    expect(engine.getRunConfig()).toEqual(untouched.getRunConfig());
    expect(traceOf(engine)).toBe(traceOf(untouched));
    for (const each of [engine, untouched]) while (each.currentTick < 20) advance(each);
    expect(traceOf(engine)).toBe(traceOf(untouched));
  });

  it('starts a roster listed out of order in slot order', () => {
    const [engine, ordered] = [newRun(), newRun()];
    const config = structuredClone(engine.getRunConfig());
    ordered.reset(undefined, config);
    const { partners: list = [] } = config.bootstrap as EngineRunBootstrap;
    engine.reset(undefined, {
      ...config,
      bootstrap: { ...(config.bootstrap as EngineRunBootstrap), partners: [...list].reverse() },
    });
    expect(rosterOf(engine)).toEqual([ONE, TWO]);
    expect(engine.getRunConfig()).toEqual(ordered.getRunConfig());
    for (const each of [engine, ordered]) while (each.currentTick < 20) advance(each);
    expect(traceOf(engine)).toBe(traceOf(ordered));
  });

  it('refuses a run config with a partner the engine was not built with', () => {
    const own: EngineRunConfig = newRun().getRunConfig();
    const engine = newRun({ partners: [] });
    expect(() => engine.reset(undefined, own)).toThrow("not built with the 'brawler' partner");
    expect(engine.getState()).not.toHaveProperty('partners');
  });
});
