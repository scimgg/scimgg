/**
 * The two Doom of Mokhaiotl sets, the Wiki's Max Ranged and Budget tabs, played on delve 8 with the
 * pinned cache's real item stats: the worn weapon and ammunition hurt him from the arrival tile, each
 * punish weapon ends a melee charge, and every switch the tabs carry attacks. The cache-free suites
 * use a fixture loadout; this one uses the presets the configurer offers, as `npm run setup` leaves them.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { isDoomSnapshot } from '../../../core/encounters/snapshot';
import type { SimulationEngine } from '../../../core/SimulationEngine';
import { EQUIPMENT_PRESETS } from '../../../data/playerPresets';
import type { ObjTypeLoader } from '../../../rs/config/objtype/ObjTypeLoader';
import { loadCacheLoaders, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../test/helpers/real-cache';
import { createDefaultStats } from '../../../types/playerState';
import { PrayerType } from '../../../types/simulation';
import { createSimulationEngineForNewRun } from '../../simulationEngineFactory';
import { DOOM_BOSS_ID } from '../constants';
import { DOOM_ATTACKS_KEY } from '../controls';
import type { DoomPublicState } from '../snapshot';
import { restoreArenaAfterEach, SAFE } from './doomTestKit';

restoreArenaAfterEach();

type Loadout = 'max_tbow' | 'budget_scorching_bow';

function doom(engine: SimulationEngine): DoomPublicState {
  const snapshot = engine.getEncounterSnapshot();
  if (!isDoomSnapshot(snapshot)) throw new TypeError('Not a Doom run');
  return snapshot.state;
}

const bossHp = (engine: SimulationEngine) => engine.getState().npcs.find((npc) => npc.id === DOOM_BOSS_ID)?.hp ?? 0;

describe.skipIf(skipWithoutRealCache('pinned'))('the Doom sets on delve 8 (pinned cache)', () => {
  let objTypeLoader: ObjTypeLoader;
  beforeAll(async () => {
    ({ objTypeLoader } = await loadCacheLoaders('pinned'));
  }, REAL_CACHE_TEST_TIMEOUT_MS);

  function newRun(loadout: Loadout, attacks: boolean, combatSeed = 0x10ad): SimulationEngine {
    const preset = EQUIPMENT_PRESETS.doom![loadout]!;
    return createSimulationEngineForNewRun({
      // A clean floor: acid underfoot would take rolls from the stream the weapons' own hits are drawn from.
      encounterConfig: { kind: 'doom', mechanics: { ...SAFE, [DOOM_ATTACKS_KEY]: attacks } },
      objTypeLoader,
      enableIntro: false,
      stats: createDefaultStats(),
      inventory: preset.inventory,
      equipment: preset.equipment,
      combatSupplies: preset.supplies!,
      attackStylePerCategory: {},
      combatSeed,
    });
  }

  function toFight(engine: SimulationEngine): void {
    for (let tick = 0; tick < 12 && doom(engine).stage !== 'fight'; tick++)
      engine.advanceTick(engine.getState().playerPosition);
    expect(doom(engine).stage).toBe('fight');
  }

  /** Equips the carried `item` from its inventory slot, as the equipment panel does. */
  function wield(engine: SimulationEngine, item: number): number {
    const slot = engine.getState().inventory.findIndex((entry) => entry?.id === item);
    expect(slot, `item ${item} is carried`).toBeGreaterThanOrEqual(0);
    const equipSlot = engine.getItemEquipSlot(item);
    expect(equipSlot, `item ${item}`).not.toBeNull();
    engine.applyAction({ type: 'equipFromInventory', inventoryIndex: slot, itemId: item, slot: equipSlot! });
    return item;
  }

  /** Damage dealt to him in `ticks` from where the player stands, with whatever is wielded. */
  function damageIn(engine: SimulationEngine, ticks: number): number {
    const before = bossHp(engine);
    engine.applyAction({ type: 'attackTarget', targetId: DOOM_BOSS_ID });
    for (let tick = 0; tick < ticks; tick++) engine.advanceTick(engine.getState().playerPosition);
    return before - bossHp(engine);
  }

  it.each([
    'max_tbow',
    'budget_scorching_bow',
  ] as const)('%s: the worn weapon hurts him from the arrival tile', (loadout) => {
    const engine = newRun(loadout, false);
    toFight(engine);
    expect(damageIn(engine, 20)).toBeGreaterThan(0);
  });

  it.each([
    ['max_tbow', 26374, 'Zaryte crossbow, ruby bolts (e) from the quiver'],
    ['max_tbow', 29591, 'Scorching bow'],
    ['max_tbow', 29594, 'Purging staff, autocasting Superior Demonbane'],
    ['max_tbow', 29589, 'Emberlight'],
    ['budget_scorching_bow', 12926, 'Toxic blowpipe'],
    ['budget_scorching_bow', 29594, 'Purging staff, autocasting Superior Demonbane'],
    ['budget_scorching_bow', 29589, 'Emberlight'],
  ] as const)('%s: the switch (item %i) attacks (%s)', (loadout, item, _weapon) => {
    const engine = newRun(loadout, false);
    toFight(engine);
    wield(engine, item);
    expect(damageIn(engine, 24)).toBeGreaterThan(0);
  });

  it.each([
    ['max_tbow', 22325, 'Scythe of Vitur'],
    ['max_tbow', 29796, 'Noxious halberd'],
    ['budget_scorching_bow', 23987, 'Crystal halberd'],
  ] as const)('%s: the punish weapon (item %i) ends a melee charge before it fires (%s)', (loadout, item, _weapon) => {
    for (let seed = 1; seed <= 40; seed++) {
      const engine = newRun(loadout, true, seed);
      toFight(engine);
      engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectRange });
      for (let tick = 0; tick < 80 && doom(engine).charge?.kind !== 'melee'; tick++) {
        engine.advanceTick(engine.getState().playerPosition);
      }
      const charge = doom(engine).charge;
      if (charge?.kind !== 'melee') continue;
      wield(engine, item);
      engine.applyAction({ type: 'attackTarget', targetId: DOOM_BOSS_ID });
      for (let tick = 0; tick < 12 && doom(engine).charge !== null; tick++) {
        engine.advanceTick(engine.getState().playerPosition);
      }
      expect(doom(engine).charge).toBeNull();
      expect(engine.currentTick).toBeLessThan(charge.fireTick);
      return;
    }
    throw new Error('No melee charge came in 40 runs');
  });
});
