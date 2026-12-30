import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearResolvedArenaConfigs } from '../../../core/constants';
import type { PartnerSupport } from '../../../core/partners/partner';
import type { PlayerInput } from '../../../core/playerInput';
import { ReplayRecorder, type ReplayRecorderData } from '../../../core/ReplayRecorder';
import { mulberry32 } from '../../../core/rng';
import type { SimulationEngine } from '../../../core/SimulationEngine';
import { VIAL_OF_WATER_ITEM_ID } from '../../../data/itemIds';
import {
  OLM_FIRE_WALL_ACTOR_PREFIX,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
} from '../../../npcs/olm/constants';
import { canonical, fnv1a } from '../../../test/helpers/canonicalDigest';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../types/inventory';
import { createDefaultStats } from '../../../types/playerState';
import { PrayerType } from '../../../types/simulation';
import { encounterModuleForKind } from '../../modules';
import { createSimulationEngineForNewRun, reconstructReplayPrefix } from '../../simulationEngineFactory';
import { GREAT_OLM_KIND, OLM_BARRIER_KEY, type OlmPhase } from '../constants';
import { OLM_MAX_PARTNERS, olmPartnerStart } from '../players';
import { restoreArenaGlobalsAfterEach } from './olmTestHelpers';

/** A recorded team fight plays on from any tick, whatever its partners do: these wander, in place of Olm's own roles. */

const WHIP = 4151;
const act = (action: Extract<PlayerInput, { kind: 'action' }>['action']): PlayerInput => ({ kind: 'action', action });

/** Wanders the room, prays, fights the hands and douses, each choice drawn from all it was ever shown. */
function createWanderer() {
  let memory = '';
  let last: Parameters<ReturnType<PartnerSupport['roles'][number]['create']>['observe']>[0] | null = null;
  return {
    observe(tick: NonNullable<typeof last>): void {
      const { state, self } = tick;
      const others = state.partners?.map(({ id, hp, position }) => [id, hp, position]);
      memory = fnv1a(memory + canonical([state.currentTick, state.playerPosition, others, self.walkTarget]));
      last = tick;
    },
    decide(): readonly PlayerInput[] {
      if (last === null) return [];
      const random = mulberry32(Number.parseInt(memory, 16));
      const [, y] = last.self.actor.position;
      if (y < 34) return random() < 0.2 ? [act({ type: 'locInteraction', key: OLM_BARRIER_KEY })] : [];
      const roll = random();
      if (roll < 0.15) {
        return [{ kind: 'walk', to: [28 + Math.floor(random() * 10), 36 + Math.floor(random() * 16)] }];
      }
      if (roll < 0.25) return [act({ type: 'protectionPrayer', prayer: PrayerType.ProtectMagic })];
      const fire = last.state.npcs.find(({ id, alive }) => alive && id.startsWith(OLM_FIRE_WALL_ACTOR_PREFIX));
      if (roll < 0.35 && fire) return [act({ type: 'npcInteraction', targetId: fire.id })];
      const hand = roll < 0.42 ? OLM_LEFT_CLAW_ACTOR_ID : OLM_RIGHT_CLAW_ACTOR_ID;
      return roll < 0.5 ? [act({ type: 'attackTarget', targetId: hand })] : [];
    },
  };
}

const support: PartnerSupport = {
  kind: GREAT_OLM_KIND,
  maxPartners: OLM_MAX_PARTNERS,
  roles: [
    {
      id: 'wanderer',
      label: 'Wanderer',
      loadout: {
        equipment: { weapon: WHIP },
        inventory: createEmptyInventory().map((_, slot) => (slot < 6 ? { id: VIAL_OF_WATER_ITEM_ID } : null)),
        supplies: createEmptyCombatSupplies(),
      },
      params: {},
      options: {},
      create: createWanderer,
    },
  ],
};

const module = encounterModuleForKind(GREAT_OLM_KIND);
const offered = module?.partners;

restoreArenaGlobalsAfterEach();
beforeEach(() => {
  clearResolvedArenaConfigs();
  // A new run draws its encounter's seed here.
  vi.spyOn(Math, 'random').mockImplementation(mulberry32(0x01a5eed));
  Object.defineProperty(module, 'partners', {
    value: { support, startTile: olmPartnerStart },
    configurable: true,
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(module, 'partners', { value: offered, configurable: true });
});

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
      events: engine.getLastTickEvents(),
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

const TICKS = 130;

describe('a recorded Great Olm team fight', () => {
  // In the thick of it, and at the barrier. `partnerReplay.test.ts` hands a fight over on every tick.
  it.each<{ phase: OlmPhase; element: string; handoffs: readonly number[] }>([
    { phase: 1, element: 'acid', handoffs: [5, 90] },
    { phase: 2, element: 'flame', handoffs: [90] },
    { phase: 3, element: 'random', handoffs: [90] },
    { phase: 'head', element: 'random', handoffs: [90] },
  ])('is taken over exactly, from phase $phase', ({ phase, element, handoffs }) => {
    const engine = createSimulationEngineForNewRun({
      encounterConfig: {
        kind: GREAT_OLM_KIND,
        mechanics: { infiniteHealth: true, olmStartPhase: String(phase), olmElement: element },
      },
      enableIntro: false,
      stats: createDefaultStats(),
      inventory: createEmptyInventory(),
      equipment: { weapon: WHIP },
      combatSupplies: createEmptyCombatSupplies(),
      attackStylePerCategory: {},
      combatSeed: 0x1234abcd,
      partners: [1, 2, 3].map((slot) => ({ slot, roleId: 'wanderer' })),
    });
    const recorder = new ReplayRecorder();
    recorder.startRun(engine.getRunConfig());
    recorder.recordFrame(0, engine.playerPosition, engine.getState(), []);
    const trace = playOn(engine, TICKS, recorder);
    // It was a fight: it reached the partners.
    const struck = new Set(engine.getDamageHistory().map(({ targetId }) => targetId));
    expect([...struck]).toEqual(expect.arrayContaining(['partner:1', 'partner:2', 'partner:3']));

    const data = JSON.parse(JSON.stringify(recorder.exportData())) as ReplayRecorderData;
    for (const handoff of handoffs) {
      const loaded = new ReplayRecorder();
      loaded.load(data);
      const config = loaded.getRunConfig();
      if (config === null) throw new Error('Expected a run config');
      const rebuilt = reconstructReplayPrefix(config, loaded.getReconstructionFrames(), handoff, null);
      if (rebuilt === null) throw new Error(`Expected a takeover on tick ${handoff}`);
      rebuilt.releaseReplayTakeoverLimits();
      // As the app does: the rebuild leaves the arena as it found it.
      rebuilt.reapplyArenaConfig();
      const continued = playOn(rebuilt, TICKS);
      expect(
        continued.findIndex((line, index) => line !== trace[handoff + index]),
        `from tick ${handoff}`,
      ).toBe(-1);
      expect(continued).toHaveLength(TICKS - handoff);
    }
  });
});
