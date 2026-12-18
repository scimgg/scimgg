// Normal Mode capture A, 20261206-173933-Verzik-Vitur.jsonl. Delays are client cycles
// after the relevant server event. Coordinates are relative to the arena map square.
export const VERZIK_AUDIO_CAPTURE = {
  urn: { windup: 16, arrival: 18, source: [32, 26], mark: [35, 26], cast: [1514, 0, 10], impact: [1021, 0, 4] },
  bounce: {
    windup: 20,
    impact: 21,
    source: [32, 26],
    from: [34, 25],
    sounds: [
      [1514, 10, 10],
      [1021, 25, 10],
      [3201, 0, 10],
    ],
  },
  purple: {
    windup: 28,
    arrival: 37,
    source: [32, 26],
    mark: [37, 22],
    launch: [205, 21, 7],
    impacts: [
      [360, 0, 10],
      [684, 0, 7],
    ],
  },
  lightning: {
    windup: 40,
    arrival: 42,
    source: [32, 26],
    recipient: [30, 25],
    launch: [1715, 21, 7],
    impact: [581, 0, 7],
  },
  // A:t152. The west crab's area sound plays on spawn. The east crab's
  // 10-cycle delay applies to the second crab in the group fight.
  redSpawn: { tick: 152, position: [27, 26], sound: [684, 0, 7] },
} as const;

// A:t54, t156, t315 and t325. Only the recorder's splats are listed here.
export const VERZIK_NPC_HIT_AUDIO = [
  { tick: 54, npcTypeId: 8372, splats: [0, 4, 0], sound: 4021, count: 2 },
  { tick: 156, npcTypeId: 8385, splats: [32, 18], sound: 4020, count: 1 },
  { tick: 315, npcTypeId: 8374, splats: [8, 12, 0], sound: 4022, count: 2 },
  { tick: 325, npcTypeId: 8374, splats: [16, 7, 10], sound: 4022, count: 1 },
] as const;

// B, 20261206-180327-Verzik-Vitur_1.jsonl, t358. The contact heals Verzik for 147.
export const VERZIK_TORNADO_AUDIO = { tick: 358, tile: [29, 17], sound: [860, 0, 6] } as const;

// G, 20261207-193926-Verzik-Vitur_6.jsonl, t405. The yellow hit plays at the
// recorder's tile before they move, alongside spot animation 140.
export const VERZIK_YELLOW_HIT_AUDIO = { tick: 405, tile: [41, 32], sound: [1418, 0, 4] } as const;

// E:t497–505, 20261207-183752-Verzik-Vitur_4.jsonl. The recorder tanks the
// unpassed green ball, and sound 1418 plays on their tile at impact.
export const VERZIK_GREEN_HIT_AUDIO = {
  windup: 497,
  tick: 505,
  tile: [26, 27],
  hpBefore: 102,
  damage: 74,
  hpAfter: 28,
  sound: [1418, 0, 8],
} as const;

// verzik-normal.txt, a four-player Normal Mode packet log. Server area sounds beside each transfer
// projectile, on the projectile's source tile (map square 49_67 local): Athanatos's centre tile
// (southwest 34,24) and the Matomenos's southwest tile. Sounds are [id, delay in client cycles, range].
export const VERZIK_TRANSFER_AUDIO = {
  // t2306: Athanatos heals Verzik with 1587.
  athanatosHeal: { tick: 2306, tile: [35, 25], sounds: [[167, 0, 6]] },
  // t2310 and t2394: Athanatos poisons Verzik with 1588.
  poisonTransfer: {
    tick: 2310,
    tile: [35, 25],
    sounds: [
      [1930, 0, 6],
      [3423, 20, 8],
    ],
  },
  // t2495: the Matomenos heals Verzik with 1587.
  matomenosHeal: { tick: 2495, tile: [24, 26], sounds: [[167, 0, 10]] },
} as const;
