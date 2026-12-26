import { beforeEach, describe, expect, it } from 'vitest';
import { clearResolvedArenaConfigs } from '../../../core/constants';
import { mulberry32 } from '../../../core/rng';
import { type EngineAction, SimulationEngine } from '../../../core/SimulationEngine';
import { RUNE } from '../../../data/spellRunes';
import {
  OLM_FIRE_WALL_ACTOR_PREFIX,
  OLM_HEAD_ACTOR_ID,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
} from '../../../npcs/olm/constants';
import { characterizeRun, type RecordedInput } from '../../../test/helpers/runCharacterization';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../types/inventory';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../../types/simulation';
import { GREAT_OLM_DEBUG_ACTIONS } from '../commands';
import { OLM_ARENA_PLAYER_START, OLM_ARENA_RECT, OLM_BARRIER_KEY, OLM_PLAYER_START } from '../constants';
import { GreatOlmEncounter } from '../GreatOlmEncounter';
import { SOLO_OLM_CHARACTERIZATIONS } from './fixtures/soloOlmCharacterizations';
import { createOlmTestObjTypeLoader, restoreArenaGlobalsAfterEach } from './olmTestHelpers';

/**
 * What a solo Great Olm does, pinned whole over every phase, element and wall: state, damage, every event in
 * order, the log and the rolls (`characterizeRun`). The team version shares every mechanic with it, and must
 * leave all of it alone. These are not replay baselines: a deliberate change to solo updates them, once the diff
 * is understood.
 */

restoreArenaGlobalsAfterEach();
beforeEach(() => clearResolvedArenaConfigs());

const LANCE = 22978;
const SANG = 22323;
const TWISTED_BOW = 20997;
const DRAGON_ARROW = 11212;
const WATERING_CAN = 5340;
const SHARK = 385;
const KIT = [LANCE, SANG, TWISTED_BOW, SHARK, SHARK, SHARK, 3024, 3024, 6685, 20996, WATERING_CAN];
const WEAPONS: ReadonlySet<number> = new Set([LANCE, SANG, TWISTED_BOW]);
const PRAYERS = [PrayerType.ProtectMagic, PrayerType.ProtectRange, PrayerType.ProtectMelee];
const PARTS: readonly string[] = [OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID];

interface SoloRun {
  readonly mechanics: Partial<MechanicsConfig>;
  readonly ticks: number;
  /** Starts outside the barrier, and passes it. */
  readonly atBarrier?: true;
  /** Presses the practice triggers too. */
  readonly triggers?: true;
  /** Every so many ticks each part standing is left on a few Hitpoints, so that phases go by. */
  readonly weakenEvery?: number;
}

const P1 = { olmStartPhase: '1', infiniteHealth: true, infinitePrayer: true };
const RUNS: Readonly<Record<string, SoloRun>> = {
  'acid from the barrier': {
    mechanics: { ...P1, olmSide: 'east', olmElement: 'acid' },
    ticks: 260,
    atBarrier: true,
  },
  'flame on the west wall': { mechanics: { ...P1, olmSide: 'west', olmElement: 'flame' }, ticks: 260 },
  'crystal on the east wall': { mechanics: { ...P1, olmSide: 'east', olmElement: 'crystal' }, ticks: 260 },
  'the empowered phase': { mechanics: { infiniteHealth: true, olmStartPhase: '3', olmSide: 'west' }, ticks: 360 },
  'the Head Phase': { mechanics: { infiniteHealth: true, olmStartPhase: 'head', olmSide: 'east' }, ticks: 260 },
  'a whole fight': {
    mechanics: { infiniteHealth: true, infinitePrayer: true, olmSide: 'random', olmElement: 'random' },
    ticks: 900,
    atBarrier: true,
    weakenEvery: 45,
  },
  'the mage hand dead, practice triggers': {
    mechanics: { ...P1, olmSide: 'east', olmElement: 'flame', olmMageHandDead: true },
    ticks: 260,
    triggers: true,
  },
  'a mortal': { mechanics: { olmStartPhase: '3', olmSide: 'east' }, ticks: 260 },
  'no special attacks': { mechanics: { ...P1, olmSide: 'east', olmSpecials: false }, ticks: 160 },
};

/** The same clicks for the same seed, over everything a player does in the room. */
function olmHand(seed: number, run: SoloRun): (tick: number, engine: SimulationEngine) => RecordedInput {
  const random = mulberry32(seed);
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)];
  const between = (min: number, max: number): number => min + Math.floor(random() * (max - min + 1));
  return (tick, engine) => {
    if (run.atBarrier && tick === 2) return { actions: [{ type: 'locInteraction', key: OLM_BARRIER_KEY }] };
    if (run.atBarrier && tick < 12) return {};
    const state = engine.getState();
    const actions: EngineAction[] = [];
    if (run.weakenEvery !== undefined && tick % run.weakenEvery === 0) {
      for (const id of PARTS) {
        const part = engine['worldState'].getNpc(id);
        if (part?.alive) part.vitals.hp = Math.min(part.vitals.hp, 5);
      }
    }
    if (random() < 0.2) actions.push({ type: 'protectionPrayer', prayer: pick(PRAYERS) });
    if (random() < 0.05) actions.push({ type: 'offensivePrayer', prayer: pick([PrayerType.Piety, PrayerType.Rigour]) });
    if (random() < 0.15) {
      const inventoryIndex = between(0, KIT.length - 1);
      const item = state.inventory[inventoryIndex];
      if (item && WEAPONS.has(item.id)) {
        actions.push({ type: 'equipFromInventory', inventoryIndex, itemId: item.id, slot: 'weapon' });
      } else if (item && item.id !== WATERING_CAN) actions.push({ type: 'itemAction', inventoryIndex });
    }
    if (run.triggers && random() < 0.1) {
      actions.push({ type: 'encounterCommand', command: pick(GREAT_OLM_DEBUG_ACTIONS).command });
    }
    if (random() < 0.15) {
      const { minX, maxX, minY, maxY } = OLM_ARENA_RECT;
      return { walk: [between(minX, maxX), between(minY, maxY)] as Coordinate, actions };
    }
    const fires = state.npcs.filter(({ id, alive }) => alive && id.startsWith(OLM_FIRE_WALL_ACTOR_PREFIX));
    const parts = state.npcs.filter(({ id, alive }) => alive && PARTS.includes(id));
    if (fires.length > 0 && random() < 0.2) actions.push({ type: 'npcInteraction', targetId: pick(fires).id });
    else if (parts.length > 0 && random() < 0.5) actions.push({ type: 'attackTarget', targetId: pick(parts).id });
    return { actions };
  };
}

function soloEngine(run: SoloRun): SimulationEngine {
  const inventory = createEmptyInventory();
  for (const [slot, id] of KIT.entries()) inventory[slot] = { id };
  const engine = new SimulationEngine({
    encounter: new GreatOlmEncounter(0x01a5eed),
    startPos: [...(run.atBarrier ? OLM_PLAYER_START : OLM_ARENA_PLAYER_START)],
    objTypeLoader: createOlmTestObjTypeLoader(),
    mechanics: run.mechanics,
    initialInventory: inventory,
    combatSeed: 0xc0ffee,
  });
  engine.setEquipment({ weapon: 27275, head: 21018, body: 21021, legs: 21024, amulet: 12002 });
  engine.setCombatSupplies({
    ...createEmptyCombatSupplies(),
    equippedAmmo: { id: DRAGON_ARROW },
    runePouch: { kind: 'standard', slots: [{ id: RUNE.air }, { id: RUNE.water }, { id: RUNE.mind }] },
  });
  return engine;
}

describe('a solo Great Olm', () => {
  it.each(Object.entries(RUNS))('%s', (name, run) => {
    const { summary } = characterizeRun(soloEngine(run), run.ticks, olmHand(0x5e1f, run));
    expect(summary).toEqual(SOLO_OLM_CHARACTERIZATIONS[name]);
  });
});
