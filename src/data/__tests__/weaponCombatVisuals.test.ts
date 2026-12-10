import { describe, expect, it } from 'vitest';
import { BLOWPIPE_DART_IDS } from '../blowpipeDarts';
import { EQUIPMENT_COMBAT_FAMILIES } from '../equipmentCombatFamilies';
import { isVerifiedEquipmentPiece } from '../equipmentSupport';
import { getWeaponCombatVisuals } from '../weaponCombatVisuals';

describe('packet-backed weapon visuals', () => {
  // Observed in game (community encounter recordings): the Zaryte crossbow's bolt leaves at 177.
  it.each([undefined, 9144, 21944])('resolves Zaryte crossbow heights with ammo %s', (ammoId) => {
    expect(getWeaponCombatVisuals(26374, ammoId)).toMatchObject({
      projectileStartHeight: 177,
      projectileEndHeight: 146,
    });
  });

  it.each([undefined, 9144, 21944])('resolves Dragon hunter crossbow heights with ammo %s', (ammoId) => {
    expect(getWeaponCombatVisuals(21012, ammoId)).toMatchObject({
      projectileStartHeight: 155,
      projectileEndHeight: 146,
    });
  });

  // Observed in game (community encounter recordings): ruby dragon bolts (e) fire the dragon bolt.
  it.each([
    21932, 21934, 21936, 21938, 21940, 21942, 21944, 21946, 21948, 21950,
  ])('fires enchanted dragon bolts %i as plain dragon bolts', (ammoId) => {
    for (const weaponId of [11785, 26374, 21012]) {
      expect(getWeaponCombatVisuals(weaponId, ammoId)).toEqual(getWeaponCombatVisuals(weaponId, 21905));
      expect(getWeaponCombatVisuals(weaponId, ammoId)?.projectileId).toBe(1468);
    }
  });

  it('resolves black chinchompa heights', () => {
    expect(getWeaponCombatVisuals(11959)).toMatchObject({
      projectileStartHeight: 163,
      projectileEndHeight: 146,
    });
  });

  it.each([
    { weaponId: 10033, projectileId: 908 },
    { weaponId: 10034, projectileId: 909 },
    { weaponId: 11959, projectileId: 1272 },
  ])('throws chinchompa $weaponId as the captured black throw with grenade $projectileId', ({
    weaponId,
    projectileId,
  }) => {
    expect(getWeaponCombatVisuals(weaponId)).toEqual({
      attackAnimation: 7618,
      castSpotanim: -1,
      castSpotanimHeight: 0,
      projectileId,
      projectileStartHeight: 163,
      projectileEndHeight: 146,
      projectileSlope: 15,
      projectileStartDelay: 21,
      hitSpotanim: 157,
      hitSpotanimHeight: 92,
    });
  });

  it.each([732, 800, 806, 11230, 25849, 825, 863, 6522])('resolves hand-thrown launch heights for %i', (weaponId) => {
    expect(getWeaponCombatVisuals(weaponId)).toMatchObject({
      projectileStartHeight: 163,
      projectileEndHeight: 146,
    });
  });

  it('keeps Shadow casting at the captured actor height', () => {
    expect(getWeaponCombatVisuals(27275)).toMatchObject({
      projectileStartHeight: 250,
      castSpotanimHeight: 0,
    });
  });

  it.each([
    { weaponId: 12926, projectileId: 1043, attackAnimation: 5061 },
    { weaponId: 28688, projectileId: 2599, attackAnimation: 10656 },
  ])('uses the special projectile before dart selection for $weaponId', ({
    weaponId,
    projectileId,
    attackAnimation,
  }) => {
    const visuals = getWeaponCombatVisuals(weaponId, 25849, true);

    expect(visuals).toMatchObject({
      projectileId,
      attackAnimation,
      castSpotanim: -1,
      hitSpotanim: -1,
      projectileStartHeight: 142,
      projectileEndHeight: 146,
      projectileStartDelay: 32,
      projectileSlope: 15,
    });
  });

  it.each([
    [25865, 1888, 1887],
    [25867, 1923, 1922],
    [25884, 1925, 1924],
    [25886, 1927, 1926],
    [25888, 1929, 1928],
    [25890, 1931, 1930],
    [25892, 1933, 1932],
    [25896, 1935, 1934],
  ])('uses named Bowfa launch/travel assets for %i', (weaponId, castSpotanim, projectileId) => {
    const visuals = getWeaponCombatVisuals(weaponId, 11212);

    expect(visuals).toMatchObject({
      attackAnimation: 426,
      castSpotanim,
      projectileId,
      castSpotanimHeight: 96,
      projectileStartHeight: 163,
      projectileEndHeight: 146,
      projectileStartDelay: 41,
      projectileSlope: 15,
    });
  });

  it('uses the verified state-base visuals when the Meilyr pair is unverified', () => {
    const visuals = getWeaponCombatVisuals(25894);

    expect(visuals).toEqual(getWeaponCombatVisuals(25867));
  });

  // Each loadable dart fires its own hand-thrown projectile (generated rows) from either blowpipe.
  const BLOWPIPE_DART_PROJECTILES: Readonly<Record<number, number>> = {
    806: 226,
    807: 227,
    808: 228,
    3093: 32,
    809: 229,
    810: 230,
    811: 231,
    25849: 1936,
    11230: 1122,
  };
  const BLOWPIPES = [
    { weaponId: 12926, attackAnimation: 5061, specialProjectileId: 1043 },
    { weaponId: 28688, attackAnimation: 10656, specialProjectileId: 2599 },
  ] as const;

  it('maps every loadable blowpipe dart to a projectile', () => {
    expect(Object.keys(BLOWPIPE_DART_PROJECTILES).map(Number).sort()).toEqual([...BLOWPIPE_DART_IDS].sort());
  });

  it.each(
    BLOWPIPES.flatMap((blowpipe) => BLOWPIPE_DART_IDS.map((ammoId) => ({ ...blowpipe, ammoId }))),
  )('fires dart $ammoId from blowpipe $weaponId, and its special', ({
    weaponId,
    attackAnimation,
    specialProjectileId,
    ammoId,
  }) => {
    expect(getWeaponCombatVisuals(weaponId, ammoId)).toMatchObject({
      attackAnimation,
      projectileId: BLOWPIPE_DART_PROJECTILES[ammoId],
      projectileStartHeight: 142,
      projectileEndHeight: 146,
    });
    expect(getWeaponCombatVisuals(weaponId, ammoId, true)).toMatchObject({
      attackAnimation,
      projectileId: specialProjectileId,
    });
  });
});

describe('capture-backed shots', () => {
  it('launches the rune crossbow bolt at the Zuk capture heights, whatever bolt is loaded', () => {
    expect(getWeaponCombatVisuals(9185, 9244)).toMatchObject({
      attackAnimation: 7552,
      projectileId: 27,
      projectileStartHeight: 155,
      projectileEndHeight: 146,
      projectileStartDelay: 41,
      projectileSlope: 5,
    });
  });

  it('flies the Scorching bow special on its own projectile and impact, not the ordinary arrow', () => {
    expect(getWeaponCombatVisuals(29591, 11212, true)).toEqual({
      attackAnimation: 11133,
      castSpotanim: 2806,
      castSpotanimHeight: 0,
      projectileId: 2807,
      projectileStartHeight: 160,
      projectileEndHeight: 146,
      projectileSlope: 255,
      projectileStartDelay: 46,
      hitSpotanim: 2908,
      hitSpotanimHeight: 0,
    });
    expect(getWeaponCombatVisuals(29591, 11212, false)?.projectileId).not.toBe(2807);
  });

  // capture weapon-soulreaper-fang-dragonwarhammer-zombieaxe-noxhalberd-tridentoftheswamps-tridentoftheseas-packet-data.txt,
  // ticks 624-651: impact graphic at height 92, not the generated 60; the full trident has no generated row.
  it.each([
    { weaponId: 12899, castSpotanim: 665, projectileId: 1040, hitSpotanim: 1042 },
    { weaponId: 11905, castSpotanim: 1251, projectileId: 1252, hitSpotanim: 1253 },
    { weaponId: 11907, castSpotanim: 1251, projectileId: 1252, hitSpotanim: 1253 },
    { weaponId: 22288, castSpotanim: 1251, projectileId: 1252, hitSpotanim: 1253 },
    { weaponId: 22292, castSpotanim: 665, projectileId: 1040, hitSpotanim: 1042 },
  ])('casts trident $weaponId as captured', ({ weaponId, castSpotanim, projectileId, hitSpotanim }) => {
    expect(getWeaponCombatVisuals(weaponId)).toEqual({
      attackAnimation: 11430,
      castSpotanim,
      castSpotanimHeight: 92,
      projectileId,
      projectileStartHeight: 92,
      projectileEndHeight: 60,
      projectileSlope: 16,
      projectileStartDelay: 51,
      hitSpotanim,
      hitSpotanimHeight: 92,
    });
  });
});

describe('cosmetic visual inheritance', () => {
  it.each(EQUIPMENT_COMBAT_FAMILIES)('inherits supported state-base visuals for family $baseId', ({
    baseId,
    variantIds,
  }) => {
    if (!isVerifiedEquipmentPiece({ id: baseId, slot: 'weapon' })) return;
    for (const variantId of variantIds) {
      if (baseId === 25867 || variantId === 28688 || variantId === 25731 || variantId === 30434) continue;
      expect(getWeaponCombatVisuals(variantId, 11212), String(variantId)).toEqual(
        getWeaponCombatVisuals(baseId, 11212),
      );
      expect(getWeaponCombatVisuals(variantId, 11212, true), String(variantId)).toEqual(
        getWeaponCombatVisuals(baseId, 11212, true),
      );
    }
  });

  it('falls back to the corrupted state for the Deadman Bowfa', () => {
    expect(getWeaponCombatVisuals(33021)).toEqual(getWeaponCombatVisuals(25867));
  });

  // /w/Echo_venator_bow § Changes (22 January 2025); RuneLite gameval SpotanimID.LEAGUE_5_VENTATOR_PROJ.
  it.each([
    undefined,
    11212,
  ])('flies the Echo venator bow on its own arrow, otherwise the plain shot (ammo %s)', (ammoId) => {
    expect(getWeaponCombatVisuals(30434, ammoId)).toEqual({
      ...getWeaponCombatVisuals(27610, ammoId),
      projectileId: 3201,
      sourceName: 'Echo venator bow',
    });
    expect(getWeaponCombatVisuals(27610, ammoId)?.projectileId).toBe(2291);
  });

  it('keeps the named Holy Sanguinesti assets over its base presentation', () => {
    expect(getWeaponCombatVisuals(25731)).toEqual({
      ...getWeaponCombatVisuals(22323),
      castSpotanim: 1900,
      projectileId: 1899,
      hitSpotanim: 1901,
    });
  });
});

/**
 * RuneLite gameval (commit 31bc6440) AnimationID.HUMAN_GLAIVE_RALOS01_* and SpotanimID
 * VFX_GLAIVE_*, PROJANIM_GLAIVE_0{1,2}_*; the `01`/`02` split by the pinned cache's shared models.
 */
describe('Tonalztics of Ralos visuals', () => {
  it.each([
    { weaponId: 28922, special: false, attackAnimation: 10923, castSpotanim: 2734, projectileId: 2729 },
    { weaponId: 28922, special: true, attackAnimation: 10914, castSpotanim: 2725, projectileId: 2727 },
  ])('throws $weaponId (special $special) with its own clip, graphic and glaive', ({
    weaponId,
    special,
    attackAnimation,
    castSpotanim,
    projectileId,
  }) => {
    expect(getWeaponCombatVisuals(weaponId, undefined, special)).toEqual({
      attackAnimation,
      castSpotanim,
      castSpotanimHeight: 0,
      projectileId,
      // Observed in game (community encounter recordings), charged only; the uncharged one is assumed.
      ...(special
        ? { projectileStartHeight: 151, projectileEndHeight: 124, projectileStartDelay: 36 }
        : { projectileStartHeight: 120, projectileEndHeight: 124, projectileStartDelay: 24 }),
      projectileSlope: 255,
      hitSpotanim: -1,
      hitSpotanimHeight: 0,
    });
  });

  it('draws the same throw whatever ammunition is loaded', () => {
    expect(getWeaponCombatVisuals(28922, 11212)).toEqual(getWeaponCombatVisuals(28922));
  });
});

describe('Dawnbringer visuals', () => {
  it.each([
    // Observed in game (community encounter recordings): gameval DAWNBRINGER_* and DAWNBRINGER_*_SPEC.
    { special: false, castSpotanim: 1543, projectileId: 1544, hitSpotanim: 1545 },
    { special: true, castSpotanim: 1546, projectileId: 1547, hitSpotanim: 1548 },
  ])('casts (special $special) on human_castwave_staff with its own graphics', ({
    special,
    castSpotanim,
    projectileId,
    hitSpotanim,
  }) => {
    expect(getWeaponCombatVisuals(22516, undefined, special)).toEqual({
      attackAnimation: 1167,
      castSpotanim,
      castSpotanimHeight: 92,
      projectileId,
      projectileStartHeight: 92,
      projectileEndHeight: 60,
      projectileSlope: 16,
      projectileStartDelay: 51,
      hitSpotanim,
      hitSpotanimHeight: 60,
    });
  });
});

describe("the Fractured Archive's weapon visuals", () => {
  // RuneLite gameval names (commit 31bc6440), observed in game (community encounter recordings).
  it.each([
    { what: 'charged Thrust', weaponId: 34715, motion: 'thrust', attackAnimation: 15123, castSpotanim: 4423 },
    { what: 'unsided Obligator swing', weaponId: 34715, motion: undefined, attackAnimation: 15123, castSpotanim: 4423 },
    { what: 'Smash', weaponId: 34715, motion: 'smash', attackAnimation: 15122, castSpotanim: -1 },
  ] as const)('draws the Obligator $what', ({ weaponId, motion, attackAnimation, castSpotanim }) => {
    expect(getWeaponCombatVisuals(weaponId, undefined, false, motion)).toMatchObject({
      attackAnimation,
      castSpotanim,
      castSpotanimHeight: 0,
      projectileId: -1,
    });
  });

  it.each([
    { motion: 'right', ammoId: 34696, attackAnimation: 15116, startDelay: 30, projectileId: 4439 },
    { motion: 'left', ammoId: 34696, attackAnimation: 15114, startDelay: 32, projectileId: 4439 },
    { motion: 'left', ammoId: 34690, attackAnimation: 15114, startDelay: 32, projectileId: 4439 },
    { motion: 'right', ammoId: 34708, attackAnimation: 15116, startDelay: 30, projectileId: 4438 },
    { motion: 'right', ammoId: 34684, attackAnimation: 15116, startDelay: 30, projectileId: 4437 },
    { motion: undefined, ammoId: undefined, attackAnimation: 15116, startDelay: 30, projectileId: 4437 },
  ] as const)('fires the $motion ascension crossbow with bolt $ammoId', ({
    motion,
    ammoId,
    attackAnimation,
    startDelay,
    projectileId,
  }) => {
    expect(getWeaponCombatVisuals(34681, ammoId, false, motion)).toMatchObject({
      attackAnimation,
      castSpotanim: -1,
      projectileId,
      projectileStartHeight: 167,
      projectileEndHeight: 146,
      projectileSlope: 5,
      projectileStartDelay: startDelay,
    });
  });
});
