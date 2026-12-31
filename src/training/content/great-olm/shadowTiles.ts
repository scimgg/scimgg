import { getPresetById } from '../../../data/tilePackPresets';
import type { Tile } from '../../model';
import type { OlmWall } from './binding';

/**
 * The 5-tick mage hand's tiles, as players' own tile packs mark them: the RuneLite 5 Tick Mage pack's, with
 * its own labels, and two of ours for the casts between its labels. Unlike the other Olm methods' tiles
 * they keep the pack's names: the labels are the order of the lap, and players know them.
 */

const PACK_ID = 'great_olm_runelite_5_tick_mage';

/** The pack's marker on `[x, y]`, which must carry `label`; `undefined` for the one it leaves without. */
function packTile(x: number, y: number, label: string | undefined): Tile {
  const marker = getPresetById(PACK_ID)?.markers.find((each) => each.x === x && each.y === y);
  if (marker === undefined || marker.label !== label) {
    throw new Error(`Great Olm training: tile pack ${PACK_ID} has no '${label ?? ''}' marker on [${x}, ${y}]`);
  }
  return [x, y];
}

/**
 * The parts of each wall's lap in their order, written beside its mage hand. A sign: Olm is on that wall, so
 * nobody stands there. What each part is: `LAP_PARTS` in `shadowCycle.ts`.
 */
export const ORDER_SIGNS: Readonly<Record<OlmWall, { readonly text: string; readonly tile: Tile }>> = {
  west: { text: 'LR - 2 - PULL - 3 - 1', tile: packTile(27, 40, 'LR - 2 - PULL - 3 - 1') },
  east: { text: '1 - LR - TANK', tile: packTile(38, 48, '1 - LR - TANK') },
};

/**
 * Our two tiles, both on the line of the blank tile or LR, so the runs between the drags go straight back and
 * forth along it. The packs go to `Mage Mid / Turn` instead, across the room on `Past middle`'s row: the row is
 * all that counts (`docs/encounters/great-olm-policy.md`).
 *
 * `Past middle`: the first row Olm can't see facing the melee hand. Anywhere past it works, so it is a guide.
 * `Way back`: where the staff reaches the hand from on Accurate, one tick from the blank tile or LR.
 */
const LINE_TILES = {
  west: { 'Past middle': [33, 43], 'Way back': [33, 48] },
  east: { 'Past middle': [31, 45], 'Way back': [31, 40] },
} as const satisfies Record<OlmWall, Record<string, Tile>>;

/** `blank` is the West wall's tile the pack leaves without a label. */
export type ShadowTile = '1' | '2' | '3' | 'LR' | 'blank' | keyof (typeof LINE_TILES)['west'];

const TILES: Readonly<Record<OlmWall, Readonly<Partial<Record<ShadowTile, Tile>>>>> = {
  west: {
    blank: packTile(33, 50, undefined),
    '1': packTile(35, 49, '1'),
    '2': packTile(35, 47, '2'),
    '3': packTile(35, 45, '3'),
    ...LINE_TILES.west,
  },
  east: {
    '1': packTile(30, 39, '1'),
    LR: packTile(31, 38, 'LR'),
    ...LINE_TILES.east,
  },
};

export function shadowTile(wall: OlmWall, name: ShadowTile): Tile {
  const tile = TILES[wall][name];
  if (tile === undefined) throw new Error(`Great Olm training: no '${name}' tile on the ${wall} wall`);
  return tile;
}

/** `to` in a sentence: "run to tile 2", "run to the Way back tile", "run past the middle". */
export function inWords(to: ShadowTile): string {
  if (to === 'Past middle') return 'past the middle';
  if (to === 'Way back') return 'to the Way back tile';
  return to === 'blank' ? 'to the blank tile' : to === 'LR' ? 'to the LR tile' : `to tile ${to}`;
}

/** `wall`'s whole marker set, the order sign with it, each under the label its pack has. */
export function shadowPlaces(wall: OlmWall): {
  readonly places: readonly Tile[];
  readonly placeLabels: readonly string[];
} {
  const { text, tile: sign } = ORDER_SIGNS[wall];
  const tiles = Object.entries(TILES[wall]);
  return {
    places: [sign, ...tiles.map(([, tile]) => tile)],
    placeLabels: [text, ...tiles.map(([name]) => (name === 'blank' ? '' : name))],
  };
}
