// @vitest-environment happy-dom

import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetPageActivityForTests } from '../../../hooks/pageActivity';
import { setMobileLayoutEditing } from '../../../layout/mobileLayoutEdit';
import { resetDeviceModeForTests } from '../../../util/deviceMode';
import { installHarnessEnvironment, uninstallHarnessEnvironment } from '../harnessEnvironment';
import { HARNESS_DEFAULT_OPTIONS, parseHarnessOptions, surfaceRequests } from '../harnessOptions';
import {
  HARNESS_SURFACES,
  type HarnessSurface,
  type HarnessSurfaceEntry,
  harnessGpuStatus,
  parseSurfaceList,
} from '../harnessSurfaces';
import { UiHarnessApp } from '../UiHarnessApp';
import {
  harnessBootSettled,
  registerMountedAppEnvironment,
  stepUntil,
  waitForHarnessBoot,
} from './mountedAppEnvironment';

describe('harnessGpuStatus', () => {
  it('reports hardware unless a GPU surface is asked for', () => {
    expect(harnessGpuStatus([]).status).toBe('hardware');
    expect(harnessGpuStatus(['death']).status).toBe('hardware');
    expect(harnessGpuStatus(['hardware-warning'])).toMatchObject({ status: 'software', renderer: expect.any(String) });
    expect(harnessGpuStatus(['webgl2-gate', 'hardware-warning']).status).toBe('no-webgl2');
  });
});

describe('parseSurfaceList', () => {
  // How a refused list reaches the boot's status is a boot test's, below.
  it.each([
    { open: ['nonsense'], message: /Unknown UI harness surface 'nonsense'/ },
    { open: ['menu', 'practice'], message: /'menu' and 'practice' cannot be open together/ },
    { open: ['replay', 'death'], message: /'replay' and 'death' cannot be open together/ },
    // A fresh entry into the fight replaces the terminal ending, so it is refused up front.
    { open: ['death', 'title-card'], message: /'death' and 'title-card' cannot be open together/ },
    { open: ['victory', 'countdown'], message: /'victory' and 'countdown' cannot be open together/ },
    { open: ['settings', 'viewport-size-warning'], message: /cannot be open together/ },
    { open: ['mobile', 'menu'], message: /cannot be open together/ },
    { open: ['settings', 'settings'], message: /listed twice/ },
    { open: ['settings:x'], message: /takes no argument/ },
  ])('refuses ?open=$open', ({ open, message }) => {
    expect(() => parseSurfaceList(open)).toThrow(message);
  });

  it('counts ?outcome= as the surface it opens', () => {
    expect(() => parseSurfaceList(surfaceRequests({ outcome: 'death', open: ['death'] }))).toThrow(
      /'death' is listed twice/,
    );
  });
});

describe('UiHarnessApp boot surfaces (?open=)', () => {
  const { glContexts, requests } = registerMountedAppEnvironment();

  const boot = async (open: string[], encounter = 'yama_p3') => {
    // An earlier test's window blur would leave the page unfocused, which holds the live loop.
    resetPageActivityForTests();
    installHarnessEnvironment(open);
    render(<UiHarnessApp options={{ ...HARNESS_DEFAULT_OPTIONS, encounter, open }} />);
    // Settles on either outcome: the failure cases assert the error themselves.
    await harnessBootSettled();
  };
  /** Waits for a live `open`, whose polls run on the environment's clock, and fails as it does. */
  const settles = async (opened: Promise<void> | undefined, what: string) => {
    let settled = false;
    const note = () => (settled = true);
    opened?.then(note, note);
    await stepUntil(() => settled, what);
    await opened;
  };
  const status = () => screen.queryByTestId('harness-status')?.textContent ?? '';
  afterEach(() => {
    delete document.body.dataset.harnessError;
    setMobileLayoutEditing(false);
    resetDeviceModeForTests();
    // Release the Alt the hint bar's route holds. Not a blur: that would leave the app's
    // window-focus state unfocused for the next test, which pauses its live loop.
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt', code: 'AltLeft' }));
    // driver.js mounts the tour's popover on <body>, outside the rendered tree.
    for (const node of document.querySelectorAll('.driver-popover, .driver-overlay')) node.remove();
  });

  // The encounter each surface needs, where the default yama_p3 will not do.
  const ENCOUNTER: Partial<Record<HarnessSurface, string>> = { modifiers: 'sol_heredit' };

  it.each([
    ['centred:confirm', '[data-training-menu][aria-modal="true"] [data-confirm-leave]'],
    ['panel:confirm', '[data-presentation=panel] [data-confirm-leave]'],
    ['panel:preview', '[data-preview-tech-id=yama-mage-prayers]'],
  ])(
    'opens the training:%s chooser state',
    async (route, selector) => {
      await boot([`training:${route}:yama-mage-prayers`]);
      expect(status(), status()).not.toMatch(/failed/);
      expect(document.querySelector(selector)).not.toBeNull();
    },
    20000,
  );

  it.each([
    'death',
    'victory',
  ] as const)('opens the %s dialog through the same terminal fixture as ?outcome=', async (surface) => {
    // Beside the seeded GPU warning for one of them: the two show together.
    await boot(surface === 'death' ? [surface, 'hardware-warning'] : [surface]);
    expect(status(), status()).not.toMatch(/failed/);
    expect(document.body.dataset.harnessReady).toBe('true');
    const state = window.uiHarness?.getState();
    // The fixture's authored ending at its fixed tick, not a fight run to an arbitrary one.
    expect(state?.currentTick).toBe(12);
    if (surface === 'death') expect(state?.failedCondition).not.toBeNull();
    else expect(state?.encounterOutcome.phase).toBe('victory');
    expect(document.querySelector(`.${surface}-modal-overlay`)).not.toBeNull();
    if (surface === 'death') expect(screen.getByText(/SwiftShader/)).toBeInTheDocument();
    expect(glContexts).toEqual([]);
    expect(requests).toEqual([]);
  });

  it('fails clearly outside the base Yama encounter, as the fixture does', async () => {
    await boot(['death'], 'zuk');
    expect(document.body.dataset.harnessError).toBe('true');
    expect(screen.getByTestId('harness-status').textContent).toMatch(/settled base Yama encounter/);
  });

  // Each has its own boot test here (the terminal dialogs, the gate and the two encounter libraries).
  const BOOTED_ELSEWHERE: readonly HarnessSurface[] = [
    'death',
    'victory',
    'hardware-warning',
    'webgl2-gate',
    'encounter-picker',
    'training',
  ];
  // Surfaces that show together share a boot: `open` waits for each in turn and names one that does
  // not come up, and the boot then checks that all of them still are. A surface not listed gets its own.
  const TOGETHER: readonly (readonly HarnessSurface[])[] = [
    ['settings', 'plugins', 'practice'],
    ['dps-overlay', 'prayer-flick', 'status-bars', 'fps', 'tick-timing', 'sound-debug', 'modifier-keys'],
    ['viewport-size-warning', 'hint-toast', 'hint-bar'],
    ['actions', 'shortcuts', 'credits', 'cache-explorer'],
    ['mobile', 'mobile-edit-bar'],
    ['menu', 'replay', 'clip'],
  ];
  const ALONE = (Object.keys(HARNESS_SURFACES) as HarnessSurface[]).filter(
    (surface) => !BOOTED_ELSEWHERE.includes(surface) && !TOGETHER.flat().includes(surface),
  );

  it.each([...TOGETHER, ...ALONE.map((surface) => [surface])].map((open) => ({ open })))('?open=$open mounts', async ({
    open,
  }) => {
    await boot([...open], ENCOUNTER[open[0]]);
    expect(status(), status()).not.toMatch(/failed/);
    expect(document.body.dataset.harnessReady).toBe('true');
    for (const surface of open) {
      // A transient surface was on screen when `open` resolved (it waits for it); it may be gone now.
      const entry: HarnessSurfaceEntry = HARNESS_SURFACES[surface];
      if (!entry.transient) expect(entry.find(), surface).not.toBeNull();
    }
    // Every route stays GL-free and offline.
    expect(glContexts).toEqual([]);
    expect(requests).toEqual([]);
  });

  /**
   * Explore lays out in the scene Grid measures from its container's client size, which happy-dom
   * reports as 0 (and Explore renders nothing in a zero-sized scene). The container (the box holding
   * `.scene-viewport`) fills the measured window, as it does in a browser; the environment's
   * afterEach restores the spies.
   */
  const measureScene = () => {
    const measured = (dimension: 'clientWidth' | 'clientHeight', windowSize: () => number) => {
      const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, dimension)?.get;
      vi.spyOn(HTMLElement.prototype, dimension, 'get').mockImplementation(function (this: HTMLElement) {
        return this.querySelector(':scope > .scene-viewport') ? windowSize() : (real?.call(this) ?? 0);
      });
    };
    measured('clientWidth', () => window.innerWidth);
    measured('clientHeight', () => window.innerHeight);
  };

  const pressedStatues = () =>
    [...document.querySelectorAll('.lobby-explore__statue[aria-pressed="true"]')].map((el) =>
      el.getAttribute('aria-label'),
    );

  const expectOnExplore = (statues: string[], start?: RegExp) => {
    expect(document.querySelector('.picker-overlay')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Explore encounters' })).toHaveClass('lobby-explore');
    expect(pressedStatues()).toEqual(statues);
    // The start chooser is there, closed.
    if (start) expect(screen.getByRole('button', { name: start })).toHaveAttribute('aria-expanded', 'false');
    expect(window.uiHarness?.getEncounterKind()).toBe('lobby');
  };

  it('opens Explore on the encounter named, or on nothing without a kind, starting nothing', async () => {
    measureScene();
    await boot(['encounter-picker:inferno'], 'lobby');
    expect(status(), status()).not.toMatch(/failed/);
    expectOnExplore(['The Inferno'], /^Wave \d+$/);
    await settles(window.uiHarness?.open('encounter-picker:yama_p3'), 'yama_p3');
    expectOnExplore(['Yama'], /No Contract/);
    await settles(window.uiHarness?.open('encounter-picker:yama_p3_bloodied'), 'yama_p3_bloodied');
    expectOnExplore(['Yama'], /Bloodied Blows/);
    await settles(window.uiHarness?.open('encounter-picker'), 'no kind');
    expectOnExplore([]);
    expect(glContexts).toEqual([]);
    expect(requests).toEqual([]);
  });

  it('opens Explore on the encounter named in the Mobile layout', async () => {
    measureScene();
    await boot(['mobile', 'encounter-picker:inferno'], 'lobby');
    expect(status(), status()).not.toMatch(/failed/);
    expectOnExplore(['The Inferno'], /^Wave \d+$/);
  });

  it('opens the modal picker in a fight, on the contract named', async () => {
    await boot(['encounter-picker:yama_p3_bloodied'], 'zulrah');
    expect(status(), status()).not.toMatch(/failed/);
    expect(document.querySelector('.lobby-explore')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Encounters' }).closest('.picker-overlay')).not.toBeNull();
    expect(document.querySelector('.picker-boss.active .picker-boss-name')?.textContent).toBe('Yama');
    expect(document.querySelector('.picker-contract.selected .picker-contract-name')?.textContent).toBe(
      'Bloodied Blows',
    );
    expect(window.uiHarness?.getEncounterKind()).toBe('zulrah');
  });

  it('fails the boot on a list that cannot be shown, ?outcome= counted in it', async () => {
    resetPageActivityForTests();
    installHarnessEnvironment(['victory']);
    render(<UiHarnessApp options={{ ...HARNESS_DEFAULT_OPTIONS, outcome: 'death', open: ['victory'] }} />);
    await harnessBootSettled();
    expect(document.body.dataset.harnessError).toBe('true');
    expect(document.body.dataset.harnessReady).toBeUndefined();
    expect(status()).toMatch(/'death' and 'victory' cannot be open together/);
  });

  it('shows the WebGL2 gate alone, ready without a control API', async () => {
    await boot(['webgl2-gate']);
    expect(document.querySelector('.game-viewport-frame')).toBeNull();
    expect(window.uiHarness).toBeUndefined();
  });

  // Behind the gate no bridge ever runs, so the shell has to reject the list itself.
  it.each([
    { outcome: null, open: ['webgl2-gate', 'settings'], message: /opens alone/ },
    { outcome: null, open: ['webgl2-gate', 'nonsense'], message: /Unknown UI harness surface 'nonsense'/ },
    { outcome: 'death', open: ['webgl2-gate'], message: /opens alone/ },
  ] as const)('fails a gated boot clearly for ?outcome=$outcome&open=$open', async ({ outcome, open, message }) => {
    resetPageActivityForTests();
    installHarnessEnvironment([...open]);
    render(<UiHarnessApp options={{ ...HARNESS_DEFAULT_OPTIONS, outcome, open }} />);
    await harnessBootSettled();
    expect(document.body.dataset.harnessError).toBe('true');
    expect(document.querySelector('.webgl2-gate')).not.toBeNull();
    expect(document.body.dataset.harnessReady).toBeUndefined();
    expect(status()).toMatch(message);
  });

  it('lets a user action cancel an async route without the route undoing it', async () => {
    // `tick-timing` runs the live loop until it has samples, then stops it. The user turning the
    // loop on meanwhile cancels the boot, and the route must leave the loop running.
    resetPageActivityForTests();
    installHarnessEnvironment(['tick-timing']);
    render(<UiHarnessApp options={{ ...HARNESS_DEFAULT_OPTIONS, open: ['tick-timing'] }} />);
    // The route has the loop running: ticks advance without anyone stepping them.
    await stepUntil(() => (window.uiHarness?.getEngine().getState().currentTick ?? 0) > 0, 'the live loop');
    const controls = window.uiHarness;
    if (!controls) throw new TypeError('Missing UI harness');
    await controls.setAutoAdvance(true);
    // Past the point the route would have found its samples and stopped the loop: it polls for the
    // sparkline every 16 ms, and two more ticks after it appears are well beyond that.
    await stepUntil(() => HARNESS_SURFACES['tick-timing'].find() !== null, 'samples from the loop left running');
    const tick = controls.getEngine().getState().currentTick;
    await stepUntil(() => controls.getEngine().getState().currentTick > tick + 1, 'the loop left running');
    // A canceled boot reports neither outcome; setup is not reapplied.
    expect(document.body.dataset.harnessReady).toBeUndefined();
    expect(document.body.dataset.harnessError).toBeUndefined();
    await controls.setAutoAdvance(false);
  });

  it('fails the boot clearly when a later surface closes an earlier one', async () => {
    // Quick search closes the modals it would sit over, so the list cannot all be up at once.
    await boot(['shortcuts', 'quick-search']);
    expect(document.body.dataset.harnessError).toBe('true');
    expect(status()).toMatch(/'shortcuts' closed while the rest/);
  });

  it('refuses a request its route cannot open, on the boot and through the live API', async () => {
    await boot(['tour:nope']);
    expect(document.body.dataset.harnessError).toBe('true');
    expect(status()).toMatch(/'nope' is not a tour\. Known: main, advanced, plugins/);
    for (const [request, message] of [
      ['encounter-picker:nope', /'nope' is not a listed encounter\. Known: yama_p3, /],
      ['encounter-picker:lobby', /'lobby' is not a listed encounter/],
      ['modifiers', /no run modifiers\. Encounters with them: sol_heredit/],
      // Decided before the app mounts, so never the live API's.
      ['hardware-warning', /load the page with \?open=hardware-warning/],
    ] as const) {
      await expect(window.uiHarness?.open(request), request).rejects.toThrow(message);
    }
  });

  it('keeps its address and surface across a reload', async () => {
    // The app's router must not treat the harness page as a route: rewriting it to `/` or an
    // encounter path would make the reload boot the full app instead of the harness.
    const address = '/ui-harness.html?encounter=yama_p3&open=settings';
    window.history.replaceState(null, '', address);
    try {
      for (const load of ['first load', 'reload']) {
        // Each load boots as the entry does: options from the address, a fresh environment.
        const options = parseHarnessOptions(window.location.search);
        resetPageActivityForTests();
        installHarnessEnvironment(options.open);
        const { unmount } = render(<UiHarnessApp options={options} />);
        await waitForHarnessBoot();
        expect(document.querySelector('.controls-overlay.open'), load).not.toBeNull();
        expect(`${window.location.pathname}${window.location.search}`, load).toBe(address);
        unmount();
        delete document.body.dataset.harnessReady;
        delete window.uiHarness;
        uninstallHarnessEnvironment();
      }
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });
});
