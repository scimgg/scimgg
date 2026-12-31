import { getPresetById } from '../../../data/tilePackPresets';
import type { OlmSide } from '../../../encounters/greatOlm/constants';
import type { Tile } from '../../model';

/**
 * The solo method tiles, read by label from the simulator's Solo Standard packs
 * (`great_olm_standard_east`, `great_olm_standard_west` in `src/data/tilePackPresets.ts`), which label
 * the RuneLite "CoX Olm Standard" pack's tiles one wall at a time and cite the OSRS Wiki's
 * Chambers of Xeric/Strategies, Great Olm. Never derived from the other wall by a transform.
 */

/** The packs' labels, which the 3:0 mage and 4:1 melee methods share, from the melee hand's end of the wall. */
export const PACK_LABELS = ['Pinky', 'Thumb', 'Mage Back', 'Mage Mid / Turn', 'Mage Far'] as const;
/** Those, and the one tile of the 3:0 that is in no pack ({@link THIRD_CAST}). */
export const STANDARD_LABELS = [...PACK_LABELS, 'Third cast'] as const;
export type StandardLabel = (typeof STANDARD_LABELS)[number];

/**
 * Where the 3:0's third cast is made from: the farthest tile toward Pinky the staff reaches the hand from on
 * Accurate, which is where the cast from Pinky drags the player to. The packs cast from `Mage Back`; any tile from
 * there on works, and this one leaves the shortest run to Pinky (`__tests__/mageCycle.test.ts`,
 * `docs/encounters/great-olm-policy.md`).
 */
const THIRD_CAST: Readonly<Record<OlmSide, Tile>> = { east: [37, 40], west: [28, 48] };

const PACKS: Readonly<Record<OlmSide, string>> = {
  east: 'great_olm_standard_east',
  west: 'great_olm_standard_west',
};

function readTiles(wall: OlmSide): Readonly<Record<StandardLabel, Tile>> {
  const id = PACKS[wall];
  const pack = getPresetById(id);
  if (pack === undefined) throw new Error(`Great Olm training: tile pack ${id} is gone`);
  const tiles = { 'Third cast': THIRD_CAST[wall] } as Record<StandardLabel, Tile>;
  for (const label of PACK_LABELS) {
    const marker = pack.markers.find((each) => each.label === label);
    if (marker === undefined) throw new Error(`Great Olm training: tile pack ${id} has no '${label}' marker`);
    tiles[label] = [marker.x, marker.y];
  }
  return tiles;
}

/** Each wall's tile for each label. */
export const STANDARD_TILES: Readonly<Record<OlmSide, Readonly<Record<StandardLabel, Tile>>>> = {
  east: readTiles('east'),
  west: readTiles('west'),
};

export function standardTile(wall: OlmSide, label: StandardLabel): Tile {
  return STANDARD_TILES[wall][label];
}

/** The label `tile` carries on `wall`; null for any other tile. */
export function standardLabelAt(wall: OlmSide, tile: Tile): StandardLabel | null {
  return STANDARD_LABELS.find((label) => sameTile(STANDARD_TILES[wall][label], tile)) ?? null;
}

/**
 * What each method's learner sees in place of the packs' labels: what the tile is for. The same tile
 * has another job in the other method, so each has its own names; within a method a tile keeps one, on
 * both walls and in every lesson. A tile without one here is no part of the method and is never named.
 * The packs' labels stay the keys in code and the lessons' search aliases, never lesson text.
 */
const TILE_NAMES = {
  mage: {
    Pinky: 'Start',
    'Mage Mid / Turn': 'Second cast',
    'Third cast': 'Third cast',
    'Mage Far': 'After a miss',
  },
  melee: { Pinky: 'Start', Thumb: 'Swing here', 'Mage Mid / Turn': 'Turn Olm' },
} as const satisfies Record<string, Partial<Record<StandardLabel, string>>>;

export type OlmMethod = keyof typeof TILE_NAMES;
/** The tiles a method stands on. */
export type MethodTile<Method extends OlmMethod> = keyof (typeof TILE_NAMES)[Method] & StandardLabel;

/** What `method` calls `tile`, as the floor shows it; null for a tile that is no part of it. */
export function tileName(method: OlmMethod, tile: StandardLabel): string | null {
  const names: Partial<Record<StandardLabel, string>> = TILE_NAMES[method];
  return names[tile] ?? null;
}

/** `tile` in a sentence, by its name on the floor: "the Turn Olm tile". */
export function tilePlace<Method extends OlmMethod>(method: Method, tile: MethodTile<Method>): string {
  return `the ${tileName(method, tile)} tile`;
}

/**
 * The run onto `tile`, as a prompt and its check name it: "run to the Turn Olm tile", "run back to the start". The
 * third cast's never says to arrive: any tile on the way does.
 */
export function runTo<Method extends OlmMethod>(method: Method, tile: MethodTile<Method>): string {
  if (tile === 'Third cast') return 'run back toward the start and cast on the way';
  return tile === 'Pinky' ? 'run back to the start' : `run to ${tilePlace(method, tile)}`;
}

/**
 * Tiles of one melee lesson each, beside the method's own.
 *
 * `stepOut`: two ticks' run from Thumb, off its own row, so the way back to the hand ends on none of the tiles the
 * way out did (`__tests__/acid.test.ts`).
 * `noWall`: the nearest tile to Pinky on the first row a Flame Wall does not fit around while Olm faces the melee
 * hand (`canSpawnOlmFlameWallAt`). On the East wall that is a row past the 4:1 pack's Flame Skip marker, where one
 * still fits (`__tests__/flameWall.test.ts`).
 * `stepOff`: two tiles toward the middle, off crystals that land on Thumb: he sees the learner there, and a click on
 * the hand is back on Thumb and swinging on the next tick (`__tests__/meleeBack.test.ts`).
 */
const SPECIAL_TILES = {
  stepOut: { name: 'Step out', east: [33, 43], west: [32, 45] },
  noWall: { name: 'No wall here', east: [37, 35], west: [28, 51] },
  stepOff: { name: 'Step off', east: [37, 43], west: [28, 45] },
} as const satisfies Record<string, { readonly name: string } & Readonly<Record<OlmSide, Tile>>>;
export type SpecialTile = keyof typeof SPECIAL_TILES;
export const SPECIAL_TILE_KEYS = Object.keys(SPECIAL_TILES) as readonly SpecialTile[];
export const specialTile = (wall: OlmSide, tile: SpecialTile): Tile => SPECIAL_TILES[tile][wall];
/** Its name on the floor: what it is for. */
export const specialTileName = (tile: SpecialTile): string => SPECIAL_TILES[tile].name;

/**
 * One wall's marker set for `tiles` of `method`, each under its name there. A lesson marks only the wall
 * its world is on (`Variation.markers`), so a world never shows the other wall's tiles.
 */
export function standardPlaces<Method extends OlmMethod>(
  method: Method,
  tiles: readonly MethodTile<Method>[],
  wall: OlmSide,
): { readonly places: readonly Tile[]; readonly placeLabels: readonly string[] } {
  return {
    places: tiles.map((tile) => STANDARD_TILES[wall][tile]),
    placeLabels: tiles.map((tile) => tileName(method, tile) as string),
  };
}

function sameTile(a: Tile, b: Tile): boolean {
  return a[0] === b[0] && a[1] === b[1];
}
