import { GRAARDOR_NPC_ID } from '../../npcs/bandos/constants';
import { SOL_NPC_ID } from '../../npcs/colosseum/constants';
import { DUKE_NPC_ID } from '../../npcs/duke/duke';
import { LEVIATHAN_NPC_ID } from '../../npcs/leviathan/leviathan';
import { OLM_HEAD_NPC_ID, OLM_LOC_FIGURE } from '../../npcs/olm/constants';
import { VARDORVIS_NPC_ID } from '../../npcs/vardorvis/vardorvis';
import { ZULRAH_RANGED_NPC_ID } from '../../npcs/zulrah/constants';
import { BANDOS_KIND, LEVIATHAN_KIND, VARDORVIS_KIND } from '../catalog';
import { VERZIK_PHASE_THREE_NPC_ID } from '../verzik/constants';

export interface PortalDefinition {
  position: [number, number];
  encounterKind: string;
  displayName: string;
  locId: number;
}

export interface LobbyEncounterCard {
  encounterKind: string;
  displayName: string;
  description: string;
  /** The setup the card opens its encounter at, where it stands for one: shown after the name in the statue's hover text. */
  setupLabel?: string;
}

/** Where a statue stands, and which way it faces. */
export interface LobbyStageStation {
  /** Southwest tile of the statue's `LOBBY_STATUE_SIZE` square footprint. */
  position: [number, number];
  /** OSRS angle (0 south, 512 west, 1024 north, 1536 east); every statue faces the lobby center. */
  facingAngle: number;
}

/** A statue as the roster declares it. Its facing and availability follow from its position and card. */
interface LobbyStatue {
  /** Stable identity: hit testing and the card lookup key on it, so it never follows the statue's place in the roster. */
  actorId: `lobby-npc-${number}`;
  /** Southwest tile of the statue's `LOBBY_STATUE_SIZE` square footprint. */
  position: [number, number];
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

export interface LobbyBossNpcDefinition extends Omit<LobbyStatue, 'card'>, LobbyStageStation {
  /** Whether the statue has a card to open. */
  available: boolean;
}

/** The lobby's center: the middle of the arrival tile (31, 25). */
export const LOBBY_CENTER = { x: 31.5, y: 25.5 } as const;
/** The floor is every tile whose center lies within this many tiles of `LOBBY_CENTER`. */
export const LOBBY_FLOOR_RADIUS = 25;
/** Every statue blocks, and is centered on, a square footprint this many tiles wide. */
export const LOBBY_STATUE_SIZE = 3;

/** The OSRS angle that turns a statue standing at `position` to face the lobby center. */
function facingCenterFrom([x, y]: LobbyStatue['position']): number {
  const half = LOBBY_STATUE_SIZE / 2;
  // atan2(east, north) of the statue's offset from the center points back along it, as 0 south, 512 west.
  const bearing = Math.atan2(x + half - LOBBY_CENTER.x, y + half - LOBBY_CENTER.y);
  return (Math.round((bearing / (2 * Math.PI)) * 2048) + 2048) % 2048;
}

/**
 * The gallery, west to east round the north of the floor, each group of encounters together: the Awakened fights
 * down the west side, the waves and the raids either side of the aisle north, and the other bosses down the east
 * side. The two halves mirror each other. The explore view travels the statues in this order.
 *
 * Every statue has its own fixed position, so adding one moves no other: the south half of the floor is open and
 * takes as many again (LobbyEncounter.test.ts). A new or moved statue moves the blockers, which needs a new lobby
 * `replayVersion`. Preserve actor ids when reordering.
 */
const GALLERY_STATUES: readonly LobbyStatue[] = [
  {
    actorId: 'lobby-npc-4',
    position: [16, 28],
    drawnWidth: 4.7,
    npcTypeId: DUKE_NPC_ID,
    card: {
      encounterKind: 'duke',
      displayName: 'Duke Sucellus',
      description: 'Face Duke Sucellus in Awakened mode from the opening or start at a later phase.',
    },
    // The lobby draws him without the ice alcove his model carries (`lobbyDukeModel.ts`). Lying low, he is
    // set by his width: about 4.7 tiles across and 2.4 tall.
    displaySize: 4.7,
  },
  {
    actorId: 'lobby-npc-6',
    position: [16, 35],
    drawnWidth: 1.9,
    npcTypeId: LEVIATHAN_NPC_ID,
    card: {
      encounterKind: LEVIATHAN_KIND,
      displayName: 'The Leviathan',
      description: 'Face the Leviathan in Awakened mode from the opening or start at its enrage.',
    },
    // Its idle (seq 10276, pinned cache) is one continuous body about 780 model units tall, 380 wide and 830 deep,
    // including the part below its origin that its lake hides in game; the lobby floor hides nothing, so it stands
    // on that. At this size it stands about 3.9 tiles tall, as Zuk and Zulrah do.
    displaySize: 4.5,
  },
  {
    actorId: 'lobby-npc-5',
    position: [17, 41],
    drawnWidth: 2.4,
    npcTypeId: VARDORVIS_NPC_ID,
    displaySize: 4.15,
    card: {
      encounterKind: VARDORVIS_KIND,
      displayName: 'Vardorvis',
      description: 'Face Vardorvis in Awakened mode from the opening or start at a later phase.',
    },
  },
  {
    actorId: 'lobby-npc-0',
    position: [23, 40],
    drawnWidth: 4.25,
    npcTypeId: 7706, // TzKal-Zuk
    // The Zuk statue opens the whole Inferno, set to start at wave 69 (its retired `zuk` kind).
    card: {
      encounterKind: 'zuk',
      displayName: 'The Inferno',
      setupLabel: 'Wave 69',
      description:
        'Start from any wave. Each cleared wave leads straight into the next, through to TzKal-Zuk at wave 69.',
    },
    displaySize: 4.8,
  },
  {
    actorId: 'lobby-npc-2',
    position: [27, 45],
    drawnWidth: 1.9,
    npcTypeId: SOL_NPC_ID,
    displaySize: 3.2,
    card: {
      encounterKind: 'sol_heredit',
      displayName: 'Fortis Colosseum',
      description:
        'Start from any wave. Each cleared wave offers a choice of modifier and leads into the next, through to Sol Heredit at wave 12.',
    },
  },
  {
    actorId: 'lobby-npc-8',
    position: [33, 45],
    drawnWidth: 3.7,
    npcTypeId: OLM_HEAD_NPC_ID,
    locFigure: OLM_LOC_FIGURE,
    card: {
      encounterKind: 'great_olm',
      displayName: 'Great Olm',
      description: 'Solo the Great Olm in the Chambers of Xeric across all phases.',
    },
    // The idle collapses unused geometry below the origin; measure the fitted rock base, not that point.
    hiddenBelowModelY: 0,
    // As large as the rock base can stand within its blocker (lobbyBossModels.test.ts): shorter than Zuk,
    // but as wide across its claws.
    displaySize: 3.25,
  },
  {
    actorId: 'lobby-npc-9',
    position: [37, 40],
    drawnWidth: 5.3,
    // Her final form, as her encounter portrait shows her. Its idle (seq 8120, pinned cache) stands about
    // 1.9 tiles tall at the default display size; this sets her about as tall as Zuk and Zulrah.
    npcTypeId: VERZIK_PHASE_THREE_NPC_ID,
    displaySize: 6.25,
    card: {
      encounterKind: 'verzik',
      displayName: 'Verzik Vitur',
      description: 'Fight Verzik in solo Normal Mode from Phase 2, Phase 3, webs, or enrage.',
    },
  },
  {
    actorId: 'lobby-npc-1',
    position: [43, 41],
    drawnWidth: 5.3,
    npcTypeId: 14176, // Yama
    displaySize: 3.6,
    card: {
      encounterKind: 'yama_p3',
      displayName: 'Yama (Phase 3)',
      description: 'The third and final phase of the Yama fight.',
    },
  },
  {
    actorId: 'lobby-npc-7',
    position: [44, 35],
    drawnWidth: 3.6,
    npcTypeId: GRAARDOR_NPC_ID,
    card: {
      encounterKind: BANDOS_KIND,
      displayName: 'General Graardor',
      description: 'Solo General Graardor and his three sergeants from an in-room respawn.',
    },
    displaySize: 4.45,
  },
  {
    actorId: 'lobby-npc-3',
    position: [44, 28],
    drawnWidth: 3.65,
    npcTypeId: ZULRAH_RANGED_NPC_ID,
    card: {
      encounterKind: 'zulrah',
      displayName: 'Zulrah',
      description: 'Zulrah at Zul-Andra: all four rotations, with its ranged, magic, jad and tail phases.',
    },
    displaySize: 3.75,
    // Zulrah rises from water at its model origin. In its idle (seq 5070, pinned cache), its body
    // reaches about 180 units below that, and a small near-black piece the water hides sits apart
    // at about 565-660 units. Standing on that piece left the visible body about 2 tiles up.
    hiddenBelowModelY: 384,
  },
];

export const LOBBY_BOSS_NPCS: readonly LobbyBossNpcDefinition[] = GALLERY_STATUES.map(({ card, ...statue }) => ({
  ...statue,
  facingAngle: facingCenterFrom(statue.position),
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
