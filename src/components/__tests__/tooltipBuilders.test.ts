import { describe, expect, it } from 'vitest';
import type { CacheInfo } from '../../rs/cache/CacheInfo';
import { ObjType } from '../../rs/config/objtype/ObjType';
import type { ObjTypeLoader } from '../../rs/config/objtype/ObjTypeLoader';
import { resolveInventoryClick } from '../ContextMenu';
import { buildGroundItemTooltip, buildInventoryTooltip } from '../Tooltip';

const MOCK_CACHE_INFO: CacheInfo = {
  name: 'test',
  game: 'oldschool',
  environment: 'test',
  revision: 1,
  timestamp: '2024-01-01T00:00:00Z',
  size: 0,
};

/**
 * Mirrors the real cache, which carries Eat/Wield in `inventoryActions` and leaves
 * `groundActions` empty for every item — Drop and Take are client-side ops.
 */
function createObjTypeLoader(name: string, inventoryActions: (string | undefined)[] = []): ObjTypeLoader {
  return {
    load(id: number): ObjType {
      const obj = new ObjType(id, MOCK_CACHE_INFO);
      obj.name = name;
      obj.inventoryActions = inventoryActions;
      return obj;
    },
    getCount() {
      return 1;
    },
    clearCache() {},
  };
}

const actionOf = (content: { lines: { spans: { text: string }[] }[] } | null): string | undefined =>
  content?.lines[0]?.spans[0]?.text;

describe('buildInventoryTooltip', () => {
  const tooltipOf = (itemId: number, loader: ObjTypeLoader, shift = false) =>
    buildInventoryTooltip(resolveInventoryClick(itemId, 0, loader, {}, shift));

  it('shows the cache action when shift is not held', () => {
    expect(actionOf(tooltipOf(385, createObjTypeLoader('Shark', ['Eat'])))).toBe('Eat ');
  });

  it('shows Drop while shift means drop, even though no cache item has a Drop op', () => {
    const content = tooltipOf(385, createObjTypeLoader('Shark', ['Eat']), true);

    expect(actionOf(content)).toBe('Drop ');
    expect(content?.lines[0]?.spans[1]?.text).toBe('Shark');
  });

  it('falls back to Use for an item the cache gives no ops at all', () => {
    expect(actionOf(tooltipOf(995, createObjTypeLoader('Coins')))).toBe('Use ');
  });

  it('names a cataloged wearable the cache knows nothing about, and offers Wear', () => {
    const content = tooltipOf(33639, createObjTypeLoader('null'));

    expect(content?.lines[0]?.spans.map(({ text }) => text)).toEqual(['Wear ', 'Necklace of rupture']);
  });
});

describe('buildGroundItemTooltip', () => {
  it('offers Take, since the cache leaves groundActions empty for every item', () => {
    const content = buildGroundItemTooltip(385, createObjTypeLoader('Shark', ['Eat']));

    expect(actionOf(content)).toBe('Take ');
    expect(content?.lines[0]?.spans[1]?.text).toBe('Shark');
  });
});
