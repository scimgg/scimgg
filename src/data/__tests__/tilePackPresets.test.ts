import { describe, expect, it } from 'vitest';
import type { RuneLiteGroundMarkerPoint } from '../../types/tileMarkers';
import { exportRuneLiteMarkers } from '../../util/tilePackIO';
import { getListedPresetsForEncounter, getPresetsForEncounter } from '../tilePackPresets';

describe('Zuk tile-marker preset', () => {
  it('registers the Zuk Inferno markers with the shared semantic colors', () => {
    const presets = getPresetsForEncounter('zuk');

    const preset = presets.find((candidate) => candidate.id === 'zuk_inferno');

    expect(preset).toBeDefined();
    expect(preset?.description).toBe('Zuk safe columns, danger tiles, and positional references');
    expect(preset?.markers).toHaveLength(14);
    expect(preset?.markers.map(({ x, y }) => [x, y])).toEqual([
      [36, 46],
      [42, 46],
      [26, 46],
      [20, 46],
      [40, 46],
      [39, 46],
      [38, 46],
      [31, 45],
      [23, 46],
      [22, 46],
      [24, 46],
      [33, 43],
      [32, 29],
      [26, 34],
    ]);
    expect(preset?.markers.filter((marker) => marker.color === '#00BFA5')).toHaveLength(4);
    expect(preset?.markers.filter((marker) => marker.color === '#FF6B35')).toHaveLength(7);
    expect(preset?.markers.filter((marker) => marker.color === '#90A4AE')).toHaveLength(3);
    expect(preset?.markers).toContainEqual({ x: 31, y: 45, color: '#FF6B35', opacity: 0.8, label: 'UNSAFE' });
  });
});

describe('Duke tile-marker preset', () => {
  it('offers the supplied route as an opt-in pack with RuneLite-compatible markers', () => {
    const preset = getListedPresetsForEncounter('duke').find(({ id }) => id === 'duke_tiles');
    expect(preset).toBeDefined();
    expect(preset?.defaultActive).toBeFalsy();

    const exported = exportRuneLiteMarkers(preset?.markers ?? [], 'duke');
    expect(exported).not.toBeNull();
    const points: RuneLiteGroundMarkerPoint[] = JSON.parse(exported ?? '[]');
    expect(points).toHaveLength(25);
    expect(points.every(({ regionId, z }) => regionId === 12132 && z === 0)).toBe(true);
    expect(points.filter(({ label }) => label === 'WAIT')).toEqual([
      { regionId: 12132, regionX: 35, regionY: 49, z: 0, color: '#B51DD362', label: 'WAIT' },
      { regionId: 12132, regionX: 27, regionY: 49, z: 0, color: '#B51DD362', label: 'WAIT' },
    ]);
    expect(points).toContainEqual({ regionId: 12132, regionX: 30, regionY: 50, z: 0, color: '#C700F1FF', label: '1' });
  });
});
