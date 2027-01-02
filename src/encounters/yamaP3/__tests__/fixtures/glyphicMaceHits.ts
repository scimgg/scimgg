/**
 * The player's Inquisitor's mace hits on Yama in the three Glyphic Attenuation captures: each splat of his above 3 on the
 * tick after a swing, as `[capture tick, damage]`. A 3 or less could be a thrall's.
 * `percent` is the one damage increase above 16% that all of a capture's hits fit, and `prayerBonus` what
 * gives it: read from the equipment screen in the first two, inferred from the percent in the third.
 */
export const GLYPHIC_MACE_HITS: readonly {
  readonly capture: string;
  readonly prayerBonus: number;
  readonly percent: number;
  readonly hits: readonly (readonly [tick: number, damage: number])[];
}[] = [
  {
    capture: 'yama-contract-of-glyphic-attenuation-packet-data-1.txt',
    prayerBonus: 46,
    percent: 71,
    // biome-ignore format: compact capture facts
    hits: [
      [16354, 58], [16390, 59], [16565, 41], [16569, 54], [16624, 82], [16632, 71], [16771, 23], [16810, 22],
      [16828, 53], [16849, 82], [16960, 54], [17057, 49], [17070, 18], [17184, 56], [17224, 29], [17345, 75],
      [17412, 6], [17424, 64], [17428, 68], [17445, 70], [17530, 73],
    ],
  },
  {
    capture: 'yama-contract-of-glyphic-attenuation-packet-data-2.txt',
    prayerBonus: 46,
    percent: 71,
    // biome-ignore format: compact capture facts
    hits: [
      [18400, 34], [18418, 6], [18672, 42], [18696, 68], [18700, 29], [18709, 15], [18769, 34], [18786, 5],
      [18944, 82], [18948, 76], [18952, 68], [18961, 53], [18965, 42], [18994, 42], [19025, 46], [19154, 41],
      [19160, 39], [19248, 41], [19251, 66], [19266, 5], [19294, 42], [19378, 39], [19382, 13], [19413, 11],
      [19504, 35], [19507, 10],
    ],
  },
  {
    capture: 'yama-contract-of-glyphic-attenuation-packet-data-p3-void-flare-explosions.txt',
    prayerBonus: 57,
    percent: 95,
    // biome-ignore format: compact capture facts
    hits: [
      [6000, 5], [6018, 5], [6052, 76], [6056, 15], [6060, 46], [6070, 72], [6078, 58], [6116, 21],
      [6124, 62], [6128, 21], [6237, 39], [6245, 76], [6258, 58], [6262, 9], [6266, 27], [6299, 48],
      [6307, 58], [6329, 48], [6343, 72], [6370, 66], [6404, 37], [6412, 60], [6775, 31], [6803, 31],
      [6900, 19], [6911, 85], [6915, 70],
    ],
  },
];
