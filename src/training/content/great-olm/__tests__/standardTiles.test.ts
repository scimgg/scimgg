import { describe, expect, it } from 'vitest';
import { getPresetById } from '../../../../data/tilePackPresets';
import { isOlmMainFloorTile, lateralOffset } from '../../../../encounters/greatOlm/constants';
import { placesOf } from '../../../__tests__/floorLabels';
import { TECHS } from '../../../catalog';
import { variationsOf } from '../../../tech';
import type { OlmWall } from '../binding';
import { ORDER_SIGNS, shadowTile } from '../shadowTiles';
import {
  PACK_LABELS,
  STANDARD_LABELS,
  STANDARD_TILES,
  standardLabelAt,
  standardPlaces,
  standardTile,
} from '../standardTiles';
import { floorNameAt } from './olmProof';
import { SHADOW_LESSONS } from './shadowLessons';

/** The lessons' method tiles, read by label from the Solo Standard packs. */
describe('the Great Olm standard tiles', () => {
  it('reads each label from its wall pack, beside the one tile of our own', () => {
    expect(STANDARD_TILES).toEqual({
      east: {
        Pinky: [37, 38],
        Thumb: [37, 41],
        'Mage Back': [37, 43],
        'Mage Mid / Turn': [37, 45],
        'Mage Far': [37, 50],
        'Third cast': [37, 40],
      },
      west: {
        Pinky: [28, 50],
        Thumb: [28, 47],
        'Mage Back': [28, 45],
        'Mage Mid / Turn': [28, 43],
        'Mage Far': [28, 38],
        'Third cast': [28, 48],
      },
    });
  });

  it("are the RuneLite Standard pack's ten tiles, its black ones the thumbs", () => {
    const pack = getPresetById('great_olm_runelite_standard');
    const key = ([x, y]: readonly [number, number]) => `${x},${y}`;
    const ours = (['east', 'west'] as const).flatMap((wall) =>
      PACK_LABELS.map((label) => key(STANDARD_TILES[wall][label])),
    );
    expect(new Set(ours).size).toBe(10);
    expect(pack?.markers.map((marker) => key([marker.x, marker.y])).sort()).toEqual([...ours].sort());
    const black = pack?.markers
      .filter((marker) => marker.color === '#000000')
      .map((marker) => key([marker.x, marker.y]));
    expect(black?.sort()).toEqual([key(STANDARD_TILES.east.Thumb), key(STANDARD_TILES.west.Thumb)].sort());
  });

  it('stand on the floor, each label at the same distance from the center row on both walls', () => {
    for (const label of STANDARD_LABELS) {
      const east = standardTile('east', label);
      const west = standardTile('west', label);
      expect(isOlmMainFloorTile(east[0], east[1]), label).toBe(true);
      expect(isOlmMainFloorTile(west[0], west[1]), label).toBe(true);
      expect(lateralOffset('east', east[1]), label).toBe(lateralOffset('west', west[1]));
    }
  });

  it('names a tile by its label on its own wall only', () => {
    expect(standardLabelAt('east', [37, 45])).toBe('Mage Mid / Turn');
    expect(standardLabelAt('west', [28, 43])).toBe('Mage Mid / Turn');
    expect(standardLabelAt('west', [37, 45])).toBeNull();
    expect(standardLabelAt('east', [36, 45])).toBeNull();
  });

  it("gives a lesson's places on one wall at a time, under what its method calls them", () => {
    expect(standardPlaces('mage', ['Pinky', 'Mage Mid / Turn'], 'east')).toEqual({
      places: [
        [37, 38],
        [37, 45],
      ],
      placeLabels: ['Start', 'Second cast'],
    });
    expect(standardPlaces('melee', ['Pinky', 'Mage Mid / Turn'], 'west')).toEqual({
      places: [
        [28, 50],
        [28, 43],
      ],
      placeLabels: ['Start', 'Turn Olm'],
    });
  });

  it("marks each 5-tick lesson's own wall alone: its pack's tiles and order sign, and our two on its line", () => {
    const pack = getPresetById('great_olm_runelite_5_tick_mage')?.markers ?? [];
    const marked = { west: new Map<string, string>(), east: new Map<string, string>() };
    for (const world of SHADOW_LESSONS) {
      const wall = world.setup as OlmWall;
      const { places, placeLabels } = placesOf(world);
      const shown = new Map(places.map((tile, index) => [tile.join(), placeLabels![index]]));
      if (marked[wall].size === 0) marked[wall] = shown;
      // Every step of a method shows the same tiles.
      expect(shown, world.id).toEqual(marked[wall]);
    }
    const own = (wall: OlmWall) => [...marked[wall]].filter(([tile]) => pack.some(({ x, y }) => `${x},${y}` === tile));
    // Each under the pack's own label, the unlabeled one without; between the walls the whole pack, once.
    expect(Object.fromEntries([...own('west'), ...own('east')])).toEqual(
      Object.fromEntries(pack.map(({ x, y, label }) => [`${x},${y}`, label ?? ''])),
    );
    expect(
      own('west')
        .map(([, label]) => label)
        .sort(),
    ).toEqual(['LR - 2 - PULL - 3 - 1', '', '1', '2', '3'].sort());
    expect(
      own('east')
        .map(([, label]) => label)
        .sort(),
    ).toEqual(['1', '1 - LR - TANK', 'LR']);
    for (const wall of ['west', 'east'] as const) {
      expect(
        [...marked[wall]].filter(([tile]) => !own(wall).some(([each]) => each === tile)),
        wall,
      ).toEqual([
        [shadowTile(wall, 'Past middle').join(), 'Past middle'],
        [shadowTile(wall, 'Way back').join(), 'Way back'],
      ]);
      // On the line of the tile the Longrange cast is made from, and past the middle on the pack's own row.
      const [x] = shadowTile(wall, wall === 'west' ? 'blank' : 'LR');
      expect(shadowTile(wall, 'Past middle')).toEqual([x, standardTile(wall, 'Mage Mid / Turn')[1]]);
      expect(shadowTile(wall, 'Way back')[0]).toBe(x);
      // The sign is no place to stand.
      const { tile } = ORDER_SIGNS[wall];
      expect(isOlmMainFloorTile(tile[0], tile[1])).toBe(false);
    }
  });

  it("marks each other Olm world's own wall alone, its labels on its tiles", () => {
    const walled = TECHS.filter(
      (lesson) =>
        lesson.situation.encounter === 'great_olm' &&
        placesOf(lesson).places.length > 0 &&
        lesson.variations &&
        !SHADOW_LESSONS.some(({ id }) => id === lesson.id),
    );
    expect(walled.length).toBeGreaterThan(0);
    for (const lesson of walled) {
      for (const world of variationsOf(lesson)) {
        const wall = world.setup as OlmWall;
        const at = `${lesson.id} world ${world.variation}`;
        expect(['east', 'west'], at).toContain(wall);
        const { places, placeLabels } = placesOf(world);
        expect(
          places.map((tile) => floorNameAt(lesson.topic === '3:0 mage hand' ? 'mage' : 'melee', wall, tile)),
          at,
        ).toEqual(placeLabels);
      }
    }
  });
});
