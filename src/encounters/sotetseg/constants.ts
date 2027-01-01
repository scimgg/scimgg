import { chebyshevDistanceToRect } from '../../core/combat/chebyshevDistance';
import type { EncounterLocInteractionTarget } from '../../core/encounters/types';
import type { Coordinate } from '../../types/simulation';

const CYCLES_PER_TICK = 30;

/**
 * Normal Mode Sotetseg. What is known and where from is in docs/encounters/sotetseg-facts-spec.md; the simulator's
 * own choices are in sotetseg-policy.md.
 */
export const SOTETSEG_KIND = 'sotetseg';
export const SOTETSEG_MAP_SQUARE = { x: 51, y: 67 } as const;
/** The Shadow Realm: level 3 of the next square east, loaded beside the arena on its level. */
export const SOTETSEG_MAP_SQUARE_OFFSETS = [
  { dx: 0, dy: 0 },
  { dx: 1, dy: 0, sourceLevel: 3 },
] as const;
export const SOTETSEG_ROOM = { minX: 9, maxX: 22, minY: 18, maxY: 44 } as const;
export const SOTETSEG_PLAYER_START: Coordinate = [15, 20];

export const SOTETSEG_ID = 'sotetseg';
/** The first maze has the first of them, the second both. */
export const SOTETSEG_TORNADO_IDS = ['sotetseg-tornado', 'sotetseg-tornado-2'] as const;
export const SOTETSEG_NPC_ID = 8388;
export const SOTETSEG_TORNADO_NPC_ID = 8389;
export const SOTETSEG_TILE: Coordinate = [13, 38];
export const SOTETSEG_SIZE = 5;
/** Players walk around him. */
export const SOTETSEG_BOUNDS = {
  minX: SOTETSEG_TILE[0],
  minY: SOTETSEG_TILE[1],
  maxX: SOTETSEG_TILE[0] + SOTETSEG_SIZE - 1,
  maxY: SOTETSEG_TILE[1] + SOTETSEG_SIZE - 1,
};

export const SOTETSEG_SEQS = {
  idle: 8137,
  melee: 8138,
  magic: 8139,
  death: 8140,
  activeTile: 8143,
  tornado: 8100,
} as const;
/** The maze's floor, which the map leaves out of the arena: light while no maze runs, dark during one, red where it is lit. */
export const SOTETSEG_IDLE_TILE_LOC_ID = 33033;
export const SOTETSEG_MAZE_TILE_LOC_ID = 33034;
export const SOTETSEG_ACTIVE_TILE_LOC_ID = 33035;
/** Lies for a tick on a tile the runner was hurt by. */
export const SOTETSEG_WRONG_TILE_LOC_ID = 33036;
export const SOTETSEG_SPOTS = {
  /** On whoever a magic orb reaches. */
  magicImpact: 131,
  wrongTile: 505,
  ball: 1604,
  ballImpact: 1605,
  magicOrb: 1606,
  rangedOrb: 1607,
  runnerChip: 1608,
} as const;
/** The ball's chat line is all in this red (damencs/tob-qol at 1dcf3174, BSD-2-Clause, `SotetsegConstants.java`). */
export const SOTETSEG_BALL_MESSAGE_COLOR = '#bf0000';
/** The player shrinks away and stays so until they are moved. */
export const SOTETSEG_TELEPORT_SEQ = 1816;

/** The largest raid the Theatre of Blood takes. */
export const SOTETSEG_MAX_RAID_SCALE = 5;
/** By raid scale, from 1. */
export const SOTETSEG_HP_BY_SCALE: readonly number[] = [3000, 3000, 3000, 3500, 4000];
/** The shares of his hitpoints each maze starts at. */
export const SOTETSEG_MAZE_SHARES = [2 / 3, 1 / 3] as const;
/** His hitpoints at one of those shares, rounded down: 2,333 and 1,166 of 3,500. */
export const sotetsegHpAt = (maxHp: number, share: number): number => Math.floor(maxHp * share);

export const SOTETSEG_FIRST_ATTACK = 6;
export const SOTETSEG_ATTACK_SPEED = 5;
/** How far from his own tiles his orbs and his ball reach, 1 being beside him. */
export const SOTETSEG_ATTACK_RANGE = 10;
/** From a tile to the nearest of his, 1 being beside him. */
export const distanceToSotetseg = ([x, y]: readonly [number, number]): number =>
  chebyshevDistanceToRect(x, y, SOTETSEG_TILE[0], SOTETSEG_TILE[1], SOTETSEG_SIZE);
export const SOTETSEG_MELEE_CHANCE = 0.5;
export const SOTETSEG_MELEE_MAX_HIT = 45;
export const SOTETSEG_ORB_MAX_HIT = 50;
export const SOTETSEG_PRAYER_LOCKOUT = 5;
/**
 * How many ticks after its shot a projectile that arrives after `endDelayCycles` hits. The nearest tick: his orb's 203
 * cycles are 7 ticks, and what it splits into ends 6 cycles after the start of its own.
 */
export const sotetsegFlightTicks = (endDelayCycles: number): number => Math.round(endDelayCycles / CYCLES_PER_TICK);
/** How his orb and his ball leave him, as recorded. */
export const SOTETSEG_SHOT = { startDelayCycles: 23, startHeight: 106, endHeight: 124, startOffset: 64 } as const;
export const SOTETSEG_ORB_SHOT = { ...SOTETSEG_SHOT, endDelayCycles: 203, slope: 16 } as const;
export const SOTETSEG_BALL_SHOT = { ...SOTETSEG_SHOT, endDelayCycles: 480, slope: 40 } as const;
/** From his shot to its hit, however far away its target is. */
export const SOTETSEG_ORB_FLIGHT = sotetsegFlightTicks(SOTETSEG_ORB_SHOT.endDelayCycles);
/** From his shot to its split, a tick before it hits. */
export const SOTETSEG_ORB_SPLIT = SOTETSEG_ORB_FLIGHT - 1;
/** How what it splits into leaves the player it was for, to hit `ticks` later. */
export const sotetsegSplitShot = (ticks: number) => ({
  startDelayCycles: 15,
  endDelayCycles: CYCLES_PER_TICK * ticks + 6,
  startHeight: 124,
  endHeight: 96,
  slope: 8,
  startOffset: 0,
});
/** From the split to the hit, by the distance between the two players as it splits. */
export const sotetsegSplitFlight = (style: 'magic' | 'range', distance: number): number =>
  style === 'range' ? 7 : Math.max(4, distance + 1);
/** A split orb for the player his next orb is for hits this long after that one, unless it takes longer anyway. */
export const SOTETSEG_SPLIT_AFTER_ORB = 2;
export const SOTETSEG_ORBS_BEFORE_BALL = 10;
/** It lands the tick after his second attack since, so his head bobbing is the cue to eat. */
export const SOTETSEG_BALL_FLIGHT = sotetsegFlightTicks(SOTETSEG_BALL_SHOT.endDelayCycles);
/** From the ball to his next attack. */
export const SOTETSEG_BALL_RECOVERY = 10;
/** What each player within a tile of the ball's target takes. Everyone sharing makes it 70 in all, and it grows with those who do not. */
export const sotetsegBallShare = (alive: number, sharing: number): number => Math.floor((70 * alive) / sharing ** 2);

/** From the hit that starts a maze to the teleport. */
export const SOTETSEG_MAZE_TELEPORT = 3;
/** The point he looks at between the two. */
export const SOTETSEG_MAZE_GAZE: Coordinate = [30, 27];
/** How long the white light takes to rise, and to go, in client cycles. */
export const SOTETSEG_LIGHT_CYCLES = 20;
/** How long the runner's words stay from the tick the light begins to go, and then take to slide out, in client cycles. */
export const SOTETSEG_WORDS_STAY = 150;
export const SOTETSEG_WORDS_LEAVE = 22;
/** From the maze's end to his next attack. */
export const SOTETSEG_MAZE_RECOVERY = 1;
/** From a tile of the arena's maze to the same one of the Shadow Realm's. */
export const SOTETSEG_SHADOW_OFFSET: Coordinate = [81, 1];
export const SOTETSEG_SHADOW_ROOM = { minX: 89, maxX: 103, minY: 21, maxY: 42 } as const;
export const SOTETSEG_RUNNER_START: Coordinate = [96, 21];
export const SOTETSEG_PORTAL_LOC_ID = 33037;
export const SOTETSEG_PORTAL_KEY = 'sotetseg-portal';
const PORTAL = { minX: 93, maxX: 100, y: 42 } as const;
/** The way out of the Shadow Realm, entered from any tile of the row in front of it. */
export const SOTETSEG_PORTAL: EncounterLocInteractionTarget = {
  key: SOTETSEG_PORTAL_KEY,
  locId: SOTETSEG_PORTAL_LOC_ID,
  position: [PORTAL.minX, PORTAL.y],
  sizeX: PORTAL.maxX - PORTAL.minX + 1,
  sizeY: 2,
  name: 'Portal',
  option: 'Enter',
  approachTiles: Array.from({ length: PORTAL.maxX - PORTAL.minX + 1 }, (_, i) => [PORTAL.minX + i, PORTAL.y - 1]),
};
export const SOTETSEG_LOC_INTERACTIONS: readonly EncounterLocInteractionTarget[] = [SOTETSEG_PORTAL];
/** From arriving in front of the portal to the step into it; the runner is back a tick after that. */
export const SOTETSEG_PORTAL_DELAY = 2;
/** Where a runner with a team comes back to the arena; one alone comes back where a team starts, and has the arena's maze to cross. */
export const SOTETSEG_RUNNER_RETURN: Coordinate = [11, 39];
export const SOTETSEG_TEAM_START: Coordinate = [10, 19];
/** The room's clock: only on the last tick of each cycle does it look whether everyone is past the maze. */
export const SOTETSEG_ROOM_CYCLE = 4;
/** What a wrong tile does to whoever steps on it, and to everyone within its reach of them. */
export const sotetsegWrongTileDamage = (hp: number): number => 15 + Math.floor(hp / 15);
export const sotetsegWrongTileSplash = (hp: number): number => 10 + Math.floor(hp / 20);
export const SOTETSEG_WRONG_TILE_REACH = 3;
/** The Shadow Realm's own clock, which runs on between mazes: a graphic on the runner, and the damage 2 ticks later. */
export const SOTETSEG_RUNNER_CHIP_INTERVAL = 7;
export const SOTETSEG_RUNNER_CHIP_DELAY = 2;
export const SOTETSEG_RUNNER_CHIP_DAMAGE: readonly [number, number] = [1, 3];
/** Its middle tile is the one on the path. */
export const SOTETSEG_TORNADO_SIZE = 3;
/** It is there while anyone it follows is on this row of the maze or a later one, counted from 0. */
export const SOTETSEG_TORNADO_FIRST_ROW = 3;
/** What it does to one player on its tiles before it goes back to the start of the path, and to everyone near that one. */
export const SOTETSEG_TORNADO_DAMAGE = 44;
/** Policy: one of these at random for a tick's splashes, before the hitpoints of whoever takes one are added. */
export const SOTETSEG_TORNADO_SPLASHES = [10, 15] as const;
export const sotetsegTornadoSplash = (base: number, hp: number): number => base + Math.floor(hp / 20);
export const SOTETSEG_TORNADO_SPLASH_REACH = 3;

export const SOTETSEG_SOUND_EVENT = 'sotetseg_sound';
/** His melee swing is not here: its sequence plays its own (3540). */
export const SOTETSEG_SOUNDS = {
  orb: { id: 3539, range: 10, delayCycles: 10 },
  orbHit: { id: 3996, range: 6 },
  splitMagicHit: { id: 3996, range: 4 },
  splitRangedHit: { id: 4015, range: 4 },
  ball: { id: 3994, range: 10, delayCycles: 10 },
  ballHit: { id: 3947, range: 6 },
  teleport: { id: 3963 },
  wrongTile: { id: 3970, range: 8 },
  tornado: { id: 4001, range: 6 },
  death: { id: 3286, range: 15 },
} as const;
export type SotetsegSound = keyof typeof SOTETSEG_SOUNDS;
/** The Barbarian Assault horn, which Sotetseg Additions can play for the ball's sound. */
export const SOTETSEG_ALARM_SOUND_ID = 3302;

/** No drain takes his Defence below this. */
export const SOTETSEG_DEFENCE_FLOOR = 100;
