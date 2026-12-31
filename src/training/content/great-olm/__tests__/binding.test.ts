// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { isEncounterVisualEvent } from '../../../../core/events/encounterVisual';
import type { GameEvent } from '../../../../core/events/types';
import { EQUIPMENT_PRESETS } from '../../../../data/playerPresets';
import {
  OLM_CLAW_SPECIAL_EVENT,
  OLM_CRYSTAL_BURST_EVENT,
  OLM_PORTAL_WARP_EVENT,
} from '../../../../encounters/greatOlm/constants';
import { OLM_SPOTANIMS } from '../../../../npcs/olm/constants';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { PrayerType } from '../../../../types/simulation';
import { itemStatsAvailable, loadItemStats, plainEngineFor, saveArena } from '../../../__tests__/testEngine';
import { TrainingDriver } from '../../../driver';
import type { CycleContext, Sample, Situation, Tech, TickInput } from '../../../model';
import { retainSample } from '../../../sample';
import { beforeTick, walkTo } from '../../../tech';
import {
  attackPart,
  attackReach,
  clawSpecial,
  clawSpecialHazard,
  DRILL_START,
  HEAD_FACING,
  handDefeated,
  headAttacked,
  headAttackHazard,
  headFacing,
  headTurned,
  methodLoadout,
  OLM_PART_IDS,
  type OlmDrillCommand,
  olm,
  olmState,
  partClickable,
  playerAttack,
  wallOf,
} from '../binding';
import { standardTile } from '../standardTiles';
import { standsOn } from './olmProof';

/**
 * The Great Olm binding on the engine the app plays, with the game's item stats: what its setups
 * open on, the ticks the lessons anchor on, and what each fact reader sees in a natural fight.
 */

const WITH_ITEM_STATS = itemStatsAvailable();
let itemStats: ObjTypeLoader | null = null;
beforeAll(async () => {
  if (WITH_ITEM_STATS) itemStats = await loadItemStats();
}, REAL_CACHE_TEST_TIMEOUT_MS);
let restoreArena = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => restoreArena());

const MAGE_SEED = 3002;
const MELEE_SEED = 4101;

/**
 * `situation` from tick zero, its own prefix and seek included, then `inputs` (by absolute tick,
 * after the seek) through `through`: every committed sample from the seek's last, retained.
 */
function play(situation: Situation, inputs: readonly TickInput[], through: number, stats = itemStats): Sample[] {
  const lesson = { id: 'olm-binding', situation } as unknown as Tech;
  const driver = new TrainingDriver(plainEngineFor(lesson, stats));
  const samples = [retainSample(driver.applySituation(lesson).sample)];
  for (let tick = situation.throughTick + 1; tick <= through; tick++) {
    for (const input of inputs) if (input.beforeTick === tick) driver.apply(input.input);
    const sample = driver.advance();
    if (sample === null) break;
    samples.push(retainSample(sample));
  }
  return samples;
}

const at = (samples: readonly Sample[], tick: number): Sample => {
  const sample = samples.find((each) => each.tick === tick);
  if (sample === undefined) throw new Error(`no sample of tick ${tick}`);
  return sample;
};
const ticksWhere = (samples: readonly Sample[], test: (sample: Sample) => boolean) =>
  samples.filter(test).map((sample) => sample.tick);

describe('the method loadouts', () => {
  const PRESET = EQUIPMENT_PRESETS.great_olm.max_sang_tbow;
  const ids = (loadout: ReturnType<typeof methodLoadout>) => [
    ...Object.values(loadout.equipment),
    ...loadout.inventory.flatMap((item) => (item === null ? [] : [item.id])),
  ];

  it("wears each method's switch from the preset, every displaced piece in the inventory", () => {
    const mage = methodLoadout('mage');
    expect(mage.equipment).toEqual({
      ...PRESET.equipment,
      weapon: 22323,
      shield: 27251,
      head: 21018,
      body: 21021,
      legs: 21024,
      hands: 31106,
      cape: 21791,
      amulet: 12002,
    });
    const melee = methodLoadout('melee');
    expect(melee.equipment).toEqual({ ...PRESET.equipment, weapon: 22978, shield: 22322 });
    for (const loadout of [mage, melee]) {
      expect(loadout.inventory).toHaveLength(PRESET.inventory.length);
      // The same items as the preset, each in one place.
      const preset = [
        ...Object.values(PRESET.equipment),
        ...PRESET.inventory.flatMap((item) => (item === null ? [] : [item.id])),
      ];
      expect(ids(loadout).sort()).toEqual(preset.sort());
      expect(loadout.inventory.some((item) => item?.id === 21003)).toBe(true);
    }
  });
});

describe('the Shadow method loadout', () => {
  it("wears the Shadow and the mage gear from its own preset, with the thrall's book and runes carried", () => {
    const preset = EQUIPMENT_PRESETS.great_olm.max_shadow_tbow;
    const { equipment, inventory } = methodLoadout('shadow');
    expect(equipment).toMatchObject({ weapon: 27275, head: 21018, body: 21021, legs: 21024, amulet: 12002 });
    expect(equipment.shield).toBeUndefined();
    const all = (worn: object, carried: typeof inventory) =>
      [...Object.values(worn), ...carried.flatMap((item) => (item === null ? [] : [item.id]))].sort();
    expect(all(equipment, inventory)).toEqual(all(preset.equipment, preset.inventory));
    expect(inventory.some((item) => item?.id === 25818)).toBe(true);
    const { baseline } = olm.methodSituation({ wall: 'west', style: 'shadow', seed: 1, throughTick: 1 });
    expect(baseline.supplies).toEqual(preset.supplies);
    expect(baseline.supplies?.spellbook).toBe('arceuus');
  });
});

describe('the situations', () => {
  it('pin every seed and refuse a seek too short for the prayers', () => {
    const mage = olm.methodSituation({ wall: 'east', style: 'mage', seed: MAGE_SEED, throughTick: 3 });
    expect(mage.baseline.seeds).toEqual({ encounterSeed: MAGE_SEED });
    expect(mage.baseline.combatSeed).toBe(MAGE_SEED);
    expect(mage.baseline.reliesOnItemStats).toBe(true);
    expect(mage.baseline.mechanics).toMatchObject({
      olmStartPhase: '1',
      olmSide: 'east',
      olmElement: 'acid',
      olmAttacks: true,
      olmSpecials: true,
      olmMageHandDead: false,
      olmShowFov: false,
      infiniteHealth: true,
      infinitePrayer: true,
      infiniteStamina: true,
    });
    expect(mage.baseline.attackStylePerCategory).toEqual({ powered_staff: 0 });
    const melee = olm.methodSituation({
      wall: 'west',
      style: 'melee',
      seed: 1,
      combatSeed: 2,
      throughTick: 1,
      fov: true,
    });
    expect(melee.baseline.mechanics).toMatchObject({ olmSide: 'west', olmMageHandDead: true, olmShowFov: true });
    expect(melee.baseline.combatSeed).toBe(2);
    expect(melee.baseline.start).toEqual([28, 50]);
    expect(melee.baseline.attackStylePerCategory).toEqual({ spear: 0 });
    expect(() => olm.methodSituation({ wall: 'east', style: 'mage', seed: 1, throughTick: 0 })).toThrow(/tick 1/);

    const drill = olm.drillSituation({
      openingCommands: [{ encounter: 'great_olm', type: 'trigger-portal' }],
      seed: 42,
    });
    expect(drill.baseline.mechanics).toMatchObject({
      olmStartPhase: '2',
      olmSide: 'east',
      olmAttacks: false,
      olmSpecials: false,
    });
    expect(drill.baseline.reliesOnItemStats).toBeUndefined();
    expect(drill.throughTick).toBe(0);
  });
});

describe.skipIf(!WITH_ITEM_STATS)('the method situations on the engine, with the game item stats', () => {
  for (const wall of ['east', 'west'] as const) {
    describe(`${wall} wall`, () => {
      it(
        'opens the mage method on Pinky in P1: the hands clickable on tick 7, the head turning toward the melee hand on tick 8',
        () => {
          const samples = play(olm.methodSituation({ wall, style: 'mage', seed: MAGE_SEED, throughTick: 1 }), [], 24);
          const first = at(samples, 1);
          expect(wallOf(first)).toBe(wall);
          expect(olmState(first)?.phase).toBe(1);
          expect(first.state.playerPosition).toEqual(standardTile(wall, 'Pinky'));
          expect(standsOn(first, 'Pinky')).toBe(true);
          expect(first.state.activePrayer).toBe(PrayerType.ProtectMagic);
          expect(first.state.boostPrayers).toContain(PrayerType.Augury);
          for (const part of ['mage', 'melee', 'head'] as const) {
            expect(ticksWhere(samples, (sample) => partClickable(sample, part))[0], part).toBe(7);
            expect(olm.partBecomesClickable(part, 10).matches(at(samples, 7)), part).toBe(true);
            expect(olm.partBecomesClickable(part, 10).matches(at(samples, 8)), part).toBe(false);
          }
          expect(ticksWhere(samples, (sample) => headTurned(sample) !== null)[0]).toBe(8);
          expect(headTurned(at(samples, 8))).toEqual({ from: 'MIDDLE', to: 'RIGHT' });
          expect(HEAD_FACING[headFacing(at(samples, 8))!].side).toBe('melee');
          // Left on Pinky, Olm attacks from his next auto on and the claw casts its first special.
          expect(ticksWhere(samples, headAttacked)).toEqual([12, 16, 24]);
          expect(ticksWhere(samples, (sample) => clawSpecial(sample) !== null)).toEqual([20]);
          expect(at(samples, 20).events.some((event) => event.type === OLM_CLAW_SPECIAL_EVENT)).toBe(true);
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );

      it(
        'turns the head toward the mage hand for a player waiting on Mage Far',
        () => {
          const situation = olm.methodSituation({ wall, style: 'mage', seed: MAGE_SEED, throughTick: 1 });
          const samples = play(situation, [beforeTick(2, walkTo(standardTile(wall, 'Mage Far')))], 9);
          expect(standsOn(at(samples, 7), 'Mage Far')).toBe(true);
          expect(headTurned(at(samples, 8))).toEqual({ from: 'MIDDLE', to: 'LEFT' });
          expect(HEAD_FACING.LEFT.side).toBe('mage');
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );

      it(
        'opens the melee method risen with the mage hand down, the first head action on tick 7',
        () => {
          const samples = play(olm.methodSituation({ wall, style: 'melee', seed: MELEE_SEED, throughTick: 1 }), [], 12);
          const first = at(samples, 1);
          expect(first.state.playerPosition).toEqual(standardTile(wall, 'Pinky'));
          expect(first.state.boostPrayers).toContain(PrayerType.Piety);
          expect(handDefeated(first, 'mage')).toBe(true);
          expect(handDefeated(first, 'melee')).toBe(false);
          expect(partClickable(first, 'mage')).toBe(false);
          expect(partClickable(first, 'melee')).toBe(true);
          expect(ticksWhere(samples, (sample) => headTurned(sample) !== null || headAttacked(sample))[0]).toBe(7);
          expect(headTurned(at(samples, 7))).toEqual({ from: 'MIDDLE', to: 'RIGHT' });
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );
    });
  }

  it(
    'launches a Magic attack at the Right Claw from Pinky, dragged into range, and a lance attack at the Left Claw',
    () => {
      expect(itemStats).not.toBeNull();
      expect(OLM_PART_IDS).toEqual({ mage: 'olm-right-claw', melee: 'olm-left-claw', head: 'olm-head' });
      const mage = play(
        olm.methodSituation({ wall: 'east', style: 'mage', seed: MAGE_SEED, throughTick: 1 }),
        [beforeTick(8, attackPart('mage'))],
        12,
      );
      expect(ticksWhere(mage, (sample) => playerAttack(sample, 'mage', 'magic'))).toEqual([8, 12]);
      expect(ticksWhere(mage, (sample) => playerAttack(sample, 'mage', 'melee'))).toEqual([]);
      expect(at(mage, 7).state.playerPosition).toEqual([37, 38]);
      expect(at(mage, 8).state.playerPosition).toEqual([37, 40]);
      expect(
        at(mage, 8).events.find((event) => event.type === 'attack_started' && event.sourceId === 'player'),
      ).toMatchObject({ weaponId: 22323 });

      const melee = play(
        olm.methodSituation({ wall: 'east', style: 'melee', seed: MELEE_SEED, throughTick: 1 }),
        [beforeTick(2, attackPart('melee'))],
        8,
      );
      expect(ticksWhere(melee, (sample) => playerAttack(sample, 'melee', 'melee'))[0]).toBe(2);
      expect(
        at(melee, 2).events.find((event) => event.type === 'attack_started' && event.sourceId === 'player'),
      ).toMatchObject({ weaponId: 22978 });
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  it(
    "reads an attack's reach and its walk into range as the engine plays them",
    () => {
      const start = standardTile('east', 'Pinky');
      const reachOf = (style: 'mage' | 'melee', hand: 'mage' | 'melee') => {
        const [first] = play(olm.methodSituation({ wall: 'east', style, seed: MAGE_SEED, throughTick: 1 }), [], 1);
        const reach = attackReach(first, hand);
        if (reach === null) throw new Error('the hand is not there');
        return reach;
      };
      // The staff's range 7 falls short of the mage hand from Pinky: the cast pulls the player two tiles in.
      const staff = reachOf('mage', 'mage');
      expect(staff.inReach(start)).toBe(false);
      expect(staff.after(start, 1)).toEqual([37, 40]);
      expect(staff.leavesFrom(start)).toBe(true);
      // The lance swings from beside the melee hand; from Mage Mid / Turn it takes two running ticks, or four walking.
      const lance = reachOf('melee', 'melee');
      const turn = standardTile('east', 'Mage Mid / Turn');
      expect([38, 41, 42].map((y) => lance.inReach([37, y]))).toEqual([true, true, false]);
      expect(lance.leavesFrom(turn)).toBe(false);
      expect(lance.leavesFrom(turn, 2)).toBe(true);
      expect(lance.after(turn, 2)).toEqual(standardTile('east', 'Thumb'));
      expect([3, 4].map((ticks) => lance.leavesFrom(turn, ticks, true))).toEqual([false, true]);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  it(
    "counts Olm's head attacks and claw specials as hazards, except a permitted beat",
    () => {
      const samples = play(
        olm.methodSituation({ wall: 'east', style: 'mage', seed: MAGE_SEED, throughTick: 1 }),
        [],
        20,
      );
      const start = at(samples, 8);
      const cycle = (sample: Sample): CycleContext => ({ start, offset: sample.tick - start.tick });
      const hazard = olm.headAttackHazard();
      const permitted = headAttackHazard({ permitted: [4] });
      expect(ticksWhere(samples, (sample) => hazard.observe(sample, cycle(sample)) !== null)).toEqual([12, 16]);
      expect(ticksWhere(samples, (sample) => permitted.observe(sample, cycle(sample)) !== null)).toEqual([16]);
      expect(ticksWhere(samples, (sample) => clawSpecialHazard.observe(sample, cycle(sample)) !== null)).toEqual([20]);
      // Results lists an avoided hazard by name with "None", so the names say what is unwanted.
      expect([hazard.name, clawSpecialHazard.name]).toEqual(['extra attack from Olm', 'claw special']);
      expect(hazard.observe(at(samples, 12), cycle(at(samples, 12)))).toBe('Olm could see you, so he attacked.');
      expect(clawSpecialHazard.observe(at(samples, 20), cycle(at(samples, 20)))).toBe(
        'Olm could see you, so he used a claw special.',
      );
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );
});

describe('the drill situation on the engine', () => {
  const projectilesOf = (events: readonly GameEvent[]) =>
    events.filter(isEncounterVisualEvent).flatMap((event) => event.projectiles.map((cue) => cue.spotAnimId));
  const graphicsOf = (events: readonly GameEvent[]) =>
    events.filter(isEncounterVisualEvent).flatMap((event) => event.graphics.map((cue) => cue.spotAnimId));
  const drill = (command: OlmDrillCommand) =>
    play(olm.drillSituation({ openingCommands: [command], seed: 42 }), [], 12, null);

  function quietP2(samples: readonly Sample[]) {
    const first = at(samples, 1);
    expect(olmState(first)?.phase).toBe(2);
    expect(wallOf(first)).toBe('east');
    expect(at(samples, 0).state.playerPosition).toEqual(DRILL_START);
    expect(partClickable(first, 'mage') && partClickable(first, 'melee')).toBe(true);
    expect(ticksWhere(samples, (sample) => headAttacked(sample) || headTurned(sample) !== null)).toEqual([]);
    expect(ticksWhere(samples, (sample) => clawSpecial(sample) !== null)).toEqual([]);
  }

  it.each([
    ['magic', OLM_SPOTANIMS.magicSphere, OLM_SPOTANIMS.magicSphereHit],
    ['range', OLM_SPOTANIMS.rangeSphere, OLM_SPOTANIMS.rangeSphereHit],
    ['melee', OLM_SPOTANIMS.meleeSphere, OLM_SPOTANIMS.meleeSphereHit],
  ] as const)('fires a %s Prayer Sphere on tick 1 that hits on tick 7', (sphere, projectile, impact) => {
    const samples = drill({ encounter: 'great_olm', type: 'trigger-prayer-sphere', sphere });
    quietP2(samples);
    expect(ticksWhere(samples, (sample) => projectilesOf(sample.events).includes(projectile))).toEqual([1]);
    expect(ticksWhere(samples, (sample) => graphicsOf(sample.events).includes(impact))).toEqual([7]);
    expect(
      ticksWhere(samples, (sample) => sample.state.damageHistory.some((hit) => hit.source === 'OlmPrayerSphere')),
    ).toEqual([8]);
  });

  it('grows a Crystal Burst under the player on tick 1 that erupts on tick 5', () => {
    const samples = drill({ encounter: 'great_olm', type: 'trigger-crystal-burst' });
    quietP2(samples);
    expect(olmState(at(samples, 1))?.crystalBursts).toEqual([{ x: 33, y: 44, ticksRemaining: 4, erupted: false }]);
    expect(
      ticksWhere(samples, (sample) => sample.events.some((event) => event.type === OLM_CRYSTAL_BURST_EVENT)),
    ).toEqual([5]);
  });

  it('opens a Teleport Portal on tick 3 that warps the player on tick 9', () => {
    const samples = drill({ encounter: 'great_olm', type: 'trigger-portal' });
    quietP2(samples);
    expect(ticksWhere(samples, (sample) => (olmState(sample)?.portals.length ?? 0) > 0)[0]).toBe(3);
    expect(olmState(at(samples, 3))?.portals).toMatchObject([{ x: 29, y: 44 }]);
    expect(
      ticksWhere(samples, (sample) => sample.events.some((event) => event.type === OLM_PORTAL_WARP_EVENT)),
    ).toEqual([9]);
  });
});
