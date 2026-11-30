import type React from 'react';
import { useRef, useState } from 'react';
import {
  type EncounterModifierDefinition,
  type EncounterModifierSelection,
  filterModifierSelection,
  modifierSelectionsEqual,
} from '../core/encounters/encounterFactory';
import type { SimulationEngine } from '../core/SimulationEngine';
import type { EncounterModifierPresentation } from '../encounters/practiceChrome';
import { ESC_PRIORITY, useEscapeLayer } from '../hooks/useEscapeLayer';
import { ModifierGrid } from './ModifierSelector';
import { useBackdropDismiss } from './ui/backdropDismiss';
import { sheet } from './ui/mobileSheet';
import { OsrsButton } from './ui/OsrsButton';
import './ModifiersModal.css';
import { CloseButton } from './ui/CloseButton';
import { useCenteredModalSnap } from './ui/useCenteredModalSnap';

/**
 * The running fight's modifier selection, what a restart from the picker would otherwise lose: the
 * encounter's as it stands where it keeps one (a Fortis Colosseum set a tick-zero start-wave edit
 * replaced), else the one the run was built with (`bootstrap.encounterConfig`). A run started with
 * every modifier off carries no encounter config at all, which reads as none.
 */
export function runModifierSelection(
  engine: Pick<SimulationEngine, 'getConfiguredModifiers' | 'getRunConfig'>,
  definitions: readonly EncounterModifierDefinition[] | undefined,
): EncounterModifierSelection {
  const live = engine.getConfiguredModifiers();
  if (live) return filterModifierSelection(definitions, live);
  const raw = engine.getRunConfig().bootstrap?.encounterConfig?.modifiers;
  const selection = raw !== null && typeof raw === 'object' ? (raw as EncounterModifierSelection) : {};
  return filterModifierSelection(definitions, selection);
}

interface ModifiersModalProps {
  readonly encounterName: string;
  readonly modifiers: readonly EncounterModifierDefinition[];
  /**
   * The running fight's selection as the setup a restart starts presents it
   * (`encounterModifierPresentation`): the picker opens on it, or shows why that setup owns no
   * modifiers (a Colosseum wave-1 start), with nothing to restart with. Read once, when it mounts.
   */
  readonly presentation: EncounterModifierPresentation;
  /**
   * Starts a new fight of the same encounter, everything else unchanged: with `edited` where the
   * player changed the set, else (undefined) with the setup's own set, which an unedited restart
   * leaves as it is, following the setup if it did.
   */
  readonly onRestart: (edited: EncounterModifierSelection | undefined) => void;
  readonly onClose: () => void;
}

/** A pressed button keeps no focus, so Space and the arrows go on reaching the game (Keyboard and focus policy). */
const keepFocusOffButtons = (event: React.MouseEvent) => {
  if (event.target instanceof Element && event.target.closest('button')) event.preventDefault();
};

/**
 * Changes the running fight's modifiers without going back through the encounter picker: the
 * modifier grid alone, opened on the current run's set, and a restart. Mount it only while open,
 * so every opening starts from the run's selection rather than an abandoned draft.
 */
export const ModifiersModal: React.FC<ModifiersModalProps> = ({
  encounterName,
  modifiers,
  presentation,
  onRestart,
  onClose,
}) => {
  const [initial] = useState(presentation);
  const shown = initial.set.owned ? initial.set.selection : null;
  const [draft, setDraft] = useState<EncounterModifierSelection>(shown ?? {});
  const cardRef = useRef<HTMLElement>(null);
  useCenteredModalSnap(cardRef);
  const backdropDismiss = useBackdropDismiss(cardRef, onClose);
  useEscapeLayer(ESC_PRIORITY.ENCOUNTER_PICKER, true, onClose);

  return (
    <div
      className="modifiers-modal-overlay"
      {...sheet.overlay}
      {...backdropDismiss}
      role="dialog"
      aria-modal="true"
      aria-labelledby="modifiers-modal-title"
      onMouseDown={keepFocusOffButtons}
    >
      <div className="modifiers-modal-backdrop" />
      <section ref={cardRef} className="modifiers-modal-card centered-modal-snap" {...sheet.card}>
        <header className="modifiers-modal-header" {...sheet.head}>
          <div className="modifiers-modal-heading">
            <h2 id="modifiers-modal-title">Modifiers</h2>
            <p>
              Shows this fight's modifiers. Restart fight starts {encounterName} with your changes, or with your saved
              setup if you make none. Your loadout and settings stay the same.
            </p>
          </div>
          <CloseButton className="modifiers-modal-close" {...sheet.close} onClick={onClose} aria-label="Close" />
        </header>

        <div className="modifiers-modal-body" {...sheet.body}>
          {initial.set.owned ? (
            <ModifierGrid modifiers={modifiers} value={draft} onChange={setDraft} />
          ) : (
            <p className="modifiers-modal-note">{initial.set.reason}</p>
          )}
        </div>

        <footer className="modifiers-modal-footer" {...sheet.foot}>
          <OsrsButton onClick={onClose}>Cancel</OsrsButton>
          <OsrsButton
            variant="primary"
            disabled={shown === null}
            onClick={() => onRestart(shown === null || modifierSelectionsEqual(draft, shown) ? undefined : draft)}
          >
            Restart fight
          </OsrsButton>
        </footer>
      </section>
    </div>
  );
};
