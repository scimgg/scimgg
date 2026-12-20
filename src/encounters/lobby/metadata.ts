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
}

/** What a statue is: everything but where it stands, which the gallery layout derives from its place in the roster. */
interface LobbyStatue {
  /** Stable identity: hit testing and the card lookup key on it, so it never follows the statue's place in the roster. */
  actorId: `lobby-npc-${number}`;
  /** The NPC the statue stands for: hovering it names this NPC, and it is drawn with this NPC's model unless `locFigure` is set. */
  npcTypeId: number;
  /** Draws the statue as this LOC model instead of the NPC's own. */
  locFigure?: typeof OLM_LOC_FIGURE;
  /**
   * How wide the drawn statue is across its facing, in tiles: the widest its idle reaches over the loop at its
   * `displaySize` (pinned cache, checked by lobbyBossModels.test.ts). The gallery spaces the statues by it.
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
  /** Southwest tile of the statue's `LOBBY_STATUE_SIZE` square footprint. */
  position: [number, number];
  /** OSRS angle (0 south, 512 west, 1024 north, 1536 east); every statue faces the lobby center. */
  facingAngle: number;
  /** Whether the statue has a card to open. */
  available: boolean;
}

/** The lobby's center: the middle of the arrival tile (31, 25). */
export const LOBBY_CENTER = { x: 31.5, y: 25.5 } as const;
/** The floor is every tile whose center lies within this many tiles of `LOBBY_CENTER`. */
export const LOBBY_FLOOR_RADIUS = 25;
/** Every statue blocks, and is centered on, a square footprint this many tiles wide. */
export const LOBBY_STATUE_SIZE = 3;

// The arc keeps the end statues where nine stood, inside the default camera even at 512x334
// (lobbyBossModels.test.ts); a wider one pushes them off screen.
const GALLERY_RADIUS = 23;
const GALLERY_ARC = (116 / 180) * Math.PI;
const GALLERY_MAX_STATUES = 10;
/** Along the arc from north to the center of each statue beside the aisle of an even roster. */
const AISLE_HALF_WIDTH = 3;

/** Rounds half away from zero, so stations mirrored about north snap to mirrored tiles. */
function roundSymmetric(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value));
}

/**
 * Where statues of these drawn widths stand, west to east, along the arc in tiles east of north. The end statues
 * stand at the ends of the arc. An even roster leaves the aisle north between its middle two; an odd one stands its
 * middle statue on north, with the route splitting round it. Between those fixed statues, each half spaces its
 * statues so the drawn gaps between neighbors are equal: a narrow statue does not leave a wider gap than a wide one.
 */
function galleryArcPositions(widths: readonly number[]): number[] {
  const count = widths.length;
  const end = (GALLERY_RADIUS * GALLERY_ARC) / 2;
  const along = new Array<number>(count);
  const fixed: Array<[index: number, at: number]> = [];
  if (count % 2 === 1) fixed.push([(count - 1) / 2, 0]);
  else if (count > 0) fixed.push([count / 2 - 1, -AISLE_HALF_WIDTH], [count / 2, AISLE_HALF_WIDTH]);
  if (count > 2) fixed.push([0, -end], [count - 1, end]);
  for (const [index, at] of fixed) along[index] = at;
  fixed.sort((a, b) => a[0] - b[0]);
  for (let f = 1; f < fixed.length; f++) {
    const [from, start] = fixed[f - 1];
    const [to, stop] = fixed[f];
    if (to - from < 2) continue;
    let widthsBetween = 0;
    for (let i = from; i < to; i++) widthsBetween += (widths[i] + widths[i + 1]) / 2;
    const gap = (stop - start - widthsBetween) / (to - from);
    if (gap < 0) throw new RangeError(`The lobby gallery cannot hold statues ${from} to ${to} apart.`);
    for (let i = from + 1; i < to; i++) along[i] = along[i - 1] + (widths[i - 1] + widths[i]) / 2 + gap;
  }
  return along;
}

/** Where statues of these drawn widths stand, west to east. Throws for rosters this arc cannot hold apart. */
export function lobbyGalleryLayout(widths: readonly number[]): {
  stations: Array<{ position: [number, number]; facingAngle: number }>;
} {
  if (widths.length > GALLERY_MAX_STATUES || !widths.every((width) => width > 0)) {
    throw new RangeError(
      `The lobby gallery holds up to ${GALLERY_MAX_STATUES} statues of positive width, not [${widths.join(', ')}]; a larger gallery needs a new layout.`,
    );
  }
  const stations = galleryArcPositions(widths).map((along) => {
    const bearing = along / GALLERY_RADIUS;
    const offsetX = roundSymmetric(GALLERY_RADIUS * Math.sin(bearing));
    const offsetY = Math.round(GALLERY_RADIUS * Math.cos(bearing));
    const half = LOBBY_STATUE_SIZE / 2;
    // Facing the center points back along the statue's (snapped) offset from it: atan2(east, north) is the
    // OSRS angle of that offset, as 0 south, 512 west.
    const facing = Math.round((Math.atan2(offsetX, offsetY) / (2 * Math.PI)) * 2048);
    return {
      position: [LOBBY_CENTER.x - half + offsetX, LOBBY_CENTER.y - half + offsetY] as [number, number],
      facingAngle: ((facing % 2048) + 2048) % 2048,
    };
  });
  return { stations };
}

/**
 * West to east. Keep the Awakened fights together, the narrow serpents at the edges, and the aisle
 * north between Yama and the Colosseum, with Zuk west of Yama and the raid bosses east of the
 * Colosseum: Olm, his head turned toward the center, then Verzik. Preserve actor ids when reordering.
 */
const GALLERY_STATUES: readonly LobbyStatue[] = [
  {
    actorId: 'lobby-npc-6',
    drawnWidth: 1.6,
    npcTypeId: LEVIATHAN_NPC_ID,
    card: {
      encounterKind: LEVIATHAN_KIND,
      displayName: 'The Leviathan',
      description: 'Face the Leviathan in Awakened mode from the opening or start at its enrage.',
    },
    // Its idle (seq 10276, pinned cache) is one continuous body about 780 model units tall, 380 wide and 830 deep,
    // including the part below its origin that its lake hides in game; the lobby floor hides nothing, so it stands
    // on that. At this size it stands about 3.3 tiles tall, as Zuk and Zulrah do.
    displaySize: 3.8,
  },
  {
    actorId: 'lobby-npc-4',
    drawnWidth: 2.6,
    npcTypeId: DUKE_NPC_ID,
    card: {
      encounterKind: 'duke',
      displayName: 'Duke Sucellus',
      description: 'Face Duke Sucellus in Awakened mode from the opening or start at a later phase.',
    },
    displaySize: 2.6,
    // Idle 10175 includes the ice alcove: the exposed face is about 185 model units
    // in front of the ground-slab center, or 0.54 tile at this statue's scale.
    beamFocusForward: 0.54,
  },
  {
    actorId: 'lobby-npc-5',
    drawnWidth: 2.15,
    npcTypeId: VARDORVIS_NPC_ID,
    displaySize: 3.7,
    card: {
      encounterKind: VARDORVIS_KIND,
      displayName: 'Vardorvis',
      description: 'Face Vardorvis in Awakened mode from the opening or start at a later phase.',
    },
  },
  {
    actorId: 'lobby-npc-0',
    drawnWidth: 3.6,
    npcTypeId: 7706, // TzKal-Zuk
    // The Zuk statue opens the whole Inferno, set to start at wave 69 (its retired `zuk` kind).
    card: {
      encounterKind: 'zuk',
      displayName: 'The Inferno',
      description:
        'Start from any wave. Each cleared wave leads straight into the next, through to TzKal-Zuk at wave 69.',
    },
    displaySize: 4.05,
  },
  {
    actorId: 'lobby-npc-1',
    drawnWidth: 5,
    npcTypeId: 14176, // Yama
    displaySize: 3.4,
    card: {
      encounterKind: 'yama_p3',
      displayName: 'Yama (Phase 3)',
      description: 'The third and final phase of the Yama fight.',
    },
  },
  {
    actorId: 'lobby-npc-2',
    drawnWidth: 1.8,
    npcTypeId: SOL_NPC_ID,
    card: {
      encounterKind: 'sol_heredit',
      displayName: 'Fortis Colosseum',
      description:
        'Start from any wave. Each cleared wave offers a choice of modifier and leads into the next, through to Sol Heredit at wave 12.',
    },
  },
  {
    actorId: 'lobby-npc-8',
    drawnWidth: 3.6,
    npcTypeId: OLM_HEAD_NPC_ID,
    locFigure: OLM_LOC_FIGURE,
    card: {
      encounterKind: 'great_olm',
      displayName: 'Great Olm',
      description: 'Solo the Great Olm in the Chambers of Xeric across all phases.',
    },
    // The idle collapses unused geometry below the origin; measure the fitted rock base, not that point.
    hiddenBelowModelY: 0,
    displaySize: 3.2,
  },
  {
    actorId: 'lobby-npc-9',
    drawnWidth: 4.6,
    // Her final form, as her encounter portrait shows her. Its idle (seq 8120, pinned cache) stands about
    // 1.9 tiles tall at the default display size; this sets her about as tall as Zuk and Zulrah.
    npcTypeId: VERZIK_PHASE_THREE_NPC_ID,
    displaySize: 5.4,
    card: {
      encounterKind: 'verzik',
      displayName: 'Verzik Vitur',
      description: 'Fight Verzik in solo Normal Mode from Phase 2, Phase 3, webs, or enrage.',
    },
  },
  {
    actorId: 'lobby-npc-7',
    drawnWidth: 3.1,
    npcTypeId: GRAARDOR_NPC_ID,
    card: {
      encounterKind: BANDOS_KIND,
      displayName: 'General Graardor',
      description: 'Solo General Graardor and his three sergeants from an in-room respawn.',
    },
    displaySize: 3.85,
  },
  {
    actorId: 'lobby-npc-3',
    drawnWidth: 3.1,
    npcTypeId: ZULRAH_RANGED_NPC_ID,
    card: {
      encounterKind: 'zulrah',
      displayName: 'Zulrah',
      description: 'Zulrah at Zul-Andra: all four rotations, with its ranged, magic, jad and tail phases.',
    },
    displaySize: 3.15,
    // Zulrah rises from water at its model origin. In its idle (seq 5070, pinned cache), its body
    // reaches about 180 units below that, and a small near-black piece the water hides sits apart
    // at about 565-660 units. Standing on that piece left the visible body about 2 tiles up.
    hiddenBelowModelY: 384,
  },
];

const GALLERY = lobbyGalleryLayout(GALLERY_STATUES.map((statue) => statue.drawnWidth));

export const LOBBY_BOSS_NPCS: LobbyBossNpcDefinition[] = GALLERY_STATUES.map(({ card, ...statue }, index) => ({
  ...statue,
  ...GALLERY.stations[index],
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
