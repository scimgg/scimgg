import { useRef, useState, useSyncExternalStore } from 'react';
import { type OfflineMode, offlineMode } from '../offline/offlineMode';
import { CloseButton } from './ui/CloseButton';
import { OsrsButton } from './ui/OsrsButton';
import { useLayoutMeasure } from './useLayoutMeasure';
import './UpdateToast.css';

interface UpdateToastProps {
  /** Wait through fights, replays and layouts with no room for the notice. */
  busy: boolean;
  mode?: OfflineMode;
}

/**
 * Says that offline play has downloaded a new version. It stays until answered; once closed, Settings
 * still offers the reload. Mounted for the whole session, which is also what starts the update checks.
 */
export function UpdateToast({ busy, mode = offlineMode }: UpdateToastProps) {
  const state = useSyncExternalStore(mode.subscribe, mode.getState);
  const [dismissed, setDismissed] = useState(false);
  if (busy || dismissed || state.status !== 'ready' || !state.updateReady) return null;
  return (
    <UpdateNotice
      text={state.otherWindowsOpen ? 'Close other windows first' : 'Update ready'}
      onReload={mode.applyUpdate}
      onDismiss={() => setDismissed(true)}
    />
  );
}

const DEFAULT_TOP = 48;

interface UpdateNoticeProps {
  text: string;
  onReload: () => void;
  onDismiss: () => void;
}

function UpdateNotice({ text, onReload, onDismiss }: UpdateNoticeProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(DEFAULT_TOP);
  // Only measure while visible. A portrait phone needs the space below the map; on a wide
  // screen the same notice fits beside it. Use the real positions, including moved panels.
  useLayoutMeasure(ref, () => {
    const toast = ref.current;
    if (!toast?.parentElement) return [];
    const box = toast.getBoundingClientRect();
    const hud = toast.parentElement.querySelectorAll(
      '.launcher-row--live .top-chrome__item, .launcher-btn--mobile-explore, [data-tutorial="minimap"], [data-tutorial="boss-health-bar-panel"]',
    );
    const obstacles = Array.from(hud, (item) => item.getBoundingClientRect()).sort((a, b) => a.top - b.top);
    let y = DEFAULT_TOP;
    for (const rect of obstacles) {
      if (rect.right > box.left && rect.left < box.right && rect.top < y + box.height) {
        y = Math.max(y, Math.ceil(rect.bottom) + 8);
      }
    }
    setTop(y);
    return [toast, ...hud];
  }, []);
  return (
    <div ref={ref} className="update-toast" role="status" style={{ top }}>
      <span>{text}</span>
      <OsrsButton variant="primary" onClick={onReload}>
        Reload
      </OsrsButton>
      <CloseButton onClick={onDismiss} aria-label="Dismiss update" />
    </div>
  );
}
