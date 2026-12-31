import type { GamePanelTab } from '../hooks/keybindStore';

/**
 * External store (React `useSyncExternalStore` shaped) for the game panel's
 * active tab.
 *
 * Holding the tab in `App` state instead re-renders the entire simulator tree on
 * every switch: its direct children (`SettingsSidebar`, `Grid`, `PluginsPanel`) are
 * unmemoized and receive freshly-built inline props.
 *
 * Writing here instead notifies only `useSyncExternalStore` subscribers — in
 * practice the single adapter directly above `GamePanel` — so a live tab change
 * commits that subtree and nothing else. Replay recording and the dev harness
 * read/write imperatively via `getSnapshot`/`set`, which is what lets `App`
 * stay out of the update entirely.
 *
 * Same rationale and shape as {@link ReplayFrameStore}.
 */
/** A request to show a tab with its side panel open; a new object for every request. */
export interface GamePanelShowRequest {
  readonly tab: GamePanelTab;
}

export class GamePanelTabStore {
  private tab: GamePanelTab;
  private showRequest: GamePanelShowRequest | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(initial: GamePanelTab = 'inventory') {
    this.tab = initial;
  }

  getSnapshot = (): GamePanelTab => this.tab;

  /** No-ops on an unchanged tab so repeated keypresses cannot spin subscribers. */
  set = (tab: GamePanelTab): void => {
    if (tab === this.tab) return;
    this.tab = tab;
    for (const listener of this.listeners) listener();
  };

  /** The latest {@link show} request, or null before the first. */
  getShowRequest = (): GamePanelShowRequest | null => this.showRequest;

  /**
   * Selects `tab` and asks for the side panel to be shown, as its keybind does: unlike {@link set},
   * it also opens a closed Modern or Mobile panel when `tab` is already the active one.
   */
  show = (tab: GamePanelTab): void => {
    this.tab = tab;
    this.showRequest = { tab };
    for (const listener of this.listeners) listener();
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  // What is on screen, kept apart from the selected tab: Mobile and Modern keep their last tab
  // selected while the panel is closed, and listeners of the tab (replay recording) must not hear
  // a panel open or close.
  private shown: GamePanelTab | null = null;
  private readonly shownListeners = new Set<() => void>();

  /** The tab whose body the panel shows now; null while the panel is closed, hidden or unmounted. */
  getShownTab = (): GamePanelTab | null => this.shown;

  /** Set by the panel itself only (`GamePanel`); no-ops when unchanged. */
  setShownTab = (tab: GamePanelTab | null): void => {
    if (tab === this.shown) return;
    this.shown = tab;
    for (const listener of this.shownListeners) listener();
  };

  subscribeShown = (listener: () => void): (() => void) => {
    this.shownListeners.add(listener);
    return () => {
      this.shownListeners.delete(listener);
    };
  };
}
