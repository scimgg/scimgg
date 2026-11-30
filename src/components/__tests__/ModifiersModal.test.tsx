// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EncounterModifierSelection } from '../../core/encounters/encounterFactory';
import type { EngineRunConfig } from '../../core/engineRunConfig';
import { encounterModifierPresentation } from '../../encounters/practiceChrome';
import { SOL_HEREDIT_MODIFIERS } from '../../encounters/solHeredit/modifiers';
import { ModifiersModal, runModifierSelection } from '../ModifiersModal';

/** The picker over a direct Sol start, whose setup owns its set. */
function renderModal(selection: EncounterModifierSelection = {}) {
  const onRestart = vi.fn();
  const onClose = vi.fn();
  const view = render(
    <ModifiersModal
      encounterName="Sol Heredit"
      modifiers={SOL_HEREDIT_MODIFIERS}
      presentation={encounterModifierPresentation(
        'sol_heredit',
        { infiniteHealth: false, colosseumStartWave: '12' },
        selection,
      )}
      onRestart={onRestart}
      onClose={onClose}
    />,
  );
  return { ...view, onRestart, onClose };
}

const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed');

describe('ModifiersModal', () => {
  afterEach(cleanup);

  it('opens on the selection it is given, with no field to unfold', () => {
    renderModal({ blasphemy: 3, doom: 1 });
    expect(screen.getByRole('dialog', { name: 'Modifiers' })).toBeTruthy();
    expect(pressed('Blasphemy tier III')).toBe('true');
    expect(pressed('Doom tier I')).toBe('true');
    expect(pressed('Bees! off')).toBe('true');
    // The grid is the dialog's body, not the encounter panel's folding field.
    expect(document.querySelector('.cfield')).toBeNull();
  });

  it('restarts with the edited draft', () => {
    const { onRestart, onClose } = renderModal({ blasphemy: 3 });
    fireEvent.click(screen.getByRole('button', { name: 'Blasphemy off' }));
    fireEvent.click(screen.getByRole('button', { name: 'Doom tier II' }));
    expect(pressed('Doom tier II')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Restart fight' }));
    expect(onRestart).toHaveBeenCalledExactlyOnceWith({ doom: 2 });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('restarts with every modifier off when all are switched off', () => {
    const { onRestart } = renderModal({ blasphemy: 3 });
    fireEvent.click(screen.getByRole('button', { name: 'Blasphemy off' }));
    fireEvent.click(screen.getByRole('button', { name: 'Restart fight' }));
    expect(onRestart).toHaveBeenCalledExactlyOnceWith({});
  });

  it('restarts with no set of its own when the shown set was not changed, an edit undone included', () => {
    const { onRestart } = renderModal({ blasphemy: 3 });
    fireEvent.click(screen.getByRole('button', { name: 'Restart fight' }));
    fireEvent.click(screen.getByRole('button', { name: 'Doom tier II' }));
    fireEvent.click(screen.getByRole('button', { name: 'Doom off' }));
    fireEvent.click(screen.getByRole('button', { name: 'Restart fight' }));
    expect(onRestart.mock.calls).toEqual([[undefined], [undefined]]);
  });

  it.each([
    ['Cancel', () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
    ['the close button', () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))],
    ['Escape', () => fireEvent.keyDown(document.body, { key: 'Escape' })],
    [
      'a press on the backdrop',
      () => {
        const overlay = document.querySelector('.modifiers-modal-overlay') as HTMLElement;
        fireEvent.pointerDown(overlay);
        fireEvent.click(overlay);
      },
    ],
  ])('closes on %s without restarting', (_, close) => {
    const { onRestart, onClose } = renderModal({ blasphemy: 3 });
    fireEvent.click(screen.getByRole('button', { name: 'Doom tier II' }));
    close();
    expect(onClose).toHaveBeenCalledOnce();
    expect(onRestart).not.toHaveBeenCalled();
  });

  it('shows why a setup owns no modifiers in place of the grid, with nothing to restart with', () => {
    const onRestart = vi.fn();
    const hint = 'A wave 1 start owns no modifiers: you choose one before wave 1.';
    render(
      <ModifiersModal
        encounterName="Fortis Colosseum"
        modifiers={SOL_HEREDIT_MODIFIERS}
        presentation={encounterModifierPresentation(
          'sol_heredit',
          { infiniteHealth: false, colosseumStartWave: '1' },
          { bees: 2 },
        )}
        onRestart={onRestart}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText(hint)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Bees! tier II' })).toBeNull();
    const restart = screen.getByRole('button', { name: 'Restart fight' }) as HTMLButtonElement;
    expect(restart.disabled).toBe(true);
    fireEvent.click(restart);
    expect(onRestart).not.toHaveBeenCalled();
  });

  it('keeps focus off its buttons, so game keys never re-press a tier', () => {
    renderModal();
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    screen.getByRole('button', { name: 'Doom tier II' }).dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
  });
});

describe('runModifierSelection', () => {
  /** An engine built with `encounterConfig` whose encounter keeps `live`, or none. */
  const engine = (encounterConfig?: Record<string, unknown>, live?: EncounterModifierSelection) => ({
    getConfiguredModifiers: () => live,
    getRunConfig: (): EngineRunConfig =>
      ({
        completionOwnership: 'encounter-owned',
        encounter: { kind: 'sol_heredit', seeds: {} },
        ...(encounterConfig ? { bootstrap: { encounterConfig } } : {}),
      }) as EngineRunConfig,
  });

  it("reads the run's modifiers, keeping only those the encounter offers at a tier it has", () => {
    expect(
      runModifierSelection(engine({ modifiers: { blasphemy: 3, doom: 9, retired: 2 } }), SOL_HEREDIT_MODIFIERS),
    ).toEqual({ blasphemy: 3 });
  });

  it('reads a run started with every modifier off, which carries no encounter config, as none', () => {
    expect(runModifierSelection(engine(), SOL_HEREDIT_MODIFIERS)).toEqual({});
    expect(runModifierSelection(engine({}), SOL_HEREDIT_MODIFIERS)).toEqual({});
    expect(runModifierSelection(engine({ modifiers: null }), SOL_HEREDIT_MODIFIERS)).toEqual({});
  });

  it("prefers the encounter's selection as it stands over the one the run was built with", () => {
    const built = { modifiers: { blasphemy: 3 } };
    expect(runModifierSelection(engine(built, {}), SOL_HEREDIT_MODIFIERS)).toEqual({});
    expect(runModifierSelection(engine(built, { doom: 2, retired: 1 }), SOL_HEREDIT_MODIFIERS)).toEqual({ doom: 2 });
  });
});
