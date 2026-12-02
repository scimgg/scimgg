import { describe, expect, it } from 'vitest';
import { calculateProjectileEndTime, npcHitDelayFromEndTime } from '../../combat/hitDelay';
import { getThrallVariant, THRALL_KIND_VISUALS, THRALL_VARIANTS } from '../thrallData';

describe('thrall variants', () => {
  it('has one variant per kind and tier', () => {
    expect(THRALL_VARIANTS).toHaveLength(9);
    const keys = new Set(THRALL_VARIANTS.map((v) => `${v.kind}/${v.tier}`));
    expect(keys.size).toBe(9);
  });

  it('describes the greater ghost', () => {
    expect(getThrallVariant('Resurrect Greater Ghost')).toMatchObject({
      kind: 'ghost',
      tier: 'greater',
      npcTypeId: 10880,
      magicLevel: 76,
      prayerCost: 6,
      maxHit: 3,
      style: 'magic',
    });
  });

  it('describes the superior skeleton and lesser zombie', () => {
    expect(getThrallVariant('Resurrect Superior Skeleton')).toMatchObject({
      style: 'ranged',
      maxHit: 2,
      prayerCost: 4,
      magicLevel: 57,
    });
    expect(getThrallVariant('Resurrect Lesser Zombie')).toMatchObject({
      style: 'melee',
      maxHit: 1,
      prayerCost: 2,
      magicLevel: 38,
    });
  });

  it('returns null for other spells', () => {
    expect(getThrallVariant('Death Charge')).toBeNull();
  });
});

describe('thrall kind visuals', () => {
  it('records the per-kind cue ids', () => {
    expect(THRALL_KIND_VISUALS.ghost).toMatchObject({
      playerCastSpotAnimId: 1873,
      spawnSpotAnimId: 1903,
      spawnSeqId: 13683,
      attackSeqId: 11101,
      castSoundId: 5063,
      projectileId: 1907,
      impactSpotAnimId: 1908,
    });
    expect(THRALL_KIND_VISUALS.skeleton).toMatchObject({
      playerCastSpotAnimId: 1874,
      spawnSpotAnimId: 1904,
      spawnSeqId: 13684,
      attackSeqId: 13672,
      castSoundId: 5048,
      projectileId: 1906,
    });
    expect(THRALL_KIND_VISUALS.zombie).toMatchObject({
      playerCastSpotAnimId: 1875,
      spawnSpotAnimId: 1905,
      spawnSeqId: 13685,
      attackSeqId: 13681,
      castSoundId: 5058,
      projectileId: null,
      impactDelayTicks: 1,
    });
  });

  it('fits the ghost projectile timing', () => {
    const end = calculateProjectileEndTime(THRALL_KIND_VISUALS.ghost.projectileTiming!, 2);
    expect(end).toBe(35);
    expect(npcHitDelayFromEndTime(end)).toBe(1);
  });

  it('fits the skeleton projectile timing', () => {
    const timing = THRALL_KIND_VISUALS.skeleton.projectileTiming!;
    expect(calculateProjectileEndTime(timing, 2)).toBe(77);
    expect(npcHitDelayFromEndTime(77)).toBe(2);
    expect(calculateProjectileEndTime(timing, 3)).toBe(82);
    expect(npcHitDelayFromEndTime(82)).toBe(2);
  });
});
