import { GRAARDOR_NPC_ID } from '../../npcs/bandos/constants';
import { SOL_NPC_ID } from '../../npcs/colosseum/constants';
import { DOOM_NPC_ID } from '../../npcs/doom/actors';
import { DUKE_NPC_ID } from '../../npcs/duke/duke';
import { LEVIATHAN_NPC_ID } from '../../npcs/leviathan/leviathan';
import { OLM_HEAD_NPC_ID, OLM_LOC_FIGURE } from '../../npcs/olm/constants';
import { VARDORVIS_NPC_ID } from '../../npcs/vardorvis/vardorvis';
import { WHISPERER_NPC_ID } from '../../npcs/whisperer/whisperer';
import { ZULRAH_RANGED_NPC_ID } from '../../npcs/zulrah/constants';
import { BANDOS_KIND, DOOM_KIND, LEVIATHAN_KIND, VARDORVIS_KIND, WARDENS_KIND, WHISPERER_KIND } from '../catalog';
import { SOTETSEG_KIND, SOTETSEG_NPC_ID } from '../sotetseg/constants';
import { VERZIK_PHASE_THREE_NPC_ID } from '../verzik/constants';
import { XARPUS_FEEDING_NPC_ID } from '../xarpus/constants';

export interface PortalDefinition {
  position: [number, number];
  encounterKind: string;
  displayName: string;
  locId: number;
}

/** What a statue opens. The encounter's description is its descriptor's alone, resolved as the card is configured. */
export interface LobbyEncounterCard {
  encounterKind: string;
  displayName: string;
  /** The setup the card opens its encounter at, where it stands for one: shown after the name in the statue's hover text. */
  setupLabel?: string;
}

/** Where a statue stands, and which way it faces. */
export interface LobbyStageStation {
  /** Southwest tile of the statue's `LOBBY_STATUE_SIZE` square footprint. */
  position: [number, number];
  /** OSRS angle (0 south, 512 west, 1024 north, 1536 east). */
  facingAngle: number;
}

/** A statue as the roster declares it. Its availability follows from its card. */
interface LobbyStatue extends LobbyStageStation {
  /** Stable identity: hit testing and the card lookup key on it, so it never follows the statue's place in the roster. */
  actorId: `lobby-npc-${number}`;
  /** The NPC the statue stands for: hovering it names this NPC, and it is drawn with this NPC's model unless `locFigure` is set. */
  npcTypeId: number;
  /** Draws the statue as this LOC model instead of the NPC's own. */
  locFigure?: typeof OLM_LOC_FIGURE;
  /**
   * How wide the drawn statue is across its facing, in tiles: the widest its idle reaches over the loop at its
   * `displaySize` (pinned cache, checked by lobbyBossModels.test.ts). Neighbors stand far enough apart for it.
   */
  drawnWidth: number;
  /** What clicking the statue opens. A statue without one stands as an unavailable, shaded silhouette. */
  card?: LobbyEncounterCard;
  /** Scales the drawn statue only; its tile footprint and center stay fixed. */
  displaySize?: number;
  /**
   * Model-space depth, in OSRS units below the model origin (model space is `+Y` down), past which
   * the NPC's geometry is hidden in game. The statue stands on the floor by its lowest geometry
   * above this depth instead of its lowest geometry overall.
   */
  hiddenBelowModelY?: number;
  /** Shorten a protruding tip to this support plane in the figure, its reflection and its clickbox. */
  trimToSupport?: boolean;
}

export interface LobbyBossNpcDefinition extends Omit<LobbyStatue, 'card'> {
  /** Whether the statue has a card to open. */
  available: boolean;
}

/**
 * Tumeken's Warden as he stands in the raid's second phase (cache 2772: the whole figure, seq 9653). The one the
 * encounter fights (NPC 11762) is what is left of him by the end: a torso, thrown back and shaking while enraged.
 */
export const WARDEN_STANDING_NPC_ID = 11756;

/** The center of the floor. The player arrives south of it (`LOBBY_ARRIVAL_TILE`). */
export const LOBBY_CENTER = { x: 31.5, y: 25.5 } as const;
/** The faces meet just south of center so both ends of the arc still show from arrival. */
export const LOBBY_GAZE = { x: LOBBY_CENTER.x, y: LOBBY_CENTER.y - 4 } as const;
/** The floor is every tile whose center lies within this many tiles of `LOBBY_CENTER`. */
export const LOBBY_FLOOR_RADIUS = 25;
/** Every statue blocks, and is centered on, a square footprint this many tiles wide. */
export const LOBBY_STATUE_SIZE = 3;

/**
 * One arc about 21 tiles from center, leaving glass behind the planted feet even at full reach.
 * From west to east: Awakened, Raids, Waves, Bosses. Verzik and Zuk flank the three walkable lanes at the bridge.
 * Aim the posed faces at LOBBY_GAZE. The angles include each idle's offset from model forward;
 * in particular, Olm looks 160 angle units to his right relative to the rock and claws.
 *
 * Preserve actor ids when reordering. Moving or adding a blocker needs a new lobby `replayVersion`.
 */
const GALLERY_STATUES: readonly LobbyStatue[] = [
  {
    actorId: 'lobby-npc-6',
    position: [9, 19],
    facingAngle: 1520,
    drawnWidth: 1.5,
    npcTypeId: LEVIATHAN_NPC_ID,
    card: {
      encounterKind: LEVIATHAN_KIND,
      displayName: 'The Leviathan',
    },
    // In the pinned idle (seq 10276) the neck ends at 221. A single spike reaches 246 beneath
    // the waterline; standing on it would leave a gap between the neck and its reflection.
    hiddenBelowModelY: 221,
    trimToSupport: true,
    displaySize: 3.52,
  },
  {
    actorId: 'lobby-npc-4',
    position: [9, 24],
    facingAngle: 1600,
    drawnWidth: 4.09,
    npcTypeId: DUKE_NPC_ID,
    card: {
      encounterKind: 'duke',
      displayName: 'Duke Sucellus',
    },
    // The lobby draws him without the ice alcove his model carries (`lobbyDukeModel.ts`).
    displaySize: 4.12,
  },
  {
    actorId: 'lobby-npc-5',
    position: [9, 29],
    // Vardorvis twists away from the planted leg. Face the open rib cage into the ring.
    facingAngle: 1435,
    drawnWidth: 2.07,
    npcTypeId: VARDORVIS_NPC_ID,
    displaySize: 3.55,
    card: {
      encounterKind: VARDORVIS_KIND,
      displayName: 'Vardorvis',
    },
  },
  {
    actorId: 'lobby-npc-13',
    position: [10, 32],
    facingAngle: 1712,
    drawnWidth: 1.34,
    npcTypeId: WHISPERER_NPC_ID,
    // Her crown and Vardorvis's spikes both reach about 3.3 tiles in their idles.
    displaySize: 2.42,
    card: {
      encounterKind: WHISPERER_KIND,
      displayName: 'The Whisperer',
    },
  },
  {
    actorId: 'lobby-npc-8',
    position: [13, 35],
    facingAngle: 1587,
    drawnWidth: 3.69,
    npcTypeId: OLM_HEAD_NPC_ID,
    locFigure: OLM_LOC_FIGURE,
    card: {
      encounterKind: 'great_olm',
      displayName: 'Great Olm',
    },
    // The idle collapses unused geometry below the origin; measure the fitted rock base, not that point.
    hiddenBelowModelY: 0,
    displaySize: 3.26,
  },
  {
    actorId: 'lobby-npc-10',
    position: [15, 39],
    facingAngle: 1846,
    drawnWidth: 1.93,
    npcTypeId: WARDEN_STANDING_NPC_ID,
    displaySize: 4.06,
    // In the pinned standing idle the lowest sole reaches Y=9. The faces
    // collapsed at (0,49,0) are not a foot and would lift him off the glass.
    hiddenBelowModelY: 9,
    card: {
      encounterKind: WARDENS_KIND,
      displayName: "Tumeken's Warden",
    },
  },
  {
    actorId: 'lobby-npc-14',
    position: [18, 41],
    facingAngle: 1861,
    drawnWidth: 3.51,
    npcTypeId: SOTETSEG_NPC_ID,
    displaySize: 5.1,
    card: {
      encounterKind: SOTETSEG_KIND,
      displayName: 'Sotetseg',
    },
  },
  {
    actorId: 'lobby-npc-12',
    position: [22, 43],
    facingAngle: 1939,
    drawnWidth: 3.68,
    // The feeding idle keeps the wings planted beside him and shows his fangs when he rears up.
    npcTypeId: XARPUS_FEEDING_NPC_ID,
    displaySize: 5.61,
    card: {
      encounterKind: 'xarpus',
      displayName: 'Xarpus',
    },
  },
  {
    actorId: 'lobby-npc-9',
    position: [27, 45],
    facingAngle: 2009,
    drawnWidth: 5.25,
    // Her final form (idle seq 8120, pinned cache) stands about 1.9 tiles tall at the default size.
    npcTypeId: VERZIK_PHASE_THREE_NPC_ID,
    displaySize: 6.2,
    card: {
      encounterKind: 'verzik',
      displayName: 'Verzik Vitur',
    },
  },
  {
    actorId: 'lobby-npc-0',
    position: [35, 45],
    facingAngle: 64,
    drawnWidth: 5.82,
    npcTypeId: 7706, // TzKal-Zuk
    // The Zuk statue opens the whole Inferno, set to start at wave 69 (its retired `zuk` kind).
    card: {
      encounterKind: 'zuk',
      displayName: 'The Inferno',
      setupLabel: 'Wave 69',
    },
    displaySize: 6.53,
  },
  {
    actorId: 'lobby-npc-2',
    position: [40, 43],
    facingAngle: 133,
    drawnWidth: 2.59,
    npcTypeId: SOL_NPC_ID,
    displaySize: 4.44,
    card: {
      encounterKind: 'sol_heredit',
      displayName: 'Fortis Colosseum',
    },
  },
  {
    actorId: 'lobby-npc-1',
    position: [44, 40],
    facingAngle: 206,
    drawnWidth: 5.59,
    npcTypeId: 14176, // Yama
    displaySize: 3.81,
    card: {
      encounterKind: 'yama_p3',
      displayName: 'Yama (Phase 3)',
    },
  },
  {
    actorId: 'lobby-npc-11',
    position: [48, 34],
    facingAngle: 296,
    drawnWidth: 5.6,
    npcTypeId: DOOM_NPC_ID,
    // His horns set the scale: leave daylight between the nearer horn and Graardor on arrival.
    displaySize: 6.89,
    card: {
      encounterKind: DOOM_KIND,
      displayName: 'Doom of Mokhaiotl',
    },
  },
  {
    actorId: 'lobby-npc-7',
    position: [50, 28],
    facingAngle: 388,
    drawnWidth: 3.06,
    npcTypeId: GRAARDOR_NPC_ID,
    card: {
      encounterKind: BANDOS_KIND,
      displayName: 'General Graardor',
    },
    displaySize: 3.79,
  },
  {
    actorId: 'lobby-npc-3',
    position: [51, 23],
    facingAngle: 466,
    drawnWidth: 2.76,
    npcTypeId: ZULRAH_RANGED_NPC_ID,
    card: {
      encounterKind: 'zulrah',
      displayName: 'Zulrah',
    },
    displaySize: 2.84,
    // In the pinned idle (seq 5070) the last broad neck segment reaches Y=101.
    // Trim the tapered ends and submerged geometry in both draws, not just the reflection.
    hiddenBelowModelY: 101,
    trimToSupport: true,
  },
];

export const LOBBY_BOSS_NPCS: readonly LobbyBossNpcDefinition[] = GALLERY_STATUES.map(({ card, ...statue }) => ({
  ...statue,
  available: card !== undefined,
}));

export const LOBBY_PORTALS: PortalDefinition[] = [
  {
    position: [5, 6],
    encounterKind: 'yama_p3',
    displayName: 'Yama - Phase 3',
    locId: 11833,
  },
];

/** Each available statue's card, by its `actorId`. */
export const LOBBY_NPC_ENCOUNTERS: Record<string, LobbyEncounterCard> = Object.fromEntries(
  GALLERY_STATUES.flatMap((statue) => (statue.card ? [[statue.actorId, statue.card] as const] : [])),
);
