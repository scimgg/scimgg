import { formatKeyName } from '../../hooks/useGamePanelShortcuts';
import { getLayoutKey } from '../../input/holdKeys';
import { TUTORIAL_REPLAY_ENTERED_EVENT } from '../events';
import { panelTabSelector } from '../targetSelectors';
import type { SpotlightStep, Tutorial } from '../types';

const REPLAY_CONTROLS = '[data-tutorial="replay-controls"]';

/**
 * What the Mobile Replay pane says while there is nothing to play back (MobileToolWindow.tsx; the
 * tour's test holds the two together). The pane is mounted, hidden, whichever tab shows.
 */
export const NO_RECORDING_NOTE = 'No fight recorded yet.';

/**
 * What enters a replay, or null when there is no recorded fight to replay: the desktop launcher,
 * which the top chrome only shows once there is a recording, or the Mobile tool window's Replay
 * tab (choosing it plays back), which is always there and says so in its pane instead.
 */
function replayEntry(): Element | null {
  const launcher = document.querySelector('[data-tutorial="replay-launcher"]');
  if (launcher) return launcher;
  const tab = document.querySelector('.osm-tools__tab[data-tool-tab="replay"]');
  const note = document.querySelector('.osm-tools__pane--replay .osm-tools__note');
  return tab && note?.textContent !== NO_RECORDING_NOTE ? tab : null;
}

/**
 * The game panel, while the player can move it. Fixed and the Mobile layout pin it
 * (DraggablePanel's data-locked), and a step that cannot be done is skipped rather than shown.
 */
const MOVABLE_GAME_PANEL = '[data-tutorial="game-panel"]:not([data-locked])';

/** The Adjust layout key and what to do while it is held, in a keycap. Popover copy is HTML, and the key can be `<` or `&`. */
function layoutKeycap(gesture: string): string {
  const key = formatKeyName(getLayoutKey()).replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  return `<kbd class="kbd">${key} + ${gesture}</kbd>`;
}

// A gate that moves on by itself has no completed line: it would show for one frame
// (docs/design/training-guidelines.md, Reading).
const STEPS: SpotlightStep[] = [
  {
    kind: 'spotlight',
    // With no recorded fight there is nothing to enter, so this step and the next are left out.
    element: () => replayEntry() ?? document.querySelector('.replay-bar'),
    popover: {
      title: 'Replay',
      description: '<b>Replay</b> shows your last fight, including your actions and camera moves.',
      side: 'bottom',
      align: 'start',
    },
    skipIfMissing: true,
    action: {
      event: TUTORIAL_REPLAY_ENTERED_EVENT,
      waitingText: 'Open <b>Replay</b>',
      autoAdvance: true,
      validate: (detail: unknown) => detail !== undefined || !!document.querySelector('.replay-bar'),
    },
  },
  {
    kind: 'spotlight',
    // The transport's box (desktop dock or Mobile Replay tab), whose class stays put while the bar's
    // changes; a spotlit element losing Driver's class leaves its buttons unclickable. Before the
    // replay is entered, what enters it stands in, so the step is kept or left out with the one
    // before it.
    element: () => document.querySelector(REPLAY_CONTROLS) ?? replayEntry(),
    popover: {
      title: 'Replay controls',
      // Kept short: on a landscape phone, opening More grows the transport upward, and a taller
      // popover no longer fits above it and drops over the Exit button it is asking for.
      description: 'You can pause the replay and step through the fight one tick at a time.',
      side: 'top',
      align: 'center',
    },
    skipIfMissing: true,
    resumeGuard: { isReady: () => !!document.querySelector(REPLAY_CONTROLS), fallbackStep: 0 },
    action: {
      event: 'tutorial:replay-exited',
      waitingText: 'Press <kbd class="kbd">Esc</kbd> or <b>Exit</b> to leave',
      autoAdvance: true,
    },
    // The Mobile Replay tab keeps Exit behind its labeled More button.
    touch: { waitingText: 'Open <b>More</b>, then <b>Exit</b> to leave' },
  },
  {
    kind: 'spotlight',
    element: panelTabSelector('prayer'),
    popover: {
      title: 'Prayers and spells',
      description:
        'Right-clicking the <b>Prayer</b> or <b>Spellbook</b> tab lets you hide or reorder prayers and spells.',
      side: 'top',
      align: 'center',
    },
    skipIfMissing: true,
    // A touch hold opens the same menu (bindContextMenu).
    touch: {
      description: 'Holding the <b>Prayer</b> or <b>Spellbook</b> tab lets you hide or reorder prayers and spells.',
    },
  },
  {
    kind: 'spotlight',
    // With Adjust layout unbound the step cannot be done either.
    element: () => (getLayoutKey() ? document.querySelector(MOVABLE_GAME_PANEL) : null),
    popover: {
      title: 'Panel layout',
      // Read when the step shows, so it names the key bound now.
      get description() {
        return (
          `${layoutKeycap('Drag')} moves the game panel or minimap. ` +
          `${layoutKeycap('Scroll')} resizes it.<br><br>` +
          `${layoutKeycap('Right-click')} puts it back; ` +
          `${layoutKeycap('Middle-click')} resets its size.`
        );
      },
      side: 'left',
      align: 'center',
    },
    desktopOnly: true,
    skipIfMissing: true,
  },
];

export const onboardingAdvancedTutorial: Tutorial = {
  id: 'advanced',
  title: 'Advanced',
  description: 'Replays, filtering prayers and spells, and moving and resizing panels.',
  steps: STEPS,
};
