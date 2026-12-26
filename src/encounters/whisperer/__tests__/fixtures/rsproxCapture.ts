// Facts read from three captures of the public RSProx archive (rev 234, Grid Master), decoded with RSProx's own MIT transcriber: 3281 and 3285 (regular kills; 3285 ends in an Awakened attempt) and 3299 (Awakened). No name, chat or raw transcript is here.
// Ticks count from the special's message, "The Whisperer begins to call upon the lost...".

/** Every completed Soul Siphon in the three: ticks to the chant's end, when her 10259 is sent with a delay of 60 cycles and the fragment closes, and to the result's message. The same whether souls were left or not. */
export const RSPROX_CHANTS = {
  regular: { seen: 11, end: 20, result: 23 },
  awakened: { seen: 3, end: 36, result: 39 },
  resolveDelayCycles: 60,
} as const;

/**
 * 3299: the two Awakened chants with all sixteen souls killed (messages at its ticks 15673 and 15817). `lastSoul` is the
 * hit that killed the last one. The result gave 15 sanity and graphic 2468 on the player, already outside, and on her;
 * her health fell a tick later, in one hit of another source (hitsplat 17), after the player's own hit of that tick.
 */
export const AWAKENED_FULL_CLEARS: readonly {
  readonly lastSoul: number;
  readonly bossHit: number;
  readonly damage: number;
  readonly sanity: number;
}[] = [
  { lastSoul: 30, bossHit: 40, damage: 75, sanity: 15 },
  { lastSoul: 26, bossHit: 40, damage: 75, sanity: 15 },
];

/** 3285: the one Awakened chant with only the Vita souls killed, at its result. She showed no heal. The recorded attempt's three, with only Sanitas killed, are in `awakenedCapture.ts`. */
export const AWAKENED_VITA_ONLY_CHANT = { hits: [30, 63], sanity: 30, prayer: 40, bossHeal: 0 } as const;
