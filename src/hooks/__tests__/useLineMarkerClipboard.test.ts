// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLineMarkerClipboard } from '../useLineMarkerClipboard';

const clipboard = vi.hoisted(() => ({ text: null as string | null }));
vi.mock('../../util/tilePackIO', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../util/tilePackIO')>()),
  readFromClipboard: () => Promise.resolve(clipboard.text),
}));

const group = (visible: boolean, ...tiles: number[]) => ({
  visible,
  lines: tiles.map((tile) => ({
    colour: '#FF000000',
    edge: 'WEST',
    location: { x: 50 * 64 + tile, y: 89 * 64 + tile, plane: 0 },
  })),
});

async function importText(text: string | null) {
  clipboard.text = text;
  const importLines = vi.fn();
  const { result } = renderHook(() => useLineMarkerClipboard({ activeEncounterKind: 'great_olm', importLines }));
  await act(async () => result.current.handleImportLines());
  return { importLines, result };
}

describe('useLineMarkerClipboard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    clipboard.text = null;
  });

  it('imports the lines, says how many, and clears the message', async () => {
    const { importLines, result } = await importText(JSON.stringify([group(true, 1, 2), group(false, 3)]));
    expect(importLines).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ x: 1, y: 1 }),
      expect.objectContaining({ x: 2, y: 2 }),
    ]);
    expect(result.current.lineImportStatus).toBe('Imported 2 lines, skipped 1 hidden');
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(result.current.lineImportStatus).toBeNull();
  });

  it('takes the last message down on a new import, and shows the next one for its full time', async () => {
    const { result } = await importText('nonsense');
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    act(() => result.current.handleImportLines());
    expect(result.current.lineImportStatus).toBeNull();
    await act(async () => {});
    act(() => {
      vi.advanceTimersByTime(2999);
    });
    expect(result.current.lineImportStatus).toBe('No valid lines found for this encounter');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.lineImportStatus).toBeNull();
  });

  it.each([
    [null, 'Clipboard empty or access denied'],
    ['nonsense', 'No valid lines found for this encounter'],
    [JSON.stringify([group(false, 1)]), '1 line for this encounter hidden in RuneLite'],
  ])('imports nothing from %s', async (text, status) => {
    const { importLines, result } = await importText(text);
    expect(importLines).not.toHaveBeenCalled();
    expect(result.current.lineImportStatus).toBe(status);
  });
});
