// @vitest-environment happy-dom

import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { type EncounterCredits, EncounterRegistry } from '../../core/encounters/encounterFactory';
import { EncounterPicker } from '../EncounterPicker';

// A fixture kind the catalog treats as unlisted, so the rail's filter stays covered whatever ships
// unlisted today. Every other kind keeps the real answer.
const UNLISTED_KIND = vi.hoisted(() => 'unlisted_fixture');
vi.mock('../../encounters/catalog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../encounters/catalog')>();
  return { ...actual, isEncounterListed: (kind: string) => kind !== UNLISTED_KIND && actual.isEncounterListed(kind) };
});

// Use fixture presentation data so this test verifies the picker's RENDERING
// behavior independent of which encounters have actually shipped.
vi.mock('../encounterPickerMeta', () => {
  const presentation: Record<
    string,
    { title?: string; tagline?: string; blurb?: string; entryName?: string; section?: string; thumb?: string }
  > = {
    yama_p3: { title: 'Yama', tagline: 'Phase 3', blurb: 'Face Yama in the final phase.', thumb: '/yama.png' },
    beta_boss: { title: 'Beta Boss', tagline: 'In progress', blurb: 'Test the next encounter.', entryName: 'Awakened' },
  };
  // The large library's fixture kinds (`createLargeRegistry`): a raid's and a wave fight's sections.
  const sectionOf = (kind: string) => (kind.startsWith('raid_') ? 'Raids' : kind.startsWith('wave_') ? 'Waves' : null);
  return {
    VARIANT_REWARD_ICON: {},
    encounterPresentationModuleForKind: (kind: string) => {
      const section = sectionOf(kind);
      if (section) return { kind, presentation: { section } };
      return presentation[kind] ? { kind, presentation: presentation[kind] } : undefined;
    },
  };
});

// The Learn action is driven by which encounters have training. Pin that here so these
// assertions describe the RENDERING rule rather than which bosses happen to ship lessons today.
vi.mock('../trainingCourses', () => ({
  hasTrainingForEncounter: (kind: string) => kind === 'yama_p3' || kind === 'zuk',
}));

function createRegistry() {
  const registry = new EncounterRegistry();
  registry.register('yama_p3', () => ({}) as never, {
    kind: 'yama_p3',
    displayName: 'Yama - Phase 3',
    description: 'The Yama boss encounter',
    mapSquare: { x: 23, y: 157 },
    playerStart: [31, 37],
    variants: [
      {
        id: 'yama-standard',
        encounterKind: 'yama_p3',
        name: 'Standard',
        subtitle: 'Baseline contract',
        available: true,
      },
      {
        id: 'yama-hard',
        encounterKind: 'yama_p3_hard',
        name: 'Hard Mode',
        subtitle: 'Coming later',
        available: false,
      },
    ],
  });
  // Boss without variants (enters directly).
  registry.register('zulrah', () => ({}) as never, {
    kind: 'zulrah',
    displayName: 'Zulrah',
    description: 'Serpentine boss encounter',
    mapSquare: { x: 10, y: 10 },
    playerStart: [10, 10],
  });
  // Boss whose contract variant is NOT registered with a descriptor of its own —
  // the shape real contracts take. Deliberately not the first available boss, so a
  // test selecting its variant cannot pass via the firstAvailableKind fallback.
  registry.register('vardorvis', () => ({}) as never, {
    kind: 'vardorvis',
    displayName: 'Vardorvis',
    description: 'Desert Treasure II boss',
    mapSquare: { x: 12, y: 12 },
    playerStart: [12, 12],
    variants: [
      { id: 'vard-standard', encounterKind: 'vardorvis', name: 'Standard', subtitle: 'Baseline', available: true },
      {
        id: 'vard-awakened',
        encounterKind: 'vardorvis_awakened',
        name: 'Awakened',
        subtitle: 'Harder',
        available: true,
      },
    ],
  });
  registry.register('beta_boss', () => ({}) as never, {
    kind: 'beta_boss',
    displayName: 'Beta Boss',
    description: 'A work-in-progress boss encounter',
    mapSquare: { x: 25, y: 48 },
    playerStart: [30, 26],
    isWorkInProgress: true,
  });
  // Lobby is surfaced as the footer link, not a boss.
  registry.register('lobby', () => ({}) as never, {
    kind: 'lobby',
    displayName: 'Lobby',
    description: 'Hub area',
    mapSquare: { x: 0, y: 0 },
    playerStart: [0, 0],
  });
  return registry;
}

/** The fixture registry plus the Inferno, registered as the real one is. */
function createInfernoRegistry() {
  const registry = createRegistry();
  registry.register('inferno', () => ({}) as never, {
    kind: 'inferno',
    displayName: 'The Inferno',
    description: 'Practice any Inferno wave, through TzKal-Zuk.',
    mapSquare: { x: 0, y: 0 },
    playerStart: [0, 0],
    isWorkInProgress: true,
  });
  return registry;
}

function renderPicker(overrides: Partial<ComponentProps<typeof EncounterPicker>> = {}) {
  const props: ComponentProps<typeof EncounterPicker> = {
    isOpen: true,
    onClose: vi.fn(),
    onEnter: vi.fn(),
    onConfigure: vi.fn(),
    encounterRegistry: createRegistry(),
    ...overrides,
  };
  render(<EncounterPicker {...props} />);
  return props;
}

const rail = () => document.querySelector('.picker-rail-scroll') as HTMLElement;
const detail = () => document.querySelector('.picker-detail') as HTMLElement;
const contractRow = (name: string) =>
  screen.getByText(name, { selector: '.picker-contract-name' }).closest('.picker-contract') as HTMLElement;

describe('EncounterPicker', () => {
  it('does not render when closed', () => {
    renderPicker({ isOpen: false });
    expect(screen.queryByRole('heading', { name: 'Encounters' })).toBeNull();
  });

  it('renders the boss rail and the default-selected boss detail when open', () => {
    renderPicker();
    expect(screen.getByRole('heading', { name: 'Encounters' })).toBeInTheDocument();
    // yama_p3 uses its presentation title "Yama"; zulrah falls back to its displayName.
    expect(within(rail()).getByText('Yama')).toBeInTheDocument();
    expect(within(rail()).getByText('Zulrah')).toBeInTheDocument();
    // Lobby is the footer link, not a rail boss.
    expect(screen.getByRole('button', { name: 'Return to Lobby' })).toBeInTheDocument();
    // First available boss (yama_p3) is selected, so its contracts render.
    expect(contractRow('Standard')).toBeInTheDocument();
    expect(within(detail()).getByText('Hard Mode')).toBeInTheDocument();
  });

  it('filters the rail by search text and re-selects a matching boss', () => {
    renderPicker();
    fireEvent.change(screen.getByPlaceholderText('Search encounters...'), {
      target: { value: 'zulrah' },
    });
    expect(within(rail()).getByText('Zulrah')).toBeInTheDocument();
    expect(within(rail()).queryByText('Yama')).toBeNull();
    // The detail follows the filtered selection (zulrah), so Yama is gone entirely.
    expect(screen.queryByText('Yama')).toBeNull();
  });

  it('offers actions beside each available contract and no actions on unavailable contracts', () => {
    renderPicker();
    const standard = contractRow('Standard');
    expect(standard).toHaveClass('selected');
    expect(within(standard).getByRole('button', { name: 'Enter' })).toBeInTheDocument();
    expect(within(standard).getByRole('button', { name: 'Configure' })).toBeInTheDocument();

    const hard = contractRow('Hard Mode');
    expect(within(hard).getByText('Soon')).toBeInTheDocument();
    expect(within(hard).queryByRole('button')).toBeNull();
  });

  it('calls onEnter + onClose when entering an available contract', () => {
    const props = renderPicker();
    fireEvent.click(screen.getByRole('button', { name: 'Enter' }));
    expect(props.onEnter).toHaveBeenCalledWith('yama_p3');
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('enters a contract as its own kind', () => {
    const props = renderPicker();
    fireEvent.click(within(rail()).getByText('Vardorvis').closest('.picker-boss') as HTMLElement);
    fireEvent.click(within(contractRow('Awakened')).getByRole('button', { name: 'Enter' }));
    expect(props.onEnter).toHaveBeenCalledExactlyOnceWith('vardorvis_awakened');
  });

  it('calls onConfigure + onClose when configuring an available contract', () => {
    const props = renderPicker();
    fireEvent.click(screen.getByRole('button', { name: 'Configure' }));
    expect(props.onConfigure).toHaveBeenCalledWith('yama_p3', 'Standard', 'Baseline contract');
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('enters directly from a no-variant boss base row', () => {
    const props = renderPicker();
    fireEvent.click(within(rail()).getByText('Zulrah').closest('.picker-boss') as HTMLElement);
    fireEvent.click(within(detail()).getByRole('button', { name: 'Enter' }));
    expect(props.onEnter).toHaveBeenCalledWith('zulrah');
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('shows a work-in-progress boss as Beta while keeping it enterable', () => {
    const props = renderPicker();
    const betaBoss = screen.getByText('Beta Boss').closest('.picker-boss') as HTMLElement;

    expect(within(betaBoss).getByText('Beta')).toBeInTheDocument();
    expect(within(betaBoss).queryByLabelText('Lessons available')).toBeNull();
    expect(betaBoss.querySelector('.picker-boss-heading .picker-boss-name')).toHaveTextContent('Beta Boss');

    fireEvent.click(betaBoss);
    // The blurb and where to report problems share one paragraph.
    const blurb = within(detail()).getByText(/^Test the next encounter\./);
    expect(blurb.tagName).toBe('P');
    expect(blurb).toHaveTextContent(
      'Test the next encounter. Report issues in #bug-reports on the Scim.GG Discord, or open a GitHub issue.',
    );
    expect(within(blurb).getByRole('link', { name: '#bug-reports' })).toHaveAttribute(
      'href',
      'https://discord.gg/NDnxuScBsb',
    );
    expect(within(blurb).getByRole('link', { name: 'GitHub issue' })).toHaveAttribute(
      'href',
      'https://github.com/scimgg/scimgg/issues/new/choose',
    );
    for (const link of within(blurb).getAllByRole('link')) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      // Pointer only: no Tab stop, and no focus ring left behind by a press.
      expect(link).toHaveAttribute('tabindex', '-1');
      expect(fireEvent.mouseDown(link)).toBe(false);
    }
    fireEvent.click(within(detail()).getByRole('button', { name: 'Enter' }));

    expect(props.onEnter).toHaveBeenCalledWith('beta_boss');
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('renders a base "Standard Fight" row for a no-variant boss and configures it', () => {
    const props = renderPicker();
    fireEvent.click(within(rail()).getByText('Zulrah').closest('.picker-boss') as HTMLElement);
    fireEvent.click(screen.getByRole('button', { name: 'Configure' }));
    expect(props.onConfigure).toHaveBeenCalledWith('zulrah', 'Standard Fight', 'Serpentine boss encounter');
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("names a no-variant boss's row by its presentation when it has one", () => {
    const props = renderPicker();
    fireEvent.click(within(rail()).getByText('Beta Boss').closest('.picker-boss') as HTMLElement);
    expect(within(detail()).queryByText('Standard Fight')).toBeNull();
    fireEvent.click(within(contractRow('Awakened')).getByRole('button', { name: 'Configure' }));
    expect(props.onConfigure).toHaveBeenCalledWith('beta_boss', 'Awakened', 'A work-in-progress boss encounter');
  });

  it('configures the keyboard-selected available contract on Enter', () => {
    const props = renderPicker();
    // Cursor starts on index 0 = Standard (available, yama_p3).
    fireEvent.keyDown(screen.getByPlaceholderText('Search encounters...'), { key: 'Enter' });
    expect(props.onConfigure).toHaveBeenCalledWith('yama_p3', 'Standard', 'Baseline contract');
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('configures a contract directly without a preliminary selection or a distant action', () => {
    const props = renderPicker({ currentEncounterKind: 'vardorvis' });
    fireEvent.mouseEnter(contractRow('Standard'));
    expect(contractRow('Standard')).toHaveClass('selected');
    expect(props.onConfigure).not.toHaveBeenCalled();
    fireEvent.click(within(contractRow('Awakened')).getByRole('button', { name: 'Configure' }));
    expect(props.onConfigure).toHaveBeenCalledWith('vardorvis_awakened', 'Awakened', 'Harder');
  });

  it('switches encounters from the compact selector and resets the contract', () => {
    const props = renderPicker();
    fireEvent.change(screen.getByRole('combobox', { name: 'Encounter' }), { target: { value: 'vardorvis' } });
    expect(contractRow('Standard')).toHaveClass('selected');
    fireEvent.click(within(contractRow('Standard')).getByRole('button', { name: 'Enter' }));
    expect(props.onEnter).toHaveBeenCalledWith('vardorvis');
  });

  it('does not enter an unavailable contract via keyboard', () => {
    const props = renderPicker();
    const search = screen.getByPlaceholderText('Search encounters...');
    fireEvent.keyDown(search, { key: 'ArrowDown' }); // index 1 = Hard Mode (unavailable)
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(props.onEnter).not.toHaveBeenCalled();
  });

  it('calls onClose when the close button is clicked', () => {
    const props = renderPicker();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on a backdrop click, not on its press, so a touch click cannot fall through', () => {
    const props = renderPicker();
    const backdrop = document.querySelector('.picker-backdrop') as HTMLElement;
    fireEvent.pointerDown(backdrop);
    fireEvent.mouseDown(backdrop);
    fireEvent.mouseUp(backdrop);
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.click(backdrop);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('stays open for presses inside the picker, even one released on the backdrop', () => {
    const props = renderPicker();
    const search = screen.getByPlaceholderText('Search encounters...');
    fireEvent.pointerDown(search);
    fireEvent.click(search);
    fireEvent.pointerDown(search);
    fireEvent.click(document.querySelector('.picker-overlay') as HTMLElement);
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('returns to the lobby via a text-only navigation button outside the contract actions', () => {
    const props = renderPicker();
    const button = screen.getByRole('button', { name: 'Return to Lobby' });
    expect(button.textContent).toBe('Return to Lobby');
    expect(button.querySelector('svg')).toBeNull();
    expect(button).toHaveAttribute('tabindex', '-1');
    expect(button.closest('.picker-navigation-foot')?.parentElement).toHaveClass('picker');
    expect(button.closest('.picker-detail')).toBeNull();
    fireEvent.click(button);
    expect(props.onEnter).toHaveBeenCalledWith('lobby');
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('omits the Learn action when onTutorialMode is not provided', () => {
    renderPicker();
    expect(screen.queryByRole('button', { name: 'Learn' })).toBeNull();
  });

  it('defaults the selection to the encounter the user is currently in', () => {
    renderPicker({ currentEncounterKind: 'beta_boss' });
    expect(within(rail()).getByText('Beta Boss').closest('.picker-boss')).toHaveClass('active');
    expect(within(detail()).getByRole('heading', { name: 'Beta Boss' })).toBeInTheDocument();
  });

  it('falls back to the first available boss when not in an encounter', () => {
    renderPicker({ currentEncounterKind: null });
    expect(within(rail()).getByText('Yama').closest('.picker-boss')).toHaveClass('active');
  });

  it('falls back when the current encounter is not a selectable rail entry', () => {
    renderPicker({ currentEncounterKind: 'lobby' });
    expect(within(rail()).getByText('Yama').closest('.picker-boss')).toHaveClass('active');
  });

  it('never lists an unlisted encounter, and falls back while the player is in one', () => {
    const registry = createRegistry();
    registry.register(UNLISTED_KIND, () => ({}) as never, {
      kind: UNLISTED_KIND,
      displayName: 'Unlisted Fight',
      description: 'Reached by its URL only',
      mapSquare: { x: 1, y: 1 },
      playerStart: [1, 1],
    });
    // Its route open, a quick search naming it anyway, or a search for its name: none shows it.
    renderPicker({
      encounterRegistry: registry,
      currentEncounterKind: UNLISTED_KIND,
      initialSelection: { kind: UNLISTED_KIND },
    });
    expect(screen.queryByText('Unlisted Fight')).toBeNull();
    expect(within(rail()).getByText('Yama').closest('.picker-boss')).toHaveClass('active');
    fireEvent.change(screen.getByPlaceholderText('Search encounters...'), { target: { value: 'unlisted' } });
    expect(within(rail()).queryAllByRole('button')).toEqual([]);
  });

  it('selects the parent boss when the current encounter is a contract variant', () => {
    // `vardorvis_awakened` is registered as a kind but carries no descriptor, so it
    // never appears as a rail card. Vardorvis is not the first available boss, so a
    // regression here selects Yama rather than silently passing via the fallback.
    renderPicker({ currentEncounterKind: 'vardorvis_awakened' });
    expect(within(rail()).getByText('Vardorvis').closest('.picker-boss')).toHaveClass('active');
    expect(within(rail()).getByText('Yama').closest('.picker-boss')).not.toHaveClass('active');
  });

  it('opens on the encounter and contract a quick search chose, for Enter to configure', () => {
    const props = renderPicker({
      currentEncounterKind: 'yama_p3',
      initialSelection: { kind: 'vardorvis', variantId: 'vard-awakened' },
    });
    expect(within(rail()).getByText('Vardorvis').closest('.picker-boss')).toHaveClass('active');
    expect(contractRow('Awakened')).toHaveClass('selected');
    fireEvent.keyDown(screen.getByPlaceholderText('Search encounters...'), { key: 'Enter' });
    expect(props.onConfigure).toHaveBeenCalledWith('vardorvis_awakened', 'Awakened', 'Harder');
    expect(props.onEnter).not.toHaveBeenCalled();
  });

  it('keeps browsing local until the player commits to a fight', () => {
    const props = renderPicker({ initialSelection: { kind: 'zulrah' } });
    const encounter = screen.getByRole('combobox', { name: 'Encounter' });
    expect(encounter).toHaveValue('zulrah');

    fireEvent.click(within(rail()).getByText('Vardorvis'));
    expect(encounter).toHaveValue('vardorvis');
    fireEvent.change(encounter, { target: { value: 'yama_p3' } });
    expect(within(rail()).getByText('Yama').closest('.picker-boss')).toHaveClass('active');
    fireEvent.change(screen.getByPlaceholderText('Search encounters...'), { target: { value: 'zulrah' } });
    expect(encounter).toHaveValue('zulrah');
    expect(props.onConfigure).not.toHaveBeenCalled();
    expect(props.onEnter).not.toHaveBeenCalled();
  });

  it('opens on a chosen encounter at its first row, and ignores one it cannot show', () => {
    const { unmount } = render(
      <EncounterPicker
        isOpen
        onClose={vi.fn()}
        onEnter={vi.fn()}
        onConfigure={vi.fn()}
        encounterRegistry={createRegistry()}
        initialSelection={{ kind: 'zulrah' }}
      />,
    );
    expect(within(rail()).getByText('Zulrah').closest('.picker-boss')).toHaveClass('active');
    expect(contractRow('Standard Fight')).toHaveClass('selected');
    unmount();
    renderPicker({ currentEncounterKind: 'vardorvis', initialSelection: { kind: 'colosseum' } });
    expect(within(rail()).getByText('Vardorvis').closest('.picker-boss')).toHaveClass('active');
  });

  it('marks lessons in both boss lists and on the exact playable fight, not every contract', () => {
    renderPicker({ onTutorialMode: vi.fn() });
    const yama = within(rail()).getByText('Yama').closest('.picker-boss') as HTMLElement;
    expect(within(yama).getByLabelText('Lessons available')).toHaveTextContent('Lessons');
    expect(within(yama).getByText('Lessons')).toBeVisible();
    expect(screen.getByRole('option', { name: 'Yama (Lessons)' })).toHaveValue('yama_p3');
    expect(screen.getByRole('option', { name: 'Zulrah' })).toHaveValue('zulrah');
    expect(within(contractRow('Standard')).getByLabelText('Lessons available')).toBeVisible();
    expect(within(contractRow('Hard Mode')).queryByLabelText('Lessons available')).toBeNull();
    expect(detail().querySelector('.picker-hero-title')).not.toHaveTextContent('Lessons');
    expect(within(detail()).getByRole('button', { name: 'Learn' })).toBeInTheDocument();
  });

  it('pairs Beta and Lessons in the rail, native selector and header of a single fight', () => {
    const registry = createRegistry();
    registry.register('zuk', () => ({}) as never, {
      kind: 'zuk',
      displayName: 'Zuk',
      description: 'Single fight',
      mapSquare: { x: 0, y: 0 },
      playerStart: [0, 0],
      isWorkInProgress: true,
    });
    renderPicker({ encounterRegistry: registry, currentEncounterKind: 'zuk', onTutorialMode: vi.fn() });
    expect(screen.getByRole('option', { name: 'Zuk (Beta, Lessons)' })).toHaveValue('zuk');
    for (const heading of ['.picker-boss.active .picker-boss-heading', '.picker-hero-title']) {
      const badges = document.querySelector(`${heading} .encounter-badges`)!;
      expect([...badges.children].map((badge) => badge.textContent)).toEqual(['Beta', 'Lessons']);
    }
    expect(within(detail()).getAllByLabelText('Lessons available')).toHaveLength(1);
  });

  it('reserves no badge space for a boss without tutorials', () => {
    renderPicker();
    const zulrah = within(rail()).getByText('Zulrah').closest('.picker-boss') as HTMLElement;

    expect(zulrah.querySelector('.picker-badge, .status-badge')).toBeNull();

    fireEvent.click(zulrah);
    expect(detail().querySelector('.picker-hero-title .picker-badge, .picker-hero-title .status-badge')).toBeNull();
  });

  it('offers the Learn action only for the boss that has tutorials', () => {
    renderPicker({ onTutorialMode: vi.fn() });
    expect(within(detail()).getByRole('button', { name: 'Learn' })).toBeInTheDocument();

    fireEvent.click(within(rail()).getByText('Zulrah').closest('.picker-boss') as HTMLElement);
    expect(within(detail()).queryByRole('button', { name: 'Learn' })).toBeNull();
  });

  describe('the Inferno', () => {
    // TzKal-Zuk is its wave 69: one kind, one rail card, no stage rows.
    it('shows as one encounter', () => {
      const props = renderPicker({ encounterRegistry: createInfernoRegistry() });
      const card = within(rail()).getByText('The Inferno').closest('.picker-boss') as HTMLElement;
      expect(within(rail()).queryByText('TzKal-Zuk')).toBeNull();
      fireEvent.click(card);
      fireEvent.click(within(detail()).getByRole('button', { name: 'Enter' }));
      expect(props.onEnter).toHaveBeenCalledWith('inferno');
    });
  });

  describe('credits', () => {
    /** The fixture registry plus one encounter that credits `credits`. Names are fictional. */
    function renderCredited(credits: EncounterCredits) {
      const registry = createRegistry();
      registry.register('credited', () => ({}) as never, {
        kind: 'credited',
        displayName: 'Credited Boss',
        description: 'An encounter with credits',
        mapSquare: { x: 0, y: 0 },
        playerStart: [0, 0],
        credits,
      });
      renderPicker({ encounterRegistry: registry, initialSelection: { kind: 'credited' } });
      return detail().querySelector('.encounter-credits') as HTMLElement;
    }

    it('shows all four people in the byline with no disclosure', () => {
      const credits = renderCredited({
        authors: [{ name: 'example-author', github: 'example-author' }, { name: 'Second Author' }],
        thanks: [{ name: 'example-helper' }, { name: 'another-helper', github: 'another-helper' }],
      });
      expect(credits.previousElementSibling).toHaveClass('picker-hero-title');
      expect(credits).toHaveTextContent('Built by example-author and Second Author');
      expect(credits).toHaveTextContent('With thanks to example-helper and another-helper');
      expect(within(credits).queryByRole('button')).toBeNull();
    });

    it('reveals the full ordered roster when a fifth name would be hidden', () => {
      const credits = renderCredited({
        authors: [{ name: 'Alex' }, { name: 'Alex', github: 'example-alex' }, { name: 'third' }],
        thanks: [{ name: 'example-helper' }, { name: 'another-helper' }],
      });
      const more = within(credits).getByRole('button', { name: 'View all 5 encounter credits' });
      expect(credits).toHaveTextContent('Built by Alex');
      expect(credits).not.toHaveTextContent('third');
      expect(credits).not.toHaveTextContent('With thanks to');
      fireEvent.click(more);
      const roster = screen.getByRole('region', { name: 'Encounter credits' });
      expect(more).toHaveAttribute('aria-controls', roster.id);
      const names = (role: string) =>
        within(within(roster).getByRole('region', { name: role }))
          .getAllByRole('listitem')
          .map((li) => li.textContent);
      expect(names('Built by')).toEqual(['Alex', 'Alex', 'third']);
      expect(names('With thanks to')).toEqual(['example-helper', 'another-helper']);
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(roster).not.toBeInTheDocument();
      expect(more).toHaveAttribute('aria-expanded', 'false');
      fireEvent.click(more);
      fireEvent.click(screen.getByRole('button', { name: 'Close credits' }));
      expect(more).toHaveAttribute('aria-expanded', 'false');
    });

    it('links a name to its GitHub profile in a new tab, and leaves a name without one as text', () => {
      const credits = renderCredited({
        authors: [{ name: 'Example Author', github: 'example-author' }, { name: 'no-profile' }],
      });
      const link = within(credits).getByRole('link', { name: 'Example Author on GitHub' });
      expect(link).toHaveAttribute('href', 'https://github.com/example-author');
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      expect(link).toHaveAttribute('tabindex', '-1');
      expect(within(credits).getAllByRole('link')).toHaveLength(1);
      expect(within(credits).getByText('no-profile').tagName).toBe('SPAN');
    });

    it('omits the thanks line when nobody is thanked', () => {
      const credits = renderCredited({ authors: [{ name: 'example-author' }], thanks: [] });
      expect(credits).toHaveTextContent('Built by example-author');
      expect(credits).not.toHaveTextContent('With thanks to');
      expect(within(credits).queryByRole('button')).toBeNull();
    });

    it('shows only the thanks line when an encounter thanks people but lists no authors', () => {
      const credits = renderCredited({ thanks: [{ name: 'example-helper', github: 'example-helper' }] });
      expect(credits).toHaveTextContent('With thanks to example-helper');
      expect(within(credits).getByRole('link')).toHaveAttribute('href', 'https://github.com/example-helper');
    });

    it('does not merge people who share a display name in the byline', () => {
      const credits = renderCredited({
        authors: [{ name: 'Alex' }, { name: 'Alex', github: 'example-alex' }, { name: 'Alex' }],
      });
      expect(credits).toHaveTextContent('Built by Alex, Alex and Alex');
      expect(within(credits).getByRole('link', { name: 'Alex on GitHub' })).toHaveAttribute(
        'href',
        'https://github.com/example-alex',
      );
    });

    it('shows nothing for an encounter without credits', () => {
      renderPicker();
      expect(detail().querySelector('.encounter-credits')).toBeNull();
    });
  });
});

/**
 * A library of 42 fights in registry order, `Fight 0` to `Fight 41`: every fifth from the third a raid,
 * every fifth from the fifth a wave fight, the rest with no presentation at all (no art, no section).
 */
function createLargeRegistry() {
  const registry = new EncounterRegistry();
  for (let i = 0; i < 42; i++) {
    const kind = i % 5 === 2 ? `raid_${i}` : i % 5 === 4 ? `wave_${i}` : `boss_${i}`;
    registry.register(kind, () => ({}) as never, {
      kind,
      displayName: `Fight ${i}`,
      description: `Fixture fight ${i}`,
      mapSquare: { x: i, y: i },
      playerStart: [0, 0],
    });
  }
  return registry;
}

describe('EncounterPicker sections', () => {
  /** The rail as listed: each section heading with the fight names under it, up to the next heading. */
  const listedSections = () => {
    const sections = new Map<string, string[]>();
    let current: string[] = [];
    for (const element of rail().children) {
      if (element.classList.contains('picker-rail-section')) {
        current = [];
        sections.set(element.textContent ?? '', current);
      } else {
        current.push(element.querySelector('.picker-boss-name')?.textContent ?? '');
      }
    }
    return sections;
  };
  const sectionNames = () => [...listedSections().keys()];
  const namesIn = (section: string) => listedSections().get(section);
  const optgroups = () =>
    [...document.querySelectorAll('.picker-mobile-select optgroup')].map((group) => ({
      label: group.getAttribute('label'),
      options: group.querySelectorAll('option').length,
    }));
  const pressed = () => rail().querySelector('[aria-pressed="true"] .picker-boss-name')?.textContent;

  it('lists a large library by section, each in registry order, the sections where their first fight is', () => {
    renderPicker({ encounterRegistry: createLargeRegistry() });

    // Fights with no section are Bosses; no fight is Awakened, so it is not listed.
    expect(sectionNames()).toEqual(['Bosses', 'Raids', 'Waves']);
    expect(namesIn('Raids')).toEqual([
      'Fight 2',
      'Fight 7',
      'Fight 12',
      'Fight 17',
      'Fight 22',
      'Fight 27',
      'Fight 32',
      'Fight 37',
    ]);
    expect(namesIn('Bosses')).toHaveLength(42 - 8 - 8);
    expect(namesIn('Bosses')?.slice(0, 4)).toEqual(['Fight 0', 'Fight 1', 'Fight 3', 'Fight 5']);
    expect(optgroups()).toEqual([
      { label: 'Bosses', options: 26 },
      { label: 'Raids', options: 8 },
      { label: 'Waves', options: 8 },
    ]);
    // The first registered fight is selected, as before sections.
    expect(pressed()).toBe('Fight 0');
    // No stand-in letters for fights without art.
    expect(rail().querySelector('.picker-boss-pic')).toBeNull();
  });

  it('searches section names too, and selects the first fight listed', () => {
    renderPicker({ encounterRegistry: createLargeRegistry() });
    const search = screen.getByPlaceholderText('Search encounters...');

    fireEvent.change(search, { target: { value: 'raids' } });
    expect(sectionNames()).toEqual(['Raids']);
    expect(pressed()).toBe('Fight 2');

    // Fight 4 is a wave fight registered before Fights 40 and 41, so Waves comes first and holds the selection.
    fireEvent.change(search, { target: { value: 'fight 4' } });
    expect(sectionNames()).toEqual(['Waves', 'Bosses']);
    expect(namesIn('Bosses')).toEqual(['Fight 40', 'Fight 41']);
    expect(pressed()).toBe('Fight 4');
    expect(optgroups()).toEqual([
      { label: 'Waves', options: 1 },
      { label: 'Bosses', options: 2 },
    ]);
  });

  it('lists no section when nothing matches', () => {
    renderPicker({ encounterRegistry: createLargeRegistry() });
    fireEvent.change(screen.getByPlaceholderText('Search encounters...'), { target: { value: 'no such fight' } });
    expect(sectionNames()).toEqual([]);
    expect(optgroups()).toEqual([]);
    expect(screen.getByRole('option', { name: 'No encounters found' })).toBeInTheDocument();
    expect(within(detail()).getByText('No encounters found.')).toBeInTheDocument();
  });

  it("shows a fight's own thumbnail where it has one", () => {
    renderPicker();
    const yama = within(rail()).getByText('Yama').closest('.picker-boss');
    expect(yama?.querySelector('.picker-boss-pic img')).toHaveAttribute('src', '/yama.png');
    expect(within(rail()).getByText('Zulrah').closest('.picker-boss')?.querySelector('.picker-boss-pic')).toBeNull();
  });
});
