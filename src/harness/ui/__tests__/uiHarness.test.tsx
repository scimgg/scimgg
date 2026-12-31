// @vitest-environment happy-dom

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { filterModifierSelection } from '../../../core/encounters/encounterFactory';
import type { CoreGameEvent } from '../../../core/events/types';
import { ReplayRecorder } from '../../../core/ReplayRecorder';
import { SOL_HEREDIT_MODIFIERS } from '../../../encounters/solHeredit/modifiers';
import { PERSISTED_SETTINGS_KEY } from '../../../hooks/usePersistedSettings';
import { tickBus } from '../../../tutorial/runtime/tickBus';
import { saveSetting, setStorageNamespace } from '../../../util/storage';
import type { DevHarnessSource, HarnessOutcome } from '../../devHarnessTypes';
import { seedHarnessColosseumStartWave } from '../harnessColosseumFixture';
import { applyHarnessOptions, createHarnessControls } from '../harnessControls';
import { HARNESS_STORAGE_NAMESPACE, installHarnessEnvironment } from '../harnessEnvironment';
import { resolveHarnessLoadout } from '../harnessLoadout';
import { resolveHarnessModifierFixture } from '../harnessModifierFixtures';
import { HARNESS_DEFAULT_OPTIONS, parseHarnessOptions } from '../harnessOptions';
import { parseSurfaceList } from '../harnessSurfaces';
import { seedHarnessVerzikStart } from '../harnessVerzikFixture';
import { replayChapterFixture } from '../replayChapterFixture';
import { TrainingStripPreview } from '../TrainingStripPreview';
import { TRAINING_STRIP_FIXTURES } from '../trainingStripFixtures';
import { UiHarnessApp } from '../UiHarnessApp';
import {
  harnessBootSettled,
  registerMountedAppEnvironment,
  stepUntil,
  waitForStepped as waitFor,
  waitForHarnessBoot,
} from './mountedAppEnvironment';

vi.mock('../../../components/launcher/launcherIcons', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../components/launcher/launcherIcons')>()),
  LauncherIcon: (await import('../../../components/__tests__/appShellStubs')).BareLauncherIcon,
}));
vi.mock('../../../components/PluginsPanel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../components/PluginsPanel')>();
  const { lazyDrawer } = await import('../../../components/__tests__/appShellStubs');
  return { ...actual, PluginsPanel: lazyDrawer(actual.PluginsPanel) };
});
vi.mock('../../../components/SettingsSidebar', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../components/SettingsSidebar')>();
  const { lazyDrawer } = await import('../../../components/__tests__/appShellStubs');
  return { ...actual, SettingsSidebar: lazyDrawer(actual.SettingsSidebar) };
});

describe('parseHarnessOptions', () => {
  it('falls back to the defaults for an empty query string', () => {
    expect(parseHarnessOptions('')).toEqual(HARNESS_DEFAULT_OPTIONS);
  });

  it('reads every option from the query string', () => {
    expect(
      parseHarnessOptions('?encounter=yama_p3_forfeit_breath&preset=melee&tab=prayer&autoAdvance=1&ticks=7&chrome=0'),
    ).toEqual({
      ...HARNESS_DEFAULT_OPTIONS,
      encounter: 'yama_p3_forfeit_breath',
      preset: 'melee',
      tab: 'prayer',
      autoAdvance: true,
      ticks: 7,
      chrome: false,
    });
  });

  it('ignores an unknown game panel tab rather than mounting a broken panel', () => {
    expect(parseHarnessOptions('?tab=nonsense').tab).toBe(HARNESS_DEFAULT_OPTIONS.tab);
  });

  it.each(['death', 'victory'])('selects the bounded %s terminal fixture and optional practice variant', (outcome) => {
    expect(parseHarnessOptions(`?encounter=yama_p3&outcome=${outcome}&practice=1&chrome=0`)).toMatchObject({
      encounter: 'yama_p3',
      outcome,
      practice: true,
      chrome: false,
    });
    expect(parseHarnessOptions(`?outcome=${outcome}`).practice).toBe(false);
  });

  it.each([
    '?outcome=unknown&practice=1',
    '?outcome=death&practice=0',
    '?encounter=lobby&outcome=victory&practice=1',
  ])('bounds invalid/unsupported fixture query %s', (query) => {
    const options = parseHarnessOptions(query);
    expect(options.practice).toBe(false);
    if (query !== '?outcome=death&practice=0') expect(options.outcome).toBeNull();
  });

  it('parses `surface:arg` and rejects a surface listed beside the WebGL2 gate', () => {
    expect(parseSurfaceList(['encounter-panel:zuk', 'settings'])).toEqual([
      { surface: 'encounter-panel', arg: 'zuk' },
      { surface: 'settings' },
    ]);
    expect(() => parseSurfaceList(['webgl2-gate', 'settings'])).toThrow(/opens alone/);
  });

  it('reads the surfaces to open as a list, keeping unknown names for the boot to reject', () => {
    expect(parseHarnessOptions('?open=hardware-warning').open).toEqual(['hardware-warning']);
    expect(parseHarnessOptions('?open=hardware-warning,%20victory,,').open).toEqual(['hardware-warning', 'victory']);
    expect(parseHarnessOptions('?open=nonsense').open).toEqual(['nonsense']);
  });

  it('takes `practice` with a death or victory surface as it does with `outcome`', () => {
    expect(parseHarnessOptions('?open=death&practice=1').practice).toBe(true);
    expect(parseHarnessOptions('?open=hardware-warning&practice=1').practice).toBe(false);
  });

  it.each(['sol-seven', 'sol-all'])('reads the named %s modifier fixture without changing defaults', (fixture) => {
    expect(parseHarnessOptions(`?encounter=lobby&open=encounter-panel:sol_heredit&modifierFixture=${fixture}`)).toEqual(
      {
        ...HARNESS_DEFAULT_OPTIONS,
        encounter: 'lobby',
        open: ['encounter-panel:sol_heredit'],
        modifierFixture: fixture,
      },
    );
    expect(parseHarnessOptions('').modifierFixture).toBeNull();
  });

  it('keeps invalid fixture names for the boot to reject clearly, rather than silently seeding defaults', () => {
    const options = parseHarnessOptions('?modifierFixture=unknown');
    expect(options.modifierFixture).toBe('unknown');
    expect(() => resolveHarnessModifierFixture(options)).toThrow(/Unknown modifierFixture 'unknown'/);
  });

  it('reads a training strip fixture and its clock, ignoring unknown names', () => {
    expect(parseHarnessOptions('?encounter=yama_p3&trainingStrip=cycle-live&trainingStripTicks=1')).toEqual({
      ...HARNESS_DEFAULT_OPTIONS,
      trainingStrip: 'cycle-live',
      trainingStripTicks: true,
    });
    expect(parseHarnessOptions('?trainingStrip=nonsense').trainingStrip).toBeNull();
  });
  it('opens only the requested catalogue stress sizes and presentations', () => {
    expect(parseHarnessOptions('?trainingCatalog=40&trainingCatalogPage=preview')).toMatchObject({
      trainingCatalog: 40,
      trainingCatalogPage: 'preview',
    });
    expect(parseHarnessOptions('?trainingCatalog=12')).toMatchObject({
      trainingCatalog: 12,
      trainingCatalogPage: 'home',
    });
    expect(parseHarnessOptions('?trainingCatalog=2&trainingCatalogPage=bad')).toMatchObject({
      trainingCatalog: null,
      trainingCatalogPage: 'home',
    });
  });

  it('reads a training pointer scenario, ignoring unknown names', () => {
    expect(parseHarnessOptions('?trainingPointer=edge').trainingPointer).toBe('edge');
    expect(parseHarnessOptions('?trainingPointer=nonsense').trainingPointer).toBeNull();
    expect(parseHarnessOptions('').trainingPointer).toBeNull();
    expect(parseHarnessOptions('?trainingPointer=press&trainingPointerScale=1.5').trainingPointerScale).toBe(1.5);
    expect(parseHarnessOptions('?trainingPointerScale=9').trainingPointerScale).toBe(1);
    expect(parseHarnessOptions('').trainingPointerScale).toBe(1);
  });

  it('reads a step marks moment and its view, ignoring unknown names', () => {
    expect(parseHarnessOptions('?stepMarks=review&stepMarksIso=1')).toEqual({
      ...HARNESS_DEFAULT_OPTIONS,
      stepMarks: 'review',
      stepMarksIso: true,
    });
    expect(parseHarnessOptions('?stepMarks=nonsense').stepMarks).toBeNull();
    // The fade is gone: a mark is simply gone after its read tick.
    expect(parseHarnessOptions('?stepMarks=fade').stepMarks).toBeNull();
    expect(parseHarnessOptions('').stepMarks).toBeNull();
  });

  it('reads which side of the player the step is', () => {
    expect(HARNESS_DEFAULT_OPTIONS).toMatchObject({ stepMarksStep: 'east' });
    for (const side of ['east', 'north', 'south', 'north-east'] as const) {
      expect(parseHarnessOptions(`?stepMarks=watch&stepMarksStep=${side}`).stepMarksStep).toBe(side);
    }
    expect(parseHarnessOptions('?stepMarks=watch&stepMarksStep=west').stepMarksStep).toBe('east');
  });
});

describe('resolveHarnessModifierFixture', () => {
  const options = {
    ...HARNESS_DEFAULT_OPTIONS,
    encounter: 'lobby',
    open: ['encounter-panel:sol_heredit'],
    modifierFixture: 'sol-seven',
  };

  it('matches the seven reference screenshot selections and uses only valid canonical tiers', () => {
    const selection = resolveHarnessModifierFixture(options);
    expect(selection).toEqual({
      blasphemy: 3,
      doom: 3,
      frailty: 3,
      myopia: 3,
      quartet: 1,
      relentless: 3,
      solarflare: 3,
    });
    expect(filterModifierSelection(SOL_HEREDIT_MODIFIERS, selection)).toEqual(selection);
  });

  it('selects every offered modifier at its valid maximum, including one-tier choices', () => {
    const selection = resolveHarnessModifierFixture({ ...options, modifierFixture: 'sol-all' });
    expect(Object.keys(selection ?? {})).toHaveLength(SOL_HEREDIT_MODIFIERS.length);
    expect(selection).toMatchObject({ bees: 3, totemic: 1, quartet: 1, volatility: 3 });
    for (const { id, tiers } of SOL_HEREDIT_MODIFIERS) expect(selection?.[id]).toBe(tiers.length);
    expect(filterModifierSelection(SOL_HEREDIT_MODIFIERS, selection)).toEqual(selection);
  });

  it('does nothing when no fixture was requested, regardless of the encounter or surfaces', () => {
    expect(resolveHarnessModifierFixture(HARNESS_DEFAULT_OPTIONS)).toBeUndefined();
    expect(resolveHarnessModifierFixture({ ...options, modifierFixture: null })).toBeUndefined();
  });

  it.each([
    { encounter: 'sol_heredit' },
    { encounter: 'yama_p3' },
    { open: [] },
    { open: ['encounter-panel:yama_p3'] },
    { open: ['encounter-panel'] },
    { open: ['modifiers'] },
    { open: ['encounter-panel:sol_heredit', 'settings'] },
  ])('rejects incompatible fixture context %j', (override) => {
    expect(() => resolveHarnessModifierFixture({ ...options, ...override })).toThrow(/modifierFixture requires/);
  });
});

const SETTINGS_KEY = `${HARNESS_STORAGE_NAMESPACE}osrs-yama-settings`;

describe('?verzikStart=', () => {
  afterEach(() => {
    localStorage.removeItem(SETTINGS_KEY);
    setStorageNamespace('');
  });

  it('reads a Start the Verzik setup offers, only for verzik', () => {
    for (const start of ['phase-two-entry', 'phase-three', 'webs', 'enrage']) {
      expect(parseHarnessOptions(`?encounter=verzik&verzikStart=${start}`).verzikStart).toBe(start);
    }
    // The test-only Phase 2 combat start is not a setup choice.
    expect(parseHarnessOptions('?encounter=verzik&verzikStart=phase-two-combat').verzikStart).toBeNull();
    expect(parseHarnessOptions('?encounter=verzik&verzikStart=phase-four').verzikStart).toBeNull();
    expect(parseHarnessOptions('?encounter=yama_p3&verzikStart=phase-three').verzikStart).toBeNull();
    expect(parseHarnessOptions('?encounter=verzik').verzikStart).toBeNull();
  });

  it('saves it in harness storage beside the saved settings, as the Start control does', () => {
    setStorageNamespace(HARNESS_STORAGE_NAMESPACE);
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ logLevel: 'none', mechanicsConfigPerEncounter: { verzik: { infiniteHealth: true } } }),
    );
    seedHarnessVerzikStart({ verzikStart: 'phase-three' });
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')).toEqual({
      logLevel: 'none',
      mechanicsConfigPerEncounter: { verzik: { infiniteHealth: true, verzikStart: 'phase-three' } },
    });
    // Nothing to seed leaves storage alone.
    seedHarnessVerzikStart({ verzikStart: null });
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}').mechanicsConfigPerEncounter.verzik.verzikStart).toBe(
      'phase-three',
    );
  });
});

describe('?colosseumStartWave=', () => {
  afterEach(() => {
    localStorage.removeItem(SETTINGS_KEY);
    setStorageNamespace('');
  });

  it('reads a whole wave 1-12, only for sol_heredit', () => {
    expect(parseHarnessOptions('?encounter=sol_heredit&colosseumStartWave=4').colosseumStartWave).toBe(4);
    expect(parseHarnessOptions('?encounter=sol_heredit&colosseumStartWave=13').colosseumStartWave).toBeNull();
    expect(parseHarnessOptions('?encounter=sol_heredit&colosseumStartWave=2.5').colosseumStartWave).toBeNull();
    expect(parseHarnessOptions('?encounter=inferno&colosseumStartWave=4').colosseumStartWave).toBeNull();
    expect(parseHarnessOptions('?encounter=sol_heredit').colosseumStartWave).toBeNull();
  });

  it('saves it in harness storage beside the saved settings, as the Start wave control does', () => {
    setStorageNamespace(HARNESS_STORAGE_NAMESPACE);
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ logLevel: 'none', mechanicsConfigPerEncounter: { sol_heredit: { infiniteHealth: true } } }),
    );
    seedHarnessColosseumStartWave({ colosseumStartWave: 4 });
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')).toEqual({
      logLevel: 'none',
      mechanicsConfigPerEncounter: { sol_heredit: { infiniteHealth: true, colosseumStartWave: '4' } },
    });
    // Nothing to seed leaves storage alone.
    seedHarnessColosseumStartWave({ colosseumStartWave: null });
    expect(
      JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}').mechanicsConfigPerEncounter.sol_heredit.colosseumStartWave,
    ).toBe('4');
  });
});

describe('replayChapterFixture', () => {
  it('covers the full Inferno through a cleared Zuk chapter', () => {
    const fixture = replayChapterFixture('full');
    expect(fixture).not.toBeNull();
    const chapters = fixture!.chapters.chapters;
    expect(chapters.map((chapter) => chapter.label)).toEqual(
      Array.from({ length: 69 }, (_, index) => `Wave ${index + 1}`),
    );
    expect(chapters.at(-1)).toMatchObject({
      label: 'Wave 69',
      detail: expect.stringContaining('Zuk'),
      cleared: true,
      endFrame: fixture!.totalFrames,
    });
    expect(chapters.every((chapter) => chapter.cleared)).toBe(true);
  });

  it('keeps practice on waves 35–37 with the last chapter unfinished', () => {
    const fixture = replayChapterFixture('practice');
    expect(fixture).not.toBeNull();
    const chapters = fixture!.chapters.chapters;
    expect(chapters.map((chapter) => chapter.label)).toEqual(['Wave 35', 'Wave 36', 'Wave 37']);
    expect(chapters.map((chapter) => chapter.cleared)).toEqual([true, true, false]);
    expect(chapters.at(-1)).toMatchObject({ label: 'Wave 37', cleared: false, endFrame: fixture!.totalFrames });
  });
});

describe('resolveHarnessLoadout', () => {
  it('picks the first non-fallback preset for `first`', () => {
    const loadout = resolveHarnessLoadout('yama_p3', 'first');
    expect(loadout).not.toBeNull();
    expect(Object.keys(loadout?.equipment ?? {}).length).toBeGreaterThan(0);
    expect(loadout?.inventory.filter(Boolean).length).toBeGreaterThan(0);
  });

  it('resolves a named preset', () => {
    expect(resolveHarnessLoadout('yama_p3', 'melee')?.equipment).toBeDefined();
  });

  it('resolves a contract variant through its parent presets key', () => {
    expect(resolveHarnessLoadout('yama_p3_forfeit_breath', 'first')).not.toBeNull();
  });

  it('returns null when an encounter has no presets', () => {
    expect(resolveHarnessLoadout('not-an-encounter', 'first')).toBeNull();
  });
});

describe('UiHarnessApp', () => {
  // The harness boots the real app without the GPU probe or any network request; see
  // `registerMountedAppEnvironment`, which watches both.
  const { glContexts, requests } = registerMountedAppEnvironment();

  async function showCommittedOutcome(
    controls: ReturnType<typeof createHarnessControls>,
    outcome: HarnessOutcome,
    practice: boolean,
  ) {
    const abort = new AbortController();
    let completion: { ok: true } | { ok: false; error: unknown } | undefined;
    let pending = Promise.resolve();
    act(() => {
      pending = controls.showOutcome(outcome, practice, abort.signal);
    });
    // Observe rejection immediately, including when the enclosing assertion fails. The API
    // resolves only after App's committed state is visible.
    const observed = pending.then(
      () => {
        completion = { ok: true };
      },
      (error: unknown) => {
        completion = { ok: false, error };
      },
    );
    try {
      await stepUntil(() => completion !== undefined, 'the terminal fixture to commit');
      if (!completion) throw new Error('Missing terminal fixture completion');
      if (!completion.ok) throw completion.error;
    } finally {
      abort.abort();
      await observed;
    }
  }

  // Without a fixture the setup is the encounter's own default, which App.test.tsx covers.
  it('boots the real configurer with a modifier fixture, saved only in the harness storage and kept on reopen', async () => {
    const expected = [
      'Blasphemy III',
      'Doom III',
      'Frailty III',
      'Myopia III',
      'Quartet I',
      'Relentless III',
      'Solarflare III',
    ];
    installHarnessEnvironment();
    const options = parseHarnessOptions(
      '?encounter=lobby&open=encounter-panel:sol_heredit&chrome=0&modifierFixture=sol-seven',
    );
    render(<UiHarnessApp options={options} />);
    await waitForHarnessBoot();
    const panel = screen.getByRole('dialog', { name: 'Fortis Colosseum' });
    const list = within(panel).getByRole('list', { name: 'Selected modifiers' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent?.replace(/\s+/g, ' ').trim()),
    ).toEqual(expected);
    // A fixture is an ordinary modifier edit, so it is remembered, but only under the harness's
    // own namespace: the developer's real settings are never written.
    const storedValues = Array.from({ length: localStorage.length }, (_, index) =>
      localStorage.getItem(localStorage.key(index) ?? ''),
    ).join('\n');
    expect(storedValues).not.toContain('sol-seven');
    expect(localStorage.getItem('osrs-yama-settings') ?? '').not.toContain('modifiersPerEncounter');
    const harnessSettings = localStorage.getItem(`${HARNESS_STORAGE_NAMESPACE}osrs-yama-settings`) ?? '';
    expect(harnessSettings).toContain('"modifiersPerEncounter":{"sol_heredit":{');

    fireEvent.click(within(panel).getByRole('button', { name: 'Close encounter panel' }));
    expect(screen.queryByRole('dialog', { name: 'Fortis Colosseum' })).toBeNull();
    const controls = window.uiHarness;
    if (!controls) throw new Error('Missing actual App harness controls');
    let reopened = Promise.resolve();
    act(() => {
      reopened = controls.open('encounter-panel:sol_heredit');
    });
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Fortis Colosseum' })).toBeInTheDocument());
    await reopened;
    // Reopening shows the remembered choice.
    const reopenedList = screen.getByRole('list', { name: 'Selected modifiers' });
    expect(
      within(reopenedList)
        .getAllByRole('listitem')
        .map((item) => item.textContent?.replace(/\s+/g, ' ').trim()),
    ).toEqual(expected);
    expect(glContexts).toEqual([]);
    expect(requests).toEqual([]);
  }, 20000);

  it.each([
    '?encounter=lobby&open=encounter-panel:sol_heredit&modifierFixture=unknown',
    '?encounter=lobby&open=webgl2-gate&modifierFixture=sol-seven',
  ])('reports invalid modifier fixture boot %s through the usual harness error', async (query) => {
    const options = parseHarnessOptions(query);
    installHarnessEnvironment(options.open);
    render(<UiHarnessApp options={options} />);
    await harnessBootSettled();
    expect(document.body.dataset.harnessError).toBe('true');
    expect(document.body.dataset.harnessReady).toBeUndefined();
    expect(screen.getByTestId('harness-status')).toHaveTextContent(/modifierFixture/);
    expect(screen.queryByRole('dialog', { name: 'Fortis Colosseum' })).toBeNull();
    expect(glContexts).toEqual([]);
    expect(requests).toEqual([]);
  }, 20000);

  it('fails a chrome=0 boot at once with the reason it logs', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const options = parseHarnessOptions('?encounter=zuk&open=death&chrome=0');
    installHarnessEnvironment(options.open);
    render(<UiHarnessApp options={options} />);
    const failure = await waitForHarnessBoot().then(
      () => null,
      (error: unknown) => error,
    );
    const reason = /settled base Yama encounter/;
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toMatch(/^The UI harness failed to boot: /);
    expect((failure as Error).message).toMatch(reason);
    expect((failure as Error).cause).toEqual(expect.objectContaining({ message: expect.stringMatching(reason) }));
    expect(logged).toHaveBeenCalledWith('[ui-harness] boot failed:', (failure as Error).cause);
    // The helper leaves the test's own spy in place.
    expect(vi.isMockFunction(console.error)).toBe(true);
  }, 20000);

  // The ending picks the dialog, and practice where its restart goes: each is covered once.
  it.each([
    ['death', true],
    ['victory', false],
  ] as const)(
    'boots the actual %s dialog with practice=%s and preserves genuine restart/replay/lobby actions',
    async (outcome, practice) => {
      installHarnessEnvironment();
      // The victory beside a saved partner, who is in the fixture and its recording.
      if (outcome === 'victory')
        saveSetting('osrs-yama-settings', { partnersPerEncounter: { yama_p3: [{ slot: 1, roleId: 'yama-mage' }] } });
      const getFrame = vi.spyOn(ReplayRecorder.prototype, 'getFrame');
      const options = parseHarnessOptions(
        `?encounter=yama_p3&outcome=${outcome}&practice=${practice ? 1 : 0}&chrome=0`,
      );
      render(<UiHarnessApp options={options} />);
      await waitForHarnessBoot();
      const controls = window.uiHarness;
      if (!controls) throw new Error('Missing actual App harness controls');
      const dialogName = outcome === 'death' ? 'Death Screen' : 'VICTORY';
      const dialog = () => screen.getByRole('dialog', { name: dialogName });
      expect(dialog()).toBeInTheDocument();
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      if (outcome === 'death') expect(within(dialog()).getByText('Damage taken')).toBeInTheDocument();
      expect(controls.getState().currentTick).toBe(12);
      expect(controls.getEngine().currentTick).toBe(12);
      expect(controls.getState().failedCondition !== null).toBe(outcome === 'death');
      if (outcome === 'victory')
        expect(controls.getState().encounterOutcome).toEqual({
          phase: 'victory',
          decisiveTick: 12,
          completionTick: 12,
          primaryActorId: 'yama',
          completionActorIds: ['yama'],
        });
      if (outcome === 'victory') {
        expect(controls.getState().partners?.map(({ label }) => label)).toEqual(['Mage']);
        expect(controls.getEngine().getRunConfig().bootstrap?.partners?.[0].roleId).toBe('yama-mage');
        expect(within(dialog()).getByText('Your damage')).toBeInTheDocument();
        expect(within(dialog()).getByText('Damage dealt by Mage')).toBeInTheDocument();
      }
      const recorder = getFrame.mock.contexts.find(
        (candidate): candidate is ReplayRecorder =>
          candidate instanceof ReplayRecorder && candidate.getFrameCount() === 13,
      );
      if (!recorder) throw new Error('Missing actual App fixture recording');
      const data = recorder.exportData();
      const normalized = new ReplayRecorder();
      normalized.load(data);
      expect(data.frames.map((frame) => frame.state.currentTick)).toEqual(
        Array.from({ length: 13 }, (_, tick) => tick),
      );
      expect(normalized.getFrame(10)?.state.isAlive).toBe(true);
      expect(normalized.getFrame(12)?.state.encounterOutcome).toEqual(controls.getState().encounterOutcome);
      expect(normalized.getFrame(12)?.state.failedCondition).toBe(controls.getState().failedCondition);
      fireEvent.click(
        within(dialog()).getByRole('button', { name: practice ? 'Restart from tick 10' : 'Restart fight' }),
      );
      await waitFor(() => expect(screen.queryByRole('dialog', { name: dialogName })).toBeNull());
      // Restarting from tick 10 restores tick 9, so tick 10 is the first one played again.
      expect(controls.getState().currentTick).toBe(practice ? 9 : 0);
      expect(controls.getState().failedCondition).toBeNull();
      expect(controls.getState().encounterOutcome.phase).toBe('active');
      if (outcome === 'victory') expect(controls.getState().partners?.map(({ label }) => label)).toEqual(['Mage']);
      act(() => vi.advanceTimersByTime(100));
      expect(screen.queryByRole('dialog', { name: dialogName })).toBeNull();

      await showCommittedOutcome(controls, outcome, practice);
      expect(dialog()).toBeInTheDocument();
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Watch replay' }));
      await waitFor(() => expect(screen.getByRole('toolbar', { name: 'Replay controls' })).toBeInTheDocument());
      expect(screen.queryByRole('dialog', { name: dialogName })).toBeNull();
      expect(document.querySelectorAll('.replay-bar')).toHaveLength(1);
      const launcher = document.querySelector<HTMLElement>('[data-tutorial="replay-launcher"]');
      if (!launcher) throw new Error('Missing real replay exit launcher');
      fireEvent.click(launcher);
      await waitFor(() => expect(screen.queryByRole('toolbar', { name: 'Replay controls' })).toBeNull());
      expect(screen.queryByRole('dialog', { name: dialogName })).toBeNull();

      await showCommittedOutcome(controls, outcome, practice);
      expect(dialog()).toBeInTheDocument();
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Return to Lobby' }));
      const fade = document.querySelector('.exit-fade-overlay');
      if (!fade) throw new Error('Missing actual return-to-lobby fade');
      fireEvent.transitionEnd(fade);
      await waitFor(() => expect(controls.getEncounterKind()).toBe('lobby'));
      expect(screen.queryByRole('dialog', { name: dialogName })).toBeNull();
      expect(requests).toEqual([]);
      expect(glContexts).toEqual([]);
    },
    30000,
  );

  // Any harness action cancels it; the lobby's is driven through the app.
  it('cancels pending initial terminal setup on a real harness lobby action', async () => {
    installHarnessEnvironment();
    const fixture = await import('../terminalFixtures');
    const ending = vi.spyOn(fixture, 'terminalFixtureEnding');
    const originalLoad = ReplayRecorder.prototype.load;
    let navigation: Promise<void> | undefined;
    vi.spyOn(ReplayRecorder.prototype, 'load').mockImplementation(function (this: ReplayRecorder, data) {
      originalLoad.call(this, data);
      queueMicrotask(() => {
        const controls = window.uiHarness;
        if (!controls) throw new Error('Missing actual harness during fixture setup');
        act(() => {
          navigation = controls.enterEncounter('lobby');
        });
      });
    });
    const options = parseHarnessOptions('?encounter=yama_p3&outcome=death&practice=1&chrome=0');
    render(<UiHarnessApp options={options} />);
    await stepUntil(() => navigation !== undefined, 'the navigation to start');
    let settled = false;
    navigation?.then(
      () => (settled = true),
      () => (settled = true),
    );
    await stepUntil(() => settled, 'the harness navigation to settle');
    await navigation;
    // Past anything the canceled setup could still have pending.
    await act(() => vi.advanceTimersByTimeAsync(150));
    expect(ending).not.toHaveBeenCalled();
    expect(window.uiHarness?.getEncounterKind()).toBe('lobby');
    expect(window.uiHarness?.getState().currentTick).toBe(0);
    expect(window.uiHarness?.getState().failedCondition).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Death Screen' })).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'VICTORY' })).toBeNull();
    expect(document.body.dataset.harnessError).toBeUndefined();
    expect(requests).toEqual([]);
    expect(glContexts).toEqual([]);
  }, 20000);

  it('opens the current course from Lessons without resetting the fight, and offers none on a contract', async () => {
    installHarnessEnvironment();
    render(<UiHarnessApp options={{ ...HARNESS_DEFAULT_OPTIONS, encounter: 'bandos', ticks: 2 }} />);
    await waitForHarnessBoot();
    const row = screen.getByRole('navigation', { name: 'Game menu' });
    fireEvent.click(within(row).getByRole('button', { name: 'Lessons' }));
    expect(screen.getByRole('heading', { name: 'General Graardor lessons' })).toBeInTheDocument();
    expect(window.uiHarness?.getState().currentTick).toBe(2);
    expect(window.uiHarness?.getEngine().isTutorialPaused()).toBe(false);

    // Offered for the exact kind: a contract has none, though its base fight does.
    let entered = false;
    act(() => {
      window.uiHarness?.enterEncounter('yama_p3_forfeit_breath').then(() => (entered = true));
    });
    await stepUntil(() => entered, 'the contract to load');
    const contractRow = within(screen.getByRole('navigation', { name: 'Game menu' }));
    expect(contractRow.getByRole('button', { name: 'Practice' })).toBeInTheDocument();
    expect(contractRow.queryByRole('button', { name: 'Lessons' })).toBeNull();
  }, 20000);

  it('keeps the Replay launcher a two-way toggle, with Practice on the recording’s own Stats meanwhile', async () => {
    installHarnessEnvironment();
    render(<UiHarnessApp options={{ ...HARNESS_DEFAULT_OPTIONS, encounter: 'yama_p3', ticks: 2 }} />);
    await waitForHarnessBoot();
    const replay = document.querySelector<HTMLButtonElement>('[data-tutorial="replay-launcher"]');
    if (!replay) throw new TypeError('Missing Replay launcher');
    const controls = window.uiHarness;
    const recorded = controls?.getEngine().getAdjustedTheoreticalDps();
    if (!controls || !recorded) throw new TypeError('Expected supported recorded attack');
    const maxHit = () => screen.getByText('Max hit').closest('.launcher-stats__row')?.textContent;

    fireEvent.click(screen.getByRole('button', { name: 'Practice' }));
    expect(screen.getByRole('dialog', { name: 'Practice' })).toBeInTheDocument();
    // The live target is gone, so live Stats have no hit to give; the recording's do.
    act(() => controls.setBossHp(0));
    fireEvent.click(screen.getByRole('button', { name: 'Stats' }));
    expect(maxHit()).toBe('Max hit—');
    fireEvent.click(screen.getByRole('button', { name: 'Setup' }));
    expect(screen.getByRole('button', { name: 'Setup' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(replay);

    expect(replay).toBeInTheDocument();
    expect(replay).toHaveAttribute('aria-pressed', 'true');
    expect(replay).toHaveClass('is-open');
    expect(document.querySelector('.launcher-row--live [data-launcher="training"]')).toBeNull();
    expect(screen.getByRole('toolbar', { name: 'Replay controls' })).toBeInTheDocument();
    // Practice stays open, on the recording's Stats, with Setup off.
    expect(screen.getByRole('dialog', { name: 'Practice' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Setup' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('From the replay')).toBeInTheDocument();
    expect(maxHit()).toBe(`Max hit${recorded.maxHit}`);
    // The launchers and their panes are the viewer's chrome: window-level, never inside the
    // recording's scaled presentation surface.
    const stats = document.querySelector('.launcher-stats');
    expect(stats?.closest('.workspace-chrome-host')).not.toBeNull();
    expect(stats?.closest('.workspace-presentation-surface')).toBeNull();

    fireEvent.click(replay);

    expect(screen.queryByRole('toolbar', { name: 'Replay controls' })).toBeNull();
    expect(replay).toHaveAttribute('aria-pressed', 'false');
    expect(replay).not.toHaveClass('is-open');
    expect(document.querySelector('.launcher-row--live [data-launcher="training"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Setup' })).toHaveAttribute('aria-pressed', 'true');
  }, 20000);

  it('keeps a fullscreen frame at its full size when the replay bar opens', async () => {
    installHarnessEnvironment();
    saveSetting(PERSISTED_SETTINGS_KEY, {
      clientLayoutMode: 'modern',
      gameResolution: { mode: 'fit', width: 1280, height: 720, presetId: 'fit' },
    });
    render(<UiHarnessApp options={{ ...HARNESS_DEFAULT_OPTIONS, encounter: 'yama_p3', ticks: 2 }} />);
    await waitForHarnessBoot();

    fireEvent.click(screen.getByRole('button', { name: 'Replay' }));

    const frame = document.querySelector<HTMLElement>('.game-viewport-frame');
    expect(frame?.style.transform).toBe('');
    expect(frame?.style.left).toBe('0px');
    expect(frame?.style.top).toBe('0px');
    expect(screen.getByRole('toolbar', { name: 'Replay controls' }).closest('.workspace-replay-host')).not.toBeNull();
  }, 20000);

  it.each([
    'fixed',
    'modern',
  ] as const)('preserves a selected resolution in a smaller window, live and in a replay (%s)', async (mode) => {
    installHarnessEnvironment();
    saveSetting('osrs-yama-settings', {
      clientLayoutMode: mode,
      fixedLayoutScale: 1,
      gameResolution: { mode: 'fixed', width: 765, height: 503, presetId: 'custom' },
    });
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(740);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(400);
    render(<UiHarnessApp options={{ ...HARNESS_DEFAULT_OPTIONS, encounter: 'yama_p3', ticks: 2 }} />);
    await waitForHarnessBoot();

    for (const replaying of [false, true]) {
      const when = replaying ? 'in a replay' : 'live';
      if (replaying) fireEvent.click(screen.getByRole('button', { name: 'Replay' }));
      const frame = document.querySelector<HTMLElement>('.game-viewport-frame');
      expect(frame?.style.width, when).toBe('765px');
      expect(frame?.style.height, when).toBe('503px');
      expect(frame?.style.transform, when).toBe('');
      // An unscaled replay frame still isolates, so the recorded menu stays under the replay cursor.
      expect(frame?.style.isolation, when).toBe(replaying ? 'isolate' : '');
      expect(frame?.getBoundingClientRect().x, when).toBe(0);
      expect(frame?.getBoundingClientRect().y, when).toBe(0);
      expect(document.querySelector('.viewport-size-strip'), when).not.toBeNull();
    }
  }, 20000);

  it('centers the Fixed frame beside an open sidebar and publishes its inset to CSS', async () => {
    installHarnessEnvironment();
    saveSetting('osrs-yama-settings', { clientLayoutMode: 'fixed', fixedLayoutScale: 1 });
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1920);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(1080);
    render(<UiHarnessApp options={{ ...HARNESS_DEFAULT_OPTIONS, encounter: 'yama_p3', ticks: 2 }} />);
    await waitForHarnessBoot();
    const frame = () => document.querySelector<HTMLElement>('.game-viewport-frame');
    const rootInset = (side: 'left' | 'right') => document.documentElement.style.getPropertyValue(`--ui-inset-${side}`);

    expect(frame()?.style.width).toBe('765px');
    expect(frame()?.style.left).toBe('578px');
    expect(rootInset('right')).toBe('0px');

    // The Plugins drawer leaves 1600 on the left: the frame centers there, on a whole pixel.
    fireEvent.click(screen.getByRole('button', { name: 'Plugins' }));
    expect(frame()?.style.left).toBe('418px');
    expect(frame()?.style.top).toBe('289px');
    expect(rootInset('right')).toBe('320px');

    fireEvent.click(screen.getByRole('button', { name: 'Plugins' }));
    expect(frame()?.style.left).toBe('578px');
    expect(rootInset('right')).toBe('0px');
  }, 20000);

  async function mountHarnessWithXpEvent() {
    installHarnessEnvironment();
    render(
      <UiHarnessApp options={{ ...HARNESS_DEFAULT_OPTIONS, encounter: 'yama_p3', ticks: 2, autoAdvance: false }} />,
    );
    await waitForHarnessBoot();
    const controls = window.uiHarness;
    if (!controls) throw new TypeError('Missing ready UI harness');
    const engine = controls.getEngine();
    const now = performance.now();
    vi.spyOn(performance, 'now').mockReturnValue(now);
    const event: Extract<CoreGameEvent, { type: 'xp_drop' }> = {
      type: 'xp_drop',
      eventId: 9001,
      tick: engine.getState().currentTick + 1,
      skills: [
        { skill: 'strength', amount: 40 },
        { skill: 'hitpoints', amount: 13 },
      ],
      predictedHit: 10,
    };
    vi.spyOn(engine, 'getLastTickEvents').mockReturnValue([]).mockReturnValueOnce([event]);
    const publish = vi.spyOn(tickBus, 'publish');
    return { controls, engine, event, now, publish };
  }

  it('ages XP drops by tick, live and on replay seeks, without republishing live ticks', async () => {
    const { controls, engine, event, now, publish } = await mountHarnessWithXpEvent();

    act(() => controls.tick());
    expect(publish).toHaveBeenCalledExactlyOnceWith(event.tick, [event]);
    expect(document.querySelectorAll('.xp-drop')).toHaveLength(1);
    expect(screen.getByText('53 (10)')).toBeInTheDocument();

    // Live, controlled ticks expire it without wall-clock time.
    act(() => controls.tick(4));
    expect(controls.getState().currentTick).toBe(event.tick + 4);
    expect(performance.now()).toBe(now);
    expect(document.querySelectorAll('.xp-drop')).toHaveLength(0);
    expect(screen.queryByText('53 (10)')).toBeNull();

    const liveTick = engine.getState().currentTick;
    publish.mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'Replay' }));
    const replay = within(screen.getByRole('toolbar', { name: 'Replay controls' }));
    const seek = (frameIndex: number) => {
      fireEvent.change(replay.getByRole('slider'), { target: { value: String(frameIndex) } });
      fireEvent.pointerUp(replay.getByRole('slider'));
    };

    seek(event.tick + 1);
    expect(document.querySelectorAll('.xp-drop')).toHaveLength(1);
    expect(screen.getByText('53 (10)')).toBeInTheDocument();
    expect(document.querySelector<HTMLElement>('.xp-drop')?.style.transform).toMatch(
      /translate\(-50%, -26\.4(?:0)?px\)/,
    );

    seek(event.tick - 1);
    expect(document.querySelectorAll('.xp-drop')).toHaveLength(0);
    expect(screen.queryByText('53 (10)')).toBeNull();

    seek(event.tick);
    expect(document.querySelectorAll('.xp-drop')).toHaveLength(1);
    expect(document.querySelector<HTMLElement>('.xp-drop')?.style.transform).toMatch(/translate\(-50%, 0(?:\.00)?px\)/);

    seek(event.tick + 1);
    seek(event.tick - 1);
    seek(event.tick + 1);
    expect(document.querySelectorAll('.xp-drop')).toHaveLength(1);
    expect(screen.getAllByText('53 (10)')).toHaveLength(1);
    expect(document.querySelector<HTMLElement>('.xp-drop')?.style.transform).toMatch(
      /translate\(-50%, -26\.4(?:0)?px\)/,
    );

    seek(event.tick + 4);
    expect(document.querySelectorAll('.xp-drop')).toHaveLength(0);
    expect(screen.queryByText('53 (10)')).toBeNull();
    expect(engine.getState().currentTick).toBe(liveTick);
    expect(publish).not.toHaveBeenCalled();
  }, 20000);

  it('records one UI marker for a real prayer-panel click, and a real menu as callback-free open, hover and close events', async () => {
    installHarnessEnvironment();
    const recordClick = vi.spyOn(ReplayRecorder.prototype, 'recordCursorClick');
    const getMenuTrack = vi.spyOn(ReplayRecorder.prototype, 'getMenuTrack');
    const getRect = vi.mocked(HTMLElement.prototype.getBoundingClientRect).getMockImplementation();
    if (!getRect) throw new TypeError('Missing harness geometry fixture');
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('game-viewport-frame'))
        return new DOMRect(100, 50, this.offsetWidth, this.offsetHeight);
      if (this.getAttribute('role') === 'menu') return new DOMRect(160, 90, 200, 160);
      if (this.getAttribute('role') === 'menuitem') return new DOMRect(160, 100, 180, 20);
      return getRect.call(this);
    });
    render(<UiHarnessApp options={{ ...HARNESS_DEFAULT_OPTIONS, encounter: 'yama_p3', tab: 'prayer', ticks: 2 }} />);
    await waitForHarnessBoot();

    const prayer = screen.getByRole('button', { name: 'Protect from Magic' });
    fireEvent.pointerDown(prayer, { button: 0, clientX: 170, clientY: 110 });
    fireEvent.mouseDown(prayer, { button: 0, clientX: 170, clientY: 110 });
    fireEvent.mouseUp(prayer, { button: 0, clientX: 170, clientY: 110 });
    expect(recordClick.mock.calls.map((call) => call[2])).toEqual(['ui']);

    fireEvent.mouseDown(prayer, { button: 2, clientX: 170, clientY: 110 });
    expect(screen.getByRole('menu')).toBeInTheDocument();
    // A mouse sends pointermove before its mousemove; the open menu hovers from the former.
    fireEvent.pointerMove(window, { pointerType: 'mouse', clientX: 170, clientY: 110 });
    fireEvent.mouseMove(window, { clientX: 170, clientY: 110 });
    fireEvent.blur(window);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Replay' }));

    const result = getMenuTrack.mock.results.at(-1);
    if (!result || result.type !== 'return') throw new TypeError('Expected the recorded menu track');
    const events = result.value;
    const opened = events.find((event) => event.kind === 'open');
    expect(opened?.state).toMatchObject({ x: 60, y: 40, scale: 0.85 });
    expect(opened?.state.entries[0]?.target).toBe('Protect from Magic');
    expect(opened?.state.entries[0]).not.toHaveProperty('onClick');
    expect(events.some((event) => event.kind === 'update' && event.view.hoveredIndex === 0)).toBe(true);
    expect(events.at(-1)?.kind).toBe('close');
    expect(() => structuredClone(events)).not.toThrow();
  }, 20000);

  it('boots the real App on the requested encounter and exposes the control API', async () => {
    const options = { ...HARNESS_DEFAULT_OPTIONS, encounter: 'yama_p3', ticks: 2 };
    // Exactly what the entry page does before mounting — namespaced storage and a
    // pre-seeded GPU probe.
    installHarnessEnvironment();
    render(<UiHarnessApp options={options} />);

    await waitForHarnessBoot();

    const controls = window.uiHarness;
    expect(controls).toBeDefined();
    const state = controls?.getState();
    expect(state?.encounter.kind).toBe('yama_p3');
    expect(state?.currentTick).toBe(2);
    expect(state?.inventory.filter(Boolean).length).toBeGreaterThan(0);
    // The real game panel is mounted: inventory slots render the real item sprites.
    expect(screen.getAllByRole('button', { name: /^Item \d+$/ }).length).toBeGreaterThan(0);
    // And the real launcher row is mounted alongside it.
    expect(
      within(screen.getByRole('navigation', { name: 'Game menu' })).getByRole('button', { name: 'Practice' }),
    ).toBeDefined();
    // No GPU probe and no cache round-trip: that is what makes it ~1s.
    expect(glContexts).toEqual([]);
    expect(requests).toEqual([]);
    // No set timer surface: the real App mounts none in this setup, and the Q / Shift+Q /
    // E chords raise none.
    expect(document.querySelector('[role="timer"]')).toBeNull();
    fireEvent.keyDown(window, { key: 'q', code: 'KeyQ' });
    fireEvent.keyDown(window, { key: 'Q', code: 'KeyQ', shiftKey: true });
    fireEvent.keyDown(window, { key: 'e', code: 'KeyE' });
    expect(document.querySelector('[role="timer"]')).toBeNull();
    expect(document.querySelector('[data-tutorial="zuk-set-timer-overlay"]')).toBeNull();
  }, 20000);

  it('reveals the encounter set countdown on X, through the real App wiring', async () => {
    installHarnessEnvironment();
    // The overlay is behind Zuk's own mechanics toggle, which ships off. Seed it
    // the way a player would rather than by prop, so every hop under test is the
    // production one: App owns the hook, Grid owns the overlay, and a hook that
    // tracked the reveal without Grid reading it would show up here as a missing
    // readout.
    saveSetting('osrs-yama-settings', { mechanicsConfigPerEncounter: { zuk: { zukSetTimer: true } } });
    render(<UiHarnessApp options={{ ...HARNESS_DEFAULT_OPTIONS, encounter: 'zuk', ticks: 2 }} />);

    await waitForHarnessBoot();

    expect(document.querySelector('[data-tutorial="zuk-set-timer-overlay"]')).not.toBeNull();
    expect(document.querySelector('.zuk-set-timer__actual')).toBeNull();

    fireEvent.keyDown(window, { key: 'x', code: 'KeyX' });

    expect(document.querySelector('.zuk-set-timer__actual')?.textContent).toMatch(/^actual\d+:\d\d$/);

    const controls = window.uiHarness;
    if (!controls) throw new TypeError('Missing ready UI harness');
    act(() => {
      controls.setBossHp(599);
      controls.tick();
    });
    expect(document.querySelector('.zuk-set-timer__actual.is-frozen')?.textContent).toBe('actual3:29');
    act(() => {
      controls.tick(100);
    });
    expect(document.querySelector('.zuk-set-timer__actual.is-frozen')?.textContent).toBe('actual3:29');

    // A toggle, not a hold: the same key puts the answer away.
    fireEvent.keyDown(window, { key: 'x', code: 'KeyX' });
    expect(document.querySelector('.zuk-set-timer__actual')).toBeNull();
  }, 20000);
});

describe('createHarnessControls', () => {
  /** Minimal stand-in for App's live bridge, so the control logic is testable without a mounted app. */
  function createFakeSource(overrides: Partial<DevHarnessSource> = {}) {
    const state = {
      encounterKind: 'yama_p3',
      sceneKind: 'encounter' as DevHarnessSource['sceneKind'],
      sceneLoadId: 1,
      autoAdvance: true,
      currentTick: 0,
      recordingIdentity: {},
      enteredWith: [] as Array<{ kind: string; weapon: number | undefined }>,
    };
    const source: DevHarnessSource = {
      engine: { getState: () => ({ currentTick: state.currentTick }) } as unknown as DevHarnessSource['engine'],
      get encounterKind() {
        return state.encounterKind;
      },
      get sceneKind() {
        return state.sceneKind;
      },
      get sceneLoadId() {
        return state.sceneLoadId;
      },
      get autoAdvance() {
        return state.autoAdvance;
      },
      get simulationState() {
        return { currentTick: state.currentTick } as DevHarnessSource['simulationState'];
      },
      replaying: false,
      get recordingIdentity() {
        return state.recordingIdentity;
      },
      installTerminalFixture: async () => false,
      fastForwardTo: (tick) => {
        state.currentTick = tick;
      },
      enterEncounter: (kind, loadout) => {
        state.enteredWith.push({ kind, weapon: loadout?.equipment.weapon });
        state.encounterKind = kind;
        state.sceneLoadId += 1;
        state.currentTick = 0;
        state.recordingIdentity = {};
      },
      enterLobby: () => {
        throw new Error('The fake source has no lobby');
      },
      reset: () => {
        state.currentTick = 0;
        state.recordingIdentity = {};
      },
      setGamePanelTab: () => {},
      showGamePanelTab: () => {},
      hoverTextAt: () => null,
      gameTooltipShowing: () => false,
      setBossHp: () => {},
      setAutoAdvance: (enabled) => {
        state.autoAdvance = enabled;
      },
      ui: {} as DevHarnessSource['ui'],
      ...overrides,
    };
    return { state, sourceRef: { current: source } };
  }

  it('reads the committed bridge state rather than the engine snapshot', () => {
    const getState = vi.fn(() => ({ currentTick: 99 }));
    const { state, sourceRef } = createFakeSource({ engine: { getState } as unknown as DevHarnessSource['engine'] });
    state.currentTick = 7;
    expect(createHarnessControls(sourceRef).getState().currentTick).toBe(7);
    expect(getState).not.toHaveBeenCalled();
  });

  it('rejects an unknown encounter kind instead of hanging on a settle timeout', async () => {
    const { sourceRef } = createFakeSource();
    await expect(createHarnessControls(sourceRef).enterEncounter('not-a-boss')).rejects.toThrow(
      /Unknown encounter kind/,
    );
  });

  it('waits for a NEW scene when re-entering the encounter already mounted', async () => {
    const { state, sourceRef } = createFakeSource();
    const controls = createHarnessControls(sourceRef);
    state.currentTick = 12;

    await controls.enterEncounter('yama_p3');

    // Settling on kind equality alone would have resolved against the old scene.
    expect(state.sceneLoadId).toBe(2);
    expect(state.currentTick).toBe(0);
  });

  it('reset re-enters with the preset the harness last used, not the stored loadout', async () => {
    const { state, sourceRef } = createFakeSource();
    const controls = createHarnessControls(sourceRef);

    await controls.enterEncounter('yama_p3', 'melee');
    await controls.reset();

    expect(state.enteredWith).toHaveLength(2);
    expect(state.enteredWith[1]?.kind).toBe('yama_p3');
    expect(state.enteredWith[1]?.weapon).toBe(state.enteredWith[0]?.weapon);
  });

  it('applyHarnessOptions disables the tick loop before warming up', async () => {
    // The app always boots with auto-advance on (it is deliberately never
    // persisted), so acting only on `?autoAdvance=1` would leave every
    // "deterministic" screen free-running.
    const { state, sourceRef } = createFakeSource();
    const controls = createHarnessControls(sourceRef);

    await applyHarnessOptions(controls, { ...HARNESS_DEFAULT_OPTIONS, encounter: 'yama_p3', ticks: 4 });

    expect(state.autoAdvance).toBe(false);
    expect(state.currentTick).toBe(4);
  });

  it('applyHarnessOptions re-enables the tick loop when the URL asks for it', async () => {
    const { state, sourceRef } = createFakeSource();
    const controls = createHarnessControls(sourceRef);

    await applyHarnessOptions(controls, { ...HARNESS_DEFAULT_OPTIONS, autoAdvance: true });

    expect(state.autoAdvance).toBe(true);
  });

  it('routes named outcome options without arbitrary warmup ticks or auto-advance', async () => {
    // The stub installs nothing, so the final check, terminal dialogs included, finds no dialog.
    const install = vi.fn(async () => false);
    const { state, sourceRef } = createFakeSource({ installTerminalFixture: install });
    const controls = createHarnessControls(sourceRef);
    await expect(
      applyHarnessOptions(controls, {
        ...HARNESS_DEFAULT_OPTIONS,
        outcome: 'victory',
        practice: true,
        ticks: 999,
        autoAdvance: true,
      }),
    ).rejects.toThrow(/'victory' closed while the rest/);
    expect(install).toHaveBeenCalledExactlyOnceWith('victory', true, expect.any(AbortSignal));
    expect(state.currentTick).toBe(0);
    expect(state.autoAdvance).toBe(false);
  });

  it('passes on a terminal fixture that fails', async () => {
    const { sourceRef } = createFakeSource({
      installTerminalFixture: () => Promise.reject(new Error('fixture ending failure')),
    });
    await expect(createHarnessControls(sourceRef).showOutcome('victory')).rejects.toThrow('fixture ending failure');
  });

  it.each([
    ['reset', (controls) => controls.reset()],
    ['enterEncounter', (controls) => controls.enterEncounter('yama_p3')],
    ['tick', (controls) => controls.tick()],
  ] satisfies [
    string,
    (controls: ReturnType<typeof createHarnessControls>) => unknown,
  ][])('cancels a terminal fixture still being installed on %s', async (_name, act) => {
    let installing: AbortSignal | undefined;
    const { sourceRef } = createFakeSource({
      installTerminalFixture: (_outcome, _practice, signal) => {
        installing = signal;
        return new Promise((resolve) => signal?.addEventListener('abort', () => resolve(false)));
      },
    });
    const controls = createHarnessControls(sourceRef);
    const shown = controls.showOutcome('death');
    await vi.waitFor(() => expect(installing).toBeDefined(), { interval: 1 });
    expect(installing?.aborted).toBe(false);
    await act(controls);
    expect(installing?.aborted).toBe(true);
    await shown;
  });

  it('does not apply a pending outcome after the initial setup was aborted', async () => {
    const abort = new AbortController();
    const install = vi.fn(async () => false);
    const { state, sourceRef } = createFakeSource({ installTerminalFixture: install });
    sourceRef.current.setAutoAdvance = (enabled) => {
      state.autoAdvance = enabled;
      abort.abort();
    };
    await applyHarnessOptions(
      createHarnessControls(sourceRef),
      { ...HARNESS_DEFAULT_OPTIONS, outcome: 'death' },
      abort.signal,
    );
    expect(install).not.toHaveBeenCalled();
  });
});

describe('the training strip fixtures', () => {
  afterEach(() => {
    delete window.__trainingStripCalls;
  });

  it.each([
    ['report-slips', [['hazard', 'Shadow Crash hit ×2']]],
    [
      'report-many',
      [
        ['hazard', 'Unprotected attack'],
        ['hazard', 'Shadow Crash hit ×2'],
        ['hazard', 'Void flare exploded'],
        ['measure', 'Casts on Yama: 31'],
        ['measure', 'Perfect dodges (of 3): 2'],
      ],
    ],
    [
      'report-measures',
      [
        ['measure', 'Casts on Yama: 31'],
        ['measure', 'Perfect dodges (of 3): 2'],
      ],
    ],
    [
      'report-clean-then-miss',
      [
        ['measure', 'Casts on Yama: 31'],
        ['measure', 'Perfect dodges (of 3): 2'],
      ],
    ],
    [
      'report-ending',
      [
        ['measure', 'Casts on Yama: 31'],
        ['measure', 'Perfect dodges (of 3): 2'],
      ],
    ],
    ['report-review', [['hazard', 'Shadow Crash hit ×2']]],
    [
      'report-reminders',
      [
        ['measure', 'Casts on Yama: 31'],
        ['measure', 'Perfect dodges (of 3): 2'],
      ],
    ],
  ] as const)('%s bookmarks its settled cycle with the complete report one press away', (fixture, items) => {
    render(<TrainingStripPreview fixture={fixture} ticks={false} />);
    expect(screen.queryByTestId('training-cycle-report')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^(Results|Phase ended)/ }));
    const report = screen.getByTestId('training-cycle-report');
    expect(report.getAttribute('data-passed')).toBe(String(TRAINING_STRIP_FIXTURES[fixture].reports?.[0]?.passed));
    expect(
      within(report)
        .queryAllByTestId('training-report-item')
        .map((item) => [item.getAttribute('data-kind'), item.textContent?.trim().replace(/\.$/, '')]),
    ).toEqual(items);
  });

  it.each([
    ['report-slips', 'Moving stops your attack. Click Yama again after each dodge.'],
    ['report-many', 'Moving stops your attack. Click Yama again after each dodge. ×3'],
    ['report-reminders', 'Moving stops your attack. Click Yama again after each dodge. ×2'],
  ] as const)('%s lists its reminder under its own heading, after the misses', (fixture, reminder) => {
    render(<TrainingStripPreview fixture={fixture} ticks={false} />);
    fireEvent.click(screen.getByRole('button', { name: /^Results/ }));
    const reminders = screen.getByTestId('training-reminders');
    expect(within(reminders).getByRole('heading', { name: 'Reminders' })).toBeVisible();
    expect(within(reminders).getByTestId('training-reminder')).toHaveTextContent(reminder);
    const report = screen.getByTestId('training-cycle-report');
    expect(report.compareDocumentPosition(reminders) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    ['guided-reminder', 'Moving stops your attack. Click Yama again after each dodge.'],
    ['drill-reminder', 'Moving stops your attack. Click Yama again after each dodge.'],
    ['guided-miss', TRAINING_STRIP_FIXTURES['guided-miss'].note?.text ?? ''],
    ['guided-restarted', TRAINING_STRIP_FIXTURES['guided-restarted'].note?.text ?? ''],
  ] as const)('%s says its note in the line between decisions', (fixture, text) => {
    render(<TrainingStripPreview fixture={fixture} ticks={false} />);
    expect(text).not.toBe('');
    expect(document.querySelector('.training-strip')).toHaveTextContent(text);
  });

  it('report-reminders is a clean loop: its reminder is no miss', () => {
    render(<TrainingStripPreview fixture="report-reminders" ticks={false} />);
    expect(screen.getByRole('button', { name: 'Results, clean' })).toBeVisible();
  });

  it('report-clean shows the loop once in its bookmark, not as the new loop’s instruction', () => {
    render(<TrainingStripPreview fixture="report-clean" ticks={false} />);
    expect(screen.getByRole('button', { name: 'Results, clean' })).toBeVisible();
    expect(document.body.textContent).not.toContain('Cycle 5 clean');
    expect(document.querySelector('.ts-line')).toBeNull();
  });

  it.each([
    ['report-ending', 'pass'],
    ['report-ending-after-miss', 'miss'],
    ['report-ending-undecided', 'neutral'],
  ] as const)('%s says why the fight stopped, whatever the verdict', (fixture, tone) => {
    render(<TrainingStripPreview fixture={fixture} ticks={false} />);
    const view = TRAINING_STRIP_FIXTURES[fixture];
    // Copy and placement are the cue's own: only that the verdict and the ending are both said.
    expect(document.querySelector('.ts-line')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Phase ended/ }));
    if (tone === 'neutral') expect(screen.getByRole('dialog')).not.toHaveTextContent(/Clean|Missed/);
    if (view.lastVerdict?.reason) fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    const said = document.querySelector('.training-strip')?.textContent ?? '';
    expect(said).toContain(view.ending);
    if (view.lastVerdict?.reason) expect(said).toContain(view.lastVerdict.reason);
  });

  it('report-guided keeps the Drill report out of Guided', () => {
    render(<TrainingStripPreview fixture="report-guided" ticks={false} />);
    expect(screen.queryByTestId('training-cycle-report')).toBeNull();
  });

  it.each([
    ['watch-variation', 'Yama opens with fire'],
    ['watch-variation-ended', 'Yama opens with shadow'],
    ['report-review', 'Yama opens with fire'],
  ] as const)('%s names the fight it shows', (fixture, name) => {
    render(<TrainingStripPreview fixture={fixture} ticks={false} />);
    expect(screen.getByTestId('training-variation').textContent).toBe(name);
  });

  it.each([
    ['guided-green', 'Protect from Missiles', 'Prayer'],
    ['guided-sphere', 'Protect from Melee', 'Prayer'],
    ['guided-yama', 'Protect from Missiles', 'Prayer'],
    ['guided-style', 'Longrange', 'Combat'],
    ['guided-style-back', 'Accurate', 'Combat'],
  ] as const)('%s follows the panel without taking the action', async (fixture, control, tab) => {
    render(
      <>
        <button type="button" data-tab={tab.toLowerCase()}>
          {tab}
        </button>
        <TrainingStripPreview fixture={fixture} ticks={false} />
      </>,
    );
    expect(screen.getByText(`Click the ${tab} tab.`)).toBeVisible();
    expect(document.querySelector('.ts-practice-rule')).toBeNull();
    screen.getByRole('button', { name: tab }).setAttribute('data-active', 'true');
    await waitFor(() => expect(screen.getByText(`Click ${control}.`)).toBeVisible());
    expect(window.__trainingStripCalls).toBeUndefined();
  });

  it.each([
    ['result-review-watch', 'Back to example'],
    ['result-review-guided', 'Back to Guided'],
  ] as const)('%s names the mode underneath Review instead of a Drill attempt', (fixture, label) => {
    render(<TrainingStripPreview fixture={fixture} ticks={false} />);
    expect(screen.queryByRole('button', { name: /Back to attempt/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(window.__trainingStripCalls).toEqual(['closeReview()']);
  });

  it.each([
    'watch-shadow-playing',
    'watch-shadow-east-paused',
    'lap-west-guided',
    'lap-east-flow',
    'lap-west-drill',
  ] as const)('reads the sign in %s without replacing or replaying the lesson', (fixture) => {
    render(<TrainingStripPreview fixture={fixture} ticks={false} />);
    const lap = TRAINING_STRIP_FIXTURES[fixture].lap!;
    const line = screen.getByRole('region', { name: 'Cycle' });
    const before = line.textContent;
    const key = screen.getByRole('button', { name: 'Sign key' });
    expect(key.tabIndex).toBe(-1);
    fireEvent.click(key);
    const dialog = screen.getByRole('dialog', { name: 'Sign key' });
    expect(dialog).toHaveTextContent(lap.sign);
    for (const part of lap.parts) expect(dialog).toHaveTextContent(part.meaning);
    fireEvent.click(screen.getByRole('button', { name: 'Back to lesson' }));
    expect(dialog).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Cycle' }).textContent).toBe(before);
    expect(window.__trainingStripCalls ?? []).toEqual([]);
  });

  it('opens a kept miss from Results and returns to the running retry, not a new Drill', () => {
    render(<TrainingStripPreview fixture="result-history" ticks={false} />);
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    click('Results, miss');
    expect(screen.getByText('Attempt 2 running')).toBeVisible();
    expect(screen.getByText('Last result: Attempt 1 missed.')).toBeVisible();
    expect(screen.getByText(TRAINING_STRIP_FIXTURES['result-history'].review!.reason)).toBeVisible();
    click('Review miss');
    expect(screen.getByText('Review finished · Attempt 1')).toBeVisible();
    click('Back to attempt 2');
    expect(screen.getByText('Attempt 2 running')).toBeVisible();
    expect(window.__trainingStripCalls).toEqual(['review(1)', 'closeReview()']);
  });

  it.each([
    ['result-guided', 'Start Drill', 'startDrill()'],
    ['result-assisted', 'Retry unaided', 'retryUnaided()'],
    ['result-assisted', 'Retry with aids', 'restart()'],
    ['result-miss', 'Retry', 'restart()'],
    ['result-clean', `Next: ${TRAINING_STRIP_FIXTURES['result-clean'].next!.title}`, 'openLesson("olm-melee-setup")'],
    [
      'result-revisit',
      `Revisit: ${TRAINING_STRIP_FIXTURES['result-revisit'].next!.title}`,
      'openLesson("olm-melee-cycle")',
    ],
  ] as const)('%s identifies the lesson and dispatches %s', (fixture, name, call) => {
    render(<TrainingStripPreview fixture={fixture} ticks={false} />);
    const view = TRAINING_STRIP_FIXTURES[fixture];
    expect(document.querySelector('.ts-identity')).toHaveTextContent(view.title);
    expect(document.querySelector('.ts-identity')?.firstElementChild).toHaveTextContent(
      view.latestJudged?.tip ?? view.title,
    );
    if (fixture !== 'result-guided') {
      expect(document.querySelector('.ts-completion small')).toHaveTextContent(
        fixture === 'result-miss' ? 'Miss' : 'Clean',
      );
      if (fixture === 'result-assisted')
        expect(document.querySelector('.ts-completion')).toHaveTextContent("didn't count toward progress");
    }
    const action = screen.getByRole('button', { name });
    expect(action.tabIndex).toBe(-1);
    fireEvent.click(action);
    expect(window.__trainingStripCalls).toEqual([call]);
  });

  it('leads a miss with its correction and offers Review and Retry, never Next, on both surfaces', () => {
    render(<TrainingStripPreview fixture="result-miss" ticks={false} />);
    const result = TRAINING_STRIP_FIXTURES['result-miss'].latestJudged!;
    for (const area of ['.ts-completion', '.ts-reader']) {
      expect(document.querySelector(area)?.firstElementChild).toHaveTextContent(result.tip!);
      expect(document.querySelector(area)).toHaveTextContent(result.reason!);
      expect([...document.querySelectorAll('.ts-result-actions button')].map((b) => b.textContent)).toEqual([
        'Review miss',
        'Retry',
      ]);
      if (area === '.ts-completion') fireEvent.click(screen.getByRole('button', { name: 'Results, miss' }));
    }
  });

  it('keeps the first-practice notice out of replays even before an attempt is recorded', () => {
    render(<TrainingStripPreview fixture="watch-four-first" ticks={false} />);
    const rule = () => document.querySelector('.ts-practice-rule[aria-hidden=false]');
    expect(rule()).toHaveTextContent('Guided pauses for your clicks. Drill runs without pauses.');
    fireEvent.click(screen.getByRole('button', { name: 'Back one tick' }));
    expect(rule()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Forward one tick' }));
    expect(screen.getByRole('button', { name: 'Replay' })).toBeVisible();
    expect(rule()).toBeNull();
  });

  it('shows one mark per cast with a distinct repeat, without keeping a stale caption', () => {
    render(<TrainingStripPreview fixture="watch-three-opening" ticks={false} />);
    const read = () => document.querySelector('.ts-observation [aria-hidden=false]');
    const button = (name: string) => screen.getByRole('button', { name });
    const marks = TRAINING_STRIP_FIXTURES['watch-three-opening'].watch!.study!.marks;
    const [cast, second, , repeat] = marks;
    expect(document.querySelectorAll('.ts-mark')).toHaveLength(4);
    expect(document.querySelector('.ts-mark[data-opponent]')).toBeNull();
    expect(button(repeat.label).closest('[data-repeat]')).not.toBeNull();
    fireEvent.click(button(second.label));
    expect(read()).toHaveTextContent(second.observation);
    expect(read()).not.toHaveTextContent(cast.observation);
    fireEvent.click(button(cast.label));
    expect(read()).toHaveTextContent(cast.observation);
    expect(read()).not.toHaveTextContent(second.observation);
    fireEvent.click(button('Forward one tick'));
    expect(read()).not.toHaveTextContent(cast.observation);
    fireEvent.click(button('Back one tick'));
    expect(read()).toHaveTextContent(cast.observation);
  });

  it.each([
    'watch-four-opening',
    'watch-turn-opening',
  ] as const)('names each swing in %s and shows its observation on selection', (fixture) => {
    render(<TrainingStripPreview fixture={fixture} ticks={false} />);
    const swings = TRAINING_STRIP_FIXTURES[fixture].watch!.study!.marks.filter(
      (mark) => !mark.opponent && !mark.repeat,
    );
    expect(swings).toHaveLength(4);
    for (const mark of swings) {
      const button = screen.getByRole('button', { name: mark.label });
      expect(button).toHaveTextContent(mark.tag || mark.label);
      if (mark.frame === null) {
        expect(button).toBeDisabled();
        continue;
      }
      fireEvent.click(button);
      expect(button).toHaveAttribute('aria-current', 'true');
      const reading = document.querySelector('.ts-observation [aria-hidden=false]');
      expect(reading?.querySelector('b')).toHaveTextContent(mark.label);
      expect(reading).toHaveTextContent(mark.observation);
      expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', String(mark.frame + 1));
    }
  });

  it('follows the current action without replacing the overview with fast captions', () => {
    render(<TrainingStripPreview fixture="watch-four-playing" ticks={false} />);
    const { study, teaching } = TRAINING_STRIP_FIXTURES['watch-four-playing'].watch!;
    const mark = study!.marks[study!.current!];
    const action = screen.getByRole('button', { name: mark.label });
    expect(action).toHaveAttribute('aria-current', 'true');
    expect(document.querySelector('.ts-observation [aria-hidden=false]')).toHaveTextContent(teaching.focus!);
    expect(document.querySelectorAll('.ts-scrub__notch')).toHaveLength(study!.marks.length);
    fireEvent.click(action);
    expect(document.querySelector('.ts-observation [aria-hidden=false]')).toHaveTextContent(mark.observation);
  });

  it.each([
    'watch-shadow-playing',
    'watch-shadow-east-playing',
  ] as const)('puts seek targets on the lap itself in %s, with a separately seekable repeat', (fixture) => {
    render(<TrainingStripPreview fixture={fixture} ticks={false} />);
    const lap = screen.getByRole('region', { name: 'Cycle' });
    const marks = TRAINING_STRIP_FIXTURES[fixture].watch!.study!.marks;
    const steps = within(lap).getAllByRole('button');
    expect(steps.map((step) => step.textContent)).toEqual(marks.map((mark) => (mark.repeat ? 'Repeat' : mark.tag)));
    expect(lap.querySelector('.ts-lap__part')).toBeNull();
    fireEvent.click(steps[1]);
    expect(lap).toHaveTextContent(marks[1].observation);
    expect(steps[1]).toHaveAttribute('aria-current', 'true');
    fireEvent.click(steps.at(-1)!);
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', String(marks.at(-1)!.frame! + 1));
    expect(steps.at(-1)).toHaveAttribute('aria-current', 'true');
  });

  it('keeps the whole cycle around the turn clip and separates context, emphasis and playback', () => {
    render(<TrainingStripPreview fixture="watch-turn-opening" ticks={false} />);
    const button = (name: string) => screen.getByRole('button', { name });
    const [start, opponent, , move, last, repeat] = TRAINING_STRIP_FIXTURES['watch-turn-opening'].watch!.study!.marks;
    for (const context of [start, repeat]) expect(button(context.label)).toBeDisabled();
    expect(button(start.label).tabIndex).toBe(-1);
    expect(button(opponent.label).closest('[data-opponent]')).not.toBeNull();
    expect(document.querySelectorAll('.ts-mark[data-emphasis]')).toHaveLength(2);
    fireEvent.click(button(move.label));
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '7');
    expect(button('Resume')).toBeVisible();
    fireEvent.click(button(last.label));
    expect(button('Replay')).toBeVisible();
    expect(document.querySelector('.ts-observation [aria-hidden=false]')).toHaveTextContent(last.label);
  });

  it('a lesson without a study has a held opening and ending, a scrubber and no made-up marks', () => {
    const lesson = TRAINING_STRIP_FIXTURES['watch-zulrah-ended'].watch!.teaching;
    render(<TrainingStripPreview fixture="watch-zulrah-ended" ticks={false} />);
    const read = () => document.querySelector('.ts-observation [aria-hidden=false]');
    expect(read()).toHaveTextContent(lesson.ending ?? lesson.focus!);
    expect(document.querySelector('.ts-mark')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Replay' }));
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '1');
    expect(read()).toHaveTextContent(lesson.focus!);
    expect(screen.getByRole('button', { name: 'Pause' })).toBeVisible();
  });
});
