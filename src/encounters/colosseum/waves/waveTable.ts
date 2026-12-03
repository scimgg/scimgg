/**
 * Fortis Colosseum waves 1-11 besides the Fremennik warband trio, which opens every wave.
 *
 * Wiki /w/Fortis_Colosseum/Strategies rev 15414089 "Wave breakdown". VERIFIED against the captures
 * (docs/encounters/fortis-colosseum-facts-spec.md): every captured wave 1-11 in A, B and C has these
 * starting species at T0 and these reinforcements at T0+66. Wave 1's jaguar is not captured (both
 * captured wave 1s ended before T0+66), but slow wave 1s in third-party encounter recordings (not
 * redistributed) get it at T0+66 (open question C1, resolved).
 */
export type ColosseumWaveSpecies =
  | 'serpentShaman'
  | 'javelinColossus'
  | 'manticore'
  | 'shockwaveColossus'
  | 'jaguarWarrior'
  | 'minotaur';

export interface ColosseumWaveComposition {
  /**
   * Spawned at T0 on distinct spawn points, which are drawn (and the actors created) in this order.
   * They take their turns in `COLOSSEUM_INITIAL_TURN_ORDER` instead.
   */
  readonly initial: readonly ColosseumWaveSpecies[];
  /**
   * Spawned at T0+66 at the gate nearer the player while the wave is still active, in this order, which
   * is their turn order: all 13 captured pairs indexed the jaguar or minotaur below the shaman, and every
   * reinforcement above the wave's initial NPCs.
   */
  readonly reinforcements: readonly ColosseumWaveSpecies[];
}

/**
 * The order a wave's initial NPCs take their turns, after the warband: the game processes NPCs in
 * server index order, and in all 28 captured wave starts (A, B, C) the indices ran warband (Quartet
 * included), manticores, shaman, javelins, shockwave. Manticore lowest of the rest in 21/21 starts
 * with one, shaman below javelin 11/11, shockwave last 8/8 (facts spec §2.1, issue #77). Two of one
 * species keep their draw order: which of them is lower is not established. Dynamic Duo's partner
 * follows its primary (UNVERIFIED: never captured).
 */
export const COLOSSEUM_INITIAL_TURN_ORDER: readonly ColosseumWaveSpecies[] = [
  'manticore',
  'serpentShaman',
  'javelinColossus',
  'shockwaveColossus',
];

export const FIRST_COLOSSEUM_WAVE = 1;
export const LAST_COLOSSEUM_WAVE = 11;
/** Sol Heredit's wave. */
export const SOL_WAVE = 12;

const S = 'serpentShaman';
const JV = 'javelinColossus';
const M = 'manticore';
const SW = 'shockwaveColossus';
const JG = 'jaguarWarrior';
const MN = 'minotaur';

export const COLOSSEUM_WAVES: Readonly<Record<number, ColosseumWaveComposition>> = {
  1: { initial: [S], reinforcements: [JG] },
  2: { initial: [S, JV], reinforcements: [JG] },
  3: { initial: [S, JV, JV], reinforcements: [JG] },
  4: { initial: [S, M], reinforcements: [JG, S] },
  5: { initial: [S, JV, M], reinforcements: [JG, S] },
  6: { initial: [S, JV, JV, M], reinforcements: [JG, S] },
  7: { initial: [JV, M, SW], reinforcements: [MN] },
  8: { initial: [JV, JV, M, SW], reinforcements: [MN] },
  9: { initial: [JV, M, M], reinforcements: [MN] },
  10: { initial: [JV, JV, M, M], reinforcements: [MN, S] },
  11: { initial: [JV, M, M, SW], reinforcements: [MN, S] },
};

export function colosseumWave(wave: number): ColosseumWaveComposition {
  const composition = COLOSSEUM_WAVES[wave];
  if (!composition) throw new RangeError(`No Fortis Colosseum wave ${wave}`);
  return composition;
}

/** Ticks from T0 to the reinforcements: 38/38 adds in the 25 captured waves that reached it. */
export const COLOSSEUM_REINFORCEMENT_DELAY_TICKS = 66;
/** Tc to the intermission opening (Minimus' add): 27/27 completed waves. */
export const COLOSSEUM_OFFER_DELAY_TICKS = 3;
/** Accepted choice to T0: 30/30 confirmations, wave 12's included (A, B, C, K). */
export const COLOSSEUM_WAVE_START_DELAY_TICKS = 5;
/**
 * Game event on the tick Tk an intermission choice is accepted, `{ type, wave }` with the wave it
 * leads into; the game plays synth sound 8010 then (32/32 captured confirms), never for a rejected one.
 */
export const COLOSSEUM_MODIFIER_CONFIRMED_EVENT = 'colosseum_modifier_confirmed';

/**
 * Wave 12's T0 (the 4133 change; no `Wave: 12` message) to its control tick C, when Sol is added and
 * the shield-warrior fence closes: 5/5 (A:4970→4976, K:3992→3998, M:8267→8273, N:7296→7302,
 * L:3445→3451). The arrival between them is `SOL_ARRIVAL` (`solHeredit/constants.ts`), relative to C.
 */
export const SOL_CONTROL_DELAY_TICKS = 6;
