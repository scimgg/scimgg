import type { ActorId } from '../../core/actors/types';
import { PLAYER_ACTOR_ID } from '../../core/players/playerIds';
import type { Coordinate } from '../../types/simulation';

// Pinned cache 2772 and the Phase 2 observations in docs/encounters/verzik-facts-spec.md.
export const VERZIK_MAP_SQUARE = { x: 49, y: 67 } as const;
export const VERZIK_PHASE_TWO_NPC_ID = 8372;
export const VERZIK_ACTOR_ID = 'verzik-phase-two';
export const VERZIK_FOOTPRINT: { position: Coordinate; size: number } = { position: [31, 25], size: 3 };
/** Phase 2 Verzik's centre tile: her casts' distances, the knockback bearing, Athanatos's facing and her area sounds. */
export const VERZIK_PHASE_TWO_CENTER: Coordinate = [
  VERZIK_FOOTPRINT.position[0] + Math.floor(VERZIK_FOOTPRINT.size / 2),
  VERZIK_FOOTPRINT.position[1] + Math.floor(VERZIK_FOOTPRINT.size / 2),
];
export const VERZIK_PLAYER_START: Coordinate = [32, 20];
export const VERZIK_IDLE_SEQ_ID = 8113;
export const VERZIK_URNBOMB_SEQ_ID = 8114;
export const VERZIK_URNBOMB_PROJECTILE_ID = 1583;
export const VERZIK_URNBOMB_IMPACT_ID = 1584;
export const VERZIK_PHASE_TWO_SEQS = { bounce: 8116, reds: 8117, death: 8118, transition: 8119 };
export const VERZIK_BOUNCE_PLAYER_SEQ_ID = 1157;
export const VERZIK_BOUNCE_WINDUP_DELAY_CYCLES = 10;
export const VERZIK_PHASE_TWO_SPOTS = {
  lightning: 1585,
  purple: 1586,
  heal: 1587,
  poisonTransfer: 1588,
  purpleImpact: 1589,
  poisonAura: 1590,
  blood: 1591,
  bloodImpact: 1592,
  bloodSplash: 85,
};
export const VERZIK_IMPACT_AUDIO_EVENT = 'verzik_impact_audio';
/** Said when her stat-drain immunity refuses a defence reduction (https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies?oldid=15434605). */
export const VERZIK_DEFENCE_DRAIN_MESSAGE = 'Verzik Vitur absorbs the defence reduction!';
export const VERZIK_NPC_HIT_AUDIO_EVENT = 'verzik_npc_hit_audio';
export const VERZIK_TRANSITION_ID = 'verzik-phase-transition';
export const VERZIK_TRANSITION_NPC_ID = 8373;
export const VERZIK_ATHANATOS_NPC_ID = 8384;
export const VERZIK_ATHANATOS_SPAWN_SEQ_ID = 8079;
export const VERZIK_MATOMENOS_NPC_ID = 8385;
/** The first summoned is the western one, which a lone player gets alone. */
export const VERZIK_MATOMENOS_SPAWNS: readonly Coordinate[] = [
  [27, 26],
  [35, 26],
];
export const VERZIK_MATOMENOS_ABSORB_SEQ_ID = 8097;
export const VERZIK_MATOMENOS_SPAWN_SEQ_ID = 8098;

// Normal Mode Phase 3. See docs/encounters/verzik-facts-spec.md#phase-3.
export const VERZIK_PHASE_THREE_ID = 'verzik-phase-three';
export const VERZIK_PHASE_THREE_NPC_ID = 8374;
export const VERZIK_DEATH_FORM_ID = 'verzik-death-form';
export const VERZIK_DEATH_FORM_NPC_ID = 8375;
export const VERZIK_DEATH_FORM_SEQ_ID = 8129;
export const VERZIK_DEATH_SOUND_ID = 4008;
export const VERZIK_DEATH_SOUND_EVENT = 'verzik_death_sound';
/** The bat replaces her at max(death + 2, last step + 5) (facts spec, Death sequence). */
export const VERZIK_DEATH_MORPH_AFTER_DEATH_TICKS = 2;
export const VERZIK_DEATH_MORPH_AFTER_STEP_TICKS = 5;
export const VERZIK_DEATH_FORM_TICKS = 6;
export const VERZIK_PHASE_THREE_POSITION: Coordinate = [29, 23];
/** Her southwest tile for every web spin (facts spec, Webs and yellow pools). */
export const VERZIK_WEB_ANCHOR: Coordinate = [29, 21];
/**
 * Where the Webs start and jump spawn her: five tiles north of the anchor, so she walks in and the
 * player can hit as she arrives, wait a tick and start running. A practice policy, not an OSRS rule.
 */
export const VERZIK_WEB_WALK_IN: Coordinate = [29, 26];
export const VERZIK_PHASE_THREE_SIZE = 7;
export const VERZIK_PHASE_THREE_SEQS = {
  idle: 8120,
  walk: 8121,
  melee: 8123,
  magic: 8124,
  range: 8125,
  yellow: 8126,
  web: 8127,
  death: 8128,
};
export const VERZIK_PHASE_THREE_SPOTS = {
  magic: 1594,
  magicImpact: 1581,
  range: 1593,
  pool: 1595,
  yellow: 1596,
  yellowProtect: 1597,
  yellowHit: 140,
  green: 1598,
  /** On a player the green ball passes on from; `greenImpact` is on the one it stops at. */
  greenPass: 1599,
  greenImpact: 1600,
  web: 1601,
  tornadoImpact: 1602,
};
/**
 * Every projectile and graphic Verzik's fight cues: the attacks, pools, webs and their impacts. The
 * render config preloads them; a practice jump drops the replaced fight's ones (`cueCutBeforeTick`).
 */
export const VERZIK_FIGHT_SPOT_ANIM_IDS: readonly number[] = [
  VERZIK_URNBOMB_PROJECTILE_ID,
  VERZIK_URNBOMB_IMPACT_ID,
  ...Object.values(VERZIK_PHASE_TWO_SPOTS),
  ...Object.values(VERZIK_PHASE_THREE_SPOTS),
];

export const VERZIK_TORNADO_ID = 'verzik-tornado';
/** The tornado that chases `playerId`: each player has their own. */
export function verzikTornadoId(playerId: ActorId): string {
  return playerId === PLAYER_ACTOR_ID ? VERZIK_TORNADO_ID : `${VERZIK_TORNADO_ID}-${playerId}`;
}
export const VERZIK_TORNADO_NPC_ID = 8386;
export const VERZIK_WEB_NPC_ID = 8376;
export const VERZIK_WEB_PUSH_SEQ_ID = 1114;
/**
 * The combat Nylocas and their two exits. `deathSeqId` is the ordinary death of a direct kill:
 * melee 8005 at G:t123 and tob-hmt-5-packet-data-1(no-maiden).txt t7231, magic 7991 at
 * tob-hmt-5-packet-data-2.txt t9172 and t9253. Ranged 7998 is seen only on a Hard Mode dismissal at
 * Verzik's death (tob-hmt-5-packet-data-1(no-maiden).txt t7405), so for a kill it is inferred.
 */
export const VERZIK_NYLOCAS = [
  { npcTypeId: 8381, name: 'Nylocas Ischyros', explodeSeqId: 8006, deathSeqId: 8005 },
  { npcTypeId: 8382, name: 'Nylocas Toxobolos', explodeSeqId: 8000, deathSeqId: 7998 },
  { npcTypeId: 8383, name: 'Nylocas Hagios', explodeSeqId: 7992, deathSeqId: 7991 },
] as const;
export const VERZIK_NPC_HIT_SOUNDS: ReadonlyMap<number, number> = new Map([
  [VERZIK_PHASE_TWO_NPC_ID, 4021],
  [VERZIK_PHASE_THREE_NPC_ID, 4022],
  [VERZIK_ATHANATOS_NPC_ID, 4020],
  [VERZIK_MATOMENOS_NPC_ID, 4020],
  ...VERZIK_NYLOCAS.map(({ npcTypeId }) => [npcTypeId, 4020] as const),
]);
const NYLOCAS_NORTH: Coordinate = [31, 32];
const NYLOCAS_NORTH_EAST: Coordinate = [41, 31];
const NYLOCAS_EAST: Coordinate = [40, 27];
const NYLOCAS_SOUTH_EAST: Coordinate = [43, 22];
const NYLOCAS_SOUTH_WEST: Coordinate = [21, 23];
const NYLOCAS_WEST: Coordinate = [21, 27];
// A lone Nylocas uses the north anchor in both phases.
export const VERZIK_LONE_NYLO_SPAWN = NYLOCAS_NORTH;
// The Phase 3 fallback when Verzik stands within two tiles of the north anchor.
export const VERZIK_LONE_NYLO_FALLBACK_SPAWN = NYLOCAS_NORTH_EAST;
/**
 * Where two or more appear together, by how many, with how often Blert.io's Normal Mode waves used each set. Only the
 * common sets: no rule for the choice is known (facts spec, Combat Nylocas in a team).
 */
export const VERZIK_NYLO_WAVES: ReadonlyMap<
  number,
  readonly { readonly weight: number; readonly tiles: readonly Coordinate[] }[]
> = new Map([
  [
    2,
    [
      { weight: 65, tiles: [NYLOCAS_WEST, NYLOCAS_NORTH_EAST] },
      { weight: 41, tiles: [NYLOCAS_WEST, NYLOCAS_NORTH] },
      { weight: 26, tiles: [NYLOCAS_EAST, NYLOCAS_NORTH_EAST] },
      { weight: 24, tiles: [NYLOCAS_NORTH, NYLOCAS_NORTH_EAST] },
    ],
  ],
  [
    3,
    [
      { weight: 42, tiles: [NYLOCAS_WEST, NYLOCAS_EAST, NYLOCAS_NORTH_EAST] },
      { weight: 32, tiles: [NYLOCAS_WEST, NYLOCAS_EAST, NYLOCAS_NORTH] },
    ],
  ],
  [
    4,
    [
      { weight: 14, tiles: [NYLOCAS_SOUTH_EAST, NYLOCAS_EAST, NYLOCAS_WEST, NYLOCAS_NORTH] },
      { weight: 12, tiles: [NYLOCAS_SOUTH_EAST, NYLOCAS_EAST, NYLOCAS_WEST, NYLOCAS_NORTH_EAST] },
    ],
  ],
  [
    5,
    [
      { weight: 5, tiles: [NYLOCAS_SOUTH_WEST, NYLOCAS_SOUTH_EAST, NYLOCAS_EAST, NYLOCAS_WEST, NYLOCAS_NORTH_EAST] },
      { weight: 5, tiles: [NYLOCAS_SOUTH_WEST, NYLOCAS_SOUTH_EAST, NYLOCAS_EAST, NYLOCAS_WEST, NYLOCAS_NORTH] },
    ],
  ],
]);
