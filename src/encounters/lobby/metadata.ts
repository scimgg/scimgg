import { SOL_NPC_ID } from '../../npcs/colosseum/constants';
import { DUKE_NPC_ID } from '../../npcs/duke/duke';
import { VARDORVIS_NPC_ID } from '../../npcs/vardorvis/vardorvis';
import { ZULRAH_RANGED_NPC_ID } from '../../npcs/zulrah/constants';
import { VARDORVIS_KIND } from '../catalog';

export interface PortalDefinition {
  position: [number, number];
  encounterKind: string;
  displayName: string;
  locId: number;
}

export interface LobbyBossNpcDefinition {
  actorId: `lobby-npc-${number}`;
  npcTypeId: number;
  position: [number, number];
  facingAngle: number;
  available?: boolean;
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

export interface LobbyEncounterCard {
  encounterKind: string;
  displayName: string;
  description: string;
}

// The statues form a flat arc over the north 140° of the lobby, 28° apart around its center
// (31.5, 25.5) so the default camera shows all six. West to east: Duke, Vardorvis, Yama, Zuk, Sol,
// Zulrah. The arc is symmetric about north (Duke mirrors Zulrah, Vardorvis Sol, Yama Zuk), so the
// north pathway ends between Yama and Zuk. Neighboring statue centers are 5.8-6.0 tiles apart,
// 11.7-12.4 tiles out; each faces the center.
export const LOBBY_BOSS_NPCS: LobbyBossNpcDefinition[] = [
  {
    actorId: 'lobby-npc-0',
    npcTypeId: 7706, // TzKal-Zuk
    // North-northeast, east of the north pathway's end, mirroring Yama, facing south-southwest.
    position: [33, 36],
    facingAngle: 80,
    displaySize: 3.4,
    available: true,
  },
  {
    actorId: 'lobby-npc-1',
    npcTypeId: 14176,
    // North-northwest, west of the north pathway's end, mirroring Zuk, facing south-southeast.
    position: [27, 36],
    facingAngle: 1968,
    available: true,
  },
  {
    actorId: 'lobby-npc-2',
    npcTypeId: SOL_NPC_ID,
    // Northeast, mirroring Vardorvis, facing southwest.
    position: [38, 33],
    facingAngle: 237,
    available: true,
  },
  {
    actorId: 'lobby-npc-3',
    npcTypeId: ZULRAH_RANGED_NPC_ID,
    // East-northeast, the east end of the arc, mirroring Duke, facing west-southwest.
    position: [41, 28],
    facingAngle: 398,
    displaySize: 2.7,
    available: true,
    // Zulrah rises from water at its model origin. In its idle (seq 5070, pinned cache), its body
    // reaches about 180 units below that, and a small near-black piece the water hides sits apart
    // at about 565-660 units. Standing on that piece left the visible body about 2 tiles up.
    hiddenBelowModelY: 384,
  },
  {
    actorId: 'lobby-npc-4',
    npcTypeId: DUKE_NPC_ID,
    // West-northwest, the west end of the arc, mirroring Zulrah, facing east-southeast.
    position: [19, 28],
    facingAngle: 1650,
    displaySize: 2.15,
    // Idle 10175 includes the ice alcove: the exposed face is about 185 model units
    // in front of the ground-slab center, or 0.44 tile at this statue's scale.
    beamFocusForward: 0.44,
    available: true,
  },
  {
    actorId: 'lobby-npc-5',
    npcTypeId: VARDORVIS_NPC_ID,
    // Northwest, beside Duke, mirroring Sol, facing southeast. At the default display size his idle
    // (seq 10337, pinned cache) stands about 2.8 tiles tall, as Zuk and Zulrah do.
    position: [22, 33],
    facingAngle: 1811,
    available: true,
  },
];

export const LOBBY_PORTALS: PortalDefinition[] = [
  {
    position: [5, 6],
    encounterKind: 'yama_p3',
    displayName: 'Yama - Phase 3',
    locId: 11833,
  },
];

export const LOBBY_NPC_ENCOUNTERS: Record<string, LobbyEncounterCard> = {
  'lobby-npc-0': {
    // The Zuk statue opens the whole Inferno, set to start at wave 69 (its retired `zuk` kind).
    encounterKind: 'zuk',
    displayName: 'The Inferno',
    description:
      'Start from any wave. Each cleared wave leads straight into the next, through to TzKal-Zuk at wave 69.',
  },
  'lobby-npc-1': {
    encounterKind: 'yama_p3',
    displayName: 'Yama (Phase 3)',
    description: 'The third and final phase of the Yama fight.',
  },
  'lobby-npc-2': {
    encounterKind: 'sol_heredit',
    displayName: 'Fortis Colosseum',
    description:
      'Start from any wave. Each cleared wave offers a choice of modifier and leads into the next, through to Sol Heredit at wave 12.',
  },
  'lobby-npc-3': {
    encounterKind: 'zulrah',
    displayName: 'Zulrah',
    description: 'Zulrah at Zul-Andra: all four rotations, with its ranged, magic, jad and tail phases.',
  },
  'lobby-npc-4': {
    encounterKind: 'duke',
    displayName: 'Duke Sucellus',
    description: 'Face Duke Sucellus in Awakened mode from the opening or start at a later phase.',
  },
  'lobby-npc-5': {
    encounterKind: VARDORVIS_KIND,
    displayName: 'Vardorvis',
    description: 'Face Vardorvis in Awakened mode from the opening or start at a later phase.',
  },
};
