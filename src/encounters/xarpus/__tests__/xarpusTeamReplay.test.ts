import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearResolvedArenaConfigs } from '../../../core/constants';
import type { PartnerSupport } from '../../../core/partners/partner';
import type { PlayerInput } from '../../../core/playerInput';
import { ReplayRecorder, type ReplayRecorderData } from '../../../core/ReplayRecorder';
import { mulberry32 } from '../../../core/rng';
import type { SimulationEngine } from '../../../core/SimulationEngine';
import { canonical, fnv1a } from '../../../test/helpers/canonicalDigest';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../types/inventory';
import { createDefaultStats } from '../../../types/playerState';
import type { MechanicsConfig } from '../../../types/simulation';
import { encounterModuleForKind } from '../../modules';
import { RAID_SCALE_KEY } from '../../raidScale';
import { createSimulationEngineForNewRun, reconstructReplayPrefix } from '../../simulationEngineFactory';
import type { XarpusPhase } from '../commands';
import { XARPUS_FEEDING_ID, XARPUS_ID, XARPUS_KIND } from '../constants';
import { XARPUS_START_KEY } from '../controls';
import { XARPUS_MAX_PARTNERS, xarpusPartnerStart } from '../players';

/** A recorded team fight plays on from any tick, whatever its partners do: these wander, in place of a real role. */

const WHIP = 4151;

/** A takeover asks the catalog for a partner version, which it has once real roles are registered. */
vi.mock('../../catalog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../catalog')>();
  return { ...actual, encounterPartnerVersion: (kind: string) => actual.encounterPartnerVersion(kind) ?? 1 };
});

/** Walks the room and attacks, each choice drawn from all it was ever shown. */
function createWanderer() {
  let memory = '';
  let tile = '';
  return {
    observe({ state, self }: Parameters<ReturnType<PartnerSupport['roles'][number]['create']>['observe']>[0]): void {
      const others = state.partners?.map(({ id, hp, position }) => [id, hp, position]);
      memory = fnv1a(memory + canonical([state.currentTick, state.playerPosition, others, self.walkTarget]));
      tile = String(self.actor.position);
    },
    decide(): readonly PlayerInput[] {
      const random = mulberry32(Number.parseInt(fnv1a(memory + tile), 16));
      const roll = random();
      if (roll < 0.3) return [{ kind: 'walk', to: [27 + Math.floor(random() * 15), 28 + Math.floor(random() * 15)] }];
      return roll < 0.5 ? [{ kind: 'action', action: { type: 'attackTarget', targetId: XARPUS_ID } }] : [];
    },
  };
}

const support: PartnerSupport = {
  kind: XARPUS_KIND,
  maxPartners: XARPUS_MAX_PARTNERS,
  roles: [
    {
      id: 'wanderer',
      label: 'Wanderer',
      loadout: {
        equipment: { weapon: WHIP },
        inventory: createEmptyInventory(),
        supplies: createEmptyCombatSupplies(),
      },
      params: {},
      options: {},
      create: createWanderer,
    },
  ],
};

const module = encounterModuleForKind(XARPUS_KIND);
const offered = module?.partners;

beforeEach(() => {
  clearResolvedArenaConfigs();
  // A new run draws its encounter's seed here.
  vi.spyOn(Math, 'random').mockImplementation(mulberry32(0x01a5eed));
  Object.defineProperty(module, 'partners', {
    value: { support, startTile: xarpusPartnerStart },
    configurable: true,
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  clearResolvedArenaConfigs();
  Object.defineProperty(module, 'partners', { value: offered, configurable: true });
});

function newRun(partners: number, mechanics: Partial<MechanicsConfig>): SimulationEngine {
  return createSimulationEngineForNewRun({
    encounterConfig: { kind: XARPUS_KIND, mechanics: { infiniteHealth: true, ...mechanics } },
    enableIntro: false,
    stats: createDefaultStats(),
    inventory: createEmptyInventory(),
    equipment: {},
    combatSupplies: createEmptyCombatSupplies(),
    attackStylePerCategory: {},
    combatSeed: 0x1234abcd,
    partners: Array.from({ length: partners }, (_, index) => ({ slot: index + 1, roleId: 'wanderer' })),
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

const feedingHp = (engine: SimulationEngine) => engine['worldState'].getNpc(XARPUS_FEEDING_ID)?.vitals.hp;
const maxHp = (engine: SimulationEngine) => engine['worldState'].getNpc(XARPUS_ID)?.vitals.maxHp;

describe('a recorded Xarpus fight with four partners', () => {
  const TICKS = 160;
  /** How long a takeover is played on: its state is compared whole, and a wanderer that forgot anything it saw chooses otherwise at once. */
  const PLAYED_ON = 40;

  it.each<XarpusPhase>(['base', 'enrage'])('is taken over exactly, from %s', (phase) => {
    const engine = newRun(4, { [XARPUS_START_KEY]: phase });
    const recorder = record(engine);
    const trace = playOn(engine, TICKS, recorder);
    // It was a fight: it reached the partners.
    const struck = engine.getDamageHistory().filter(({ targetId }) => targetId.startsWith('partner:'));
    expect(new Set(struck.map(({ targetId }) => targetId)).size).toBe(4);

    for (const handoff of [0, 5, 17, 60, 121]) {
      const until = Math.min(handoff + PLAYED_ON, TICKS);
      const continued = playOn(takeOver(recorder.exportData(), handoff), until);
      expect(
        continued.findIndex((line, index) => line !== trace[handoff + index]),
        `from tick ${handoff}`,
      ).toBe(-1);
      expect(continued).toHaveLength(until - handoff);
    }
  });

  it('is taken over exactly after a phase jump', () => {
    const engine = newRun(4, {});
    const recorder = record(engine);
    const trace = playOn(engine, 40, recorder);
    const jump = { encounter: 'xarpus', type: 'jump-to-phase', phase: 'enrage' } as const;
    recorder.recordAction({ type: 'encounterCommand', command: jump });
    engine.applyAction({ type: 'encounterCommand', command: jump });
    trace.push(...playOn(engine, 90, recorder));
    expect(maxHp(engine)).toBe(5000);
    // The jump is played on tick 41.
    for (const handoff of [41, 45, 70]) {
      expect(playOn(takeOver(recorder.exportData(), handoff), 90)).toEqual(trace.slice(handoff));
    }
  });

  it('restarts as the same party and the same fight', () => {
    const engine = newRun(4, {});
    const first = playOn(engine, 80);
    engine.reset(undefined, engine.getRunConfig());
    expect(feedingHp(engine)).toBe(5000);
    expect(playOn(engine, 80)).toEqual(first);
  });
});

describe('when a raid scale takes hold at Xarpus', () => {
  const at = (scale?: number) => (scale === undefined ? {} : { [RAID_SCALE_KEY]: String(scale) });
  const mechanics = (scale?: number) => ({ infiniteHealth: true, ...at(scale) });

  it('is at once before the first tick, and at the restart after it', () => {
    const engine = newRun(0, {});
    engine.setMechanicsConfig(mechanics(5));
    expect(feedingHp(engine)).toBe(5000);
    engine.setMechanicsConfig(mechanics());
    expect(feedingHp(engine)).toBe(3750);
    playOn(engine, 3);
    engine.setMechanicsConfig(mechanics(4));
    playOn(engine, 10);
    expect(maxHp(engine)).toBe(3750);
    engine.reset();
    expect(feedingHp(engine)).toBe(4375);
  });

  it.each([
    { partners: 0, scale: 5, hp: 5000 },
    { partners: 1, scale: 4, hp: 4375 },
    { partners: 3, scale: undefined, hp: 4375 },
  ])('is kept by a takeover, over the viewer’s own: $partners partners at $scale', ({ partners, scale, hp }) => {
    const engine = newRun(partners, at(scale));
    const recorder = record(engine);
    playOn(engine, 50, recorder);
    for (const tick of [1, 30]) {
      const rebuilt = takeOver(recorder.exportData(), tick);
      rebuilt.setMechanicsConfig(mechanics(partners === 0 ? 1 : 5));
      playOn(rebuilt, 50);
      expect(maxHp(rebuilt)).toBe(hp);
      expect(rebuilt.getState().npcs).toEqual(engine.getState().npcs);
      // The next run is the viewer's own.
      rebuilt.reset();
      expect(feedingHp(rebuilt)).toBe(partners === 0 ? 3750 : 5000);
    }
  });
});
