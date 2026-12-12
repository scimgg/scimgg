// Server-sent sounds in the two Awakened packet logs (P1, a full kill, and P2), recorded as `synth_sound` (bare) and `sound_area` (positioned, with a range) packets. The logs are private and stay out of the repository; the counts are P1's unless P2 is named.

/**
 * Each server sound's shape, the same on every record of it: `synth` is a bare `synth_sound`, `area` a `sound_area` with that range in tiles. Delays are client cycles. 1678 also loops 5 times, which the sim does not model.
 */
export const LEVIATHAN_SERVER_SOUND_SHAPES = {
  1678: { kind: 'synth', delayCycles: 0 },
  3308: { kind: 'area', range: 5, delayCycles: 0 },
  7023: { kind: 'synth', delayCycles: 0 },
  7026: { kind: 'synth', delayCycles: 0 },
  7028: { kind: 'synth', delayCycles: 2 },
  7030: { kind: 'synth', delayCycles: 0 },
  7031: { kind: 'area', range: 15, delayCycles: 0 },
  7032: { kind: 'synth', delayCycles: 9 },
  7034: { kind: 'area', range: 15, delayCycles: 9 },
  7035: { kind: 'area', range: 5, delayCycles: 0 },
  7037: { kind: 'synth', delayCycles: 0 },
  7039: { kind: 'area', range: 3, delayCycles: 0 },
  7040: { kind: 'synth', delayCycles: 0 },
  7041: { kind: 'synth', delayCycles: 0 },
  7043: { kind: 'synth', delayCycles: 5 },
  7044: { kind: 'synth', delayCycles: 17 },
  7045: { kind: 'synth', delayCycles: 0 },
  7050: { kind: 'synth', delayCycles: 4 },
  7051: { kind: 'synth', delayCycles: 41 },
  7486: { kind: 'synth', delayCycles: 10 },
} as const;

export type LeviathanServerSoundId = keyof typeof LEVIATHAN_SERVER_SOUND_SHAPES;

/**
 * How often each sound played and what it played with, in P1 (P2 where named). Ticks are P1's server ticks; the boss spawned on 6604 and died on 7162.
 */
export const LEVIATHAN_SOUND_EVIDENCE: Readonly<Record<LeviathanServerSoundId, string>> = {
  1678: 'once, on 7130 with the pathfinder arrival graphics (2298); P2 too',
  3308: '124 plays with 7035 on a tile: every rock 6, 7 or 8 ticks after a 20, 50 or 80 cycle graphic (93 of 93 before the kill), and the first spit at a tile 2 ticks after its launch (31 of 31; 0 of 19 later spits)',
  7023: 'with graphic 2492 on the player whenever a magic orb hurt them (P2 6 of 6, P1 1 of 1)',
  7026: 'with graphic 2490 on the player when a ranged orb hurt them (P2 1 of 1)',
  7028: 'on each spit launch (projectile 2472), 50 of 50',
  7030: 'on each magic orb launch (projectile 2489), 24 of 24',
  7031: 'on its centre (2081, 6372) on every tick it took a hit, zeros included, 86 of 86',
  7032: 'with the spit start clip 10288, 5 of 5',
  7034: 'on its centre on the kill tick 7162',
  7035: 'with 3308',
  7037: 'with the spawn clip 10291 on 6604',
  7039: 'on each lightning orb tile as it landed (2504), 305 of 305',
  7040: 'on each melee orb launch (projectile 2488), 6 of 6',
  7041: 'on each ranged orb launch (projectile 2487), 20 of 20',
  7043: 'with every roar clip 10282 (11 wounds and the enrage roar on 7131), and twice on the enrage wound 7129 (P2 2852)',
  7044: 'with the explosion start clip 10290, 5 of 5',
  7045: 'on the blast (graphic 2505), 5 of 5',
  7050: 'on every beam tick (2503, 2493), 210 of 210',
  7051: 'with the spin start clip 10285, 6 of 6',
  7486: 'on the wound tick of each Lightning Barrage, 6 of 6',
};
