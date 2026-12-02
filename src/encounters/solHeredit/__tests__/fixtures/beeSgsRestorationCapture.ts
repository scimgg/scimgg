/**
 * Two Healing Blade swings on Bee Swarm (12823) in a wave 2 capture
 * (`20261202-001534-Fortis-Colosseum.jsonl`, L4142–4174 and L5143–5171).
 * Both use 99 Strength, Aggressive Slash and Zeal, with sequence 7640 and graphic 1209.
 * Equipment bonuses are from cache 2772. The prayer drain model fits one point spent on t143.
 */
export const BEE_SGS_RESTORATION = [
  {
    swingTick: 51,
    impactTick: 52,
    equipmentStrength: 152,
    specMax: 50,
    hpBefore: 108,
    hpAfter: 108,
    prayerBefore: 53,
    prayerAfter: 65,
    prayerSpent: 0,
  },
  {
    swingTick: 143,
    impactTick: 144,
    equipmentStrength: 180,
    specMax: 57,
    hpBefore: 21,
    hpAfter: 49,
    prayerBefore: 16,
    prayerAfter: 29,
    prayerSpent: 1,
  },
] as const;
