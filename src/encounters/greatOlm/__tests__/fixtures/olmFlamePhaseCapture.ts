/**
 * Flame phase facts from the scale-1 solo RSProx captures `sub-843`, `sub-3282` and `sub-3285`, cited
 * by capture and tick: every Flame Wall (3), Douse (3) and Deep Burn (4) in them.
 *
 * How they were read: tiles are the captures' world tiles minus (3200, 5696), the origin of map square
 * (50, 89), so they are the simulator's tiles. Offsets count ticks from the cast tick `T`, the tick the
 * head's attack seq starts with its two `1347` (Flame Wall) or its `1349` (Deep Burn). A player's tile on
 * `T` is its tile at the end of `T - 1`. A projectile is `[source, target, start, end, slope, start
 * height, end height]`: its tiles and the packet's cycles, angle and heights.
 *
 * Disagreements the simulator still has (great-olm-policy.md, open questions 31 and 32):
 * - Olm's delayed actions run in one of two timings (`olmSpecialsCapture.ts`). `sub-3282@7280` is in the
 *   late one, its wall blocking from `T + 2`, its Fires from `T + 4` and both gone at `T + 11`; both
 *   `sub-3285` casts are in the early one, a tick sooner each. The simulator keeps the late one.
 * - Every douse was from a tile next to the Fire, two of the three diagonally, with no step, the line
 *   on the tick the proxy logged the click or the next: a Water Strike on the standard spellbook
 *   (`sub-3282`) and an Ice Blitz on the Ancient (`sub-3285`, both). The proxy logs no inventory, so
 *   the runes are not in the captures; the simulator douses from the same tiles with the spell's runes.
 * - `sub-3285@16938`: the head died at `T + 4`, ending the raid, and the walls and Fires stood until
 *   `T + 10`; the simulator clears them at the head's death (Victory Cleanup).
 */
import type { Coordinate } from '../../../../types/simulation';
import type { OlmSide } from '../../constants';

export type CapturedProjectile = readonly [
  source: Coordinate,
  target: Coordinate,
  startCycles: number,
  endCycles: number,
  slope: number,
  startHeight: number,
  endHeight: number,
];

// ---------------------------------------------------------------------------------------------
// Flame Wall: every cast, with its douse.
// ---------------------------------------------------------------------------------------------

export interface CapturedFlameWallCast {
  readonly source: string;
  readonly side: OlmSide;
  readonly timing: 'late' | 'early';
  /** The corridor is this tile's row. */
  readonly playerTile: Coordinate;
  /** The head LOC's seq on `T`. */
  readonly headSeq: number;
  /** `1347`, from the mouth to the far wall's tile on each wall row. */
  readonly lead: readonly CapturedProjectile[];
  /** `1348`, from that tile to each of the row's other 9 tiles, nearest first. */
  readonly waves: readonly CapturedProjectile[];
  /** The tick the blocking LOCs (`26209`) come on the wall tiles. */
  readonly blockOffset: number;
  /** The tick the Fires (NPC `7558`) spawn, one on each wall tile. */
  readonly fireOffset: number;
  /** The tick the Fires not doused and the blocking LOCs go. */
  readonly expiryOffset: number;
  /** The tiles the Fires spawned on, sorted. */
  readonly fireTiles: readonly Coordinate[];
  readonly douse: {
    readonly fire: Coordinate;
    /** The player's tile on the click's tick. */
    readonly playerTile: Coordinate;
    /** The tick the proxy logged the click (`Douse`, NPC option 1): the line's or the one before. */
    readonly clickOffset: number;
    /** "You douse the flame." (a spam line), with sound {@link DOUSE_SOUND} on the Fire's tile. */
    readonly lineOffset: number;
    /** The Fire's blocking LOC goes. */
    readonly openOffset: number;
    /** The Fire goes. */
    readonly despawnOffset: number;
    /** The spell cast, and what it played: its graphic on the player (height 92), projectile and impact. */
    readonly spell: CapturedDouseSpell;
  };
}

export interface CapturedDouseSpell {
  readonly name: 'Water Strike' | 'Ice Blitz';
  readonly castSpotAnimId: number;
  /** Absent when the packet's projectile id is 65535 (none). */
  readonly projectile?: CapturedProjectile;
  /** On the Fire's tile, 60 cycles late, at this height. */
  readonly impact: readonly [spotAnimId: number, height: number];
  /** The synth sound on the player, on the douse tick. */
  readonly castSound: number;
  /** On the Fire's tile, 60 cycles late, range 10, beside {@link DOUSE_SOUND}. */
  readonly impactSound: number;
}

// `sub-3282@7286`.
const WATER_STRIKE_DOUSE: CapturedDouseSpell = {
  name: 'Water Strike',
  castSpotAnimId: 93,
  projectile: [[28, 47], [29, 48], 51, 60, 16, 172, 124],
  impact: [95, 32],
  castSound: 211,
  impactSound: 212,
};
// `sub-3285@16864` and `@16942`: no projectile.
const ICE_BLITZ_DOUSE: CapturedDouseSpell = {
  name: 'Ice Blitz',
  castSpotAnimId: 366,
  impact: [363, 0],
  castSound: 171,
  impactSound: 169,
};

/** On `T`, once a cast, from the mouth. */
export const FLAME_WALL_SOUND = { id: 3750, delayCycles: 12, range: 13 } as const;
export const DOUSE_LINE = 'You douse the flame.';
export const DOUSE_SOUND = { id: 1876, delayCycles: 60, range: 10 } as const;

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const FLAME_WALL_CASTS: readonly CapturedFlameWallCast[] = [
  {
    source: 'sub-3282@7280',
    side: 'west',
    timing: 'late',
    playerTile: [28,47],
    headSeq: 7347,
    lead: [
      [[27,46],[37,46],32,60,5,355,0],
      [[27,46],[37,48],32,60,5,355,0],
    ],
    waves: [
      [[37,46],[36,46],60,90,50,0,0],
      [[37,46],[35,46],60,90,44,0,0],
      [[37,46],[34,46],60,90,38,0,0],
      [[37,46],[33,46],60,90,33,0,0],
      [[37,46],[32,46],60,90,27,0,0],
      [[37,46],[31,46],60,90,22,0,0],
      [[37,46],[30,46],60,90,16,0,0],
      [[37,46],[29,46],60,90,11,0,0],
      [[37,46],[28,46],60,90,5,0,0],
      [[37,48],[36,48],60,90,50,0,0],
      [[37,48],[35,48],60,90,44,0,0],
      [[37,48],[34,48],60,90,38,0,0],
      [[37,48],[33,48],60,90,33,0,0],
      [[37,48],[32,48],60,90,27,0,0],
      [[37,48],[31,48],60,90,22,0,0],
      [[37,48],[30,48],60,90,16,0,0],
      [[37,48],[29,48],60,90,11,0,0],
      [[37,48],[28,48],60,90,5,0,0],
    ],
    blockOffset: 2,
    fireOffset: 4,
    expiryOffset: 11,
    fireTiles: [[28,46],[28,48],[29,46],[29,48],[30,46],[30,48],[31,46],[31,48],[32,46],[32,48],[33,46],[33,48],[34,46],[34,48],[35,46],[35,48],[36,46],[36,48],[37,46],[37,48]],
    douse: { fire: [29,48], playerTile: [28,47], clickOffset: 5, lineOffset: 6, openOffset: 7, despawnOffset: 8, spell: WATER_STRIKE_DOUSE },
  },
  {
    source: 'sub-3285@16858',
    side: 'east',
    timing: 'early',
    playerTile: [34,50],
    headSeq: 7373,
    lead: [
      [[38,46],[28,49],32,60,5,360,0],
      [[38,46],[28,51],32,60,5,360,0],
    ],
    waves: [
      [[28,49],[29,49],60,90,50,0,0],
      [[28,49],[30,49],60,90,44,0,0],
      [[28,49],[31,49],60,90,38,0,0],
      [[28,49],[32,49],60,90,33,0,0],
      [[28,49],[33,49],60,90,27,0,0],
      [[28,49],[34,49],60,90,22,0,0],
      [[28,49],[35,49],60,90,16,0,0],
      [[28,49],[36,49],60,90,11,0,0],
      [[28,49],[37,49],60,90,5,0,0],
      [[28,51],[29,51],60,90,50,0,0],
      [[28,51],[30,51],60,90,44,0,0],
      [[28,51],[31,51],60,90,38,0,0],
      [[28,51],[32,51],60,90,33,0,0],
      [[28,51],[33,51],60,90,27,0,0],
      [[28,51],[34,51],60,90,22,0,0],
      [[28,51],[35,51],60,90,16,0,0],
      [[28,51],[36,51],60,90,11,0,0],
      [[28,51],[37,51],60,90,5,0,0],
    ],
    blockOffset: 1,
    fireOffset: 3,
    expiryOffset: 10,
    fireTiles: [[28,49],[28,51],[29,49],[29,51],[30,49],[30,51],[31,49],[31,51],[32,49],[32,51],[33,49],[33,51],[34,49],[34,51],[35,49],[35,51],[36,49],[36,51],[37,49],[37,51]],
    douse: { fire: [34,49], playerTile: [35,50], clickOffset: 6, lineOffset: 6, openOffset: 7, despawnOffset: 8, spell: ICE_BLITZ_DOUSE },
  },
  {
    source: 'sub-3285@16938',
    side: 'east',
    timing: 'early',
    playerTile: [33,46],
    headSeq: 7371,
    lead: [
      [[38,44],[28,45],32,60,5,340,0],
      [[38,44],[28,47],32,60,5,340,0],
    ],
    waves: [
      [[28,45],[29,45],60,90,50,0,0],
      [[28,45],[30,45],60,90,44,0,0],
      [[28,45],[31,45],60,90,38,0,0],
      [[28,45],[32,45],60,90,33,0,0],
      [[28,45],[33,45],60,90,27,0,0],
      [[28,45],[34,45],60,90,22,0,0],
      [[28,45],[35,45],60,90,16,0,0],
      [[28,45],[36,45],60,90,11,0,0],
      [[28,45],[37,45],60,90,5,0,0],
      [[28,47],[29,47],60,90,50,0,0],
      [[28,47],[30,47],60,90,44,0,0],
      [[28,47],[31,47],60,90,38,0,0],
      [[28,47],[32,47],60,90,33,0,0],
      [[28,47],[33,47],60,90,27,0,0],
      [[28,47],[34,47],60,90,22,0,0],
      [[28,47],[35,47],60,90,16,0,0],
      [[28,47],[36,47],60,90,11,0,0],
      [[28,47],[37,47],60,90,5,0,0],
    ],
    blockOffset: 1,
    fireOffset: 3,
    expiryOffset: 10,
    fireTiles: [[28,45],[28,47],[29,45],[29,47],[30,45],[30,47],[31,45],[31,47],[32,45],[32,47],[33,45],[33,47],[34,45],[34,47],[35,45],[35,47],[36,45],[36,47],[37,45],[37,47]],
    douse: { fire: [33,45], playerTile: [33,46], clickOffset: 4, lineOffset: 4, openOffset: 5, despawnOffset: 6, spell: ICE_BLITZ_DOUSE },
  },
];

// ---------------------------------------------------------------------------------------------
// Deep Burn: every cast.
// ---------------------------------------------------------------------------------------------

export interface CapturedDeepBurn {
  readonly source: string;
  readonly side: OlmSide;
  readonly playerTile: Coordinate;
  /** The head LOC's seq on `T`. */
  readonly headSeq: number;
  /** The `1349`'s source; its target is the player, its start 32 cycles, slope 0, end height 160. */
  readonly mouth: Coordinate;
  readonly startHeight: number;
  readonly endDelayCycles: number;
  /** "The Great Olm infects you with a burning overwhelming power." */
  readonly landOffset: number;
  /** The pulses: sound `740` on the player each, from the landing tick. */
  readonly pulseOffsets: readonly number[];
  /** The pulses with graphic `1351` recorded on the player; the slot carried another graphic or none on the rest. */
  readonly graphicOffsets: readonly number[];
  /** The player's overhead say {@link DEEP_BURN_SAY}, in its player update. */
  readonly sayOffsets: readonly number[];
  /** "You feel the deep burning inside dissipate." */
  readonly dissipateOffset: number;
}

export const DEEP_BURN_PROJECTILE = { startCycles: 32, slope: 0, endHeight: 160 } as const;
/** On `T`, from the mouth. */
export const DEEP_BURN_LAUNCH_SOUND = { id: 585, delayCycles: 0, range: 13 } as const;
export const DEEP_BURN_PULSE = { graphic: 1351, height: 110, delayCycles: 0, sound: 740 } as const;
export const DEEP_BURN_LAND_LINE = 'The Great Olm infects you with a burning overwhelming power.';
export const DEEP_BURN_DISSIPATE_LINE = 'You feel the deep burning inside dissipate.';
/**
 * Said by the burning player on every pulse, with no chat packet beside it; the client prints it as the
 * player's public chat (live kills: 398 of 398 says).
 */
export const DEEP_BURN_SAY = 'Burn with me!';

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const DEEP_BURN_CASTS: readonly CapturedDeepBurn[] = [
  {"source":"sub-843@1508","side":"east","playerTile":[37,41],"headSeq":7347,"mouth":[38,42],"startHeight":355,"endDelayCycles":56,"landOffset":1,"pulseOffsets":[1,9,17,25,33,41],"graphicOffsets":[1,9,17,25,33,41],"sayOffsets":[1,9,17,25,33,41],"dissipateOffset":41},
  {"source":"sub-3282@7232","side":"west","playerTile":[30,43],"headSeq":7346,"mouth":[27,42],"startHeight":360,"endDelayCycles":76,"landOffset":2,"pulseOffsets":[2,10,18,26,34,42],"graphicOffsets":[18,34,42],"sayOffsets":[2,10,18,26,34,42],"dissipateOffset":42},
  {"source":"sub-3282@7432","side":"east","playerTile":[35,39],"headSeq":7371,"mouth":[38,44],"startHeight":340,"endDelayCycles":96,"landOffset":3,"pulseOffsets":[3,11,19,27,35,43],"graphicOffsets":[3,11,19,43],"sayOffsets":[3,11,19,27,35,43],"dissipateOffset":43},
  {"source":"sub-3285@16882","side":"east","playerTile":[37,41],"headSeq":7372,"mouth":[38,42],"startHeight":355,"endDelayCycles":56,"landOffset":1,"pulseOffsets":[1,9,17,25,33,41],"graphicOffsets":[1,9,17,25,33,41],"sayOffsets":[1,9,17,25,33,41],"dissipateOffset":41},
];
