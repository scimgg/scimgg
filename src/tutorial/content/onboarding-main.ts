import { TUTORIAL_CLOSE_PANE_EVENT, TUTORIAL_HUD_OPENED_EVENT } from '../events';
import type { SpotlightStep, Tutorial } from '../types';

const STATS_BODY = '[data-tutorial="practice-pane"], [data-tutorial="mobile-practice"]';
const PRACTICE_OPEN_STEP = 2;

const STEPS: SpotlightStep[] = [
  {
    kind: 'spotlight',
    element: '.grid-panel',
    popover: {
      title: 'The lobby',
      description: 'You can choose your gear before you fight a boss.',
      side: 'over',
      align: 'center',
    },
  },
  {
    kind: 'spotlight',
    element: '[data-tutorial="encounters-button"]',
    popover: {
      title: 'Encounters',
      description: '<b>Encounters</b> lists every fight, even during a run.',
      side: 'right',
      align: 'start',
    },
    skipIfMissing: true,
  },
  {
    kind: 'spotlight',
    // Mobile has no launcher row. Pointing inside Practice opens the pane there.
    element: '[data-tutorial="practice-launcher"]',
    popover: {
      title: 'Practice',
      description: 'You can change the fight as you play.',
      side: 'bottom',
      align: 'start',
    },
    skipIfMissing: true,
    desktopOnly: true,
    action: {
      event: TUTORIAL_HUD_OPENED_EVENT,
      waitingText: 'Open <b>Practice</b>',
      autoAdvance: true,
    },
  },
  {
    kind: 'spotlight',
    element: STATS_BODY,
    popover: {
      title: 'Setup and stats',
      // Practice opens on the tab last chosen.
      description:
        "<b>Setup</b> sets the boss's health and phase. It also has aids like Infinite Health.<br><br>" +
        '<b>Stats</b> shows your DPS, max hit and the tick as you fight.',
      side: 'right',
      align: 'start',
    },
    touch: {
      title: 'Practice',
      description:
        "<b>Practice</b> sets the boss's health and phase. It also has aids like Infinite Health. " +
        '<b>Tools</b> hides or shows this panel.',
    },
    resumeGuard: {
      isReady: () => !!document.querySelector(STATS_BODY),
      fallbackStep: PRACTICE_OPEN_STEP,
    },
    // Restore the pinned Menu, including Exit, before leaving Practice.
    onExit: () => window.dispatchEvent(new CustomEvent(TUTORIAL_CLOSE_PANE_EVENT)),
  },
  {
    kind: 'spotlight',
    element: '.grid-panel',
    popover: {
      title: 'Your first fight',
      description: 'Choose a boss to start. <b>Home Teleport</b> in your spellbook brings you back to the lobby.',
      side: 'over',
      align: 'center',
    },
    endsWhenLayerOpens: true,
  },
];

export const onboardingMainTutorial: Tutorial = {
  id: 'main',
  title: 'Getting Started',
  description: 'The lobby, Practice and your first fight.',
  steps: STEPS,
};
