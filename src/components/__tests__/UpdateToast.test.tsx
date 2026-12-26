// @vitest-environment happy-dom

import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { OfflineMode } from '../../offline/offlineMode';
import { UpdateToast } from '../UpdateToast';

function modeWith(updateReady: boolean, otherWindowsOpen = false) {
  const state = { status: 'ready', updateReady, otherWindowsOpen } as const;
  return {
    subscribe: () => () => {},
    getState: () => state,
    enable: vi.fn(async () => {}),
    disable: vi.fn(async () => {}),
    applyUpdate: vi.fn(),
  } satisfies OfflineMode;
}

it('offers the reload once a new version is downloaded', () => {
  const mode = modeWith(true);
  render(<UpdateToast busy={false} mode={mode} />);
  expect(screen.getByRole('status')).toHaveTextContent('Update ready');
  fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
  expect(mode.applyUpdate).toHaveBeenCalledOnce();
});

it('says when other windows hold the update back, and can be tried again', () => {
  const mode = modeWith(true, true);
  render(<UpdateToast busy={false} mode={mode} />);
  expect(screen.getByRole('status')).toHaveTextContent('Close other windows first');
  fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
  expect(mode.applyUpdate).toHaveBeenCalledOnce();
});

it('waits for a fight to end, and stays closed once dismissed', () => {
  const mode = modeWith(true);
  const view = render(<UpdateToast busy mode={mode} />);
  expect(screen.queryByRole('status')).toBeNull();
  view.rerender(<UpdateToast busy={false} mode={mode} />);
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss update' }));
  expect(screen.queryByRole('status')).toBeNull();
  expect(mode.applyUpdate).not.toHaveBeenCalled();
});

it('says nothing without an update', () => {
  render(<UpdateToast busy={false} mode={modeWith(false)} />);
  expect(screen.queryByRole('status')).toBeNull();
});
