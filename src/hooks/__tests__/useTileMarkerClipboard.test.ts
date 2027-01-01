// @vitest-environment happy-dom

import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { exportRuneLiteMarkers } from '../../util/tilePackIO';
import { useTileMarkerClipboard } from '../useTileMarkerClipboard';

const MARKER = { x: 30, y: 36, color: '#FFD700', opacity: 1 };

afterEach(() => vi.unstubAllGlobals());

it.each([
  { lockedMeanwhile: false, writes: 1, status: 'Imported 1 markers' },
  { lockedMeanwhile: true, writes: 0, status: 'Markers not imported' },
])('writes $writes time(s) when the markers are locked while the clipboard is read: $lockedMeanwhile', async ({
  lockedMeanwhile,
  writes,
  status,
}) => {
  let finishRead: (text: string) => void = () => {};
  const read = new Promise<string>((resolve) => {
    finishRead = resolve;
  });
  vi.stubGlobal('navigator', { clipboard: { readText: () => read } });
  const importMarkers = vi.fn();
  const { result, rerender } = renderHook(
    ({ readOnly }) => useTileMarkerClipboard({ activeEncounterKind: 'yama_p3', markers: [], importMarkers, readOnly }),
    { initialProps: { readOnly: false } },
  );
  act(() => result.current.handleImportMarkers());
  rerender({ readOnly: lockedMeanwhile });
  await act(async () => finishRead(exportRuneLiteMarkers([MARKER], 'yama_p3')!));
  expect(importMarkers).toHaveBeenCalledTimes(writes);
  expect(result.current.importExportStatus).toBe(status);
});
