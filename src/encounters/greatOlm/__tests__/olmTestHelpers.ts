import { isGreatOlmSnapshot } from '../../../core/encounters/snapshot';
import { SimulationEngine } from '../../../core/SimulationEngine';
import type { ObjType } from '../../../rs/config/objtype/ObjType';
import type { ObjTypeLoader } from '../../../rs/config/objtype/ObjTypeLoader';
import {
  PARAM_ATTACK_CRUSH,
  PARAM_ATTACK_MAGIC,
  PARAM_ATTACK_RANGE,
  PARAM_ATTACK_RANGED,
  PARAM_ATTACK_SLASH,
  PARAM_ATTACK_SPEED,
  PARAM_ATTACK_STAB,
  PARAM_MAGIC_DAMAGE,
  PARAM_MELEE_STRENGTH,
  PARAM_RANGED_STRENGTH_AMMO,
  PARAM_RANGED_STRENGTH_WORN,
} from '../../../types/equipmentStats';
import type { Coordinate, MechanicsConfig } from '../../../types/simulation';
import { GreatOlmEncounter } from '../GreatOlmEncounter';

const ITEM_PARAMS: Record<number, ReadonlyArray<readonly [number, number]>> = {
  // Dragon hunter lance
  22978: [
    [PARAM_ATTACK_STAB, 85],
    [PARAM_ATTACK_SLASH, 65],
    [PARAM_ATTACK_CRUSH, 65],
    [PARAM_MELEE_STRENGTH, 70],
    [PARAM_ATTACK_SPEED, 4],
    [PARAM_ATTACK_RANGE, 1],
  ],
  // Elder maul
  21003: [
    [PARAM_ATTACK_CRUSH, 135],
    [PARAM_MELEE_STRENGTH, 147],
    [PARAM_ATTACK_SPEED, 6],
    [PARAM_ATTACK_RANGE, 1],
  ],
  // Tumeken's shadow
  27275: [
    [PARAM_ATTACK_MAGIC, 35],
    [PARAM_MAGIC_DAMAGE, 50],
    [PARAM_ATTACK_SPEED, 5],
    [PARAM_ATTACK_RANGE, 8],
  ],
  // Trident of the swamp
  12899: [
    [PARAM_ATTACK_MAGIC, 25],
    [PARAM_ATTACK_SPEED, 4],
    [PARAM_ATTACK_RANGE, 7],
  ],
  // Sanguinesti staff
  22323: [
    [PARAM_ATTACK_MAGIC, 25],
    [PARAM_ATTACK_SPEED, 4],
    [PARAM_ATTACK_RANGE, 7],
  ],
  // Twisted bow
  20997: [
    [PARAM_ATTACK_RANGED, 70],
    [PARAM_RANGED_STRENGTH_WORN, 20],
    [PARAM_ATTACK_SPEED, 6],
    [PARAM_ATTACK_RANGE, 10],
  ],
  // Dragon arrow
  11212: [[PARAM_RANGED_STRENGTH_AMMO, 60]],
  // Ancestral robes + Occult + Ward + Confliction + Treads + Ultor + Capes + Oathplate + Defender + Rancour + Ferocious
  21018: [
    [PARAM_ATTACK_MAGIC, 8],
    [PARAM_MAGIC_DAMAGE, 30],
  ],
  21021: [
    [PARAM_ATTACK_MAGIC, 35],
    [PARAM_MAGIC_DAMAGE, 30],
  ],
  21024: [
    [PARAM_ATTACK_MAGIC, 26],
    [PARAM_MAGIC_DAMAGE, 30],
  ],
  12002: [
    [PARAM_ATTACK_MAGIC, 12],
    [PARAM_MAGIC_DAMAGE, 50],
  ],
  21791: [
    [PARAM_ATTACK_MAGIC, 15],
    [PARAM_MAGIC_DAMAGE, 20],
  ],
  27251: [
    [PARAM_ATTACK_MAGIC, 25],
    [PARAM_MAGIC_DAMAGE, 50],
  ],
  31106: [
    [PARAM_ATTACK_MAGIC, 15],
    [PARAM_MAGIC_DAMAGE, 70],
  ],
  31097: [
    [PARAM_ATTACK_STAB, 4],
    [PARAM_ATTACK_SLASH, 4],
    [PARAM_ATTACK_CRUSH, 4],
    [PARAM_ATTACK_MAGIC, 6],
    [PARAM_MELEE_STRENGTH, 5],
    [PARAM_MAGIC_DAMAGE, 10],
  ],
  28307: [[PARAM_MELEE_STRENGTH, 12]],
  12954: [
    [PARAM_ATTACK_STAB, 25],
    [PARAM_ATTACK_SLASH, 24],
    [PARAM_ATTACK_CRUSH, 23],
    [PARAM_MELEE_STRENGTH, 6],
  ],
  21295: [
    [PARAM_ATTACK_STAB, 4],
    [PARAM_ATTACK_SLASH, 4],
    [PARAM_ATTACK_CRUSH, 4],
    [PARAM_MELEE_STRENGTH, 8],
  ],
  29804: [
    [PARAM_ATTACK_STAB, 25],
    [PARAM_ATTACK_SLASH, 25],
    [PARAM_ATTACK_CRUSH, 25],
    [PARAM_MELEE_STRENGTH, 12],
  ],
  22981: [
    [PARAM_ATTACK_STAB, 16],
    [PARAM_ATTACK_SLASH, 16],
    [PARAM_ATTACK_CRUSH, 16],
    [PARAM_MELEE_STRENGTH, 14],
  ],
  30779: [
    [PARAM_ATTACK_SLASH, 16],
    [PARAM_MELEE_STRENGTH, 4],
  ],
  30781: [
    [PARAM_ATTACK_SLASH, 12],
    [PARAM_MELEE_STRENGTH, 2],
  ],
};

/**
 * Lightweight ObjTypeLoader supplying verified OSRS weapon/ammo combat params so headless
 * Great Olm simulations run with realistic ranges, attack speeds, and bonuses without loading cache zips.
 */
export function createOlmTestObjTypeLoader(): ObjTypeLoader {
  return {
    load(id: number): ObjType {
      const entries = ITEM_PARAMS[id];
      const params = new Map<number, number | string>(entries ?? []);
      return {
        id,
        name: `item-${id}`,
        params,
        weight: 0,
        isEquippable: () => entries !== undefined,
        wearPos1: id === 11212 ? 13 : 3,
      } as unknown as ObjType;
    },
    getCount: () => 40000,
    clearCache: () => {},
  };
}

export function createOlmTestEngine(
  startPos: Coordinate,
  mechanics: Partial<MechanicsConfig> = {},
  seed = 12345,
): SimulationEngine {
  return new SimulationEngine({
    encounter: new GreatOlmEncounter(seed),
    startPos,
    objTypeLoader: createOlmTestObjTypeLoader(),
    mechanics: {
      infiniteHealth: true,
      infiniteStamina: true,
      olmAttacks: true,
      olmSpecials: false,
      olmSide: 'east',
      olmStartPhase: '1',
      ...mechanics,
    },
    combatSeed: seed,
  });
}

export function olmState(engine: SimulationEngine) {
  const snapshot = engine.getEncounterSnapshot();
  if (!isGreatOlmSnapshot(snapshot)) throw new Error('Expected great_olm snapshot');
  return snapshot.state;
}
