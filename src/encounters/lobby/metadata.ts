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
import { VERZIK_PHASE_THREE_NPC_ID } from '../verzik/constants';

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
  /** Optional optical focus of the light, in tiles forward from the footprint; does not move the NPC. */
  beamFocusForward?: number;
  /**
   * Model-space depth, in OSRS units below the model origin (model space is `+Y` down), past which
   * the NPC's geometry is hidden in game. The statue stands on the floor by its lowest geometry
   * above this depth instead of its lowest geometry overall.
   */
  hiddenBelowModelY?: number;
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
/** The floor is every tile whose center lies within this many tiles of `LOBBY_CENTER`. */
export const LOBBY_FLOOR_RADIUS = 25;
/** Every statue blocks, and is centered on, a square footprint this many tiles wide. */
export const LOBBY_STATUE_SIZE = 3;

/**
 * Explore follows this horseshoe west to east: Awakened, Raids, the north aisle, Waves, Bosses. The narrow
 * serpents turn in at its tips, with Duke and Doom one station farther back. The Whisperer rounds the west
 * corner just beyond Vardorvis. The angles split the difference between the opening view and each group's
 * portrait, not a common vanishing point.
 *
 * Preserve actor ids when reordering. Moving or adding a blocker needs a new lobby `replayVersion`.
 */
const GALLERY_STATUES: readonly LobbyStatue[] = [
  {
    actorId: 'lobby-npc-6',
    position: [19, 21],
    facingAngle: 1604,
    drawnWidth: 1.35,
    npcTypeId: LEVIATHAN_NPC_ID,
    card: {
      encounterKind: LEVIATHAN_KIND,
      displayName: 'The Leviathan',
    },
    // Its idle (seq 10276, pinned cache) is one continuous body about 780 model units tall, 380 wide and 830 deep,
    // including the part below its origin that its lake hides in game; the lobby floor hides nothing, so it stands
    // on that. The nearer tips need less height than the back row.
    displaySize: 3.15,
  },
  {
    actorId: 'lobby-npc-4',
    position: [18, 27],
    facingAngle: 1579,
    drawnWidth: 4.67,
    npcTypeId: DUKE_NPC_ID,
    card: {
      encounterKind: 'duke',
      displayName: 'Duke Sucellus',
    },
    // The lobby draws him without the ice alcove his model carries (`lobbyDukeModel.ts`). Lying low, he is
    // set by his width: about 4.7 tiles across and 2.4 tall.
    displaySize: 4.7,
  },
  {
    actorId: 'lobby-npc-5',
    position: [16, 34],
    facingAngle: 1661,
    drawnWidth: 2.15,
    npcTypeId: VARDORVIS_NPC_ID,
    displaySize: 3.69,
    card: {
      encounterKind: VARDORVIS_KIND,
      displayName: 'Vardorvis',
    },
  },
  {
    actorId: 'lobby-npc-12',
    position: [16, 40],
    facingAngle: 1740,
    drawnWidth: 1.61,
    npcTypeId: WHISPERER_NPC_ID,
    // Four tiles tall in her idle (seq 10230, pinned cache). Her torso leans forward of the tentacles.
    displaySize: 2.9,
    beamFocusForward: 0.35,
    card: {
      encounterKind: WHISPERER_KIND,
      displayName: 'The Whisperer',
    },
  },
  {
    actorId: 'lobby-npc-8',
    position: [22, 34],
    facingAngle: 1720,
    drawnWidth: 3.19,
    npcTypeId: OLM_HEAD_NPC_ID,
    locFigure: OLM_LOC_FIGURE,
    card: {
      encounterKind: 'great_olm',
      displayName: 'Great Olm',
    },
    // The idle collapses unused geometry below the origin; measure the fitted rock base, not that point.
    hiddenBelowModelY: 0,
    // On the near side of the bend, leave both claws clear without dwarfing the other two in Explore.
    displaySize: 2.82,
  },
  {
    actorId: 'lobby-npc-10',
    position: [23, 40],
    facingAngle: 1880,
    drawnWidth: 1.8,
    npcTypeId: WARDEN_STANDING_NPC_ID,
    // At 4.17 tiles tall his blades reach 2.32 tiles forward but only 1.8 across the whole idle.
    displaySize: 3.75,
    hiddenBelowModelY: 64,
    card: {
      encounterKind: WARDENS_KIND,
      displayName: "Tumeken's Warden",
    },
  },
  {
    actorId: 'lobby-npc-9',
    position: [27, 45],
    facingAngle: 1905,
    drawnWidth: 5.3,
    // Her final form, as her encounter portrait shows her. Its idle (seq 8120, pinned cache) stands about
    // 1.9 tiles tall at the default display size; this sets her about as tall as Zuk.
    npcTypeId: VERZIK_PHASE_THREE_NPC_ID,
    displaySize: 6.25,
    card: {
      encounterKind: 'verzik',
      displayName: 'Verzik Vitur',
    },
  },
  {
    actorId: 'lobby-npc-0',
    position: [33, 44],
    facingAngle: 51,
    drawnWidth: 4.25,
    npcTypeId: 7706, // TzKal-Zuk
    // The Zuk statue opens the whole Inferno, set to start at wave 69 (its retired `zuk` kind).
    card: {
      encounterKind: 'zuk',
      displayName: 'The Inferno',
      setupLabel: 'Wave 69',
    },
    displaySize: 4.8,
  },
  {
    actorId: 'lobby-npc-2',
    position: [37, 39],
    facingAngle: 137,
    drawnWidth: 1.9,
    npcTypeId: SOL_NPC_ID,
    displaySize: 3.2,
    card: {
      encounterKind: 'sol_heredit',
      displayName: 'Fortis Colosseum',
    },
  },
  {
    actorId: 'lobby-npc-1',
    position: [43, 41],
    facingAngle: 228,
    drawnWidth: 5.15,
    npcTypeId: 14176, // Yama
    displaySize: 3.5,
    card: {
      encounterKind: 'yama_p3',
      displayName: 'Yama (Phase 3)',
    },
  },
  {
    actorId: 'lobby-npc-7',
    position: [43, 34],
    facingAngle: 387,
    drawnWidth: 3.03,
    npcTypeId: GRAARDOR_NPC_ID,
    card: {
      encounterKind: BANDOS_KIND,
      displayName: 'General Graardor',
    },
    displaySize: 3.75,
  },
  {
    actorId: 'lobby-npc-11',
    position: [43, 28],
    facingAngle: 489,
    drawnWidth: 4.8,
    npcTypeId: DOOM_NPC_ID,
    // His horns, not his height, set the scale: nearly five tiles across between Graardor and Zulrah.
    displaySize: 5.9,
    card: {
      encounterKind: DOOM_KIND,
      displayName: 'Doom of Mokhaiotl',
    },
  },
  {
    actorId: 'lobby-npc-3',
    position: [41, 21],
    facingAngle: 398,
    drawnWidth: 2.58,
    npcTypeId: ZULRAH_RANGED_NPC_ID,
    card: {
      encounterKind: 'zulrah',
      displayName: 'Zulrah',
    },
    displaySize: 2.65,
    // Zulrah rises from water at its model origin. In its idle (seq 5070, pinned cache), its body
    // reaches about 180 units below that, and a small near-black piece the water hides sits apart
    // at about 565-660 units. Standing on that piece left the visible body about 2 tiles up.
    hiddenBelowModelY: 384,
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
