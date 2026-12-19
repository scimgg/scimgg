import { useState } from 'react';
import type { EncounterCommand } from '../../core/encounters/commands';
import { WHISPERER_TRIGGERS } from './commands';

const RED = '#ff3b30';
const keepFocus = (event: React.MouseEvent) => event.preventDefault();

/** TEMPORARY, for testing: starts any of her attacks at any time. Remove with `commands.ts` before release. */
export function WhispererDebugMenu({
  execute,
  left,
  top,
  startOpen,
}: {
  readonly execute: (command: EncounterCommand) => unknown;
  readonly left: number;
  readonly top: number;
  readonly startOpen: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const button: React.CSSProperties = {
    display: 'block',
    width: '100%',
    padding: '5px 8px',
    border: `1px solid ${RED}`,
    background: '#3a0c0a',
    color: '#ffd9d6',
    font: '12px sans-serif',
    textAlign: 'left',
    cursor: 'pointer',
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only cancels focus-on-click for the buttons inside; pointer and touch only (Keyboard and focus policy).
    <div
      data-testid="whisperer-debug-menu"
      onMouseDown={keepFocus}
      style={{ position: 'fixed', left, top, zIndex: 60, width: 130, display: 'grid', gap: 2 }}
    >
      <button
        type="button"
        tabIndex={-1}
        onClick={() => setOpen(!open)}
        style={{ ...button, background: RED, color: '#fff', fontWeight: 700 }}
      >
        DEBUG {open ? '▾' : '▸'}
      </button>
      {open &&
        WHISPERER_TRIGGERS.map(({ attack, label }) => (
          <button
            key={attack}
            type="button"
            tabIndex={-1}
            onClick={() => execute({ encounter: 'whisperer', type: 'trigger', attack })}
            style={button}
          >
            {label}
          </button>
        ))}
    </div>
  );
}
