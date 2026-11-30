// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlayInterfaceSound } from '../../../audio/interfaceSounds';
import type { EncounterCommand } from '../../../core/encounters/commands';
import type { EncounterSnapshot } from '../../../core/encounters/snapshot';
import { EncounterRunPrompt } from '../../practiceChrome';
import { ColosseumIntermission } from '../ColosseumIntermission';
import { type ColosseumRunPublicState, DIRECT_SOL_RUN_STATE } from '../waves/snapshot';

/** A wave-4 start at its opening offer, with the set configured in setup (`origin: 'set'`). */
const RUN: ColosseumRunPublicState = {
  startWave: 4,
  wave: 4,
  stage: 'intermission',
  waveStartTick: null,
  waveCompletedTick: null,
  reinforcementTick: null,
  solControlTick: null,
  offer: {
    wave: 4,
    options: [
      { id: 'doom', tier: 2 },
      { id: 'bees', tier: 1 },
      { id: 'quartet', tier: 1 },
    ],
    // The panel reads the options alone, so the fixture keeps the eligible picks to them.
    eligible: [
      { id: 'doom', tier: 2 },
      { id: 'bees', tier: 1 },
      { id: 'quartet', tier: 1 },
    ],
  },
  picks: [
    { origin: 'set', wave: null, id: 'doom', tier: 1, tick: null },
    { origin: 'set', wave: null, id: 'totemic', tier: 1, tick: null },
    { origin: 'set', wave: null, id: 'myopia', tier: 1, tick: null },
  ],
};

const snapshot = (run: ColosseumRunPublicState | undefined) =>
  ({ kind: 'sol_heredit', state: { modifiers: {}, run }, visuals: {} }) as unknown as EncounterSnapshot;

/** The prompt as the app mounts it (`EncounterRunPrompt`), one instance per offer of one attempt. */
function renderPanel(
  run: ColosseumRunPublicState = RUN,
  execute = vi.fn<(command: EncounterCommand) => boolean>(() => true),
  mobileLayout = false,
) {
  const playSound = vi.fn<PlayInterfaceSound>();
  const view = render(
    <EncounterRunPrompt
      snapshot={snapshot(run)}
      attempt={0}
      currentTick={0}
      execute={execute}
      mobileLayout={mobileLayout}
      playSound={playSound}
    />,
  );
  return { ...view, execute, playSound };
}

const option = (name: RegExp) =>
  within(screen.getByRole('group', { name: 'Modifiers on offer' })).getByRole('button', { name });
const continueButton = () => screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement;
/** The detail line's shown text (not the hidden copies that size it). */
const detail = () => document.querySelector('.colosseum-intermission__detail-text[aria-live]')?.textContent ?? '';
/** The owned set: information only, never a control. */
const ownedEntries = () => within(screen.getByRole('list', { name: 'Owned modifiers' })).getAllByRole('listitem');
const showButton = (wave: number) => screen.getByRole('button', { name: new RegExp(`^Wave ${wave}`) });

describe('ColosseumIntermission', () => {
  afterEach(cleanup);

  it('shows the three offers as tiles at the tier each would become', () => {
    renderPanel();
    const offers = within(screen.getByRole('group', { name: 'Modifiers on offer' })).getAllByRole('button');
    // Doom is owned at I, so it is offered at II. A single-tier modifier carries no numeral.
    expect(offers.map((offer) => offer.textContent)).toEqual(['Doom II', 'Bees! I', 'Quartet']);
    for (const offer of offers) expect(offer.getAttribute('aria-pressed')).toBe('false');
    expect(detail()).toBe('Point at a modifier to read it; click to choose.');
  });

  it('describes the option a mouse is on, else the chosen one, and what an upgrade raises', () => {
    const { playSound } = renderPanel();
    fireEvent.pointerOver(option(/^Doom II/), { pointerType: 'mouse' });
    expect(detail()).toBe('Doom II Doom kills at 10 stacks. Up from Doom I.');
    fireEvent.pointerOut(option(/^Doom II/), { pointerType: 'mouse' });
    fireEvent.click(option(/^Bees! I/));
    expect(detail()).toBe('Bees! I 1 bee swarm');
    // A touch never points: the line keeps following the choice.
    fireEvent.pointerOver(option(/^Quartet/), { pointerType: 'touch' });
    expect(detail()).toBe('Bees! I 1 bee swarm');
    expect(playSound.mock.calls).toEqual([['colosseumOptionHover'], ['select']]);
  });

  it('describes an owned modifier while the mouse is on it, as information only', () => {
    const { execute, playSound } = renderPanel();
    fireEvent.click(option(/^Bees! I/));
    playSound.mockClear();
    const totemic = ownedEntries()[1];
    // Not a control: no button, no pressed state, no sound and no pointer cursor (CSS, below).
    expect(within(screen.getByRole('list', { name: 'Owned modifiers' })).queryAllByRole('button')).toEqual([]);
    expect(totemic.hasAttribute('aria-pressed')).toBe(false);
    fireEvent.pointerOver(totemic, { pointerType: 'mouse' });
    expect(detail()).toBe(
      `Totemic At half HP a totem appears beside the enemy and heals it every 6 ticks while it is hurt. A destroyed totem returns 2 minutes later. From setup.`,
    );
    expect(totemic.classList.contains('is-described')).toBe(true);
    fireEvent.click(totemic);
    fireEvent.pointerOut(totemic, { pointerType: 'mouse' });
    // Leaving it shows the choice again; the click changed nothing.
    expect(detail()).toBe('Bees! I 1 bee swarm');
    expect(totemic.classList.contains('is-described')).toBe(false);
    expect(option(/^Bees! I/).getAttribute('aria-pressed')).toBe('true');
    expect(playSound).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it('keeps the detail line as tall as its longest description, so pointing never moves Continue', () => {
    renderPanel();
    const sizers = [...document.querySelectorAll('.colosseum-intermission__detail-text.is-sizer')];
    expect(sizers.map((sizer) => sizer.textContent)).toEqual([
      'Doom II Doom kills at 10 stacks. Up from Doom I.',
      'Bees! I 1 bee swarm',
      `Quartet ${'One berserker, archer or seer, chosen at random, sticks beside you and attacks every 6 ticks.'}`,
      // What is owned can be described there too.
      'Doom I Every damaging enemy hit adds a stack of Doom; 15 stacks kill you. From setup.',
      'Totemic At half HP a totem appears beside the enemy and heals it every 6 ticks while it is hurt. A destroyed totem returns 2 minutes later. From setup.',
      'Myopia I Attack range is reduced by 2 tiles; manually cast spells are unaffected. From setup.',
    ]);
    for (const sizer of sizers) expect(sizer.getAttribute('aria-hidden')).toBe('true');
  });

  it('names the wave it leads into and lists what is owned, with where each tier came from', () => {
    renderPanel();
    expect(screen.getByRole('region', { name: 'Choose a modifier for wave 4' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Wave 4' })).toBeTruthy();
    expect(screen.getByText('Choose a modifier')).toBeTruthy();
    const owned = ownedEntries().map((entry) => entry.getAttribute('aria-label'));
    expect(owned).toEqual(['Doom I, from setup', 'Totemic, from setup', 'Myopia I, from setup']);
  });

  it('says which wave was completed on a later intermission, and that Sol Heredit is next on wave 12', () => {
    renderPanel({ ...RUN, startWave: 1, wave: 5, offer: { ...RUN.offer!, wave: 5 } });
    expect(screen.getByText('Wave 4 complete')).toBeTruthy();
    cleanup();
    renderPanel({ ...RUN, startWave: 1, wave: 12, offer: { ...RUN.offer!, wave: 12 } });
    expect(screen.getByRole('heading', { name: 'Wave 12' })).toBeTruthy();
    expect(screen.getByText('Wave 11 complete · Sol Heredit is next')).toBeTruthy();
  });

  it('heads a later intermission with the wave just completed, and the owned tier is the highest picked', () => {
    renderPanel({
      ...RUN,
      startWave: 1,
      wave: 3,
      offer: { ...RUN.offer!, wave: 3 },
      picks: [
        { origin: 'live', wave: 1, id: 'doom', tier: 1, tick: 0 },
        { origin: 'live', wave: 2, id: 'doom', tier: 2, tick: 140 },
      ],
    });
    expect(screen.getByRole('heading', { name: 'Wave 3' })).toBeTruthy();
    expect(screen.getByText('Wave 2 complete')).toBeTruthy();
    // The source is the pick that gave the tier now held.
    expect(ownedEntries().map((entry) => entry.getAttribute('aria-label'))).toEqual(['Doom II, picked for wave 2']);
  });

  it('keeps Continue disabled until an option is selected, and selecting only highlights it', () => {
    const { execute } = renderPanel();
    expect(continueButton().disabled).toBe(true);
    fireEvent.click(option(/^Bees! I/));
    expect(option(/^Bees! I/).getAttribute('aria-pressed')).toBe('true');
    expect(continueButton().disabled).toBe(false);
    // Changing the selection is still only a highlight.
    fireEvent.click(option(/^Doom II/));
    expect(option(/^Doom II/).getAttribute('aria-pressed')).toBe('true');
    expect(option(/^Bees! I/).getAttribute('aria-pressed')).toBe('false');
    expect(execute).not.toHaveBeenCalled();
  });

  it('clears the selection when the selected option is clicked again, as the game does', () => {
    renderPanel();
    fireEvent.click(option(/^Bees! I/));
    fireEvent.click(option(/^Bees! I/));
    expect(option(/^Bees! I/).getAttribute('aria-pressed')).toBe('false');
    expect(continueButton().disabled).toBe(true);
  });

  it("plays the client's select sound on every option click and its hover sound for a mouse only", () => {
    const { playSound } = renderPanel();
    fireEvent.click(option(/^Bees! I/));
    fireEvent.click(option(/^Bees! I/));
    expect(playSound.mock.calls).toEqual([['select'], ['select']]);
    playSound.mockClear();
    fireEvent.pointerOver(option(/^Doom II/), { pointerType: 'mouse' });
    fireEvent.pointerOver(option(/^Quartet/), { pointerType: 'touch' });
    expect(playSound.mock.calls).toEqual([['colosseumOptionHover']]);
    // Continue plays nothing here: the run's own sound marks the tick the choice is taken.
    playSound.mockClear();
    fireEvent.click(continueButton());
    expect(playSound).not.toHaveBeenCalled();
  });

  it('sends exactly one confirm-modifier for the offer on Continue', () => {
    const { execute } = renderPanel();
    fireEvent.click(option(/^Doom II/));
    fireEvent.click(continueButton());
    fireEvent.click(continueButton());
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledWith({
      encounter: 'sol_heredit',
      type: 'confirm-modifier',
      wave: 4,
      modifierId: 'doom',
    });
    expect(continueButton().disabled).toBe(true);
  });

  it('hides and reopens without sending anything or drawing new offers, keeping the selection', () => {
    const { execute } = renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Hide the modifier choice' }));
    // Nothing chosen yet: the bar asks for a choice and offers no Continue.
    expect(screen.queryByRole('group', { name: 'Modifiers on offer' })).toBeNull();
    expect(showButton(4).textContent).toBe('Wave 4Choose a modifier');
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    fireEvent.click(showButton(4));
    fireEvent.click(option(/^Bees! I/));
    fireEvent.click(screen.getByRole('button', { name: 'Hide the modifier choice' }));
    expect(showButton(4).textContent).toBe('Wave 4Bees! I');
    fireEvent.click(showButton(4));
    const offers = within(screen.getByRole('group', { name: 'Modifiers on offer' })).getAllByRole('button');
    expect(offers.map((offer) => offer.textContent)).toEqual(['Doom II', 'Bees! I', 'Quartet']);
    expect(option(/^Bees! I/).getAttribute('aria-pressed')).toBe('true');
    expect(execute).not.toHaveBeenCalled();
  });

  it("sends the choice from the hidden bar's Continue, once", () => {
    const { execute } = renderPanel();
    fireEvent.click(option(/^Doom II/));
    fireEvent.click(screen.getByRole('button', { name: 'Hide the modifier choice' }));
    expect(screen.getByRole('group', { name: 'Choose a modifier for wave 4' })).toBeTruthy();
    fireEvent.click(continueButton());
    fireEvent.click(continueButton());
    expect(execute.mock.calls.map(([command]) => command)).toEqual([
      { encounter: 'sol_heredit', type: 'confirm-modifier', wave: 4, modifierId: 'doom' },
    ]);
    expect(continueButton().disabled).toBe(true);
  });

  it('hides on Escape and sends nothing', () => {
    const { execute } = renderPanel();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(showButton(4)).toBeTruthy();
    expect(execute).not.toHaveBeenCalled();
  });

  it('offers Continue again when the engine refuses to queue the choice', () => {
    const execute = vi.fn<(command: EncounterCommand) => boolean>(() => false);
    renderPanel(RUN, execute);
    fireEvent.click(option(/^Doom II/));
    fireEvent.click(continueButton());
    expect(continueButton().disabled).toBe(false);
  });

  it('offers Continue again once a tick passes with the offer still open (the run refused it)', () => {
    const execute = vi.fn<(command: EncounterCommand) => boolean>(() => true);
    const { rerender } = render(
      <EncounterRunPrompt snapshot={snapshot(RUN)} attempt={0} currentTick={10} execute={execute} />,
    );
    fireEvent.click(option(/^Doom II/));
    fireEvent.click(continueButton());
    expect(continueButton().disabled).toBe(true);
    rerender(<EncounterRunPrompt snapshot={snapshot(RUN)} attempt={0} currentTick={11} execute={execute} />);
    expect(continueButton().disabled).toBe(false);
  });

  it('starts the next offer unselected and open', () => {
    const execute = vi.fn<(command: EncounterCommand) => boolean>(() => true);
    const { rerender } = render(
      <EncounterRunPrompt snapshot={snapshot(RUN)} attempt={0} currentTick={0} execute={execute} />,
    );
    fireEvent.click(option(/^Doom II/));
    fireEvent.click(screen.getByRole('button', { name: 'Hide the modifier choice' }));
    const next: ColosseumRunPublicState = {
      ...RUN,
      wave: 5,
      offer: {
        wave: 5,
        options: [
          { id: 'solarflare', tier: 1 },
          { id: 'bees', tier: 1 },
          { id: 'frailty', tier: 1 },
        ],
        eligible: [
          { id: 'solarflare', tier: 1 },
          { id: 'bees', tier: 1 },
          { id: 'frailty', tier: 1 },
        ],
      },
      picks: [...RUN.picks, { origin: 'live', wave: 4, id: 'doom', tier: 2, tick: 1 }],
    };
    rerender(<EncounterRunPrompt snapshot={snapshot(next)} attempt={0} currentTick={300} execute={execute} />);
    expect(screen.getByText('Wave 4 complete')).toBeTruthy();
    expect(continueButton().disabled).toBe(true);
    for (const offer of within(screen.getByRole('group', { name: 'Modifiers on offer' })).getAllByRole('button')) {
      expect(offer.getAttribute('aria-pressed')).toBe('false');
    }
  });

  describe('across a restart on the same wave', () => {
    /** The same wave-4 opening a restart draws again, with another seed's offer. */
    const REDRAWN: ColosseumRunPublicState = {
      ...RUN,
      offer: {
        wave: 4,
        options: [
          { id: 'bees', tier: 1 },
          { id: 'quartet', tier: 1 },
          { id: 'frailty', tier: 1 },
        ],
        eligible: [
          { id: 'bees', tier: 1 },
          { id: 'quartet', tier: 1 },
          { id: 'frailty', tier: 1 },
        ],
      },
    };

    function renderAttempt(execute = vi.fn<(command: EncounterCommand) => boolean>(() => true)) {
      const view = render(
        <EncounterRunPrompt snapshot={snapshot(RUN)} attempt={1} currentTick={0} execute={execute} />,
      );
      const restart = (run: ColosseumRunPublicState, attempt = 2) =>
        view.rerender(
          <EncounterRunPrompt snapshot={snapshot(run)} attempt={attempt} currentTick={0} execute={execute} />,
        );
      return { ...view, execute, restart };
    }

    it('starts unselected and open when the restart draws the same offer', () => {
      const { restart } = renderAttempt();
      fireEvent.click(option(/^Doom II/));
      fireEvent.click(screen.getByRole('button', { name: 'Hide the modifier choice' }));
      restart(RUN);
      expect(screen.getByRole('group', { name: 'Modifiers on offer' })).toBeTruthy();
      expect(option(/^Doom II/).getAttribute('aria-pressed')).toBe('false');
      expect(continueButton().disabled).toBe(true);
    });

    it("drops a pending send, so the new attempt's tick 0 is not mistaken for it", () => {
      const { execute, restart } = renderAttempt();
      fireEvent.click(option(/^Doom II/));
      fireEvent.click(continueButton());
      expect(continueButton().disabled).toBe(true);
      restart(RUN);
      fireEvent.click(option(/^Bees! I/));
      expect(continueButton().disabled).toBe(false);
      fireEvent.click(continueButton());
      expect(execute.mock.calls.map(([command]) => command)).toEqual([
        { encounter: 'sol_heredit', type: 'confirm-modifier', wave: 4, modifierId: 'doom' },
        { encounter: 'sol_heredit', type: 'confirm-modifier', wave: 4, modifierId: 'bees' },
      ]);
    });

    it('never sends a choice the new offer does not hold', () => {
      const { execute, restart } = renderAttempt();
      fireEvent.click(option(/^Doom II/));
      restart(REDRAWN);
      expect(continueButton().disabled).toBe(true);
      fireEvent.click(continueButton());
      expect(execute).not.toHaveBeenCalled();
      // Even within one attempt, an option the offer no longer holds is no choice.
      cleanup();
      const same = renderAttempt();
      fireEvent.click(option(/^Doom II/));
      same.restart(REDRAWN, 1);
      expect(continueButton().disabled).toBe(true);
      fireEvent.click(continueButton());
      expect(same.execute).not.toHaveBeenCalled();
    });

    it('drops what Mobile was inspecting', () => {
      const execute = vi.fn<(command: EncounterCommand) => boolean>(() => true);
      const { rerender } = render(
        <EncounterRunPrompt snapshot={snapshot(RUN)} attempt={1} currentTick={0} execute={execute} mobileLayout />,
      );
      fireEvent.pointerOver(ownedEntries()[0], { pointerType: 'touch' });
      expect(detail()).toBe('Doom I Every damaging enemy hit adds a stack of Doom; 15 stacks kill you. From setup.');
      rerender(
        <EncounterRunPrompt snapshot={snapshot(RUN)} attempt={2} currentTick={0} execute={execute} mobileLayout />,
      );
      expect(detail()).toBe('Tap a modifier to see what it does.');
    });
  });

  describe('choosing another eligible modifier', () => {
    /** The run accepts two picks beyond the three it drew: Blasphemy at II (owned at I) and Solarflare. */
    const WIDE: ColosseumRunPublicState = {
      ...RUN,
      offer: {
        ...RUN.offer!,
        eligible: [
          { id: 'solarflare', tier: 1 },
          { id: 'doom', tier: 2 },
          { id: 'blasphemy', tier: 2 },
          { id: 'bees', tier: 1 },
          { id: 'quartet', tier: 1 },
        ],
      },
      picks: [...RUN.picks, { origin: 'set', wave: null, id: 'blasphemy', tier: 1, tick: null }],
    };
    const toggle = () => screen.getByRole('button', { name: 'Choose another modifier' });
    const other = (name: RegExp) =>
      within(screen.getByRole('group', { name: 'Other modifiers' })).getByRole('button', { name });

    it('offers no way past the three when the run accepts nothing else', () => {
      renderPanel();
      expect(screen.queryByRole('button', { name: /^Choose another/ })).toBeNull();
    });

    it("offers no way past wave 1's fixed three, on either layout", () => {
      const first = [
        { id: 'blasphemy', tier: 1 },
        { id: 'relentless', tier: 1 },
        { id: 'frailty', tier: 1 },
      ] as const;
      const wave1: ColosseumRunPublicState = {
        ...RUN,
        startWave: 1,
        wave: 1,
        offer: { wave: 1, options: [...first], eligible: [...first] },
        picks: [],
      };
      for (const mobile of [false, true]) {
        renderPanel(wave1, undefined, mobile);
        expect(screen.queryByRole('button', { name: /^Choose another/ })).toBeNull();
        cleanup();
      }
    });

    it('opens the eligible picks the offer left out, in display order and at their tier', () => {
      renderPanel(WIDE);
      expect(toggle().textContent).toBe('+2more');
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(screen.queryByRole('group', { name: 'Other modifiers' })).toBeNull();
      fireEvent.click(toggle());
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      const others = within(screen.getByRole('group', { name: 'Other modifiers' })).getAllByRole('button');
      expect(others.map((button) => button.getAttribute('aria-label'))).toEqual(['Solarflare I', 'Blasphemy II']);
      // Icons and tiers only: the detail line names the one pointed at.
      expect(others.map((button) => button.textContent)).toEqual(['I', 'II']);
      // The three stay where they were, still the first choice on the panel.
      expect(within(screen.getByRole('group', { name: 'Modifiers on offer' })).getAllByRole('button')).toHaveLength(3);
    });

    it('selects one in place of the three, with the same sounds, and Continue sends it', () => {
      const { execute, playSound } = renderPanel(WIDE);
      fireEvent.click(option(/^Bees! I/));
      fireEvent.click(toggle());
      playSound.mockClear();
      fireEvent.pointerOver(other(/^Blasphemy II/), { pointerType: 'mouse' });
      fireEvent.click(other(/^Blasphemy II/));
      expect(playSound.mock.calls).toEqual([['colosseumOptionHover'], ['select']]);
      expect(other(/^Blasphemy II/).getAttribute('aria-pressed')).toBe('true');
      expect(option(/^Bees! I/).getAttribute('aria-pressed')).toBe('false');
      expect(detail()).toBe(
        'Blasphemy II Drain 2 prayer points per full 5 damage taken, excluding Solarflare, Volatility and Bees!. Up from Blasphemy I.',
      );
      fireEvent.click(continueButton());
      expect(execute.mock.calls.map(([command]) => command)).toEqual([
        { encounter: 'sol_heredit', type: 'confirm-modifier', wave: 4, modifierId: 'blasphemy' },
      ]);
    });

    it('drops a choice made there when it is closed, and choosing it again clears it', () => {
      renderPanel(WIDE);
      fireEvent.click(toggle());
      fireEvent.click(other(/^Solarflare I/));
      fireEvent.click(other(/^Solarflare I/));
      expect(continueButton().disabled).toBe(true);
      fireEvent.click(other(/^Solarflare I/));
      expect(continueButton().disabled).toBe(false);
      fireEvent.click(toggle());
      expect(continueButton().disabled).toBe(true);
      fireEvent.click(toggle());
      expect(other(/^Solarflare I/).getAttribute('aria-pressed')).toBe('false');
      // An offered choice survives the list opening and closing.
      fireEvent.click(option(/^Doom II/));
      fireEvent.click(toggle());
      expect(option(/^Doom II/).getAttribute('aria-pressed')).toBe('true');
      expect(continueButton().disabled).toBe(false);
    });

    it('keeps the choice to one attempt and one offer, and to what that offer accepts', () => {
      const execute = vi.fn<(command: EncounterCommand) => boolean>(() => true);
      const { rerender } = render(
        <EncounterRunPrompt snapshot={snapshot(WIDE)} attempt={1} currentTick={0} execute={execute} />,
      );
      fireEvent.click(toggle());
      fireEvent.click(other(/^Solarflare I/));
      // The same attempt's offer no longer accepting it: no choice, and nothing sent.
      rerender(
        <EncounterRunPrompt
          snapshot={snapshot({
            ...WIDE,
            offer: { ...WIDE.offer!, eligible: WIDE.offer!.eligible.filter(({ id }) => id !== 'solarflare') },
          })}
          attempt={1}
          currentTick={0}
          execute={execute}
        />,
      );
      expect(continueButton().disabled).toBe(true);
      fireEvent.click(continueButton());
      // A restart drawing the same offer starts closed and unselected.
      rerender(<EncounterRunPrompt snapshot={snapshot(WIDE)} attempt={2} currentTick={0} execute={execute} />);
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(continueButton().disabled).toBe(true);
      expect(execute).not.toHaveBeenCalled();
    });

    it('works the same in the Mobile sheet: a +N tile, icon chips and a named detail line', () => {
      const { execute } = renderPanel(WIDE, undefined, true);
      const more = toggle();
      expect(more.textContent).toBe('+2more');
      fireEvent.click(more);
      expect(more.getAttribute('aria-expanded')).toBe('true');
      fireEvent.click(other(/^Blasphemy II$/));
      expect(detail().startsWith('Blasphemy II Drain 2 prayer points')).toBe(true);
      expect(detail().endsWith(' Up from Blasphemy I.')).toBe(true);
      fireEvent.click(continueButton());
      expect(execute).toHaveBeenCalledWith({
        encounter: 'sol_heredit',
        type: 'confirm-modifier',
        wave: 4,
        modifierId: 'blasphemy',
      });
    });
  });

  it('places a desktop panel, and the bar it rolls up to, where the scene placement puts it', () => {
    const scenePlacement = { top: 4, bottom: 338, panelLeft: 168, panelWidth: 340 };
    render(
      <ColosseumIntermission
        run={RUN}
        offer={RUN.offer!}
        currentTick={0}
        execute={vi.fn()}
        scenePlacement={scenePlacement}
      />,
    );
    const panel = screen.getByRole('region', { name: 'Choose a modifier for wave 4' });
    expect(panel.classList.contains('colosseum-intermission--in-scene')).toBe(true);
    expect(panel.style.getPropertyValue('--panel-left')).toBe('168px');
    expect(panel.style.getPropertyValue('--panel-width')).toBe('340px');
    fireEvent.click(screen.getByRole('button', { name: 'Hide the modifier choice' }));
    const bar = screen.getByRole('group', { name: 'Choose a modifier for wave 4' });
    expect(bar.classList.contains('colosseum-intermission--in-scene')).toBe(true);
    expect(bar.style.getPropertyValue('--panel-left')).toBe('168px');
    expect(bar.style.getPropertyValue('--panel-width')).toBe('340px');
  });
});

describe('EncounterRunPrompt', () => {
  afterEach(cleanup);

  it('draws the choice only while an offer is open', () => {
    const execute = vi.fn();
    const { rerender, container } = render(
      <EncounterRunPrompt snapshot={snapshot(RUN)} attempt={0} currentTick={0} execute={execute} />,
    );
    expect(screen.getByRole('group', { name: 'Modifiers on offer' })).toBeTruthy();
    rerender(
      <EncounterRunPrompt
        snapshot={snapshot({ ...RUN, stage: 'wave', offer: null })}
        attempt={0}
        currentTick={9}
        execute={execute}
      />,
    );
    expect(container.innerHTML).toBe('');
    // A direct Sol start, and a recording from before the waves, have no prompt.
    rerender(
      <EncounterRunPrompt snapshot={snapshot(DIRECT_SOL_RUN_STATE)} attempt={0} currentTick={0} execute={execute} />,
    );
    expect(container.innerHTML).toBe('');
    rerender(<EncounterRunPrompt snapshot={snapshot(undefined)} attempt={0} currentTick={0} execute={execute} />);
    expect(container.innerHTML).toBe('');
    expect(execute).not.toHaveBeenCalled();
  });

  it('keeps one prompt while ticks pass and it hides, and resets the selection on a restart at the same wave', () => {
    const execute = vi.fn<(command: EncounterCommand) => boolean>(() => true);
    const prompt = (attempt: number, currentTick: number) => (
      <EncounterRunPrompt snapshot={snapshot(RUN)} attempt={attempt} currentTick={currentTick} execute={execute} />
    );
    const { rerender } = render(prompt(1, 0));
    fireEvent.click(option(/^Doom II/));
    fireEvent.click(screen.getByRole('button', { name: 'Hide the modifier choice' }));
    rerender(prompt(1, 5));
    fireEvent.click(showButton(4));
    expect(option(/^Doom II/).getAttribute('aria-pressed')).toBe('true');
    // The restart's snapshot is the same wave-4 offer; only the attempt differs.
    rerender(prompt(2, 0));
    expect(option(/^Doom II/).getAttribute('aria-pressed')).toBe('false');
    expect(continueButton().disabled).toBe(true);
    expect(execute).not.toHaveBeenCalled();
  });
});

describe('ColosseumIntermission on Mobile', () => {
  afterEach(cleanup);

  const tile = (name: string) =>
    within(screen.getByRole('group', { name: 'Modifiers on offer' })).getByRole('button', { name });

  it('draws three tiles, the chosen one in the detail line, and a touched owned entry described', () => {
    const { execute } = renderPanel(
      { ...RUN, picks: [...RUN.picks.slice(0, 2), { origin: 'live', wave: 3, id: 'myopia', tier: 1, tick: 9 }] },
      undefined,
      true,
    );
    expect(screen.getByRole('heading', { name: 'Wave 4' })).toBeTruthy();
    expect(detail()).toBe('Tap a modifier to see what it does.');
    fireEvent.click(tile('Doom II'));
    expect(detail()).toBe('Doom II Doom kills at 10 stacks. Up from Doom I.');
    const owned = ownedEntries();
    expect(owned.map((entry) => entry.getAttribute('aria-label'))).toEqual([
      'Doom I, from setup',
      'Totemic, from setup',
      'Myopia I, picked for wave 3',
    ]);
    // A touch describes an entry, and it stays described after the finger lifts (the pointer
    // leaves); tapping a tile shows the choice again. The choice itself is untouched.
    fireEvent.pointerOver(owned[2], { pointerType: 'touch' });
    fireEvent.pointerOut(owned[2], { pointerType: 'touch' });
    expect(detail()).toBe(
      'Myopia I Attack range is reduced by 2 tiles; manually cast spells are unaffected. Picked for wave 3.',
    );
    expect(tile('Doom II').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(tile('Doom II'));
    fireEvent.click(tile('Doom II'));
    expect(detail()).toBe('Doom II Doom kills at 10 stacks. Up from Doom I.');
    fireEvent.click(continueButton());
    expect(execute).toHaveBeenCalledWith({
      encounter: 'sol_heredit',
      type: 'confirm-modifier',
      wave: 4,
      modifierId: 'doom',
    });
  });

  describe('"+N more" by touch', () => {
    /** Wave 7 with nothing owned: every supported pick is eligible, nine beyond the three. */
    const MANY: ColosseumRunPublicState = {
      ...RUN,
      startWave: 7,
      wave: 7,
      offer: {
        wave: 7,
        options: [
          { id: 'doom', tier: 1 },
          { id: 'bees', tier: 1 },
          { id: 'quartet', tier: 1 },
        ],
        eligible: (
          [
            'solarflare',
            'volatility',
            'doom',
            'frailty',
            'blasphemy',
            'myopia',
            'bees',
            'quartet',
            'totemic',
            'relentless',
            'dynamicDuo',
            'redFlag',
          ] as const
        ).map((id) => ({ id, tier: 1 })),
      },
      picks: [],
    };
    const more = () => screen.getByRole('button', { name: 'Choose another modifier' });
    const chip = (name: string) =>
      within(screen.getByRole('group', { name: 'Other modifiers' })).getByRole('button', { name });
    /** What a touchscreen sends for one tap: touch pointer events, then the compatibility mouse events. */
    const tap = (element: HTMLElement) => {
      fireEvent.pointerOver(element, { pointerType: 'touch' });
      fireEvent.pointerEnter(element, { pointerType: 'touch' });
      fireEvent.pointerDown(element, { pointerType: 'touch' });
      fireEvent.pointerUp(element, { pointerType: 'touch' });
      fireEvent.mouseOver(element);
      fireEvent.mouseDown(element);
      fireEvent.mouseUp(element);
      fireEvent.click(element);
    };

    it('plays the click sound once per tap and never the hover sound', () => {
      const { playSound } = renderPanel(MANY, undefined, true);
      tap(more());
      expect(playSound).not.toHaveBeenCalled();
      tap(chip('Red Flag'));
      expect(playSound.mock.calls).toEqual([['select']]);
      tap(chip('Red Flag'));
      expect(playSound.mock.calls).toEqual([['select'], ['select']]);
    });

    it('selects and clears with the list open, then sends the tapped pick', () => {
      const { execute } = renderPanel(MANY, undefined, true);
      tap(more());
      expect(within(screen.getByRole('group', { name: 'Other modifiers' })).getAllByRole('button')).toHaveLength(9);
      tap(chip('Red Flag'));
      expect(chip('Red Flag').getAttribute('aria-pressed')).toBe('true');
      expect(detail()).toBe('Red Flag Minotaurs path around obstacles to reach you.');
      tap(chip('Red Flag'));
      expect(chip('Red Flag').getAttribute('aria-pressed')).toBe('false');
      expect(continueButton().disabled).toBe(true);
      // An offered tile still works with the list open, and the list stays.
      tap(tile('Doom I'));
      expect(tile('Doom I').getAttribute('aria-pressed')).toBe('true');
      tap(chip('Dynamic Duo'));
      expect(tile('Doom I').getAttribute('aria-pressed')).toBe('false');
      // Hiding and showing the sheet keeps the list open and the choice.
      tap(screen.getByRole('button', { name: 'Hide the modifier choice' }));
      tap(showButton(7));
      expect(more().getAttribute('aria-expanded')).toBe('true');
      expect(chip('Dynamic Duo').getAttribute('aria-pressed')).toBe('true');
      tap(continueButton());
      expect(execute.mock.calls.map(([command]) => command)).toEqual([
        { encounter: 'sol_heredit', type: 'confirm-modifier', wave: 7, modifierId: 'dynamicDuo' },
      ]);
    });

    it('scrolls everything under the header, so nothing has to fit outside the height it is given', () => {
      // A short phone's band (375x667 gives 122px) holds the header and a scroller; the tiles, the
      // other picks, the detail line, what is owned and Continue are all in that scroller.
      for (const mobile of [true, false]) {
        renderPanel(MANY, undefined, mobile);
        tap(more());
        const sheet = screen.getByRole('region', { name: 'Choose a modifier for wave 7' });
        const scroller = sheet.querySelector('.colosseum-intermission__scroll')!;
        expect([...sheet.children].map((child) => child.className)).toEqual([
          'colosseum-intermission__head',
          'colosseum-intermission__scroll',
        ]);
        for (const scrolled of [
          screen.getByRole('group', { name: 'Modifiers on offer' }),
          screen.getByRole('group', { name: 'Other modifiers' }),
          document.querySelector('.colosseum-intermission__detail')!,
          document.querySelector('.colosseum-intermission__foot')!,
          continueButton(),
        ]) {
          expect(scroller.contains(scrolled)).toBe(true);
        }
        cleanup();
      }
    });

    it('never pins the Mobile footer, whatever the band, so a wrapping owned row cannot cover the choices', () => {
      // Late in a run the owned row wraps: wave 7 with every modifier owned at tier I gave a 241px
      // footer in 390x844's 169px scroller, which a pinned footer laid over all three choices.
      const owned = MANY.offer!.eligible.map(({ id }, index) => ({
        origin: 'live' as const,
        wave: index + 1,
        id,
        tier: 1,
        tick: index,
      }));
      const lateRun: ColosseumRunPublicState = {
        ...MANY,
        picks: owned,
        offer: { ...MANY.offer!, options: MANY.offer!.options.map(({ id }) => ({ id, tier: 2 })), eligible: [] },
      };
      for (const maxHeight of [122, 202, 378]) {
        render(
          <ColosseumIntermission
            run={lateRun}
            offer={lateRun.offer!}
            currentTick={0}
            execute={vi.fn()}
            mobileLayout
            sheetPlacement={{ top: 160, left: 6, width: 363, maxHeight }}
          />,
        );
        const sheet = screen.getByRole('region');
        expect(within(screen.getByRole('list', { name: 'Owned modifiers' })).getAllByRole('listitem')).toHaveLength(12);
        // The desktop class is the only thing the sticky rule (CSS test below) applies to.
        expect(sheet.classList.contains('colosseum-intermission--center')).toBe(false);
        expect(sheet.querySelector('.colosseum-intermission__scroll')!.contains(continueButton())).toBe(true);
        cleanup();
      }
    });

    it('lets the scroller shrink to nothing on its own fill, clips the panel, and hovers only where a pointer can hover (CSS)', () => {
      const css = readFileSync(resolve(__dirname, '../ColosseumIntermission.css'), 'utf8').replace(
        /\/\*[\s\S]*?\*\//g,
        '',
      );
      const rule = (selector: string) => {
        const match = new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`).exec(css);
        return match?.[2] ?? '';
      };
      const scroll = rule('.colosseum-intermission__scroll');
      expect(scroll).toMatch(/flex: 0 1 auto;/);
      // No minimum the panel's allotted height could not hold (the old 70px painted the footer over
      // the native tabs on a 375x667 phone).
      expect(scroll).toMatch(/min-height: 0;/);
      expect(css).not.toMatch(/\.colosseum-intermission__(scroll|offer|detail|foot) \{[^}]*min-height: [1-9]/);
      expect(scroll).toMatch(/overflow-y: auto;/);
      expect(scroll).toMatch(/background: var\(--color-bg-solid\);/);
      expect(rule('.colosseum-intermission__head')).toMatch(/flex: none;/);
      // The panel never paints past its box, even where the header alone would not fit.
      expect(rule('.colosseum-intermission')).toMatch(/overflow: hidden;/);
      // Only a desktop pins the footer to the scroller's foot; Mobile scrolls it with the choices.
      expect(rule('.colosseum-intermission--center .colosseum-intermission__foot')).toMatch(/position: sticky;/);
      expect(css.match(/position: sticky/g)).toHaveLength(1);
      // An owned entry is information: no pointer cursor, and no hover rule of its own.
      expect(rule('.colosseum-owned')).toMatch(/cursor: default;/);
      expect(css).not.toMatch(/\.colosseum-owned[^,{]*:hover/);
      // A tap leaves :hover on the tapped control; every hover rule for a choice sits behind (hover: hover).
      const top = css.replace(/@media \(hover: hover\) \{(?:[^{}]*\{[^}]*\})*\s*\}/g, '');
      expect(top).not.toMatch(
        /\.colosseum-(tile|other|option)(?![^,{]*(is-selected|aria-expanded))[^,{]*:hover:not\(:disabled\)/,
      );
    });
  });

  it('hides to a bar and says when nothing is owned yet', () => {
    renderPanel({ ...RUN, picks: [] }, undefined, true);
    expect(screen.getByText('No modifiers yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hide the modifier choice' }));
    expect(showButton(4).textContent).toBe('Wave 4Choose a modifier');
  });
});
