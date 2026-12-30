import type { Coordinate } from '../../../types/simulation';

/**
 * Facts extracted from private gameplay captures: pursuit steps whose naive diagonal another NPC blocks,
 * in docs/architecture/npc-combat-movement.md#entity-collision-flags. In each, the mover is out of
 * attack reach of the player, not frozen, dying, digging or newly added, and steps to a free cardinal
 * instead of standing still. Every blocker covers the diagonal's newly entered tiles both before and
 * after its own turn, so NPC processing order cannot change the outcome. Every tile within one of the
 * mover's footprint is open floor (Inferno: no collision flag in the baked arena; Colosseum: wave floor
 * clear of the pillars), so terrain plays no part.
 *
 * Tiles are local SW anchors: Inferno `world - (2240, 5312)` (docs/encounters/inferno-facts-spec.md,
 * Sources), Fortis Colosseum `world - (1792, 3072)` (docs/encounters/fortis-colosseum-facts-spec.md).
 * `player` is the player's tile at the start of the tick (NPCs move first). `others` lists every NPC
 * within two tiles of the mover's footprint at its turn, at its last captured tile; `line` is the mover's
 * step and each occupant's last update.
 */
export interface PursuitSlideCase {
  readonly name: string;
  readonly capture: string;
  readonly tick: number;
  readonly mover: {
    readonly npc: string;
    readonly size: number;
    readonly attackRange: number;
    readonly from: Coordinate;
    /** The captured step. */
    readonly to: Coordinate;
    /** The naive diagonal toward the player, which the blockers' tiles refuse. */
    readonly diagonal: Coordinate;
    readonly line: number;
  };
  readonly player: Coordinate;
  readonly others: readonly {
    readonly npc: string;
    readonly size: number;
    readonly position: Coordinate;
    readonly line: number;
  }[];
}

export const PURSUIT_SLIDE_CASES: readonly PursuitSlideCase[] = [
  {
    name: 'Jal-ImKot slides east past a Jal-Ak',
    capture: 'inferno-waves-1-68-packet-data.txt',
    tick: 1278,
    mover: {
      npc: 'Jal-ImKot (7697)',
      size: 4,
      attackRange: 1,
      from: [19, 19],
      to: [20, 19],
      diagonal: [20, 20],
      line: 13431,
    },
    player: [33, 40],
    others: [{ npc: 'Jal-Ak (7693)', size: 3, position: [22, 23], line: 13398 }],
  },
  {
    name: 'Jal-MejRah slides east under another Jal-MejRah',
    capture: 'inferno-waves-1-68-packet-data.txt',
    tick: 2022,
    mover: {
      npc: 'Jal-MejRah (7692)',
      size: 2,
      attackRange: 4,
      from: [32, 33],
      to: [33, 33],
      diagonal: [33, 34],
      line: 26634,
    },
    player: [33, 39],
    others: [{ npc: 'Jal-MejRah (7692)', size: 2, position: [33, 35], line: 26631 }],
  },
  {
    name: 'Yt-HurKot slides north along its JalTok-Jad',
    capture: 'inferno-waves-1-68-packet-data.txt',
    tick: 9826,
    mover: {
      npc: 'Yt-HurKot (7701)',
      size: 1,
      attackRange: 1,
      from: [24, 36],
      to: [24, 37],
      diagonal: [25, 37],
      line: 177749,
    },
    player: [25, 41],
    others: [{ npc: 'JalTok-Jad (7700)', size: 5, position: [25, 35], line: 177704 }],
  },
  {
    name: 'Yt-HurKot with both cardinals free takes X before Y',
    capture: 'inferno-waves-69-zuk-packet-data.txt',
    tick: 939,
    mover: {
      npc: 'Yt-HurKot (7705)',
      size: 1,
      attackRange: 1,
      from: [40, 45],
      to: [41, 45],
      diagonal: [41, 46],
      line: 16178,
    },
    player: [42, 46],
    others: [
      { npc: 'Yt-HurKot (7705)', size: 1, position: [41, 46], line: 16163 },
      // Stepped (38, 46) -> (39, 46) earlier in the tick.
      { npc: 'Yt-HurKot (7705)', size: 1, position: [39, 46], line: 16177 },
    ],
  },
  {
    name: 'Jaguar warrior slides east past a Javelin Colossus',
    capture: 'colosseum-no-sol-packet-data.txt',
    tick: 1734,
    mover: {
      npc: 'Jaguar warrior (12810)',
      size: 2,
      attackRange: 1,
      from: [44, 41],
      to: [45, 41],
      diagonal: [45, 40],
      line: 4949,
    },
    player: [46, 37],
    others: [{ npc: 'Javelin Colossus (12817)', size: 3, position: [44, 38], line: 4946 }],
  },
  {
    name: 'Minotaur slides west past a Javelin Colossus',
    capture: 'colosseum-no-sol-packet-data.txt',
    tick: 2481,
    mover: {
      npc: 'Minotaur (12812)',
      size: 3,
      attackRange: 1,
      from: [28, 44],
      to: [27, 44],
      diagonal: [27, 43],
      line: 19818,
    },
    player: [23, 42],
    others: [
      { npc: 'Javelin Colossus (12817)', size: 3, position: [27, 41], line: 19810 },
      { npc: 'Manticore (12818)', size: 3, position: [30, 41], line: 19814 },
    ],
  },
];
