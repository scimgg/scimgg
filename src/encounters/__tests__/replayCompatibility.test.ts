import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  setArenaConfig,
  setResolvedArenaConfig,
} from '../../core/constants';
import { ENGINE_RUN_BOOTSTRAP_VERSION } from '../../core/engineRunConfig';
import { type EncounterVisualEvent, isEncounterVisualEvent } from '../../core/events/encounterVisual';
import { type GameEvent, isCoreEvent } from '../../core/events/types';
import { VENOM_THRESHOLD } from '../../core/poison';
import type { ReplayFrame } from '../../core/ReplayRecorder';
import type { EngineAction, SimulationEngine } from '../../core/SimulationEngine';
import { BOOK_OF_THE_DEAD_ITEM_ID } from '../../core/thralls/thrallData';
import { WorldState } from '../../core/WorldState';
import { ARDER_MUSCA_POISON_ITEM_ID, WATERING_CAN_DOSE_ITEM_IDS, WATERING_CAN_EMPTY_ITEM_ID } from '../../data/itemIds';
import { RUNE } from '../../data/spellRunes';
import { DUKE_NPC_ID, WARDEN_ID } from '../../npcs/duke/duke';
import { LEVIATHAN_ID } from '../../npcs/leviathan/leviathan';
import { OLM_LEFT_CLAW_ACTOR_ID, OLM_SPOTANIMS } from '../../npcs/olm/constants';
import { VARDORVIS_ID } from '../../npcs/vardorvis/vardorvis';
import { WHISPERER_ID } from '../../npcs/whisperer/whisperer';
import type { PlayerEquipment } from '../../rs/model/PlayerModelLoader';
import { canonical, fnv1a } from '../../test/helpers/canonicalDigest';
import { DUKE_START_PHASE_KEY } from '../../types/duke';
import { createEmptyCombatSupplies } from '../../types/encounterLoadout';
import { createEmptyInventory } from '../../types/inventory';
import { createDefaultStats } from '../../types/playerState';
import {
  type Coordinate,
  type DamageHistoryEntry,
  type MechanicsConfig,
  PrayerType,
  type SimulationState,
} from '../../types/simulation';
import { DEFAULT_SPELLBOOK, type SpellbookType } from '../../types/spellbook';
import { VARDORVIS_AUDIO_EVENT, VARDORVIS_SEED_KEY, VARDORVIS_START_PHASE_KEY } from '../../types/vardorvis';
import { GRAARDOR_ACTOR_ID } from '../bandos/BandosEncounter';
import { BANDOS_ALTAR_KEY, BANDOS_DOOR_KEY, BANDOS_PLAYER_START } from '../bandos/constants';
import { BANDOS_APPEARANCE_KEY } from '../bandos/controls';
import { baseEncounterKind, ENCOUNTER_CATALOG, encounterReplayVersion, REGISTERED_CATALOG_KINDS } from '../catalog';
import { doomArrivalTile } from '../doom/arena';
import { DOOM_BOSS_ID } from '../doom/constants';
import { OLM_BARRIER_KEY, OLM_FIRE_DOUSED_EVENT, OLM_PLAYER_START } from '../greatOlm/constants';
import { LEVIATHAN_STUN_TICKS } from '../leviathan/constants';
import { LEVIATHAN_START_PHASE_KEY } from '../leviathan/controls';
import { PATHFINDER_NPC_ID } from '../leviathan/pathfinder';
import { SPECIAL_MESSAGES } from '../leviathan/specials';
import { TORNADO_DAMAGE_SOURCE, TORNADO_NPC_ID, TORNADO_SPAWN_HP, tornadoSpawnTile } from '../leviathan/tornado';
import {
  createSimulationEngineForNewRun,
  createSimulationEngineFromRunConfig,
  reconstructReplayPrefix,
} from '../simulationEngineFactory';
import { BESIDE_BOSS_TILE as VARDORVIS_START } from '../vardorvis/arena';
import { VARDORVIS_NPC_IDS } from '../vardorvis/constants';
import type { VardorvisState } from '../vardorvis/snapshot';
import { SPIKE_DAMAGE_SOURCE } from '../vardorvis/spikes';
import { STRANGLE_DAMAGE_SOURCE } from '../vardorvis/strangle';
import { AXE_BLEED_SOURCE, AXE_DAMAGE_SOURCE, HEAD_DAMAGE_SOURCE } from '../vardorvis/VardorvisEncounter';
import { VERZIK_PHASE_THREE_ID, VERZIK_TORNADO_ID } from '../verzik/constants';
import { VERZIK_START_KEY } from '../verzik/VerzikEncounter';
import { WARDEN_ACTOR_ID } from '../wardens/constants';
import { WARDENS_START_KEY } from '../wardens/controls';
import { XARPUS_ID } from '../xarpus/constants';
import { XARPUS_START_KEY } from '../xarpus/controls';
import { ZULRAH_ROTATION_KEY } from '../zulrah/controls';
import { ZULRAH_ACTOR_ID, ZULRAH_PLAYER_START } from '../zulrah/ZulrahEncounter';
import { REPLAY_COMPATIBILITY_DIGESTS } from './fixtures/replayCompatibilityDigests';

/**
 * Cross-release replay behavior lock.
 *
 * A recording is a run's bootstrap plus its inputs, and takeover rebuilds the fight by re-simulating
 * those inputs. A recording made under one `(engine, encounter)` replay epoch pair therefore only
 * takes over correctly while the same inputs still produce the same fight. Each scenario below pins
 * every input (encounter and combat seeds, start tile, loadout, and a scripted input sequence),
 * runs through the same rebuild path takeover uses, and digests the gameplay outcome of every tick.
 * The digest is compared with the reviewed baseline for the current pair, so changing what a pinned
 * run does without bumping the epoch that owns the change fails here.
 *
 * Runs without the game cache: equipment carries no bonuses or weapon ranges (most weapons attack
 * from melee distance), and arenas are each encounter's own unless a scenario supplies the floor.
 */

const FIXTURE_PATH = 'src/encounters/__tests__/fixtures/replayCompatibilityDigests.ts';

/** One tick's inputs, applied before that tick advances. */
interface ScriptStep {
  /** A ground click: drops the attack target and walks there, as a click on a tile does. */
  readonly walk?: Coordinate;
  /**
   * A click on a usable object, as the viewport records it (`handleLocInteraction`): the walk click,
   * the attack clear and the object, with the walk input held on the object's approach tile.
   */
  readonly object?: string;
  readonly actions?: readonly EngineAction[];
}

/** The object the player is walking to use, if any. */
function pendingObjectClick(engine: SimulationEngine): string | null {
  const world: unknown = Reflect.get(engine, 'worldState');
  if (!(world instanceof WorldState)) throw new Error('Expected world');
  return world.getPlayer()?.pendingLocInteraction ?? null;
}

/** Applies a scripted object click as the viewport does, returning the walk input it marks. */
function clickObject(engine: SimulationEngine, key: string, apply: (action: EngineAction) => void): Coordinate {
  const destination = engine.getLocInteractionDestination(key);
  if (!destination) throw new Error(`no destination for ${key}`);
  apply({ type: 'ctrlClick', ctrlKey: false });
  apply({ type: 'attackTarget', targetId: null });
  apply({ type: 'locInteraction', key });
  return destination;
}

interface Scenario {
  /** `<base kind>/<path>`: the fixture key. */
  readonly id: string;
  readonly kind: string;
  readonly options?: Record<string, unknown>;
  readonly mechanics: Partial<MechanicsConfig>;
  readonly seeds: Record<string, unknown>;
  readonly combatSeed: number;
  /** The cache-resolved arena the app would install; omitted, the encounter's own. */
  readonly arena?: () => ArenaConfig;
  readonly startPosition: Coordinate;
  readonly startHp?: number;
  readonly equipment: PlayerEquipment;
  /** Item ids from slot 0. */
  readonly inventory?: readonly number[];
  readonly spellbook?: SpellbookType;
  readonly ticks: number;
  readonly script: Readonly<Record<number, ScriptStep>>;
  /** Asserts the interactions the scenario exists to cover really happened. */
  readonly verify: (run: ScenarioRun) => void;
}

interface ScenarioRun {
  /** The opening state, then one per advanced tick. */
  readonly states: readonly SimulationState[];
  /** Every damage entry the run produced, in tick order. */
  readonly hits: readonly DamageHistoryEntry[];
  /** Each state's tick events, in step with `states` (none for the opening state). Not part of the digest. */
  readonly events: readonly (readonly GameEvent[])[];
  /** Each attack the player's thrall started, by tick and target. */
  readonly thrallAttacks: readonly { readonly tick: number; readonly targetId: string }[];
  readonly digest: string;
}

// ---- Canonical digest ----

/**
 * The gameplay a tick produced, and nothing presentational: facing, animation, projectiles and
 * events are left out, so a visual change never asks for a replay bump.
 */
function tickRecord(state: SimulationState, hits: readonly DamageHistoryEntry[]): Record<string, unknown> {
  return {
    tick: state.currentTick,
    player: {
      position: state.playerPosition,
      hp: state.playerHP,
      maxHp: state.maxHP,
      alive: state.isAlive,
      poison: state.poisonVarp,
      runEnabled: state.isRunEnabled,
      runEnergy: state.runEnergy.energy,
      specialEnergy: state.specialAttack.energy,
      attackTarget: state.attackTarget,
      nextAttackTick: state.playerNextAttackTick,
      attackSpeed: state.playerAttackSpeed,
    },
    prayer: {
      points: state.prayerState.points,
      protection: state.activePrayer,
      boosts: state.boostPrayers,
      independent: state.independentPrayers,
    },
    stats: state.stats,
    inventory: state.inventory,
    groundItems: state.groundItems.map(({ itemId, quantity, position }) => ({ itemId, quantity, position })),
    npcs: state.npcs.map((npc) => ({
      id: npc.id,
      alive: npc.alive,
      position: npc.position,
      hp: npc.hp,
      nextAttackTick: npc.attackTimer?.nextAttackTick,
    })),
    hits: hits.map((hit) => ({
      source: hit.source,
      target: hit.targetId,
      type: hit.attackType,
      base: hit.baseDamage,
      dealt: hit.effectiveDamage,
      prayedCorrectly: hit.prayedCorrectly,
      hpAfter: hit.hpAfter,
    })),
    outcome: state.encounterOutcome.phase,
    failed: state.failedCondition,
    encounter: state.encounter.state,
  };
}

// ---- Running a scenario ----

/**
 * Builds the run a recording of this scenario would rebuild: a fresh run's bootstrap with the
 * scenario's encounter seeds, through the takeover factory.
 */
function build(scenario: Scenario): SimulationEngine {
  if (scenario.arena) setResolvedArenaConfig(familyOf(scenario), scenario.arena());
  const inventory = createEmptyInventory();
  for (const [slot, id] of (scenario.inventory ?? []).entries()) inventory[slot] = { id };
  const fresh = createSimulationEngineForNewRun({
    encounterConfig: {
      kind: scenario.kind,
      mechanics: scenario.mechanics,
      ...(scenario.options ? { options: scenario.options } : {}),
    },
    enableIntro: false,
    stats: createDefaultStats(),
    ...(scenario.startHp === undefined ? {} : { startHp: scenario.startHp }),
    inventory,
    equipment: scenario.equipment,
    combatSupplies: { ...createEmptyCombatSupplies(), spellbook: scenario.spellbook ?? DEFAULT_SPELLBOOK },
    attackStylePerCategory: {},
    combatSeed: scenario.combatSeed,
    startPosition: scenario.startPosition,
  });
  const recorded = fresh.getRunConfig();
  const engine = createSimulationEngineFromRunConfig(
    { ...recorded, encounter: { ...recorded.encounter, seeds: scenario.seeds } },
    null,
  );
  if (!engine) throw new Error(`${scenario.id}: the pinned run could not be rebuilt`);
  return engine;
}

function runScenario(scenario: Scenario): ScenarioRun {
  const engine = build(scenario);
  // From here on the run must depend only on its pinned inputs.
  const random = vi.spyOn(Math, 'random');
  const states: SimulationState[] = [engine.getState()];
  const hits: DamageHistoryEntry[] = [];
  const events: GameEvent[][] = [[]];
  const thrallAttacks: { tick: number; targetId: string }[] = [];
  const records: string[] = [canonical(tickRecord(states[0], []))];
  // Null: no walk in progress, so the click target is wherever the player stands.
  let walkTarget: Coordinate | null = null;
  for (let tick = 1; tick <= scenario.ticks; tick++) {
    const step = scenario.script[tick];
    if (step?.walk) {
      engine.applyAction({ type: 'ctrlClick', ctrlKey: false });
      engine.applyAction({ type: 'attackTarget', targetId: null });
      walkTarget = step.walk;
    }
    if (step?.object) walkTarget = clickObject(engine, step.object, (action) => engine.applyAction(action));
    for (const action of step?.actions ?? []) {
      // An attack, a talk or an object click replaces the ground walk; the engine routes each itself.
      if (action.type === 'attackTarget' || action.type === 'npcInteraction' || action.type === 'locInteraction') {
        walkTarget = null;
      }
      engine.applyAction(action);
    }
    const before = engine.currentTick;
    engine.advanceTick(walkTarget ?? engine.getState().playerPosition);
    // The run ended (a death or a failed contract): nothing further can happen.
    if (engine.currentTick === before) break;
    walkTarget = engine.walkTargetAfterTick(walkTarget);
    const state = engine.getState();
    const tickHits = state.damageHistory.filter((hit) => hit.tick === state.currentTick);
    states.push(state);
    events.push(engine.getLastTickEvents());
    hits.push(...tickHits);
    for (const event of engine.getLastTickEvents()) {
      if (isCoreEvent(event, 'thrall_attack'))
        thrallAttacks.push({ tick: state.currentTick, targetId: event.targetId });
    }
    records.push(canonical(tickRecord(state, tickHits)));
  }
  expect(random, `${scenario.id}: a tick read Math.random, so the run is not pinned by its inputs`).not.toBeCalled();
  random.mockRestore();
  return { states, hits, events, thrallAttacks, digest: fnv1a(records.join('\n')) };
}

/**
 * Records a run, then rebuilds it through the production takeover path (`reconstructReplayPrefix`: the run config, then the recorded inputs through frame `handoff`) and plays the rest live from the same script. Returns both runs' per-tick records, and the encounter cues (`encounter_visual` events) of every tick the taken-over run played live.
 */
function runThroughTakeover(
  scenario: Scenario,
  handoff: number,
): {
  recorded: string[];
  takenOver: string[];
  takenOverState: SimulationState;
  recordedCues: string[];
  takenOverCues: string[];
} {
  interface Step {
    readonly input: Coordinate;
    readonly actions: EngineAction[];
  }
  let walkTarget: Coordinate | null = null;
  /** Applies this tick's scripted inputs and advances once, keeping what a recording would keep. */
  const play = (engine: SimulationEngine, tick: number): Step => {
    const script = scenario.script[tick];
    const actions: EngineAction[] = [];
    const apply = (action: EngineAction): void => {
      actions.push(action);
      engine.applyAction(action);
    };
    if (script?.walk) {
      apply({ type: 'ctrlClick', ctrlKey: false });
      apply({ type: 'attackTarget', targetId: null });
      walkTarget = script.walk;
    }
    if (script?.object) walkTarget = clickObject(engine, script.object, apply);
    for (const action of script?.actions ?? []) {
      // An attack, a talk or an object click replaces the ground walk; the engine routes each itself.
      if (action.type === 'attackTarget' || action.type === 'npcInteraction' || action.type === 'locInteraction') {
        walkTarget = null;
      }
      apply(action);
    }
    const input = walkTarget ?? engine.getState().playerPosition;
    engine.advanceTick(input);
    walkTarget = engine.walkTargetAfterTick(walkTarget);
    return { input, actions };
  };
  const record = (engine: SimulationEngine): string => {
    const state = engine.getState();
    return canonical({
      ...tickRecord(
        state,
        state.damageHistory.filter((hit) => hit.tick === state.currentTick),
      ),
      // Not in the snapshot, and what decides whether an NPC over the player is held.
      objectClick: pendingObjectClick(engine),
    });
  };

  const cues = (engine: SimulationEngine): string =>
    canonical(engine.getLastTickEvents().filter((event) => isEncounterVisualEvent(event)));

  const live = build(scenario);
  const runConfig = live.getRunConfig();
  const frames: Pick<ReplayFrame, 'input' | 'actions' | 'events' | 'state'>[] = [
    { input: live.getState().playerPosition, actions: [], events: [], state: live.getState() },
  ];
  const recorded: string[] = [record(live)];
  const recordedCues: string[] = [cues(live)];
  for (let tick = 1; tick <= scenario.ticks; tick++) {
    const { input, actions } = play(live, tick);
    frames.push({ input, actions, events: [], state: live.getState() });
    recorded.push(record(live));
    recordedCues.push(cues(live));
  }

  const rebuilt = reconstructReplayPrefix(runConfig, frames as ReplayFrame[], handoff, null);
  if (!rebuilt) throw new Error(`${scenario.id}: the recorded run could not be taken over`);
  // The takeover continues from the handoff frame's walk input, as production does (`useReplay.ts`).
  walkTarget = rebuilt.walkTargetAfterTick(frames[handoff].input);
  // The rebuilt engine already stands on the handoff tick: it must match the recording there.
  const takenOver: string[] = recorded.slice(0, handoff);
  takenOver.push(record(rebuilt));
  // Cues before the first live tick come from the recording itself.
  const takenOverCues: string[] = recordedCues.slice(0, handoff + 1);
  for (let tick = handoff + 1; tick <= scenario.ticks; tick++) {
    play(rebuilt, tick);
    takenOver.push(record(rebuilt));
    takenOverCues.push(cues(rebuilt));
  }
  return { recorded, takenOver, takenOverState: rebuilt.getState(), recordedCues, takenOverCues };
}

// ---- Baselines ----

function pairKey(family: string, engineVersion: number, encounterVersion: number): string {
  return `engine=${engineVersion},${family}=${encounterVersion}`;
}

/** Null when `digest` is the reviewed baseline for the pair; otherwise what to do about it. */
function checkBaseline(
  baselines: Readonly<Record<string, Readonly<Record<string, string>>>>,
  scenarioId: string,
  family: string,
  engineVersion: number,
  encounterVersion: number,
  digest: string,
): string | null {
  const pair = pairKey(family, engineVersion, encounterVersion);
  const label = `${scenarioId}, (engine=${engineVersion}, ${family}=${encounterVersion})`;
  const recorded = baselines[scenarioId]?.[pair];
  if (recorded === undefined) {
    return (
      `${label}: no reviewed baseline for this pair (this run's digest is ${digest}). ` +
      `A pair is new after a replay version bump or for a new scenario. Review the behavior the run ` +
      `now produces, then add '${pair}': '${digest}' under '${scenarioId}' in ${FIXTURE_PATH}. ` +
      `Keep the entries for earlier pairs.`
    );
  }
  if (recorded === digest) return null;
  return (
    `${label}: recorded behavior changed (baseline ${recorded}, now ${digest}). ` +
    `If unintended, fix the regression. If confined to the '${family}' encounter, increment the ` +
    `replayVersion of the '${family}' row in src/encounters/catalog.ts; if shared or uncertain, ` +
    `increment ENGINE_RUN_BOOTSTRAP_VERSION in src/core/engineRunConfig.ts. Then add a baseline for ` +
    `the new pair in ${FIXTURE_PATH}; do not overwrite this pair.`
  );
}

function familyOf(scenario: Scenario): string {
  return baseEncounterKind(scenario.kind);
}

function currentEncounterVersion(scenario: Scenario): number {
  const version = encounterReplayVersion(scenario.kind);
  if (version === null) throw new Error(`${scenario.id}: '${scenario.kind}' has no replay version in the catalog`);
  return version;
}

// ---- Scenario helpers ----

const BOW_OF_FAERDHINEN = 25865;
const GHRAZI_RAPIER = 22324;
const DRAGON_HUNTER_LANCE = 22978;
const TUMEKENS_SHADOW = 27275;
const SARADOMIN_GODSWORD = 11806;
const SUPER_RESTORE_4 = 3024;
const SUPER_RESTORE_3 = 3026;
const SARADOMIN_BREW_4 = 6685;
const SARADOMIN_BREW_3 = 6687;
const PRAYER_POTION_4 = 2434;
const PRAYER_POTION_3 = 139;
const ANGLERFISH = 13441;
const COOKED_KARAMBWAN = 3144;
const ANTI_VENOM_PLUS_4 = 12913;
const ANTI_VENOM_PLUS_3 = 12915;
const RING_OF_RECOIL = 2550;
const RING_OF_SUFFERING_RI = 20657;
const SCYTHE_OF_VITUR = 22325;

const attack = (targetId: string): EngineAction => ({ type: 'attackTarget', targetId });
const protect = (prayer: PrayerType | null): EngineAction => ({ type: 'protectionPrayer', prayer });
const use = (inventoryIndex: number): EngineAction => ({ type: 'itemAction', inventoryIndex });
const clickLoc = (key: string): EngineAction => ({ type: 'locInteraction', key });

function dealtTo(run: ScenarioRun, target: string | RegExp): DamageHistoryEntry[] {
  return run.hits.filter(
    (hit) =>
      hit.source === 'PlayerAttack' &&
      (typeof target === 'string' ? hit.targetId === target : target.test(hit.targetId)),
  );
}

function taken(run: ScenarioRun): DamageHistoryEntry[] {
  return run.hits.filter((hit) => hit.targetId === 'player');
}

/** The player's attacks on `target` resolved, and the player took damage. */
function expectExchange(run: ScenarioRun, target: string | RegExp): void {
  expect(dealtTo(run, target).length, 'player attacks resolved on the target').toBeGreaterThan(0);
  expect(
    taken(run).some((hit) => hit.effectiveDamage > 0),
    'the player took damage',
  ).toBe(true);
}

function last(run: ScenarioRun): SimulationState {
  return run.states[run.states.length - 1];
}

/** The Inferno floor, open everywhere; the encounter adds its pillars. */
function infernoFloor(): ArenaConfig {
  const walkableTiles = new Set<string>();
  for (let x = 17; x <= 45; x++) for (let y = 17; y <= 46; y++) walkableTiles.add(`${x},${y}`);
  return {
    bounds: { minX: 17, maxX: 45, minY: 17, maxY: 46, width: 29, height: 30 },
    walkableTiles,
    collisionMap: null,
  };
}

const YAMA_START: Coordinate = [31, 37];
/** Where the Leviathan scenarios were recorded, not its own start (`arena.ts`). */
const LEVIATHAN_START: Coordinate = [33, 28];
/** Its tornado rises on (25, 35) (`tornadoSpawnTile`). */
const LEVIATHAN_STUN_SEED = 0x1e55;

/** One Yama run per contract: each changes the fight's rules, not only its numbers. */
function yamaScenario(
  path: string,
  kind: string,
  encounterSeed: number,
  extra: Pick<Scenario, 'verify'> & Partial<Scenario>,
): Scenario {
  return {
    id: `yama_p3/${path}`,
    kind,
    mechanics: { infiniteHealth: true },
    // The whole payload a recording carries, so none is derived from another.
    seeds: {
      encounterSeed,
      fireballSeed: encounterSeed ^ 0x5f1e0000,
      voidFlareSeed: encounterSeed ^ 0x0f1a0000,
      firstRangeMageType: encounterSeed % 2 === 0 ? 'magic' : 'range',
    },
    combatSeed: 0x7a3a0000 + encounterSeed,
    startPosition: YAMA_START,
    equipment: { weapon: TUMEKENS_SHADOW },
    inventory: [PRAYER_POTION_4],
    ticks: 60,
    script: {
      1: { actions: [attack('yama'), protect(PrayerType.ProtectMagic)] },
      20: { walk: [33, 39] },
      23: { actions: [attack('yama')] },
      30: { actions: [use(0)] },
    },
    ...extra,
  };
}

/** Per landing tick, how many of Vardorvis' heads landed (their impact sound, one per head) and how many of them hit (a blocked head leaves no hit). */
function vardorvisHeadLandings(
  run: ScenarioRun,
): { tick: number; landed: number; hit: number; prayer: PrayerType | null }[] {
  const landings = [];
  for (let index = 1; index < run.states.length; index++) {
    const landed = run.events[index].filter(
      (event) => event.type === VARDORVIS_AUDIO_EVENT && (event as { cue?: unknown }).cue === 'headImpact',
    ).length;
    if (landed === 0) continue;
    const tick = run.states[index].currentTick;
    const hit = run.hits.filter((entry) => entry.tick === tick && entry.source === HEAD_DAMAGE_SOURCE).length;
    landings.push({ tick, landed, hit, prayer: run.states[index].activePrayer });
  }
  return landings;
}

/** The fight's core interactions, in any Vardorvis run: his melee, an axe hit and its bleed, a dash's cracks and a Strangle. */
function expectVardorvisCore(run: ScenarioRun): void {
  expectExchange(run, VARDORVIS_ID);
  const sources = new Set(taken(run).map((hit) => hit.source));
  expect(
    taken(run).some((hit) => hit.source === 'Vardorvis' && hit.attackType === 'melee'),
    'his melee',
  ).toBe(true);
  const firstAxe = taken(run).find((hit) => hit.source === AXE_DAMAGE_SOURCE && hit.effectiveDamage > 0);
  expect(firstAxe, 'an axe hit').toBeDefined();
  expect(
    taken(run).some((hit) => hit.source === AXE_BLEED_SOURCE && hit.tick > (firstAxe?.tick ?? Infinity)),
    'the bleed after it',
  ).toBe(true);
  expect(sources.has(SPIKE_DAMAGE_SOURCE), "a dash's cracks").toBe(true);
  expect(
    run.states.some((state) => (state.encounter.state as VardorvisState | undefined)?.strangle),
    'a Strangle opened',
  ).toBe(true);
  expect(sources.has(STRANGLE_DAMAGE_SOURCE), 'the unanswered Strangle hit').toBe(true);
}

const SCENARIOS: readonly Scenario[] = [
  {
    // A player-owned NPC: a greater ghost thrall is cast, follows and attacks the player's target, and its credited hits land.
    id: 'inferno/wave1-greater-ghost-thrall',
    kind: 'inferno',
    mechanics: { infernoStartWave: '1', infiniteHealth: true },
    seeds: { runSeed: 0x1f201 },
    combatSeed: 0x1f301,
    arena: infernoFloor,
    spellbook: 'arceuus',
    startPosition: [30, 32],
    equipment: { weapon: BOW_OF_FAERDHINEN },
    inventory: [RUNE.fire, RUNE.blood, RUNE.cosmic, BOOK_OF_THE_DEAD_ITEM_ID],
    ticks: 60,
    script: {
      2: { actions: [{ type: 'castThrall', spellName: 'Resurrect Greater Ghost' }] },
      10: { actions: [attack('inferno_bat_0')] },
      40: { walk: [28, 30] },
      44: { actions: [attack('inferno_nibbler_1')] },
    },
    verify(run) {
      const thrall = last(run).npcs.find((npc) => npc.ownerId === 'player');
      expect(thrall, 'the thrall stands in the world').toBeDefined();
      expect(run.thrallAttacks.length, 'the thrall attacked').toBeGreaterThan(0);
      // Its damage is credited to the player, so it is logged as a player attack, via the thrall, on the target a tick or more later.
      expect(
        run.thrallAttacks.some((attack) =>
          run.hits.some(
            (hit) =>
              hit.source === 'PlayerAttack' &&
              hit.via === 'thrall' &&
              hit.creditedToId === 'player' &&
              hit.targetId === attack.targetId &&
              hit.tick > attack.tick,
          ),
        ),
        'a credited thrall hit followed the thrall attack on its target',
      ).toBe(true);
    },
  },
  {
    // Two swaps under fire: the first while walking, with a bat's hit held through the delay.
    id: 'inferno/wave1-spellbook-swap',
    kind: 'inferno',
    mechanics: { infernoStartWave: '1', infiniteHealth: true },
    seeds: { runSeed: 0x1f201 },
    combatSeed: 0x1f301,
    arena: infernoFloor,
    spellbook: 'lunar',
    startPosition: [30, 32],
    equipment: { weapon: BOW_OF_FAERDHINEN },
    inventory: [
      RUNE.astral,
      RUNE.cosmic,
      RUNE.law,
      RUNE.fire,
      RUNE.blood,
      RUNE.water,
      RUNE.death,
      BOOK_OF_THE_DEAD_ITEM_ID,
      SUPER_RESTORE_4,
    ],
    ticks: 60,
    script: {
      10: { actions: [attack('inferno_bat_0')] },
      22: { walk: [30, 20] },
      23: { actions: [{ type: 'castSpellbookSwap', book: 'ancient' }] },
      // Dropped, without ending the walk, and held until tick 26.
      24: { walk: [36, 32], actions: [protect(PrayerType.ProtectRange)] },
      27: { actions: [{ type: 'manualCast', spellName: 'Ice Barrage', targetId: 'inferno_bat_0' }] },
      // The bat drained Magic below the swap's 96.
      32: { actions: [use(8)] },
      33: { actions: [attack('inferno_nibbler_1')] },
      35: { actions: [{ type: 'castSpellbookSwap', book: 'arceuus' }] },
      39: { actions: [{ type: 'castThrall', spellName: 'Resurrect Greater Ghost' }] },
    },
    verify(run) {
      const books = run.states.map((state) => state.swappedSpellbook?.book ?? 'lunar');
      expect([22, 23, 26, 27, 34, 35, 38, 39].map((tick) => books[tick])).toEqual([
        'lunar',
        'ancient',
        'ancient',
        'lunar',
        'lunar',
        'arceuus',
        'arceuus',
        'lunar',
      ]);
      const taken = run.hits.filter((hit) => hit.targetId === 'player').map((hit) => hit.tick);
      expect(taken.filter((tick) => tick >= 23 && tick <= 26)).toEqual([26]);
      expect([25, 26].map((tick) => run.states[tick].activePrayer)).toEqual([null, PrayerType.ProtectRange]);
      expect(run.states.slice(23, 27).every((state) => state.playerIsMoving)).toBe(true);
      expect(run.thrallAttacks.length).toBeGreaterThan(0);
    },
  },
  {
    // Not a fight: walking, running, prayer drain and supplies, the lobby's own gameplay.
    id: 'lobby/walk-pray-and-drink',
    kind: 'lobby',
    mechanics: {},
    seeds: {},
    combatSeed: 0x10bb1,
    startPosition: [31, 25],
    equipment: { weapon: BOW_OF_FAERDHINEN },
    inventory: [SUPER_RESTORE_4, SARADOMIN_BREW_4, ANGLERFISH],
    ticks: 40,
    script: {
      1: {
        walk: [36, 30],
        actions: [protect(PrayerType.ProtectMagic), { type: 'offensivePrayer', prayer: PrayerType.Rigour }],
      },
      6: { actions: [use(1)] },
      10: { walk: [26, 20], actions: [{ type: 'runToggle' }] },
      16: { actions: [protect(null)] },
      20: { actions: [use(0)] },
      24: { actions: [use(2)] },
      30: { walk: [31, 25] },
    },
    verify(run) {
      const positions = run.states.map((state) => state.playerPosition.join(','));
      expect(positions).toContain('36,30');
      expect(positions).toContain('26,20');
      expect(run.states.some((state) => state.prayerState.points < 99)).toBe(true);
      expect(run.states.some((state) => state.stats.defence.current > state.stats.defence.max)).toBe(true);
      expect(last(run).inventory.slice(0, 3)).toEqual([{ id: SUPER_RESTORE_3 }, { id: SARADOMIN_BREW_3 }, null]);
      expect(last(run).isRunEnabled).toBe(!run.states[0].isRunEnabled);
    },
  },
  {
    id: 'inferno/wave1',
    kind: 'inferno',
    mechanics: { infernoStartWave: '1' },
    seeds: { runSeed: 0x1f001 },
    combatSeed: 0x1f101,
    arena: infernoFloor,
    startPosition: [30, 32],
    equipment: { weapon: BOW_OF_FAERDHINEN },
    inventory: [PRAYER_POTION_4, ANGLERFISH, ANGLERFISH],
    ticks: 80,
    script: {
      12: { actions: [attack('inferno_bat_0')] },
      30: { actions: [protect(PrayerType.ProtectRange)] },
      40: { actions: [use(1)] },
      50: { actions: [use(0)] },
      55: { walk: [28, 30] },
      58: { actions: [attack('inferno_nibbler_1')] },
    },
    verify(run) {
      expectExchange(run, 'inferno_bat_0');
      expect(last(run).inventory.slice(0, 2)).toEqual([{ id: PRAYER_POTION_3 }, null]);
    },
  },
  {
    // Every species at once: meleer, ranger, mager, blob, bat and nibblers.
    id: 'inferno/wave61',
    kind: 'inferno',
    mechanics: { infernoStartWave: '61', infiniteHealth: true },
    seeds: { runSeed: 0x1f061 },
    combatSeed: 0x1f161,
    arena: infernoFloor,
    startPosition: [30, 32],
    equipment: { weapon: BOW_OF_FAERDHINEN },
    ticks: 80,
    script: {
      2: { actions: [protect(PrayerType.ProtectMagic), attack('inferno_blob_3')] },
      30: { actions: [protect(PrayerType.ProtectRange), attack('inferno_bat_4')] },
      50: { walk: [32, 26] },
      54: { actions: [attack('inferno_meleer_2')] },
    },
    verify(run) {
      expectExchange(run, /^inferno_/);
      expect(dealtTo(run, 'inferno_blob_3').length).toBeGreaterThan(0);
    },
  },
  {
    id: 'inferno/wave67-jad',
    kind: 'inferno',
    mechanics: { infernoStartWave: '67', infiniteHealth: true },
    seeds: { runSeed: 0x1f067 },
    combatSeed: 0x1f167,
    arena: infernoFloor,
    startPosition: [30, 32],
    equipment: { weapon: BOW_OF_FAERDHINEN },
    ticks: 70,
    script: {
      1: { actions: [protect(PrayerType.ProtectRange)] },
      10: { actions: [attack('inferno_jad_0')] },
      30: { actions: [protect(PrayerType.ProtectMagic)] },
    },
    verify(run) {
      expectExchange(run, 'inferno_jad_0');
    },
  },
  {
    id: 'inferno/wave69',
    kind: 'inferno',
    mechanics: { infernoStartWave: '69', zukShieldStart: 'left', infiniteHealth: true },
    seeds: { runSeed: 0x1f069 },
    combatSeed: 0x1f169,
    arena: infernoFloor,
    startPosition: [31, 44],
    equipment: { weapon: BOW_OF_FAERDHINEN },
    ticks: 130,
    // Zuk out of reach of an unbonused weapon: hide behind the shield, then fight the set he summons.
    script: {
      1: { actions: [protect(PrayerType.ProtectMagic)] },
      12: { walk: [28, 44] },
      40: { walk: [32, 44] },
      85: { actions: [attack('zuk_mager_0')] },
      110: { actions: [protect(PrayerType.ProtectRange), attack('zuk_ranger_1')] },
    },
    verify(run) {
      expectExchange(run, /^zuk_(mager|ranger)_/);
      expect(taken(run).some((hit) => hit.source === 'ZukAttack')).toBe(true);
      expect(run.hits.some((hit) => hit.source === 'ZukAttack' && hit.targetId === 'zuk_shield')).toBe(true);
    },
  },
  yamaScenario('no-contract', 'yama_p3', 0x3a01, {
    verify(run) {
      expectExchange(run, 'yama');
      expect(taken(run).some((hit) => hit.source === 'Fireball')).toBe(true);
    },
  }),
  yamaScenario('divine-severance', 'yama_p3_divine', 0x3a02, {
    verify(run) {
      expectExchange(run, 'yama');
      // The contract turns the protection prayer off, though the script never does.
      expect(run.states[1]?.activePrayer).toBe(PrayerType.ProtectMagic);
      expect(last(run).activePrayer).toBeNull();
    },
  }),
  yamaScenario('forfeit-breath', 'yama_p3_forfeit_breath', 0x3a03, {
    verify(run) {
      expectExchange(run, 'yama');
      // Yama's damage drains run energy, and the contract is lost when it runs out.
      expect(last(run).runEnergy.energy).toBeLessThan(100);
      expect(last(run).isAlive).toBe(false);
      expect(last(run).currentTick).toBeLessThan(60);
    },
  }),
  yamaScenario('sensory-clouding', 'yama_p3_sensory', 0x3a04, {
    verify(run) {
      expectExchange(run, 'yama');
      // Yama pursues under this contract.
      const yama = (state: SimulationState) => state.npcs.find((npc) => npc.id === 'yama')?.position.join(',');
      expect(new Set(run.states.map(yama)).size).toBeGreaterThan(1);
    },
  }),
  yamaScenario('bloodied-blows', 'yama_p3_bloodied', 0x3a05, {
    startHp: 10,
    verify(run) {
      expectExchange(run, 'yama');
      expect(run.states[0].playerHP).toBe(10);
    },
  }),
  yamaScenario('glyphic-attenuation', 'yama_p3_glyphic', 0x3a06, {
    verify(run) {
      expect(taken(run).some((hit) => hit.effectiveDamage > 0)).toBe(true);
      expect(dealtTo(run, 'yama').length).toBeGreaterThan(0);
    },
  }),
  {
    id: 'sol_heredit/no-modifiers',
    kind: 'sol_heredit',
    mechanics: { infiniteHealth: true },
    seeds: { encounterSeed: 0x5011 },
    combatSeed: 0x5111,
    startPosition: [33, 31],
    equipment: { weapon: GHRAZI_RAPIER },
    ticks: 70,
    script: {
      1: { actions: [attack('sol_heredit')] },
      10: { actions: [protect(PrayerType.ProtectMelee)] },
      30: { walk: [37, 33] },
      34: { actions: [attack('sol_heredit')] },
    },
    verify(run) {
      expectExchange(run, 'sol_heredit');
    },
  },
  {
    // Colosseum modifiers add their own actors and hazards to the same fight.
    id: 'sol_heredit/colosseum-modifiers',
    kind: 'sol_heredit',
    options: { modifiers: { bees: 1, doom: 1, blasphemy: 1, quartet: 1, solarflare: 1 } },
    mechanics: { infiniteHealth: true },
    seeds: { encounterSeed: 0x5012 },
    combatSeed: 0x5112,
    startPosition: [33, 31],
    equipment: { weapon: GHRAZI_RAPIER },
    ticks: 70,
    script: {
      1: { actions: [attack('sol_heredit')] },
      10: { actions: [protect(PrayerType.ProtectMelee)] },
      30: { walk: [37, 33] },
      34: { actions: [attack('sol_heredit')] },
    },
    verify(run) {
      expectExchange(run, 'sol_heredit');
      expect(taken(run).some((hit) => !/^Sol/.test(hit.source))).toBe(true);
      expect(last(run).npcs.length).toBeGreaterThan(
        run.states[0].npcs.filter((npc) => npc.id === 'sol_heredit').length,
      );
    },
  },
  {
    // Feeding the poison wakes Duke; the fight then runs its opening rotation.
    id: 'duke/feed-and-opening',
    kind: 'duke',
    mechanics: {},
    seeds: { dukeSeed: 0xd0c0 },
    combatSeed: 0xd1c0,
    startPosition: [31, 50],
    equipment: { weapon: SARADOMIN_GODSWORD },
    inventory: [ARDER_MUSCA_POISON_ITEM_ID, ANGLERFISH, ANGLERFISH],
    ticks: 40,
    script: {
      1: { walk: [28, 51] },
      3: { actions: [{ type: 'npcInteraction', targetId: WARDEN_ID }] },
      4: { actions: [{ type: 'npcInteraction', targetId: WARDEN_ID }] },
      5: { actions: [{ type: 'npcInteraction', targetId: WARDEN_ID }] },
      6: { actions: [{ type: 'npcInteraction', targetId: WARDEN_ID }] },
      8: { actions: [attack(WARDEN_ID)] },
      11: { walk: [27, 51] },
      14: { actions: [attack(WARDEN_ID)] },
      17: { actions: [use(1)] },
      21: { actions: [attack(WARDEN_ID)] },
      24: { actions: [use(2)] },
      27: { actions: [attack(WARDEN_ID)] },
    },
    verify(run) {
      expect(last(run).inventory.slice(1, 3)).toEqual([null, null]);
      expect(run.states[0].npcs[0]?.npcTypeId).not.toBe(DUKE_NPC_ID);
      expect(last(run).npcs.find((npc) => npc.id === WARDEN_ID)?.npcTypeId).toBe(DUKE_NPC_ID);
      expectExchange(run, WARDEN_ID);
    },
  },
  {
    // A full volley lands, then the roar drops a "+" of blockers where the player stood.
    id: 'leviathan/volley-and-debris',
    kind: 'leviathan',
    mechanics: { infiniteHealth: true },
    seeds: { leviathanSeed: 0x1e51 },
    combatSeed: 0x1e52,
    startPosition: LEVIATHAN_START,
    equipment: { weapon: TUMEKENS_SHADOW },
    ticks: 50,
    script: {
      1: { actions: [attack(LEVIATHAN_ID)] },
      12: { actions: [protect(PrayerType.ProtectRange)] },
      40: { walk: [LEVIATHAN_START[0] + 3, LEVIATHAN_START[1]] },
    },
    verify(run) {
      expectExchange(run, LEVIATHAN_ID);
      const encounter = last(run).encounter;
      expect(encounter?.kind).toBe('leviathan');
      if (encounter?.kind === 'leviathan') expect(encounter.visuals.blockers.length).toBeGreaterThan(0);
    },
  },
  {
    // Started at the enrage: the tornado walks in, the pathfinder is up, its orbs pierce the prayer outside its
    // area, and the continual debris drops every 8 ticks.
    id: 'leviathan/enrage-start',
    kind: 'leviathan',
    mechanics: { infiniteHealth: true, [LEVIATHAN_START_PHASE_KEY]: 'enrage' },
    seeds: { leviathanSeed: 0x1e53 },
    combatSeed: 0x1e54,
    startPosition: LEVIATHAN_START,
    equipment: { weapon: TUMEKENS_SHADOW },
    ticks: 30,
    script: {
      1: { actions: [attack(LEVIATHAN_ID), protect(PrayerType.ProtectMagic)] },
    },
    verify(run) {
      expectExchange(run, LEVIATHAN_ID);
      const npcTypes = new Set(last(run).npcs.map((npc) => npc.npcTypeId));
      expect(npcTypes.has(PATHFINDER_NPC_ID), 'the pathfinder is up').toBe(true);
      expect(npcTypes.has(TORNADO_NPC_ID), 'the tornado is up').toBe(true);
      expect(
        taken(run).some((hit) => hit.source === 'Leviathan orb' && hit.prayedCorrectly && hit.effectiveDamage > 0),
        'an orb pierced the prayer',
      ).toBe(true);
      expect(
        taken(run).some((hit) => hit.source === TORNADO_DAMAGE_SOURCE),
        'the tornado hit',
      ).toBe(true);
      expect(
        taken(run).some((hit) => hit.source === 'Falling debris'),
        'the continual debris landed',
      ).toBe(true);
    },
  },
  {
    // A Shadow Barrage stuns it from the south; the player runs round to the north-east and starts an attack on the
    // wound's late tick, which the boss waits out; the wound starts a special; then, standing on the tornado's spawn
    // tile as the HP is set to half, the player is caught on the spawn tick. Swarm needs a bow's range, which a run
    // without the cache does not have, so it is not covered here.
    id: 'leviathan/stun-wound-special',
    kind: 'leviathan',
    mechanics: { infiniteHealth: true },
    seeds: { leviathanSeed: LEVIATHAN_STUN_SEED },
    combatSeed: 0x1e56,
    startPosition: LEVIATHAN_START,
    equipment: { weapon: TUMEKENS_SHADOW },
    inventory: [RUNE.air, RUNE.blood, RUNE.death, RUNE.soul],
    spellbook: 'ancient',
    ticks: 30,
    script: {
      1: { actions: [{ type: 'manualCast', spellName: 'Shadow Barrage', targetId: LEVIATHAN_ID }] },
      2: { walk: [40, 42] },
      12: { actions: [attack(LEVIATHAN_ID)] },
      17: { walk: tornadoSpawnTile(LEVIATHAN_STUN_SEED) },
      27: { actions: [{ type: 'setBossHp', hp: TORNADO_SPAWN_HP }] },
    },
    verify(run) {
      const ticksWhere = (test: (event: GameEvent) => boolean) =>
        run.events.flatMap((events, index) => (events.some(test) ? [run.states[index].currentTick] : []));
      const said = (text: string) => (event: GameEvent) =>
        isCoreEvent(event, 'game_message') && event.segments.map((segment) => segment.text).join('') === text;
      const started = (sourceId: string, spellId?: string) => (event: GameEvent) =>
        isCoreEvent(event, 'attack_started') &&
        event.sourceId === sourceId &&
        (spellId === undefined || event.spellId === spellId);
      // The stun: the cast, and its chat as it lands 2 ticks later.
      const [cast] = ticksWhere(started('player', 'Shadow Barrage'));
      const stun = ticksWhere(said('Your spell stuns the Leviathan!'));
      expect(cast, 'the Shadow Barrage was cast').toBe(1);
      expect(stun, 'the stun took hold').toEqual([cast + 2]);
      // The late tick: the wound attack starts on the 9th tick after the stun's chat, and the boss started nothing
      // from the stun through it.
      const lateTick = stun[0] + 1 + LEVIATHAN_STUN_TICKS;
      expect(ticksWhere(started('player')).filter((tick) => tick > cast)[0], 'the wound attack').toBe(lateTick);
      expect(
        ticksWhere(started(LEVIATHAN_ID)).filter((tick) => tick >= stun[0] && tick <= lateTick),
        'the boss held through the late tick',
      ).toEqual([]);
      // The wound, and the special it starts.
      const [wound] = ticksWhere(said('You hit the Leviathan right in its weak spot!'));
      expect(wound, 'the wound was hit').toBeGreaterThan(lateTick);
      expect(ticksWhere(said(SPECIAL_MESSAGES.lightning)), 'the Lightning Barrage began').toEqual([wound]);
      expect(
        taken(run).some((hit) => hit.source === 'Lightning Barrage' && hit.tick > wound),
        'the Lightning Barrage hit',
      ).toBe(true);
      // The tornado rises on the player's tile as the HP reaches half, and catches them on the next tick.
      const spawn = run.states.find((state) => state.npcs.some((npc) => npc.npcTypeId === TORNADO_NPC_ID));
      expect(spawn?.currentTick, 'the tornado spawned').toBe(27);
      expect(spawn?.npcs.find((npc) => npc.npcTypeId === TORNADO_NPC_ID)?.position).toEqual(spawn?.playerPosition);
      expect(
        taken(run)
          .filter((hit) => hit.source === TORNADO_DAMAGE_SOURCE)
          .map((hit) => hit.tick),
        'the tornado caught the player on its spawn tick',
      ).toEqual([28]);
    },
  },
  {
    // Off the melee row Duke picks a basic at random, rolls each bolt at its windup, and picks each
    // orb's side when its warning starts: the player stands off the row, then on the orb lane.
    id: 'duke/off-row-bolts-and-orbs',
    kind: 'duke',
    mechanics: { infiniteHealth: true, [DUKE_START_PHASE_KEY]: 'orbs' },
    seeds: { dukeSeed: 0xd0c2 },
    combatSeed: 0xd1c2,
    startPosition: [31, 47],
    equipment: { weapon: SARADOMIN_GODSWORD },
    ticks: 60,
    script: {
      1: { walk: [31, 47] },
      30: { walk: [27, 51] },
    },
    verify(run) {
      const fromDuke = taken(run).filter((hit) => hit.source !== 'Orb of Darkness');
      expect(
        fromDuke.some((hit) => hit.attackType === 'magic'),
        'a bolt',
      ).toBe(true);
      expect(
        taken(run).some((hit) => hit.source === 'Orb of Darkness'),
        'an orb contact',
      ).toBe(true);
    },
  },
  {
    // Recoil is the only way the player hits a snakeling here: the script only ever targets Zulrah.
    id: 'zulrah/rotation4-recoil-and-anti-venom',
    kind: 'zulrah',
    mechanics: { infiniteHealth: true, [ZULRAH_ROTATION_KEY]: '4' },
    seeds: { encounterSeed: 0x2a1a },
    combatSeed: 0x2b1a,
    startPosition: ZULRAH_PLAYER_START,
    equipment: { weapon: TUMEKENS_SHADOW, ring: RING_OF_RECOIL },
    inventory: [ANTI_VENOM_PLUS_4],
    ticks: 120,
    script: {
      // Clicked again after each dive, which drops the target.
      ...Object.fromEntries(
        [1, 11, 21, 31, 41, 51, 61, 71, 81, 91, 101, 111].map((tick) => [tick, { actions: [attack(ZULRAH_ACTOR_ID)] }]),
      ),
      55: { actions: [use(0)] },
    },
    verify(run) {
      expectExchange(run, ZULRAH_ACTOR_ID);
      const recoiled = dealtTo(run, /^zulrah-snakeling-/);
      expect(recoiled.length, 'recoil hit a snakeling').toBeGreaterThan(0);
      expect(last(run).npcs.find((npc) => npc.id === recoiled[0]?.targetId)?.alive ?? false).toBe(false);
      // Envenomed by Zulrah, then cured by the dose, which holds venom off for the rest of the run.
      const drunk = run.states.findIndex((state) => state.inventory[0]?.id === ANTI_VENOM_PLUS_3);
      expect(run.states.slice(0, drunk).some((state) => state.poisonVarp >= VENOM_THRESHOLD)).toBe(true);
      expect(drunk).toBeGreaterThan(0);
      expect(run.states.slice(drunk).every((state) => state.poisonVarp <= 0)).toBe(true);
    },
  },
  {
    // The player never attacks, so every player hit on Zulrah is the ring's recoil.
    id: 'zulrah/rotation1-suffering-and-venom',
    kind: 'zulrah',
    mechanics: { infiniteHealth: true, [ZULRAH_ROTATION_KEY]: '1' },
    seeds: { encounterSeed: 0x2a1b },
    combatSeed: 0x2b1b,
    startPosition: ZULRAH_PLAYER_START,
    equipment: { ring: RING_OF_SUFFERING_RI },
    ticks: 150,
    script: {
      30: { walk: [26, 61] },
      60: { walk: [30, 61] },
      90: { walk: [28, 62] },
    },
    verify(run) {
      expect(run.states.every((state) => state.attackTarget === null)).toBe(true);
      expect(run.states.map((state) => state.playerPosition.join(','))).toContain('26,61');
      expect(
        dealtTo(run, ZULRAH_ACTOR_ID).some((hit) => hit.effectiveDamage > 0),
        'recoil hit Zulrah',
      ).toBe(true);
      expect(
        taken(run).some((hit) => hit.source === 'Venom' && hit.effectiveDamage > 0),
        'venom ticked',
      ).toBe(true);
    },
  },
  {
    // A 60% start (the `?hp=` practice start) is below his heads and Strangle threshold with room for his heals,
    // which an unbonused weapon cannot outpace. Standing still takes his melee, axes, bleeds and dash cracks.
    id: 'vardorvis/heads-start',
    kind: 'vardorvis',
    mechanics: { infiniteHealth: true, [VARDORVIS_START_PHASE_KEY]: '60%' },
    seeds: { [VARDORVIS_SEED_KEY]: 0x7a4d0001 },
    combatSeed: 0x7b4d0001,
    startPosition: VARDORVIS_START,
    equipment: { weapon: SCYTHE_OF_VITUR },
    inventory: [PRAYER_POTION_4],
    ticks: 100,
    script: {
      1: { actions: [attack(VARDORVIS_ID), protect(PrayerType.ProtectMelee)] },
      6: { actions: [protect(PrayerType.ProtectRange)] },
      7: { actions: [protect(PrayerType.ProtectMelee)] },
      21: { actions: [protect(PrayerType.ProtectRange)] },
      22: { actions: [protect(PrayerType.ProtectMelee)] },
      62: { actions: [protect(PrayerType.ProtectMelee)] },
      73: { actions: [protect(PrayerType.ProtectRange)] },
      74: { actions: [protect(PrayerType.ProtectMelee)] },
    },
    verify(run) {
      expect(run.states[0].npcs.find((npc) => npc.id === VARDORVIS_ID)?.hp).toBe(840);
      expectVardorvisCore(run);
      // Single heads: the ones the script prays against leave no hit; the one it does not lands and drops the overhead.
      const landings = vardorvisHeadLandings(run);
      expect(landings.every(({ landed }) => landed === 1)).toBe(true);
      const blocked = landings.filter(({ hit }) => hit === 0);
      expect(blocked.map(({ prayer }) => prayer)).toEqual([
        PrayerType.ProtectRange,
        PrayerType.ProtectRange,
        PrayerType.ProtectRange,
      ]);
      const unblocked = landings.find(({ hit }) => hit === 1);
      expect(unblocked?.prayer, 'an unblocked head drops the protection prayer').toBeNull();
      expect(
        run.states.some(
          (state) =>
            state.currentTick > (unblocked?.tick ?? Infinity) && state.activePrayer === PrayerType.ProtectMelee,
        ),
        'Protect from Melee back on after the lockout',
      ).toBe(true);
    },
  },
  {
    // The Enrage practice start: pairs on his swings, then a Strangle.
    id: 'vardorvis/enrage-start',
    kind: 'vardorvis',
    mechanics: { infiniteHealth: true, [VARDORVIS_START_PHASE_KEY]: 'enrage' },
    seeds: { [VARDORVIS_SEED_KEY]: 0x7a4d0002 },
    combatSeed: 0x7b4d0002,
    startPosition: VARDORVIS_START,
    equipment: { weapon: SCYTHE_OF_VITUR },
    ticks: 80,
    script: {
      1: { actions: [attack(VARDORVIS_ID), protect(PrayerType.ProtectMelee)] },
      6: { actions: [protect(PrayerType.ProtectMagic)] },
      7: { actions: [protect(PrayerType.ProtectRange)] },
      8: { actions: [protect(PrayerType.ProtectMelee)] },
    },
    verify(run) {
      expect(run.states[0].npcs.find((npc) => npc.id === VARDORVIS_ID)?.hp).toBe(279);
      expectVardorvisCore(run);
      // Enraged swings carry pairs, one of each style a tick apart. The script blocks the first pair by switching
      // prayer between them and leaves the rest unanswered.
      const landings = vardorvisHeadLandings(run);
      expect(landings.slice(0, 2)).toEqual([
        { tick: 6, landed: 1, hit: 0, prayer: PrayerType.ProtectMagic },
        { tick: 7, landed: 1, hit: 0, prayer: PrayerType.ProtectRange },
      ]);
      const headHits = taken(run).filter((hit) => hit.source === HEAD_DAMAGE_SOURCE);
      expect(new Set(headHits.map((hit) => hit.attackType))).toEqual(new Set(['magic', 'range']));
      expect(
        run.states.some((state) => state.npcs.filter((npc) => npc.npcTypeId === VARDORVIS_NPC_IDS.head).length === 2),
        'a pair in flight',
      ).toBe(true);
    },
  },
  {
    // Starts outside the Mystical Barrier, Quick-passes through (p_arrivedelay + 1-tick post-cross bind),
    // runs north into the room while Olm rises on the 4-tick room clock, and engages Left Claw.
    id: 'great_olm/barrier-entry',
    kind: 'great_olm',
    mechanics: { olmSide: 'east', olmStartPhase: '1', olmElement: 'flame', olmAttacks: true, olmSpecials: true },
    seeds: { encounterSeed: 0x0130 },
    combatSeed: 0x0131,
    startPosition: OLM_PLAYER_START,
    equipment: { weapon: DRAGON_HUNTER_LANCE },
    ticks: 45,
    script: {
      1: { object: OLM_BARRIER_KEY },
      4: { walk: [32, 44], actions: [protect(PrayerType.ProtectMagic)] },
      13: { walk: [37, 38] },
      20: { actions: [attack(OLM_LEFT_CLAW_ACTOR_ID)] },
    },
    verify(run) {
      const olm = (state: SimulationState) => (state.encounter.kind === 'great_olm' ? state.encounter.state : null);
      expect(run.states[0].playerPosition).toEqual(OLM_PLAYER_START);
      expect(olm(run.states[0])?.awaitingEntry).toBe(true);
      expect(run.states[0].npcs).toEqual([]);
      // Tick 1 walks to [32, 32] (p_arrivedelay); tick 2 crosses to [32, 34]; tick 3 stays bound; tick 4 runs north.
      expect(run.states[1].playerPosition).toEqual([32, 32]);
      expect(run.states[2].playerPosition).toEqual([32, 34]);
      expect(olm(run.states[2])?.awaitingEntry).toBe(false);
      expect(run.states[3].playerPosition).toEqual([32, 34]);
      expect(run.states[4].playerPosition[1]).toBeGreaterThan(34);
      const spawnTick = run.states.find((state) => state.npcs.length > 0)?.currentTick ?? -1;
      expect(spawnTick).toBeGreaterThanOrEqual(9);
      expect(spawnTick).toBeLessThanOrEqual(12);
      expectExchange(run, OLM_LEFT_CLAW_ACTOR_ID);
    },
  },
  {
    // Attacks Left Claw from Thumb, crosses to LHS to turn Olm's head, eats, and moves to Pinky.
    id: 'great_olm/opening-and-turn',
    kind: 'great_olm',
    mechanics: { olmSide: 'east', olmStartPhase: '1', olmElement: 'flame', olmAttacks: true, olmSpecials: true },
    seeds: { encounterSeed: 0x0110 },
    combatSeed: 0x0111,
    startPosition: [37, 41],
    equipment: { weapon: DRAGON_HUNTER_LANCE },
    inventory: [ANGLERFISH, ANGLERFISH],
    ticks: 40,
    script: {
      1: { actions: [protect(PrayerType.ProtectMagic), attack(OLM_LEFT_CLAW_ACTOR_ID)] },
      12: { walk: [37, 45] },
      16: { actions: [attack(OLM_LEFT_CLAW_ACTOR_ID)] },
      24: { actions: [use(0)] },
      28: { walk: [37, 38] },
      33: { actions: [attack(OLM_LEFT_CLAW_ACTOR_ID)] },
    },
    verify(run) {
      expectExchange(run, OLM_LEFT_CLAW_ACTOR_ID);
      const headDirections = new Set(
        run.states.map((state) => (state.encounter.kind === 'great_olm' ? state.encounter.state.headDirection : null)),
      );
      expect(headDirections.size, 'Olm turned its head during the run').toBeGreaterThan(1);
      expect(last(run).inventory[0]).toBeNull();
      expect(run.states.map((state) => state.playerPosition.join(','))).toContain('37,45');
    },
  },
  {
    // Crystal phase: the Left Claw from Thumb through a Crystal Bomb and a Targeted Falling Crystals
    // cast, stepping off the targeted tile part of the way.
    id: 'great_olm/crystal-phase',
    kind: 'great_olm',
    mechanics: {
      olmSide: 'east',
      olmStartPhase: '1',
      olmElement: 'crystal',
      olmAttacks: true,
      olmSpecials: true,
      infiniteHealth: true,
    },
    seeds: { encounterSeed: 0x0120 },
    combatSeed: 0x0121,
    startPosition: [37, 41],
    equipment: { weapon: DRAGON_HUNTER_LANCE },
    inventory: [ANGLERFISH, ANGLERFISH],
    ticks: 160,
    script: {
      1: { actions: [protect(PrayerType.ProtectMagic), attack(OLM_LEFT_CLAW_ACTOR_ID)] },
      40: { walk: [36, 41] },
      42: { walk: [37, 41] },
      44: { actions: [attack(OLM_LEFT_CLAW_ACTOR_ID)] },
      70: { walk: [36, 40] },
      72: { walk: [37, 41] },
      74: { actions: [attack(OLM_LEFT_CLAW_ACTOR_ID)] },
    },
    verify(run) {
      expectExchange(run, OLM_LEFT_CLAW_ACTOR_ID);
      const olm = run.states.flatMap((state) => (state.encounter.kind === 'great_olm' ? [state.encounter.state] : []));
      expect(
        olm.some((state) => (state.crystalBombs ?? []).length > 0),
        'a Crystal Bomb landed',
      ).toBe(true);
      expect(
        run.events.some((events) =>
          events.some(
            (event) =>
              isEncounterVisualEvent(event) &&
              event.projectiles.some((p) => p.spotAnimId === OLM_SPOTANIMS.targetedCrystal),
          ),
        ),
        'a targeted crystal fell',
      ).toBe(true);
    },
  },
  {
    // Stands mid-room through an Acid Spray (32) and an Acid Drip (56), then runs off the drip's pool.
    id: 'great_olm/acid-spray-and-drip',
    kind: 'great_olm',
    mechanics: {
      infiniteHealth: true,
      olmSide: 'east',
      olmStartPhase: '1',
      olmElement: 'acid',
      olmAttacks: true,
      olmSpecials: true,
    },
    seeds: { encounterSeed: 0x0122 },
    combatSeed: 0x0123,
    startPosition: [33, 44],
    equipment: { weapon: DRAGON_HUNTER_LANCE },
    ticks: 80,
    script: {
      1: { actions: [protect(PrayerType.ProtectMagic)] },
      // Back from the tick-24 Crystal Burst shove; off the drip's first pool two ticks after it lands.
      25: { walk: [33, 44] },
      58: { walk: [33, 46] },
    },
    verify(run) {
      const olm = (state: SimulationState) => (state.encounter.kind === 'great_olm' ? state.encounter.state : null);
      expect(
        run.states.some((state) => (olm(state)?.acidDripTicks ?? 0) > 0),
        'an Acid Drip',
      ).toBe(true);
      expect(
        run.states.some((state) => (olm(state)?.acidPools?.length ?? 0) >= 7),
        'an Acid Spray landed',
      ).toBe(true);
      expect(taken(run).some((hit) => hit.source === 'OlmAcidPool')).toBe(true);
    },
  },
  {
    // Douses a Fire of the tick-32 Flame Wall with a watering can to walk out through its tile before the
    // scorch, then takes the tick-58 Deep Burn's first pulses.
    id: 'great_olm/flame-wall-and-douse',
    kind: 'great_olm',
    mechanics: {
      infiniteHealth: true,
      olmSide: 'east',
      olmStartPhase: '1',
      olmElement: 'flame',
      olmAttacks: true,
      olmSpecials: true,
    },
    seeds: { encounterSeed: 0x0132 },
    combatSeed: 0x0133,
    startPosition: [33, 44],
    equipment: { weapon: DRAGON_HUNTER_LANCE },
    // Watering can(1): the douse leaves the empty can.
    inventory: [WATERING_CAN_DOSE_ITEM_IDS[0]],
    ticks: 70,
    script: {
      1: { actions: [protect(PrayerType.ProtectMagic)] },
      37: { actions: [{ type: 'npcInteraction', targetId: 'olm-fire-11' }] },
      39: { walk: [34, 42] },
    },
    verify(run) {
      expect(
        run.events.some((events) => events.some((event) => event.type === OLM_FIRE_DOUSED_EVENT)),
        'a Fire doused',
      ).toBe(true);
      expect(last(run).inventory[0], 'the can used up').toEqual({ id: WATERING_CAN_EMPTY_ITEM_ID });
      expect(
        run.states.map((state) => state.playerPosition.join(',')),
        'out through the doused tile',
      ).toContain('34,42');
      expect(taken(run).some((hit) => hit.source === 'OlmFlameWall')).toBe(false);
      expect(taken(run).filter((hit) => hit.source === 'OlmDeepBurn').length).toBeGreaterThanOrEqual(2);
    },
  },
  {
    // One altar-door lap from an in-room respawn (Graardor appears on tick 10): shots, both object
    // clicks, a ground walk, and then a door click left to finish, with the sergeants attacking.
    id: 'bandos/altar-door-lap',
    kind: 'bandos',
    mechanics: { infiniteHealth: true, [BANDOS_APPEARANCE_KEY]: 'spawn' },
    seeds: { encounterSeed: 0x6a0d0001 },
    combatSeed: 0x6b0d0001,
    startPosition: BANDOS_PLAYER_START,
    equipment: { weapon: BOW_OF_FAERDHINEN },
    ticks: 50,
    script: {
      11: { actions: [attack(GRAARDOR_ACTOR_ID)] },
      12: { actions: [clickLoc(BANDOS_ALTAR_KEY)] },
      15: { actions: [attack(GRAARDOR_ACTOR_ID)] },
      16: { actions: [clickLoc(BANDOS_ALTAR_KEY)] },
      23: { actions: [protect(PrayerType.ProtectRange), attack(GRAARDOR_ACTOR_ID)] },
      24: { actions: [clickLoc(BANDOS_DOOR_KEY)] },
      27: { actions: [attack(GRAARDOR_ACTOR_ID)] },
      28: { walk: [54, 45] },
      31: { actions: [attack(GRAARDOR_ACTOR_ID)] },
      33: { actions: [clickLoc(BANDOS_DOOR_KEY)] },
    },
    verify(run) {
      expectExchange(run, GRAARDOR_ACTOR_ID);
      const tiles = run.states.map((state) => state.playerPosition.join(','));
      // One of the altar's approach tiles, the ground walk's tile, and the door's approach tile. The
      // bow has no cache stats here, so its shots are taken from beside him and the row is not kept.
      expect(tiles.some((tile) => ['53,57', '54,57', '55,57'].includes(tile))).toBe(true);
      expect(tiles).toContain('54,45');
      expect(last(run).playerPosition).toEqual([48, 42]);
      // Both objects were reached: each says so once.
      const reached = run.events.flat().filter((event) => isCoreEvent(event, 'game_message'));
      expect(reached.length, 'the altar and the door were both reached').toBeGreaterThanOrEqual(2);
      expect(last(run).encounter.kind).toBe('bandos');
      expect(
        last(run)
          .npcs.map((npc) => npc.id)
          .sort(),
      ).toEqual([GRAARDOR_ACTOR_ID, 'bandos-grimspike', 'bandos-steelwill', 'bandos-strongstack']);
    },
  },
  {
    // Two volleys with their tentacles, then a step into her reach for a melee.
    id: 'whisperer/volleys-and-melee',
    kind: 'whisperer',
    mechanics: { infiniteHealth: true },
    seeds: { whispererSeed: 0x3e51 },
    combatSeed: 0x3e52,
    startPosition: [32, 44],
    equipment: { weapon: TUMEKENS_SHADOW },
    ticks: 52,
    script: {
      1: { actions: [{ type: 'npcInteraction', targetId: WHISPERER_ID }, protect(PrayerType.ProtectMagic)] },
      14: { actions: [attack(WHISPERER_ID)] },
      40: { walk: [32, 35] },
    },
    verify(run) {
      expectExchange(run, WHISPERER_ID);
      expect(taken(run).some((hit) => hit.source === 'Shadow tentacle')).toBe(true);
      expect(taken(run).some((hit) => hit.attackType === 'melee')).toBe(true);
    },
  },
  {
    // Down to the first mark: the seed's own rotation opens with Corrupted Seeds, crossed into and failed. Then the
    // Enrage preset takes the bind's place, up to her third shot.
    id: 'whisperer/first-special-and-enrage-preset',
    kind: 'whisperer',
    mechanics: { infiniteHealth: true },
    seeds: { whispererSeed: 1 },
    combatSeed: 0x3e53,
    startPosition: [32, 44],
    equipment: { weapon: TUMEKENS_SHADOW },
    ticks: 88,
    script: {
      1: { actions: [{ type: 'npcInteraction', targetId: WHISPERER_ID }] },
      14: { walk: [32, 45] },
      20: { actions: [{ type: 'setBossHp', hp: 2400 }] },
      // The fragment, given to an empty inventory in its last slot.
      36: { actions: [use(27)] },
      74: { actions: [{ type: 'applyBossHpPreset', hp: 250, phase: 'enrage' }] },
    },
    verify(run) {
      const whisperer = (state: SimulationState) =>
        state.encounter.kind === 'whisperer' ? state.encounter.state : null;
      const specials = new Set(run.states.map((state) => whisperer(state)?.special));
      expect(specials).toEqual(new Set([null, 'seeds']));
      expect(run.states.some((state) => whisperer(state)?.shadowRealm && whisperer(state)?.special === 'seeds')).toBe(
        true,
      );
      expect(taken(run).some((hit) => hit.source === 'Shadow leeches')).toBe(true);
      expect(whisperer(run.states[74])?.enraged).toBe(true);
      expect(last(run).npcs.find((npc) => npc.id === WHISPERER_ID)).toMatchObject({ hp: 250 });
      expect(taken(run).some((hit) => hit.tick > 74 && hit.source === 'The Whisperer')).toBe(true);
    },
  },
  {
    // He gets up, spits at a player standing, walking and under him, and splatters.
    id: 'xarpus/base-spits',
    kind: 'xarpus',
    mechanics: { infiniteHealth: true },
    seeds: { encounterSeed: 0x6c0d0002 },
    combatSeed: 0x6d0d0002,
    startPosition: [34, 29],
    equipment: {},
    ticks: 60,
    script: { 26: { walk: [39, 31] }, 38: { walk: [34, 35] }, 44: { walk: [29, 38] } },
    verify: ({ states, hits }) => {
      expect(states[8].npcs).toEqual([expect.objectContaining({ id: XARPUS_ID, hp: 3750 })]);
      const sources = new Set(hits.map(({ source }) => source));
      for (const source of ['Xarpus acid splash', 'Xarpus acid pool', 'Under Xarpus'])
        expect(sources).toContain(source);
    },
  },
  {
    // The screech, his stares, and attacks answered from the stared quadrant.
    id: 'xarpus/enrage-retaliation',
    kind: 'xarpus',
    mechanics: { [XARPUS_START_KEY]: 'enrage', infiniteHealth: true },
    seeds: { encounterSeed: 0x6c0d0003 },
    combatSeed: 0x6d0d0003,
    startPosition: [34, 38],
    equipment: {},
    ticks: 80,
    script: { 5: { actions: [attack(XARPUS_ID)] } },
    verify: ({ hits }) => {
      expect(hits.some(({ source }) => source === 'Xarpus retaliation')).toBe(true);
      expect(hits.some(({ targetId }) => targetId === XARPUS_ID)).toBe(true);
    },
  },
  {
    id: 'verzik/phase-two-urn-impact',
    kind: 'verzik',
    mechanics: { [VERZIK_START_KEY]: 'phase-two-combat', infiniteHealth: true },
    seeds: {},
    combatSeed: 1,
    startPosition: [32, 21],
    equipment: {},
    ticks: 7,
    script: { 6: { actions: [protect(PrayerType.ProtectRange)], walk: [32, 20] } },
    verify: ({ states, events, hits }) => {
      expect(states[0].npcs).toEqual([expect.objectContaining({ npcTypeId: 8372, size: 3, hp: 2625 })]);
      const flight = events[3].find(isEncounterVisualEvent)?.projectiles[0];
      expect(flight).toMatchObject({ spotAnimId: 1583, target: { kind: 'tile', position: [32, 21] } });
      expect(states[6].playerPosition).toEqual([32, 20]);
      expect(hits).toEqual([expect.objectContaining({ tick: 6, source: 'Verzik urnbomb', prayedCorrectly: true })]);
      expect(events[6]).toContainEqual(
        expect.objectContaining({ overheadText: "I'm eating cabbages!", overheadTextPlugin: 'tobMistakes' }),
      );
    },
  },
  {
    id: 'verzik/phase-two-center-stomp',
    kind: 'verzik',
    mechanics: { [VERZIK_START_KEY]: 'phase-two-combat', infiniteHealth: true },
    seeds: {},
    combatSeed: 1,
    startPosition: [36, 26],
    equipment: {},
    ticks: 14,
    script: { 4: { walk: [32, 26] }, 13: { walk: [37, 27] }, 14: { walk: [37, 27] } },
    verify: ({ states, events, hits }) => {
      expect(states[7].playerPosition).toEqual([32, 26]);
      // A center stomp goes south, whatever her facing (east here).
      expect(events[8]).toContainEqual(
        expect.objectContaining({ type: 'player_forced_move', from: [32, 26], to: [32, 21], sequenceId: 1157 }),
      );
      expect(hits.filter(({ source }) => source === 'Verzik bounce').map(({ tick }) => tick)).toEqual([8]);
      expect(states[13].playerPosition).toEqual([32, 21]);
      expect(states[14].playerPosition).not.toEqual([32, 21]);
    },
  },
  {
    id: 'verzik/phase-two-entry',
    kind: 'verzik',
    mechanics: { [VERZIK_START_KEY]: 'phase-two-entry', infiniteHealth: true },
    seeds: {},
    combatSeed: 1,
    startPosition: [35, 26],
    equipment: {},
    ticks: 16,
    script: {},
    verify: ({ states, events }) => {
      // Capture L, t0–16. The full set of six intact pillars collapses at the phase boundary.
      expect(states[0].playerPosition).toEqual([35, 26]);
      expect(states[0].npcs.filter(({ npcTypeId }) => npcTypeId === 8377)).toHaveLength(6);
      expect(states[0].npcs.find(({ npcTypeId }) => npcTypeId === 8371)?.position).toEqual([30, 35]);
      expect(states[2].npcs.some(({ npcTypeId }) => npcTypeId === 8380)).toBe(true);
      expect(states[3].npcs.some(({ npcTypeId }) => npcTypeId === 8380)).toBe(false);
      expect(states[4].npcs.filter(({ npcTypeId }) => npcTypeId === 8378)).toHaveLength(6);
      expect(states[6].npcs.some(({ npcTypeId }) => npcTypeId === 8378)).toBe(false);
      expect(states[12].npcs).toEqual([expect.objectContaining({ npcTypeId: 8371, position: [30, 24] })]);
      expect(states[13].npcs).toEqual([expect.objectContaining({ npcTypeId: 8372, position: [31, 25] })]);
      const cues = events.flat().filter(isEncounterVisualEvent);
      expect(cues.map(({ tick }) => tick)).toEqual([16]);
      expect(cues[0].projectiles[0].target).toEqual({ kind: 'tile', position: [35, 26] });
    },
  },
  {
    id: 'verzik/practice-enrage-after-bounce',
    kind: 'verzik',
    mechanics: { [VERZIK_START_KEY]: 'phase-two-combat', infiniteHealth: true },
    seeds: {},
    combatSeed: 1,
    startPosition: [30, 25],
    equipment: {},
    ticks: 6,
    script: {
      5: {
        actions: [
          { type: 'encounterCommand', command: { encounter: 'verzik', type: 'jump-to-phase', phase: 'enrage' } },
        ],
      },
      6: { walk: [27, 24] },
    },
    verify: ({ states, events }) => {
      expect(events[4]).toContainEqual(
        expect.objectContaining({ type: 'player_forced_move', from: [30, 25], to: [27, 25], sequenceId: 1157 }),
      );
      expect(states[5].npcs).toContainEqual(expect.objectContaining({ npcTypeId: 8374, hp: 525 }));
      expect(states[6].playerPosition).toEqual([27, 24]);
    },
  },
  {
    id: 'verzik/enrage',
    kind: 'verzik',
    mechanics: { [VERZIK_START_KEY]: 'enrage', infiniteHealth: true },
    seeds: {},
    combatSeed: 8,
    startPosition: [32, 20],
    equipment: {},
    ticks: 29,
    script: {
      1: { actions: [protect(PrayerType.ProtectMagic)] },
      12: { walk: [29, 20] },
      17: { walk: [32, 20] },
    },
    verify: ({ states, events, hits }) => {
      expect(states[0].npcs).toEqual([
        expect.objectContaining({ id: VERZIK_PHASE_THREE_ID, hp: 525, size: 7 }),
        expect.objectContaining({ id: VERZIK_TORNADO_ID, npcTypeId: 8386 }),
      ]);
      const bossCues = events
        .flat()
        .filter(isEncounterVisualEvent)
        .filter((event) => event.animations.some(({ actorId }) => actorId === VERZIK_PHASE_THREE_ID));
      expect(bossCues.map(({ tick }) => tick)).toEqual([5, 10, 15, 20, 25]);
      expect(hits.some(({ source }) => source === 'Verzik tornado')).toBe(true);
    },
  },
  {
    id: 'verzik/practice-p3-jump',
    kind: 'verzik',
    mechanics: { [VERZIK_START_KEY]: 'phase-two-combat', infiniteHealth: true },
    seeds: {},
    combatSeed: 8,
    startPosition: [32, 20],
    equipment: {},
    ticks: 18,
    script: {
      2: {
        actions: [{ type: 'encounterCommand', command: { encounter: 'verzik', type: 'jump-to-phase', phase: 'reds' } }],
      },
      4: {
        actions: [
          { type: 'encounterCommand', command: { encounter: 'verzik', type: 'jump-to-phase', phase: 'phase-three' } },
        ],
      },
    },
    verify: ({ states, events }) => {
      expect(states[2].npcs).toEqual([expect.objectContaining({ npcTypeId: 8372, hp: 918 })]);
      // The P3 jump replaces the fight at once, without P2's exit or the transition.
      expect(states[4].npcs).toEqual([expect.objectContaining({ npcTypeId: 8374, hp: 2625, spawnTick: 4 })]);
      const bossCues = events
        .flat()
        .filter(isEncounterVisualEvent)
        .filter((event) => event.animations.some(({ actorId }) => actorId === VERZIK_PHASE_THREE_ID));
      expect(bossCues.map(({ tick }) => tick)).toEqual([10, 17]);
    },
  },
  {
    id: 'verzik/practice-p3-from-full',
    kind: 'verzik',
    mechanics: { [VERZIK_START_KEY]: 'phase-three', infiniteHealth: true },
    seeds: {},
    combatSeed: 8,
    startPosition: [32, 20],
    equipment: {},
    ticks: 12,
    script: {
      4: {
        actions: [
          { type: 'encounterCommand', command: { encounter: 'verzik', type: 'jump-to-phase', phase: 'phase-three' } },
        ],
      },
    },
    verify: ({ states }) => {
      expect(states[0].npcs).toEqual([expect.objectContaining({ npcTypeId: 8374, hp: 2625 })]);
      expect(states[4].npcs).toEqual([
        expect.objectContaining({ npcTypeId: 8374, hp: 2625, maxHp: 2625, spawnTick: 4 }),
      ]);
      expect(states[10].npcs).toEqual([expect.objectContaining({ npcTypeId: 8374, spawnTick: 4 })]);
    },
  },
  {
    id: 'verzik/webs',
    kind: 'verzik',
    mechanics: { [VERZIK_START_KEY]: 'webs', infiniteHealth: true },
    seeds: {},
    combatSeed: 8,
    startPosition: [32, 20],
    equipment: {},
    ticks: 16,
    script: {
      14: { walk: [30, 20] },
    },
    verify: ({ states, events }) => {
      expect(states[0].npcs).toEqual([expect.objectContaining({ npcTypeId: 8374, hp: 709, position: [29, 26] })]);
      expect(states[5].npcs).toEqual([expect.objectContaining({ npcTypeId: 8374, position: [29, 21] })]);
      const cues = events.flat().filter(isEncounterVisualEvent);
      const bossClips = cues.flatMap(({ tick, animations }) =>
        animations.filter(({ actorId }) => actorId === VERZIK_PHASE_THREE_ID).map(({ clipId }) => ({ tick, clipId })),
      );
      expect(bossClips[0]).toEqual({ tick: 6, clipId: 'web' });
      const volleys = cues.filter(({ projectiles }) => projectiles.some(({ spotAnimId }) => spotAnimId === 1601));
      expect(volleys.map(({ tick }) => tick)).toEqual([10, 11, 12, 13, 14, 15, 16]);
    },
  },
  {
    // The heal, the first row falling under the player, and the walk back in to attack.
    id: 'wardens/enrage-first-row',
    kind: 'wardens',
    mechanics: { [WARDENS_START_KEY]: 'enrage', infiniteHealth: true },
    seeds: { encounterSeed: 0x7a11 },
    combatSeed: 11,
    startPosition: [32, 37],
    equipment: { weapon: GHRAZI_RAPIER },
    ticks: 40,
    script: {
      1: { walk: [32, 45] },
      13: { actions: [attack(WARDEN_ACTOR_ID), protect(PrayerType.ProtectMagic)] },
      28: { walk: [30, 38] },
      31: { actions: [attack(WARDEN_ACTOR_ID)] },
    },
    verify: (run) => {
      expectExchange(run, WARDEN_ACTOR_ID);
      // The middle tile of the back row goes from under the player on H + 6, pushing them south-west.
      expect(run.states[7]?.playerPosition).toEqual([32, 45]);
      expect(run.states[8]?.playerPosition).toEqual([31, 44]);
      expect(last(run).encounter).toMatchObject({ kind: 'wardens', state: { clock: 38, rowsStanding: 7 } });
    },
  },
  {
    // Delve 8 from its first tick: shots, prayer switches through his opening attacks, and the
    // Practice pane's kill, which ends the run with the burrow hole and the victory. He appears on tick 4,
    // so the first click on him is on tick 5.
    id: 'doom/delve-8-opening',
    kind: 'doom',
    mechanics: { infiniteHealth: true },
    seeds: { runSeed: 0x0d000001 },
    combatSeed: 0x0d000002,
    startPosition: doomArrivalTile(),
    // A bow that needs no ammunition; without cache stats it shoots from beside him.
    equipment: { weapon: BOW_OF_FAERDHINEN },
    ticks: 41,
    script: {
      5: { actions: [attack(DOOM_BOSS_ID)] },
      10: { actions: [protect(PrayerType.ProtectMagic)] },
      14: { actions: [protect(PrayerType.ProtectRange)] },
      18: { actions: [protect(PrayerType.ProtectMelee)] },
      31: { actions: [{ type: 'setBossHp', hp: 0 }] },
    },
    verify(run) {
      expectExchange(run, /^doom-boss$/);
      const snapshot = last(run).encounter;
      if (snapshot.kind !== 'doom') throw new Error('Expected a Doom run');
      expect(snapshot.state).toMatchObject({ stage: 'complete' });
      expect(dealtTo(run, DOOM_BOSS_ID).length, 'the Doom was attacked').toBeGreaterThan(0);
    },
  },
];

let arena = getArenaConfig();
let allowUnbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  arena = getArenaConfig();
  allowUnbounded = getArenaAllowUnboundedFallback();
  // Each encounter's own arena, never a cache bake another suite left installed.
  clearResolvedArenaConfigs();
});
afterEach(() => {
  clearResolvedArenaConfigs();
  setArenaConfig(arena, allowUnbounded);
  vi.restoreAllMocks();
});

describe('replay compatibility lock', () => {
  it.each(SCENARIOS)('$id reproduces its reviewed behavior for the current replay versions', (scenario) => {
    const run = runScenario(scenario);
    scenario.verify(run);
    const failure = checkBaseline(
      REPLAY_COMPATIBILITY_DIGESTS,
      scenario.id,
      familyOf(scenario),
      ENGINE_RUN_BOOTSTRAP_VERSION,
      currentEncounterVersion(scenario),
      run.digest,
    );
    if (failure !== null) throw new Error(failure);
  });

  it('covers every registered encounter kind with a scenario', () => {
    const covered = new Set(SCENARIOS.map((scenario) => scenario.kind));
    const missing = REGISTERED_CATALOG_KINDS.filter((kind) => !covered.has(kind));
    expect(
      missing,
      `Add a scenario to src/encounters/__tests__/replayCompatibility.test.ts for: ${missing.join(', ')}. ` +
        'Drive the fight with real inputs and verify they connect; a new encounter starts at replayVersion 1.',
    ).toEqual([]);
    for (const entry of ENCOUNTER_CATALOG.filter((candidate) => candidate.registered)) {
      expect(
        SCENARIOS.some((scenario) => familyOf(scenario) === entry.kind),
        `no scenario covers the '${entry.kind}' family`,
      ).toBe(true);
    }
  });

  it('names scenarios by their family and keeps the fixture to known scenarios and real pairs', () => {
    const ids = new Set<string>();
    for (const scenario of SCENARIOS) {
      expect(scenario.id.startsWith(`${familyOf(scenario)}/`), scenario.id).toBe(true);
      expect(ids.has(scenario.id), `duplicate scenario ${scenario.id}`).toBe(false);
      ids.add(scenario.id);
    }
    for (const [id, pairs] of Object.entries(REPLAY_COMPATIBILITY_DIGESTS)) {
      const scenario = SCENARIOS.find((candidate) => candidate.id === id);
      expect(scenario, `${FIXTURE_PATH} has baselines for unknown scenario ${id}`).toBeDefined();
      if (!scenario) continue;
      const family = familyOf(scenario);
      for (const [pair, digest] of Object.entries(pairs)) {
        const match = new RegExp(`^engine=(\\d+),${family}=(\\d+)$`).exec(pair);
        expect(match, `${id}: malformed pair '${pair}'`).not.toBeNull();
        // A pair beyond the current versions was never produced by any release.
        expect(Number(match?.[1]), `${id}: '${pair}'`).toBeLessThanOrEqual(ENGINE_RUN_BOOTSTRAP_VERSION);
        expect(Number(match?.[2]), `${id}: '${pair}'`).toBeLessThanOrEqual(currentEncounterVersion(scenario));
        expect(digest, `${id}: '${pair}'`).toMatch(/^[0-9a-f]{8}$/);
      }
    }
  });
});

describe('taking over a run with a thrall out', () => {
  const thrallScenario = SCENARIOS.find((scenario) => scenario.id === 'inferno/wave1-greater-ghost-thrall')!;
  // The player walks before and after the handoff at tick 20, and casts after the first walk, out of the thrall's range of the bat, so the thrall walks to it in the rebuilt run.
  const moving: Scenario = {
    ...thrallScenario,
    script: {
      ...thrallScenario.script,
      2: { actions: [] },
      10: { actions: [] },
      9: { actions: [{ type: 'castThrall', spellName: 'Resurrect Greater Ghost' }] },
      14: { actions: [attack('inferno_bat_0')] },
      6: { walk: [34, 36] },
      30: { walk: [24, 28] },
    },
  };

  it('continues the recorded fight through the production rebuild, thrall position and hits included', () => {
    const { recorded, takenOver, takenOverState } = runThroughTakeover(moving, 20);
    expect(takenOver).toEqual(recorded);
    const thrallId = takenOverState.npcs.find((npc) => npc.ownerId === 'player')?.id;
    expect(thrallId, 'the rebuilt run still has the thrall out').toBeDefined();
    const thrallTiles = new Set(
      recorded.flatMap((record) => {
        const thrall = JSON.parse(record).npcs.find((npc: { id: string }) => npc.id === thrallId);
        return thrall ? [JSON.stringify(thrall.position)] : [];
      }),
    );
    expect(thrallTiles.size, 'the thrall walked toward its target').toBeGreaterThan(1);
    expect(
      takenOverState.damageHistory.some(
        (hit) =>
          hit.tick > 20 && hit.source === 'PlayerAttack' && hit.via === 'thrall' && hit.creditedToId === 'player',
      ),
      'the rebuilt thrall landed a credited hit after the handoff',
    ).toBe(true);
  });
});

describe('taking over a run around a Spellbook Swap', () => {
  const swap = SCENARIOS.find((scenario) => scenario.id === 'inferno/wave1-spellbook-swap')!;

  it.each([
    23, 24, 25, 26,
  ])('continues the walk, the held clicks and hits and the borrowed book from tick %i', (handoff) => {
    const { recorded, takenOver } = runThroughTakeover(swap, handoff);
    expect(takenOver).toEqual(recorded);
  });
});

describe('taking over a run mid object click', () => {
  const lap = SCENARIOS.find((scenario) => scenario.id === 'bandos/altar-door-lap')!;
  // Graardor appears on tick 10. The player shoots him on 11 and clicks the altar on 12, walking
  // north under him; the handoff is on 12, and a karambwan eaten on 14 calls the click off.
  const midClick: Scenario = {
    ...lap,
    ticks: 24,
    inventory: [COOKED_KARAMBWAN],
    script: {
      11: { actions: [attack(GRAARDOR_ACTOR_ID)] },
      12: { object: BANDOS_ALTAR_KEY },
      14: { actions: [use(0)] },
    },
  };

  it('continues the walk, the hold and its cancellation as the recorded run did', () => {
    const { recorded, takenOver } = runThroughTakeover(midClick, 12);
    expect(takenOver).toEqual(recorded);

    const at = (tick: number) => {
      const record = JSON.parse(takenOver[tick]);
      const boss = record.npcs.find((npc: { id: string }) => npc.id === GRAARDOR_ACTOR_ID);
      return { player: record.player.position, boss: boss?.position, objectClick: record.objectClick };
    };
    // Under his four tiles at the handoff and on the first live tick, and he stays put: the hold.
    expect([11, 12, 13].map(at)).toEqual([
      { player: [55, 44], boss: [55, 45], objectClick: null },
      { player: [55, 46], boss: [55, 45], objectClick: BANDOS_ALTAR_KEY },
      { player: [55, 48], boss: [55, 45], objectClick: BANDOS_ALTAR_KEY },
    ]);
    // The eat calls the click off, so he steps off the player that tick; the walk goes on to the
    // altar's approach tile without using it.
    expect(at(14)).toEqual({ player: [55, 50], boss: [54, 45], objectClick: null });
    expect(at(18)).toMatchObject({ player: [55, 57], objectClick: null });
  });
});

describe('taking over a Great Olm Crystal phase run', () => {
  const crystalPhase = SCENARIOS.find((scenario) => scenario.id === 'great_olm/crystal-phase')!;
  const cueTicks = (cues: readonly string[], test: (event: EncounterVisualEvent) => boolean): number[] =>
    cues.flatMap((json, tick) => ((JSON.parse(json) as EncounterVisualEvent[]).some(test) ? [tick] : []));
  const lobs = (event: EncounterVisualEvent) =>
    event.projectiles.some((p) => p.spotAnimId === OLM_SPOTANIMS.crystalBombProjectile && p.startDelayCycles > 0);
  const detonations = (event: EncounterVisualEvent) =>
    event.graphics.some((g) => g.spotAnimId === OLM_SPOTANIMS.crystalBombExplode);
  const drops = (event: EncounterVisualEvent) =>
    event.projectiles.some((p) => p.spotAnimId === OLM_SPOTANIMS.targetedCrystal);

  it.each([
    // The scenario's first Crystal Bomb is lobbed on tick 48 and shows as its LOC from tick 52.
    { handoff: 50, between: 'a Crystal Bomb lob and its landing' },
    // Its Targeted Falling Crystals drop on ticks 130, 132 ... 150.
    { handoff: 135, between: 'two Targeted Falling Crystals drops' },
  ])('continues the recorded fight from a handoff between $between', ({ handoff }) => {
    const { recorded, takenOver, recordedCues, takenOverCues } = runThroughTakeover(crystalPhase, handoff);
    if (handoff === 50) {
      const bombs = (record: string) => JSON.parse(record).encounter.crystalBombs ?? [];
      expect(cueTicks(recordedCues, lobs)[0]).toBe(48);
      expect(bombs(recorded[handoff]), 'the bomb is in flight at the handoff').toEqual([]);
      expect(bombs(recorded[handoff + 2]), 'and shown two ticks later').toHaveLength(1);
      expect(cueTicks(recordedCues, detonations)[0]).toBe(59);
    } else {
      const dropTicks = cueTicks(recordedCues, drops);
      // The drops either side of the handoff.
      expect([dropTicks.filter((tick) => tick < handoff).at(-1), dropTicks.find((tick) => tick > handoff)]).toEqual([
        134, 136,
      ]);
    }
    expect(takenOver).toEqual(recorded);
    expect(takenOverCues).toEqual(recordedCues);
  });
});

describe('taking over a Whisperer run', () => {
  const special = SCENARIOS.find((scenario) => scenario.id === 'whisperer/first-special-and-enrage-preset')!;

  it.each([
    { handoff: 45, during: 'her first special' },
    { handoff: 76, during: 'the enrage a preset opened' },
  ])('continues the recorded fight from a handoff in $during', ({ handoff }) => {
    const { recorded, takenOver, recordedCues, takenOverCues } = runThroughTakeover(special, handoff);
    expect(takenOver).toEqual(recorded);
    expect(takenOverCues).toEqual(recordedCues);
  });

  it('plays back the Practice actions, on their own ticks', () => {
    const act = (attack: 'souls' | 'tentacles' | 'bind' | 'enrage'): EngineAction => ({
      type: 'encounterCommand',
      command: { encounter: 'whisperer', type: 'trigger', attack },
    });
    const triggered: Scenario = {
      ...special,
      id: 'whisperer/practice-actions',
      ticks: 60,
      // On the Odd Figure, over the special, together, and over the bind.
      script: {
        5: { actions: [act('souls')] },
        20: { actions: [act('tentacles'), act('bind')] },
        30: { actions: [act('enrage')] },
      },
    };
    const states = runScenario(triggered).states.map(({ encounter }) =>
      encounter.kind === 'whisperer' ? encounter.state : null,
    );
    expect([4, 5, 19, 20, 29, 30].map((tick) => states[tick]?.special)).toEqual([
      null,
      'souls',
      'souls',
      null,
      null,
      null,
    ]);
    expect([29, 30, 60].map((tick) => states[tick]?.enraged)).toEqual([false, true, true]);
    for (const handoff of [4, 12, 20, 33]) {
      const { recorded, takenOver, recordedCues, takenOverCues } = runThroughTakeover(triggered, handoff);
      expect(takenOver).toEqual(recorded);
      expect(takenOverCues).toEqual(recordedCues);
    }
  });
});

describe('replay compatibility baseline check', () => {
  const baselines = { 'inferno/wave69': { 'engine=17,inferno=1': '0123abcd' } };

  it('accepts the reviewed digest for the current pair', () => {
    expect(checkBaseline(baselines, 'inferno/wave69', 'inferno', 17, 1, '0123abcd')).toBeNull();
  });

  it('fails a changed digest under an existing pair with the bump instructions', () => {
    const failure = checkBaseline(baselines, 'inferno/wave69', 'inferno', 17, 1, 'ffff0000');
    expect(failure).toContain('inferno/wave69, (engine=17, inferno=1): recorded behavior changed');
    expect(failure).toContain('baseline 0123abcd, now ffff0000');
    expect(failure).toContain("increment the replayVersion of the 'inferno' row in src/encounters/catalog.ts");
    expect(failure).toContain('increment ENGINE_RUN_BOOTSTRAP_VERSION in src/core/engineRunConfig.ts');
    expect(failure).toContain('do not overwrite this pair');
  });

  it('asks for a reviewed baseline once a bump makes a new pair', () => {
    for (const [engineVersion, encounterVersion] of [
      [17, 2],
      [18, 1],
    ]) {
      const failure = checkBaseline(
        baselines,
        'inferno/wave69',
        'inferno',
        engineVersion,
        encounterVersion,
        'ffff0000',
      );
      expect(failure).toContain('no reviewed baseline for this pair');
      expect(failure).toContain(`'engine=${engineVersion},inferno=${encounterVersion}': 'ffff0000'`);
      expect(failure).toContain(FIXTURE_PATH);
    }
    expect(checkBaseline(baselines, 'duke/feed-and-opening', 'duke', 17, 1, 'ffff0000')).toContain(
      'no reviewed baseline',
    );
  });

  it('fails a real scenario whose behavior changed without a bump', () => {
    // Stands in for a mechanic change: the same scenario with one combat roll stream changed.
    const scenario = SCENARIOS.find((candidate) => candidate.id === 'inferno/wave69');
    if (!scenario) throw new Error('missing inferno/wave69');
    const recorded = runScenario(scenario);
    const changed = runScenario({ ...scenario, combatSeed: scenario.combatSeed + 1 });
    expect(changed.digest).not.toBe(recorded.digest);
    const pinned = { [scenario.id]: { [pairKey('inferno', 17, 1)]: recorded.digest } };
    expect(checkBaseline(pinned, scenario.id, 'inferno', 17, 1, recorded.digest)).toBeNull();
    expect(checkBaseline(pinned, scenario.id, 'inferno', 17, 1, changed.digest)).toContain('recorded behavior changed');
  });
});
