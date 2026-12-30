import { useSyncExternalStore } from 'react';
import { type OfflineMode, type OfflineState, offlineMode } from '../offline/offlineMode';
import { settingsSearchId } from '../settingsSearch/ids';
import { OsrsButton } from './ui/OsrsButton';
import { OsrsCheckbox } from './ui/OsrsCheckbox';
import { SettingRow } from './ui/SettingRow';
import './OfflineSettings.css';

function hintFor(state: OfflineState) {
  switch (state.status) {
    case 'unavailable':
      return 'Offline play is unavailable in this browser.';
    case 'off':
      return (
        <>
          Download the game to this device.
          <br />
          Uses about 20 MB of extra storage.
        </>
      );
    case 'downloading':
      return (
        <>
          <span className="offline-download">
            {state.percent === null ? 'Starting download...' : `Downloading: ${state.percent}%`}
          </span>
          <div
            className="offline-progress"
            role="progressbar"
            aria-label="Offline download"
            aria-valuenow={state.percent ?? undefined}
          >
            {state.percent !== null && <div style={{ width: `${state.percent}%` }} />}
          </div>
        </>
      );
    case 'failed':
      return (
        <>
          <span className="offline-failure">{state.noInternet ? 'No internet connection.' : 'Download failed.'}</span>
          <br />
          {state.noInternet ? 'Reconnect, then select Play offline.' : 'Select Play offline again to resume.'}
        </>
      );
    case 'ready':
      return (
        <>
          <span className="offline-ready">Ready to play without internet.</span>
          <br />
          {state.otherWindowsOpen
            ? 'Close other Scim.GG windows first.'
            : state.updateReady
              ? 'Update downloaded.'
              : 'Updates download only what changed.'}
        </>
      );
  }
}

/** The Offline section of Settings. */
export function OfflineSettings({ mode = offlineMode }: { mode?: OfflineMode }) {
  const state = useSyncExternalStore(mode.subscribe, mode.getState);
  const on = state.status === 'downloading' || state.status === 'ready';
  return (
    <div className="control-group offline-settings">
      <SettingRow
        searchId={settingsSearchId('Offline', 'Play offline')}
        isModified={on}
        onReset={() => void mode.disable()}
        // Announced only while there is something to report.
        hint={
          <div role={state.status === 'off' || state.status === 'unavailable' ? undefined : 'status'}>
            {hintFor(state)}
          </div>
        }
      >
        <OsrsCheckbox
          checked={on}
          label="Play offline"
          disabled={state.status === 'unavailable'}
          onChange={(checked) => void (checked ? mode.enable() : mode.disable())}
        />
      </SettingRow>
      {state.status === 'ready' && state.updateReady && (
        <OsrsButton variant="primary" fullWidth onClick={mode.applyUpdate}>
          Reload to update
        </OsrsButton>
      )}
    </div>
  );
}
