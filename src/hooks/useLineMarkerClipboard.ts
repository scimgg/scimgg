import { useCallback, useEffect, useRef, useState } from 'react';
import type { LineMarker } from '../types/lineMarkers';
import { importRuneLiteLines } from '../util/linePackIO';
import { readFromClipboard } from '../util/tilePackIO';

interface UseLineMarkerClipboardArgs {
  activeEncounterKind: string;
  importLines: (lines: LineMarker[]) => void;
}

const STATUS_TIMEOUT_MS = 3000;

const countLines = (count: number): string => `${count} ${count === 1 ? 'line' : 'lines'}`;

export function useLineMarkerClipboard({ activeEncounterKind, importLines }: UseLineMarkerClipboardArgs) {
  const [lineImportStatus, setLineImportStatus] = useState<string | null>(null);
  const clearTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(clearTimer.current), []);

  const showStatus = useCallback((status: string) => {
    window.clearTimeout(clearTimer.current);
    setLineImportStatus(status);
    clearTimer.current = window.setTimeout(() => setLineImportStatus(null), STATUS_TIMEOUT_MS);
  }, []);

  const handleImportLines = useCallback(() => {
    // Taken down first: the message fades by a CSS animation, which only a new element restarts.
    window.clearTimeout(clearTimer.current);
    setLineImportStatus(null);
    readFromClipboard().then((text) => {
      if (!text) {
        showStatus('Clipboard empty or access denied');
        return;
      }
      const imported = importRuneLiteLines(text, activeEncounterKind);
      const hiddenCount = imported?.hiddenCount ?? 0;
      if (!imported || imported.lines.length === 0) {
        showStatus(
          hiddenCount > 0
            ? `${countLines(hiddenCount)} for this encounter hidden in RuneLite`
            : 'No valid lines found for this encounter',
        );
        return;
      }
      importLines(imported.lines);
      showStatus(
        `Imported ${countLines(imported.lines.length)}${hiddenCount > 0 ? `, skipped ${hiddenCount} hidden` : ''}`,
      );
    });
  }, [activeEncounterKind, importLines, showStatus]);

  return { lineImportStatus, handleImportLines };
}
