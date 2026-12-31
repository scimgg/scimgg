import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBackdropDismiss } from '../../components/ui/backdropDismiss';
import { CloseButton } from '../../components/ui/CloseButton';
import { sheet } from '../../components/ui/mobileSheet';
import { OsrsButton } from '../../components/ui/OsrsButton';
import { useCenteredModalSnap } from '../../components/ui/useCenteredModalSnap';
import { ESC_PRIORITY, useEscapeLayer } from '../../hooks/useEscapeLayer';
import type { LapView } from '../sessionView';

/** The pack always prints the whole sign. A short lesson teaches only the parts it plays. */
export function LapKey({ lap, thrallVisible = false }: { lap: LapView; thrallVisible?: boolean }) {
  return (
    <div className="ts-key">
      <p>The sign by the mage hand shows the order. Don't stand on it. Numbers name tiles.</p>
      <p className="ts-key__sign">
        <b>{lap.sign}</b> Start at {lap.parts[lap.start].label}.
      </p>
      <dl>
        {lap.parts.map(({ label, meaning }) => (
          <Fragment key={label}>
            <dt data-start={label === lap.parts[lap.start].label || undefined}>{label}</dt>
            <dd>{meaning}</dd>
          </Fragment>
        ))}
      </dl>
      {lap.intro && <p>{lap.intro}</p>}
      <small hidden={thrallVisible}>Keep your mage thrall out.</small>
    </div>
  );
}

interface SignKeyProps {
  lap: LapView;
  onSignKeyChange?: (open: boolean) => void;
}

export function SignKeyButton({ lap, onSignKeyChange }: SignKeyProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="ts-text-btn ts-sign-key"
        tabIndex={-1}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Sign key
      </button>
      {open &&
        createPortal(
          <SignKeyDialog lap={lap} onSignKeyChange={onSignKeyChange} close={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}

function SignKeyDialog({ lap, onSignKeyChange, close }: SignKeyProps & { close: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const dismiss = useBackdropDismiss(card, close);
  useCenteredModalSnap(card);
  useEscapeLayer(ESC_PRIORITY.ENCOUNTER_PICKER + 1, true, close);
  // The modal cover stops both the fight clock and playback timers. Never issue a transport
  // command: Watch may already be paused, or Guided may still be waiting for a click.
  useLayoutEffect(() => {
    onSignKeyChange?.(true);
    return () => onSignKeyChange?.(false);
  }, [onSignKeyChange]);
  return (
    <div className="tp-overlay" {...sheet.overlay} {...dismiss}>
      <div
        ref={card}
        className="tp-shell ts-key-dialog centered-modal-snap"
        {...sheet.card}
        role="dialog"
        aria-modal="true"
        aria-label="Sign key"
        onMouseDown={(e) => {
          if ((e.target as Element).closest('button')) e.preventDefault();
        }}
      >
        <header className="tp-head" {...sheet.head}>
          <h1>Sign key</h1>
          <small>Paused</small>
          <CloseButton {...sheet.close} tabIndex={-1} aria-label="Close sign key" onClick={close} />
        </header>
        <div className="ts-key-body" {...sheet.body}>
          <LapKey lap={lap} />
        </div>
        <footer {...sheet.foot}>
          <OsrsButton variant="primary" onClick={close}>
            Back to lesson
          </OsrsButton>
        </footer>
      </div>
    </div>
  );
}
