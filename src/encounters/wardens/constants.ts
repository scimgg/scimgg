/**
 * The last phase of Tumeken's Warden, from the enrage on: where things are and when they happen.
 *
 * Every coordinate is a simulation tile, the local tile of map square 61_80 (world tile minus
 * (3904, 5120)). Ticks written `H + n` count from H, the tick the Warden heals. Sources and open points
 * are in docs/encounters/, wardens-facts-spec.md first.
 */
import type { Coordinate } from '../../types/simulation';

export { WARDENS_KIND } from '../catalog';

export const WARDENS_MAP_SQUARE = { x: 61, y: 80 } as const;
/** The floor is on level 1 of the square; level 0 holds the masonry under it. */
export const WARDENS_MAP_LEVEL = 1;

/** Rows of floor as the enrage begins; the one in front of the Warden never falls. */
export const WARDENS_ROW_COUNT = 9;

/** The Warden stands directly south of the last row. */
export const WARDEN_POSITION: Coordinate = [30, 32];
export const ZEBAK_PHANTOM_POSITION: Coordinate = [39, 33];
export const BABA_PHANTOM_POSITION: Coordinate = [21, 33];
export const AMASCUT_PHANTOM_POSITION: Coordinate = [28, 7];
/** On the last row, in front of the Warden, so every start can use it. */
export const WARDENS_PLAYER_START: Coordinate = [32, 37];

export const WARDEN_ACTOR_ID = 'tumekens-warden';
export const ZEBAK_PHANTOM_ACTOR_ID = 'wardens-zebak-phantom';
export const BABA_PHANTOM_ACTOR_ID = 'wardens-baba-phantom';
export const AMASCUT_PHANTOM_ACTOR_ID = 'wardens-amascut-phantom';
/**
 * The remains, in the order of their clips (`WARDEN_REMAINS_SEQ_IDS`): from where the Warden stood back to
 * the phantom. Each clip draws its own stretch of the one body being dragged away, so a clip on another's
 * tile shows as a second Warden.
 */
export const WARDEN_REMAINS_POSITIONS: readonly Coordinate[] = [
  [30, 32],
  [30, 27],
  [30, 22],
  [30, 17],
  [30, 12],
];

export const WARDENS_SPOTANIMS = {
  shadow: 1446,
  bolt: 2197,
  /** A fallen tile, drawn toward the phantom behind the Warden. */
  fallenTile: 2228,
  /** On the enraged Warden, over and over. */
  wardenAura: 2219,
  /** On the phantom behind him: as the enrage begins, and over and over once she has changed. */
  amascutEnrage: 2231,
  amascutAura: 2229,
  /** Two ticks before each row but the first starts to fall. */
  amascutFlash: 2230,
} as const;
export const WARDEN_AURA_INTERVAL = 3;
export const AMASCUT_AURA_FIRST = 11;
export const AMASCUT_AURA_INTERVAL = 2;

/** The Warden enrages at 5% of his Hitpoints and heals 20% of them. */
export const ENRAGE_HP_FRACTION = 0.05;
export const ENRAGE_HEAL_FRACTION = 0.2;

/** H + 9: the phantom behind the Warden changes form. */
export const ENRAGE_PHANTOM_CHANGE = 9;

/** Shadows appear on three ticks out of every six from H + 5; each bolt lands three ticks after its shadow. */
export const LIGHTNING_FIRST = 5;
export const LIGHTNING_CYCLE_TICKS = 6;
export const LIGHTNING_ON_TICKS = 3;
export const LIGHTNING_BOLT_DELAY = 3;
/** A bolt's roll, scaled by raid level (`rollRaidDamage`). */
export const LIGHTNING_ROLL: [number, number] = [7, 11];
/** After a bolt hits a player no bolt hits them for this many ticks. */
export const LIGHTNING_GRACE_TICKS = 2;

/** The first row falls over H + 6 to H + 9, and each later one an interval after the one before. */
export const ROW_FALL_FIRST = 6;
export const ROW_FALL_TICKS = 4;
export const ROW_FALL_INTERVAL = 18;
export const ROW_FALL_INTERVAL_INSANITY = 12;

/**
 * FITTED: the tick of its row's four that a tile falls on, by the tick its neighbor nearer the middle fell
 * on: never the same one. The middle column goes on the first, the tile on each side of it on any of the
 * four, and each half of the row is drawn outward from there.
 */
export const ROW_FALL_NEXT_BEAT = [
  [0, 1 / 3, 1 / 3, 1 / 3],
  [2 / 3, 0, 1 / 6, 1 / 6],
  [1 / 6, 2 / 3, 0, 1 / 6],
  [1 / 6, 1 / 6, 2 / 3, 0],
] as const;
/** When each row's sounds play, in ticks from the start of its fall; the last never with Insanity. */
export const ROW_WARNING_LEAD = 2;
export const ROW_DOWN_DELAY = 4;
export const ROW_SETTLED_DELAY = 10;
export const ROW_FALL_FIRST_COLUMN = 32;
/**
 * A player on a tile as it falls is hurt and pushed off it that tick (four recorded falls): the roll, scaled
 * by raid level (`rollRaidDamage`), spans exactly the hits seen, and the clip is the stumble.
 */
export const FALLING_TILE_ROLL: [number, number] = [12, 15];
export const FALLING_TILE_PUSH_SEQ = 1114;
/** A fallen tile's flight to the phantom behind the Warden (`WARDENS_SPOTANIMS.fallenTile`). */
export const FALLEN_TILE_FLIGHT = { to: [32, 10], endCycles: 90, slope: 20, startHeight: 0, endHeight: 800 } as const;

/**
 * How often each phantom attacked before the enrage, which is what its first attack after H still waits
 * for. After an attack on H itself the next comes one enraged interval later.
 */
export const PHANTOM_INTERVAL_BEFORE_ENRAGE = {
  normal: { zebak: 8, baba: 8 },
  insanity: { zebak: 7, baba: 6 },
} as const;

/** Ticks between the enraged phantoms' attacks. Insanity's come from two recorded kills. */
export const ZEBAK_PHANTOM_INTERVAL = 5;
export const ZEBAK_PHANTOM_INTERVAL_INSANITY = 4;
export const BABA_PHANTOM_INTERVAL = 5;
export const BABA_PHANTOM_INTERVAL_INSANITY = 3;

/**
 * Ticks after the killing hit: the Warden gives way to his remains (the spec's D), Zebak's and Ba-Ba's
 * phantoms leave three ticks after that, and the fight is won. The first and last are simulator policy.
 */
export const WARDEN_REMAINS_DELAY = 1;
export const PHANTOMS_LEAVE_DELAY = WARDEN_REMAINS_DELAY + 3;
export const WARDENS_VICTORY_DELAY = 8;

/** Simulator policy: the tick an enrage start heals on, after a moment to settle. */
export const ENRAGE_START_HEAL_TICK = 2;
