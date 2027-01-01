// @vitest-environment happy-dom

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EncounterRegistry } from '../../core/encounters/encounterFactory';
import { encounterRegistry } from '../../encounters/registry';
import { LobbyExplore, type LobbyExploreProps } from '../LobbyExplore';

vi.mock('../../encounters/catalog', async (load) => {
  const actual = await load<typeof import('../../encounters/catalog')>();
  return { ...actual, isEncounterListed: (kind: string) => kind !== 'private' && actual.isEncounterListed(kind) };
});

function setup(extra: Partial<LobbyExploreProps> = {}) {
  const props = {
    registry: encounterRegistry,
    width: 1440,
    height: 900,
    webgl: true,
    mobile: false,
    onViewChange: vi.fn<LobbyExploreProps['onViewChange']>((next) => next?.onFramed?.()),
    getSavedMechanics: () => ({}),
    onClose: vi.fn(),
    onEnter: vi.fn(),
    onConfigure: vi.fn(),
    onTutorialMode: vi.fn(),
    ...extra,
  };
  const renderView = render(<LobbyExplore {...props} />);
  const view = () => vi.mocked(props.onViewChange).mock.lastCall?.[0];
  return {
    ...renderView,
    props,
    view,
    resize: (size: Partial<LobbyExploreProps>) => renderView.rerender(<LobbyExplore {...props} {...size} />),
  };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const search = (value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: 'Search encounters' }), { target: { value } });

describe('Lobby exploration', () => {
  afterEach(() => vi.restoreAllMocks());

  it('gates only the statues on camera arrival, ignoring interrupted trips even after returning to the same group', () => {
    const { view, props } = setup({ onViewChange: vi.fn() });
    const gallery = screen.getByRole('dialog');
    const opening = view();
    expect(gallery).toHaveAttribute('data-framed', 'false');
    const duke = button('Duke Sucellus');
    fireEvent.pointerEnter(duke, { pointerType: 'mouse' });
    fireEvent.click(duke);
    expect(view()).toBe(opening);
    expect(screen.queryByText('Configure')).toBeNull();

    click('Raids');
    click('Next group');
    const abandoned = view();
    expect(abandoned?.section).toBe('Raids');
    expect(abandoned?.kinds).toEqual(['sotetseg', 'xarpus', 'verzik']);
    fireEvent.wheel(gallery, { deltaY: 120 });
    expect(view()?.kinds).toEqual(['inferno', 'sol_heredit']);
    click('Search encounters');
    search('verzik webs');
    click(/Verzik Vitur.*Webs/);
    const arrival = view()?.onFramed;
    expect(arrival).toBeTypeOf('function');
    expect(arrival).not.toBe(abandoned?.onFramed);
    act(() => abandoned?.onFramed?.());
    expect(gallery).toHaveAttribute('data-framed', 'false');
    click('Configure');
    expect(props.onConfigure).toHaveBeenCalledWith('verzik', 'Verzik Vitur', expect.any(String), {
      verzikStart: 'webs',
    });
    click('Start at Webs');
    expect(props.onEnter).toHaveBeenCalledWith('verzik', { verzikStart: 'webs' });
    expect(view()?.onFramed).toBe(arrival);

    act(() => arrival?.());
    expect(gallery).toHaveAttribute('data-framed', 'true');
    act(() => opening?.onFramed?.());
    expect(gallery).toHaveAttribute('data-framed', 'true');
    fireEvent.pointerEnter(button('Verzik Vitur'), { pointerType: 'mouse' });
    expect(view()?.hoveredKind).toBe('verzik');
    click('P2');
    click('Sotetseg');
    expect(view()?.selectedKind).toBe('sotetseg');
    expect(view()?.onFramed).toBe(arrival);
    expect(gallery).toHaveAttribute('data-framed', 'true');
    click('Bosses');
    expect(gallery).toHaveAttribute('data-framed', 'false');
  });

  it('shows the harness and 2D immediately, replacing the header during narrow searches only', () => {
    const { resize } = setup({ width: 390, height: 844, mobile: true, webgl: false, onViewChange: vi.fn() });
    const gallery = screen.getByRole('dialog');
    expect(gallery).toHaveAttribute('data-framed', 'true');
    click('Raids');
    click('Great Olm');
    expect(button('Configure')).toBeEnabled();
    click('Search encounters');
    expect(gallery).toHaveAttribute('data-search-header', 'true');
    search('webs');
    click('Clear search');
    expect(gallery).toHaveAttribute('data-search-header', 'true');
    resize({ width: 800 });
    expect(gallery).toHaveAttribute('data-search-header', 'true');
    resize({ width: 1440 });
    expect(gallery).toHaveAttribute('data-search-header', 'false');
    resize({ width: 512, height: 334 });
    expect(gallery).toHaveAttribute('data-search-header', 'true');
    click('Close search');
    expect(gallery).toHaveAttribute('data-search-header', 'false');
  });

  it('gives the header’s place to an open start chooser only where the scene is too short for both', () => {
    const { resize } = setup({ width: 844, height: 300, mobile: true, initialSelection: { kind: 'inferno' } });
    const gallery = screen.getByRole('dialog');
    expect(gallery).toHaveAttribute('data-chooser-header', 'false');
    click(/^Wave \d+$/);
    expect(gallery).toHaveAttribute('data-chooser-header', 'true');
    resize({ height: 390 });
    expect(gallery).toHaveAttribute('data-chooser-header', 'false');
    resize({ height: 300 });
    click('Close wave picker');
    expect(gallery).toHaveAttribute('data-chooser-header', 'false');
  });

  it('opens on the physical group, not an automatic selection, and sends only meaningful view changes', () => {
    const { props, view, resize, unmount } = setup();
    expect(screen.getByRole('dialog', { name: 'Explore encounters' })).toHaveClass('lobby-explore');
    expect(view()?.kinds).toEqual(['leviathan', 'duke', 'vardorvis', 'whisperer']);
    expect(view()?.selectedKind).toBeUndefined();
    expect(screen.getByText('1-4 of 15')).toBeInTheDocument();
    expect(screen.queryByText('Configure')).toBeNull();
    const duke = button('Duke Sucellus');
    expect(duke).toHaveTextContent(/Opening.*Vents.*Bile.*Orbs.*Enrage/);
    fireEvent.pointerEnter(duke, { pointerType: 'touch' });
    resize({ width: 1420 });
    expect(props.onViewChange).toHaveBeenCalledOnce();
    fireEvent.pointerEnter(duke, { pointerType: 'mouse' });
    expect(view()?.hoveredKind).toBe('duke');
    fireEvent.pointerLeave(duke, { pointerType: 'mouse' });
    expect(view()?.hoveredKind).toBeUndefined();
    click('Back to lobby');
    expect(props.onClose).toHaveBeenCalledOnce();
    unmount();
    expect(view()).toBeUndefined();
  });

  it.each([true, false])('keeps precise starts local until Configure or Start (webgl=%s)', (webgl) => {
    const { props, view, resize } = setup({ webgl, getSavedMechanics: () => ({ verzikStart: 'phase-three' }) });
    click('Raids');
    click('Next group');
    expect(view()?.kinds).toEqual(['sotetseg', 'xarpus', 'verzik']);
    const caption = button('Verzik Vitur').querySelector('.lobby-explore__caption');
    expect(caption).not.toBeNull();
    fireEvent.pointerEnter(button('Verzik Vitur'), { pointerType: 'mouse' });
    click('Verzik Vitur');
    expect(button('P3')).toHaveAttribute('aria-pressed', 'true');
    const frame = view();
    click('Webs');
    expect(view()).toBe(frame);
    expect(button('Verzik Vitur').querySelector('.lobby-explore__caption')).toBe(caption);
    expect(button('Webs')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Theatre of Blood · Phase 3')).toBeInTheDocument();
    expect(button('Lessons')).toBeEnabled();
    expect(props.onConfigure).not.toHaveBeenCalled();
    expect(props.onEnter).not.toHaveBeenCalled();
    resize({ width: 390, height: 844, mobile: true });
    expect(view()?.kinds).toEqual(['verzik']);
    expect(view()?.selectedKind).toBe('verzik');
    expect(button('Webs')).toHaveAttribute('aria-pressed', 'true');
    click('Lessons');
    expect(props.onTutorialMode).toHaveBeenCalledExactlyOnceWith('verzik');
    expect(props.onEnter).not.toHaveBeenCalled();
    expect(props.onConfigure).not.toHaveBeenCalled();
    click('Configure');
    expect(props.onConfigure).toHaveBeenCalledExactlyOnceWith('verzik', 'Verzik Vitur', expect.any(String), {
      verzikStart: 'webs',
    });
    click('Start at Webs');
    expect(props.onEnter).toHaveBeenCalledExactlyOnceWith('verzik', { verzikStart: 'webs' });
  });

  it.each([
    [765, 503],
    [390, 844],
  ])('keeps the gallery camera through setup and restores the edited start at %ix%i', (width, height) => {
    const { view, props, resize } = setup({ width, height, mobile: width < 500 });
    click('Raids');
    click('Next group');
    click('Verzik Vitur');
    click('Webs');
    const frame = view();
    const calls = vi.mocked(props.onViewChange).mock.calls.length;
    click('Configure');
    expect(props.onConfigure).toHaveBeenCalledWith('verzik', 'Verzik Vitur', expect.any(String), {
      verzikStart: 'webs',
    });
    resize({ configuringKind: 'verzik' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(view()).toBe(frame);
    const saved = { getSavedMechanics: () => ({ verzikStart: 'phase-three' }) };
    resize(saved);
    expect(view()).toBe(frame);
    expect(props.onViewChange).toHaveBeenCalledTimes(calls);
    expect(screen.getByRole('dialog')).toHaveAttribute('data-framed', 'true');
    expect(button('Verzik Vitur')).toHaveAttribute('aria-pressed', 'true');
    expect(button('P3')).toHaveAttribute('aria-pressed', 'true');
    expect(props.onEnter).not.toHaveBeenCalled();
    click('Start at P3');
    expect(props.onEnter).toHaveBeenCalledExactlyOnceWith('verzik', { verzikStart: 'phase-three' });
    click('Webs');
    resize(saved);
    expect(button('Webs')).toHaveAttribute('aria-pressed', 'true');
  });

  it('returns from setup with the last configured contract, not the original or the staged one', () => {
    const { view, props, resize } = setup({ initialSelection: { kind: 'yama_p3', variantId: 'forfeit_breath' } });
    click('Contract: Forfeit Breath');
    expect(button('Close contract picker')).toHaveTextContent('Yama · Contracts');
    click('Bloodied Blows');
    const frame = view();
    click('Configure');
    resize({ configuringKind: 'yama_p3_bloodied' });
    resize({ configuringKind: 'yama_p3_glyphic' });
    expect(screen.queryByRole('dialog')).toBeNull();
    const getSavedMechanics = vi.fn(() => ({}));
    resize({ getSavedMechanics });
    expect(getSavedMechanics).toHaveBeenCalledWith('yama_p3_glyphic');
    expect(view()).toBe(frame);
    expect(button('Yama')).toHaveAttribute('aria-pressed', 'true');
    expect(button('Contract: Glyphic Attenuation')).toBeEnabled();
    expect(props.onEnter).not.toHaveBeenCalled();
    click('Start fight');
    expect(props.onEnter).toHaveBeenCalledExactlyOnceWith('yama_p3_glyphic', undefined);
  });

  it('lists up to five phases under a name, and sums up a fight with more in its own words', () => {
    setup();
    const caption = (name: string) =>
      button(name).querySelector('.lobby-explore__summary')?.textContent?.replace(/\s+/g, ' ');
    expect(caption('Duke Sucellus')).toBe('Opening · Vents · Bile · Orbs · Enrage');
    expect(caption('The Leviathan')).toBe('Opening · Tornado · Enrage');
    expect(caption('Vardorvis')).toBe('Full · Heads · Pairs · Enrage');
    click('Raids');
    expect(caption('Great Olm')).toBe('P1 · P2 · P3 · Head');
    click('Next group');
    expect(caption('Sotetseg')).toBe('Range · Melee · Maze');
    expect(caption('Verzik Vitur')).toBe('P2 · P3 · Webs · Enrage');
    click('Previous group');
    expect(caption("Tumeken's Warden")).toBe('Enrage · 1-9 rows');
    // Its chooser still offers all nine.
    click("Tumeken's Warden");
    click('Last row');
    for (const start of ['2 rows left', '8 rows left', 'Enrage']) expect(button(start)).toBeEnabled();
  });

  it('names the random rotation and starts exactly the chosen rotation', () => {
    const { props } = setup({ initialSelection: { kind: 'zulrah' } });
    expect(button('Random rotation')).toBeInTheDocument();
    click('Start fight');
    expect(props.onEnter).toHaveBeenCalledWith('zulrah', { zulrahRotation: 'random' });
    click('Random rotation');
    expect(button('Close rotation picker')).toHaveTextContent('Zulrah · Rotations');
    click('Rotation 3');
    click('Start fight');
    expect(props.onEnter).toHaveBeenLastCalledWith('zulrah', { zulrahRotation: '3' });
  });

  it("offers the Doom's phases, starts the chosen one and hands it to Configure", () => {
    const { props } = setup({
      initialSelection: { kind: 'doom' },
      getSavedMechanics: () => ({ doomStartPhase: 'shield' }),
    });
    expect(button('Start at Shield')).toBeEnabled();
    // Four names too long for one row, so they open from the current one.
    click('Shield');
    expect(button('Shield')).toHaveAttribute('aria-pressed', 'true');
    for (const start of ['Opening', 'Burrow', 'Shockwaves']) expect(button(start)).toBeEnabled();
    click('Shockwaves');
    click('Configure');
    expect(props.onConfigure).toHaveBeenCalledExactlyOnceWith('doom', 'Doom of Mokhaiotl', expect.any(String), {
      doomStartPhase: 'shockwaves',
    });
    click('Start at Shockwaves');
    expect(props.onEnter).toHaveBeenCalledExactlyOnceWith('doom', { doomStartPhase: 'shockwaves' });
  });

  it('names the standard start without repeating Contract', () => {
    const { props } = setup({ initialSelection: { kind: 'yama_p3' } });
    expect(button('No Contract')).toBeInTheDocument();
    click('Start fight');
    expect(props.onEnter).toHaveBeenCalledExactlyOnceWith('yama_p3', undefined);
  });

  it('browses whole groups by touch, with a close-up that returns to that group and never traps a swipe', () => {
    const { props, view } = setup({ mobile: true, width: 390, height: 844 });
    expect(button('Previous group')).toBeDisabled();
    expect(view()?.kinds).toEqual(['leviathan', 'duke', 'vardorvis', 'whisperer']);
    click('Next group');
    expect(view()?.kinds).toEqual(['great_olm', 'wardens']);
    expect(screen.getByText('5-6 of 15')).toBeInTheDocument();
    click('Next group');
    expect(view()?.kinds).toEqual(['sotetseg', 'xarpus', 'verzik']);
    expect(screen.getByText('7-9 of 15')).toBeInTheDocument();
    click('Sotetseg');
    expect(view()?.kinds).toEqual(['sotetseg']);
    expect(button('Back to lobby')).toBeEnabled();
    click('Back to Raids');
    expect(view()?.kinds).toEqual(['sotetseg', 'xarpus', 'verzik']);
    expect(view()?.selectedKind).toBeUndefined();
    click('Xarpus');
    expect(view()?.kinds).toEqual(['xarpus']);
    fireEvent.wheel(button('Xarpus'), { deltaY: 100 });
    expect(view()?.kinds).toEqual(['inferno', 'sol_heredit']);
    click('Next group');
    expect(view()?.kinds).toEqual(['yama_p3', 'doom', 'bandos', 'zulrah']);
    expect(view()?.selectedKind).toBeUndefined();
    expect(button('Next group')).toBeDisabled();
    click('General Graardor');
    expect(button('Next group')).toBeDisabled();
    const finger = { pointerType: 'touch', pointerId: 5, isPrimary: true, clientX: 100, clientY: 200, button: 0 };
    const graardor = button('General Graardor');
    fireEvent.pointerDown(graardor, finger);
    fireEvent.pointerUp(graardor, { ...finger, clientX: 200 });
    expect(view()?.kinds).toEqual(['inferno', 'sol_heredit']);
    expect(view()?.selectedKind).toBeUndefined();
    click('Bosses');
    click('Yama');
    click('Bosses');
    expect(view()?.kinds).toEqual(['yama_p3', 'doom', 'bandos', 'zulrah']);
    click('Zulrah');
    click('Lessons');
    expect(props.onTutorialMode).toHaveBeenCalledExactlyOnceWith('zulrah');
    expect(props.onEnter).not.toHaveBeenCalled();
    expect(props.onConfigure).not.toHaveBeenCalled();
  });

  it.each([
    [765, 503],
    [512, 334],
    [844, 390],
    [768, 1024],
  ])('keeps neighbors available while selecting at %ix%i', (width, height) => {
    const { view } = setup({ width, height, mobile: true });
    const frame = view();
    click('The Leviathan');
    expect(view()?.kinds).toBe(frame?.kinds);
    expect(button('The Leviathan')).toHaveAttribute('aria-pressed', 'true');
    expect(button('Configure')).toBeEnabled();
    click('Vardorvis');
    expect(view()?.kinds).toBe(frame?.kinds);
    expect(view()?.selectedKind).toBe('vardorvis');
    click('Next group');
    expect(view()?.kinds).toEqual(['great_olm', 'wardens']);
    click('Previous group');
    expect(view()?.kinds).toEqual(['leviathan', 'duke', 'vardorvis', 'whisperer']);
  });

  it('rearms the arrival gate for an explicit close-up and for a return to the group on resize', () => {
    const { view, resize } = setup({ webgl: true, width: 320, height: 568, mobile: true, onViewChange: vi.fn() });
    const gallery = screen.getByRole('dialog');
    const group = view();
    act(() => group?.onFramed?.());
    click('Duke Sucellus');
    const detail = view();
    expect(detail?.kinds).toEqual(['duke']);
    expect(gallery).toHaveAttribute('data-framed', 'false');
    act(() => detail?.onFramed?.());
    expect(gallery).toHaveAttribute('data-framed', 'true');
    resize({ width: 765, height: 503 });
    expect(view()?.kinds).toEqual(group?.kinds);
    expect(view()?.selectedKind).toBe('duke');
    expect(gallery).toHaveAttribute('data-framed', 'false');
    act(() => group?.onFramed?.());
    expect(gallery).toHaveAttribute('data-framed', 'false');
    act(() => view()?.onFramed?.());
    expect(gallery).toHaveAttribute('data-framed', 'true');
  });

  it.each([
    [69, 150, 0],
    [62, 360, 264],
  ])('keeps visible checkpoints at the top and reveals an offscreen saved wave %i', (wave, offset, expected) => {
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(offset);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(28);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(220);
    const { container } = setup({
      width: 765,
      height: 503,
      initialSelection: { kind: 'inferno' },
      getSavedMechanics: () => ({ infernoStartWave: String(wave) }),
    });
    click(`Wave ${wave}`);
    expect(container.querySelector('.lobby-explore__list')?.scrollTop).toBe(expected);
  });

  it.each([
    [844, 390, 5, 136],
    [320, 568, 2, 228],
    [512, 334, 3, 66],
  ])('pages through whole touch rows in both directions at %ix%i without changing the start', (width, height, columns, room) => {
    // happy-dom has no layout. The shortest view shares the first row with the heading.
    const single = room === 66;
    const pitch = single ? 68 : 46;
    const across = columns === 2 ? 5 : 10;
    const numbersHeading = (Math.ceil(10 / columns) + (single ? 0 : 1)) * pitch;
    const gridHeight = (Math.ceil(69 / across) + (single ? 0 : 1)) * pitch - 2;
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(room);
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(numbersHeading + gridHeight);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      if (single && this.tagName === 'BUTTON' && this.offsetTop % pitch === 0) return room;
      return 44;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.tagName !== 'BUTTON') return numbersHeading;
      const group = this.parentElement!;
      const index = Array.from(group.children).indexOf(this);
      const numbered = group.classList.contains('lobby-explore__numbers');
      const row = Math.floor(index / (numbered ? across : columns));
      const inset = single ? (row === 0 ? 22 : 0) : pitch;
      return (numbered ? numbersHeading : 0) + row * pitch + inset;
    });
    const { container, props } = setup({ width, height, mobile: true, initialSelection: { kind: 'inferno' } });
    click('Wave 69');
    const list = container.querySelector<HTMLElement>('.lobby-explore__list')!;
    const next = button('Next waves');
    const previous = button('Previous waves');
    expect(screen.getByText('Scroll for all 69 waves')).toBeInTheDocument();
    const visible = (row: HTMLElement) =>
      Math.min(row.offsetTop + row.offsetHeight, list.scrollTop + room) - Math.max(row.offsetTop, list.scrollTop);
    const current = button('TzKal-Zuk · Wave 69');
    expect(visible(current)).toBe(current.offsetHeight);
    const waves = list.querySelectorAll('button');
    list.scrollTop = 0;
    fireEvent.scroll(list);
    for (const control of [next, previous]) {
      const seen = new Set<HTMLElement>();
      for (let i = 0; i < waves.length; i++) {
        for (const wave of waves) {
          if (visible(wave) <= 0) continue;
          expect(visible(wave)).toBe(wave.offsetHeight);
          seen.add(wave);
        }
        if (control.hasAttribute('disabled')) break;
        fireEvent.click(control);
        fireEvent.scroll(list);
      }
      expect(control).toBeDisabled();
      expect(seen.size).toBe(79);
    }
    expect(list.scrollTop).toBe(0);
    expect(button('Start wave 69')).toBeEnabled();
    expect(props.onEnter).not.toHaveBeenCalled();
    expect(props.onConfigure).not.toHaveBeenCalled();
  });

  it('opens the saved wave, handles Escape inside the chooser and starts the wave tapped without typing', () => {
    const { props } = setup({ width: 512, height: 334, getSavedMechanics: () => ({ infernoStartWave: '63' }) });
    click('Waves');
    click('The Inferno');
    click('Wave 63');
    expect(button('Wave 69')).toBeInTheDocument();
    expect(button('Close wave picker')).toHaveTextContent('The Inferno · Waves');
    expect(screen.getByRole('dialog')).toHaveAttribute('data-choosing', 'true');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toHaveAttribute('data-choosing', 'false');
    expect(screen.queryByText('69')).toBeNull();
    expect(props.onClose).not.toHaveBeenCalled();
    click('Wave 63');
    click('Wave 69');
    click('Start wave 69');
    expect(props.onEnter).toHaveBeenCalledExactlyOnceWith('inferno', { infernoStartWave: '69' });
  });

  it('shows the current checkpoint, previews ordinary waves and accepts a named jump without starting', () => {
    const { props, view } = setup({
      initialSelection: { kind: 'inferno' },
      getSavedMechanics: () => ({ infernoStartWave: '63' }),
    });
    expect(button('Wave 63')).toHaveTextContent('Hard wave');
    click('Wave 63');
    expect(button('Wave 63')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('Scroll for all 69 waves')).toBeNull();
    expect(button('Hard wave · Wave 63')).toHaveAttribute('aria-pressed', 'true');
    const frame = view();
    const wave = button('Wave 1');
    const readout = screen.getByText('Wave 63').parentElement;
    fireEvent.pointerEnter(wave, { pointerType: 'mouse' });
    expect(readout).toHaveTextContent(/Wave 1: .*nibblers/);
    expect(button('Wave 63')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.pointerLeave(wave);
    expect(readout).toHaveTextContent('Wave 63 · Hard wave');
    click('3 Jads · Wave 68');
    expect(button('Wave 68')).toHaveTextContent('3 Jads');
    expect(view()).toBe(frame);
    expect(props.onEnter).not.toHaveBeenCalled();
    expect(props.onConfigure).not.toHaveBeenCalled();
    click('Start wave 68');
    expect(props.onEnter).toHaveBeenCalledExactlyOnceWith('inferno', { infernoStartWave: '68' });
  });

  it('makes every Colosseum wave directly selectable by touch, with Sol named on the final one', () => {
    const { props } = setup({ initialSelection: { kind: 'sol_heredit' }, mobile: true, width: 360, height: 640 });
    click('Wave 12');
    expect(button('Wave 12')).toHaveTextContent('Sol Heredit');
    expect(screen.getAllByRole('button', { name: /^Wave \d+$/ })).toHaveLength(12);
    click('Wave 7');
    expect(props.onEnter).not.toHaveBeenCalled();
    click('Start wave 7');
    expect(props.onEnter).toHaveBeenCalledExactlyOnceWith('sol_heredit', { colosseumStartWave: '7' });
  });

  it('offers the full roster before typing and after clearing, without opening a touch keyboard', () => {
    const { props, view } = setup({
      mobile: true,
      width: 360,
      height: 640,
      getSavedMechanics: () => ({ verzikStart: 'webs' }),
    });
    click('Search encounters');
    expect(screen.getByRole('textbox')).not.toHaveFocus();
    expect(button('Duke Sucellus Awakened')).toBeEnabled();
    expect(button('Zulrah Bosses')).toBeEnabled();
    search('inferno 63');
    expect(button(/The Inferno.*Wave 63.*Hard wave/)).toBeEnabled();
    click('Clear search');
    click('Verzik Vitur Raids');
    expect(view()?.kinds).toEqual(['verzik']);
    expect(button('Webs')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(props.onEnter).not.toHaveBeenCalled();
    expect(props.onConfigure).not.toHaveBeenCalled();
  });

  it('previews ticks without moving, taps the exact position and scrubs across sections without a second jump', () => {
    const { props, view } = setup({ width: 390, height: 844, mobile: true });
    const nav = within(screen.getByRole('navigation'));
    const sections = ['Awakened', 'Raids', 'Waves', 'Bosses'].map((name) => nav.getByRole('button', { name }));
    sections.forEach((section, i) => {
      vi.spyOn(section, 'getBoundingClientRect').mockReturnValue(new DOMRect(i * 80, 700, 80, 64));
      vi.spyOn(section.lastElementChild!, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(i * 80 + 4, 732, 72, 24),
      );
    });
    const [awakened, raids] = sections;
    const point = { pointerId: 5, pointerType: 'mouse', isPrimary: true, clientX: 150, clientY: 744 };
    const frame = view();
    fireEvent.pointerMove(raids, point);
    expect(nav.getByText('Verzik Vitur')).toBeInTheDocument();
    expect(view()).toBe(frame);
    fireEvent.pointerLeave(raids);
    expect(nav.queryByText('Verzik Vitur')).toBeNull();
    fireEvent.click(raids, point);
    expect(view()?.kinds).toEqual(['verzik']);
    expect(view()?.selectedKind).toBe('verzik');
    fireEvent.click(raids, { ...point, clientY: 714 });
    expect(view()?.kinds).toEqual(['great_olm', 'wardens']);
    expect(view()?.selectedKind).toBeUndefined();
    const finger = { ...point, pointerType: 'touch' };
    fireEvent.pointerDown(raids, { ...finger, clientY: 739, button: 0 });
    fireEvent.pointerUp(raids, finger);
    fireEvent.click(raids, finger);
    expect(view()?.selectedKind).toBeUndefined();
    fireEvent.pointerDown(awakened, { ...point, clientX: 32, button: 0 });
    fireEvent.pointerMove(awakened, { ...point, buttons: 1 });
    expect(nav.getByText('Verzik Vitur')).toBeInTheDocument();
    expect(awakened.parentElement).toHaveAttribute('data-scrubbing', 'true');
    expect(view()?.kinds).toEqual(['sotetseg', 'xarpus', 'verzik']);
    expect(view()?.selectedKind).toBeUndefined();
    fireEvent.pointerUp(awakened, point);
    expect(awakened.parentElement).toHaveAttribute('data-scrubbing', 'false');
    fireEvent.click(awakened);
    expect(nav.queryByText('Verzik Vitur')).toBeNull();
    expect(view()?.kinds).toEqual(['sotetseg', 'xarpus', 'verzik']);
    fireEvent.pointerDown(raids, { ...point, button: 0 });
    fireEvent.pointerCancel(raids, point);
    fireEvent.click(raids);
    expect(nav.queryByText('Verzik Vitur')).toBeNull();
    expect(view()?.kinds).toEqual(['sotetseg', 'xarpus', 'verzik']);
    fireEvent.pointerDown(awakened, { ...point, clientX: 30, button: 0 });
    fireEvent.pointerUp(awakened, { ...point, clientX: 30 });
    fireEvent.click(awakened, { ...point, clientX: 30, clientY: 710 });
    expect(view()?.kinds).toEqual(['leviathan', 'duke', 'vardorvis', 'whisperer']);
    expect(view()?.selectedKind).toBeUndefined();
    expect(props.onEnter).not.toHaveBeenCalled();
    expect(props.onConfigure).not.toHaveBeenCalled();
  });

  it('accepts a quick search variant, an explicit contract, and then an exact result without changing the base view', () => {
    const { props, view } = setup({ initialSelection: { kind: 'yama_p3', variantId: 'forfeit_breath' } });
    expect(view()?.selectedKind).toBe('yama_p3');
    click('Contract: Forfeit Breath');
    click('Bloodied Blows');
    click('Configure');
    expect(props.onConfigure).toHaveBeenCalledWith('yama_p3_bloodied', 'Bloodied Blows', expect.any(String), undefined);
    click('Search encounters');
    search('nonexistent crocodile');
    expect(screen.getByText('No encounters found.')).toBeInTheDocument();
    click('Clear search');
    expect(screen.getByRole('textbox')).toHaveValue('');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(button('Contract: Bloodied Blows')).toBeInTheDocument();
    click('Search encounters');
    search('sensory');
    click(/Yama.*Sensory Clouding/);
    expect(button('Contract: Sensory Clouding')).toBeInTheDocument();
    expect(props.onEnter).not.toHaveBeenCalled();
    click('Start fight');
    expect(props.onEnter).toHaveBeenCalledExactlyOnceWith('yama_p3_sensory', undefined);
  });

  it('selects an exact start and retains its neighboring alternatives, with no game-key focus on buttons', () => {
    setup();
    click('Search encounters');
    search('verzik webs');
    click(/Verzik Vitur.*Webs/);
    expect(button('Webs')).toHaveAttribute('aria-pressed', 'true');
    expect(button('P2')).toBeEnabled();
    for (const control of screen.getAllByRole('button')) expect(control).toHaveAttribute('tabindex', '-1');
    expect(fireEvent.mouseDown(button('Configure'))).toBe(false);
  });

  it('leaves the last statue by itself and still launches the 43rd position in a mixed section', () => {
    const registry = new EncounterRegistry();
    for (const kind of ['bandos', ...Array.from({ length: 42 }, (_, i) => `extra${i + 1}`)]) {
      registry.register(kind, () => ({}) as never, {
        kind,
        displayName: kind,
        description: kind,
        playerStart: [1, 1],
        mapSquare: { x: 0, y: 0 },
      });
    }
    const { props, view } = setup({ registry });
    expect(view()?.kinds).toEqual(['bandos']);
    click('Next group');
    expect(view()?.kinds).toEqual(['extra1', 'extra2', 'extra3']);
    click('Previous group');
    expect(view()?.kinds).toEqual(['bandos']);
    click('Search encounters');
    click('extra42 Bosses');
    expect(view()?.kinds).toEqual(['extra39', 'extra40', 'extra41', 'extra42']);
    expect(screen.getByText('43 of 43')).toBeInTheDocument();
    expect(button('Next group')).toBeDisabled();
    click('Start fight');
    expect(props.onEnter).toHaveBeenCalledExactlyOnceWith('extra42', undefined);
  });

  it('scrubs from the rail to the stretch containing the 37th of 43 encounters without repeating or listing private entries', () => {
    const registry = new EncounterRegistry();
    for (const kind of ['lobby', 'private', ...Array.from({ length: 43 }, (_, index) => `boss${index + 1}`)]) {
      registry.register(kind, () => ({}) as never, {
        kind,
        displayName: kind,
        description: kind,
        playerStart: [1, 1],
        mapSquare: { x: 0, y: 0 },
        variants:
          kind === 'boss1'
            ? [{ id: 'soon', name: 'Upcoming', subtitle: 'Not available', available: false, encounterKind: kind }]
            : undefined,
      });
    }
    const { props, view } = setup({ registry });
    expect(screen.getByText('1-3 of 43')).toBeInTheDocument();
    click('boss1');
    expect(button('Configure')).toBeDisabled();
    expect(button('Coming soon')).toBeDisabled();
    const rail = within(screen.getByRole('navigation')).getByRole('button', { name: 'Bosses' });
    vi.spyOn(rail, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 700, 860, 60));
    fireEvent.pointerDown(rail, { button: 0, isPrimary: true, clientX: 110 });
    fireEvent.pointerMove(rail, { buttons: 1, isPrimary: true, clientX: 830 });
    fireEvent.pointerUp(rail, { button: 0, isPrimary: true, clientX: 830 });
    fireEvent.click(rail);
    expect(view()?.kinds).toEqual(['boss36', 'boss37', 'boss38', 'boss39']);
    click('Next group');
    expect(view()?.kinds).toEqual(['boss40', 'boss41', 'boss42', 'boss43']);
    expect(button('Next group')).toBeDisabled();
    click('boss43');
    click('Start fight');
    expect(props.onEnter).toHaveBeenCalledExactlyOnceWith('boss43', undefined);
  });
});
