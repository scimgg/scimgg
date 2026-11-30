import type React from 'react';
import { useId, useState } from 'react';
import type { PlayInterfaceSound } from '../../audio/interfaceSounds';
import { PixelSprite } from '../../components/PixelSprite';
import { OsrsButton } from '../../components/ui/OsrsButton';
import type { EncounterCommand } from '../../core/encounters/commands';
import { ESC_PRIORITY, useEscapeLayer } from '../../hooks/useEscapeLayer';
import type { IntermissionScenePlacement, IntermissionSheetPlacement } from './intermissionPlacement';
import type { ColosseumModifierId } from './modifiers/definitions';
import {
  type ColosseumOwnedModifier,
  colosseumModifierDefinition,
  colosseumModifierLabel,
  colosseumModifierParts,
  colosseumOwnedModifiers,
  colosseumTierText,
} from './runChrome';
import type { ColosseumModifierOfferState, ColosseumRunPublicState } from './waves/snapshot';
import { SOL_WAVE } from './waves/waveTable';
import './ColosseumIntermission.css';

/** Every modifier icon fits 38x38, so a desktop tile shows each one 1:1 (ModifierSelector's box). */
const TILE_ICON_BOX = { maxWidth: 38, maxHeight: 38 } as const;
const MOBILE_TILE_ICON_BOX = { maxWidth: 32, maxHeight: 32 } as const;
const CHIP_ICON_BOX = { maxWidth: 18, maxHeight: 18 } as const;
/** Under the Practice and Actions panes (SIDE_PANEL), which close first, and over a replay. */
const ESC_INTERMISSION = ESC_PRIORITY.SIDE_PANEL - 5;
/**
 * The least sheet height that keeps the footer pinned under the scroller with the tile row and a
 * line of detail still in view: the header (30), the tiles (68), one line (26) and the footer (57),
 * with the borders. A shorter sheet (a 375x667 phone's 122px band) scrolls the footer with the rest.
 */
const PINNED_FOOTER_MIN_HEIGHT = 182;

/**
 * Mount one instance per offer of one attempt, keyed by the attempt and the offer's wave as
 * `EncounterRunPrompt` does: the prompt's own state (the selection, what is inspected, hidden, the
 * pending send) is the instance's, and a restart on the same wave can draw a different offer, so it
 * must not inherit a choice made for another.
 */
export interface ColosseumIntermissionProps {
  /** The run, for what is owned and where it started. */
  readonly run: ColosseumRunPublicState;
  /** The run's open offer (`run.offer`). */
  readonly offer: ColosseumModifierOfferState;
  readonly currentTick: number;
  /**
   * The app's encounter-command route. A `false` return is a command the engine refused to queue,
   * which leaves Continue available again.
   */
  readonly execute: (command: EncounterCommand) => boolean | undefined;
  /** The Mobile layout: touch-sized, along the top of the frame clear of its native chrome. */
  readonly mobileLayout?: boolean;
  /** Mobile's sheet clear of the native chrome (`intermissionSheetPlacement`); else top center. */
  readonly sheetPlacement?: IntermissionSheetPlacement;
  /** A desktop's panel along the top of the visible scene (`intermissionScenePlacement`); else the window. */
  readonly scenePlacement?: IntermissionScenePlacement;
  /** The client's own interface sounds: a click on an option, and a mouse entering one. */
  readonly playSound?: PlayInterfaceSound;
}

/** The name in the row's ink and the tier beside it in accent ink, as the configurer lists modifiers. */
const ModifierName: React.FC<{
  readonly id: ColosseumModifierId;
  readonly tier: number;
  readonly className: string;
}> = ({ id, tier, className }) => {
  const { name, numeral } = colosseumModifierParts(id, tier);
  return (
    <span className={className}>
      {name}
      {numeral && <span className="colosseum-modifier-tier"> {numeral}</span>}
    </span>
  );
};

const ModifierIcon: React.FC<{ readonly id: ColosseumModifierId; readonly box: React.CSSProperties }> = ({
  id,
  box,
}) => {
  const icon = colosseumModifierDefinition(id)?.icon;
  return icon ? <PixelSprite src={icon} alt="" style={box} /> : null;
};

/** A pressed control keeps no focus, so the keys go on reaching the game (Keyboard and focus policy). */
const keepFocusOff = (event: React.MouseEvent) => event.preventDefault();

/** Scrolls a just-mounted region into its scroller's view; never moves focus. */
const revealInScroller = (element: HTMLElement | null) => {
  element?.scrollIntoView?.({ block: 'nearest' });
};

/** The app's 10px chevron stroke (DisclosureChevron), pointing up to hide and down to show. */
const Chevron: React.FC<{ readonly direction: 'up' | 'down' }> = ({ direction }) => (
  <svg className="colosseum-intermission__chevron" viewBox="0 0 10 10" aria-hidden="true" focusable="false">
    <path d={direction === 'up' ? 'M2 6 5 3 8 6' : 'M2 4 5 7 8 4'} />
  </svg>
);

/** "From setup." / "Picked for wave 7.": where an owned tier came from. */
function ownedSourceText({ source }: ColosseumOwnedModifier): string {
  return source.origin === 'set' ? 'From setup.' : `Picked for wave ${source.wave}.`;
}

/** "Blasphemy III, from setup" / "Doom I, picked for wave 7": an owned entry's accessible name. */
function ownedDescription(modifier: ColosseumOwnedModifier): string {
  const label = colosseumModifierLabel(modifier.id, modifier.tier);
  return modifier.source.origin === 'set'
    ? `${label}, from setup`
    : `${label}, picked for wave ${modifier.source.wave}`;
}

/** The prompt's own state for its one offer. */
interface IntermissionDraft {
  readonly choice: ColosseumModifierId | null;
  /** An owned entry touched, which the detail line describes until a pick is touched. */
  readonly inspected: ColosseumModifierId | null;
  readonly hidden: boolean;
  /** "Choose another" is open: the rest of the eligible picks are shown beside the three. */
  readonly others: boolean;
  /** The tick Continue sent the choice on, while the run has not taken it yet. */
  readonly sentTick: number | null;
}

const EMPTY_DRAFT: IntermissionDraft = {
  choice: null,
  inspected: null,
  hidden: false,
  others: false,
  sentTick: null,
};

/** What a mouse is resting on: a pick (one of the three or another) or an owned entry. */
type Pointed = { readonly id: ColosseumModifierId; readonly owned: boolean };

/**
 * The choice between waves: the wave, the three modifiers on offer as icon tiles at the tier taking
 * one would give, one detail line, what the player already owns, and Continue. As in the game's
 * own interface, the detail line describes the modifier the mouse is on, else the chosen one.
 * Choosing only marks an option, and choosing it again clears the mark; Continue sends the one
 * `confirm-modifier` the run records, after which the run closes the offer.
 *
 * "Choose another" (the narrow "+N" tile) is the practice way past the draw: it opens the rest of
 * the picks the run accepts here (`offer.eligible`) as icon chips, and one chosen there stands in
 * for the three, exactly as an offered one would. Closing it again drops a choice made there, so
 * the choice is always in view.
 *
 * What the run already owns sits in the footer for reference only, never as a control: pointing
 * at an entry (or touching it) describes it in the same detail line, and nothing else happens.
 *
 * It sits along the top of the scene, clear of the player in the middle, and hides in place to a
 * bar that names the wave and the choice (with Continue once there is one), so the player can move
 * into position and still start the wave. Hiding and showing it again changes nothing: the offer
 * is the run's, read from its snapshot, never drawn again here.
 */
export const ColosseumIntermission: React.FC<ColosseumIntermissionProps> = ({
  run,
  offer,
  currentTick,
  execute,
  mobileLayout = false,
  sheetPlacement,
  scenePlacement,
  playSound,
}) => {
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [pointed, setPointed] = useState<Pointed | null>(null);
  const othersId = useId();
  const update = (patch: Partial<IntermissionDraft>) => setDraft((previous) => ({ ...previous, ...patch }));
  const hidden = draft.hidden;
  const hide = () => {
    setPointed(null);
    update({ hidden: true });
  };
  useEscapeLayer(ESC_INTERMISSION, !hidden, hide);

  // Only a pick this offer accepts can be the choice, whatever the draft holds: one of the three,
  // or another eligible pick while "Choose another" is open.
  const others = offer.eligible.filter(({ id }) => !offer.options.some((option) => option.id === id));
  const othersOpen = draft.others && others.length > 0;
  const choosable = othersOpen ? [...offer.options, ...others] : offer.options;
  const selectedChoice = choosable.find((choice) => choice.id === draft.choice) ?? null;
  const selected = selectedChoice?.id ?? null;
  const selectedOther = others.some((choice) => choice.id === selected);
  // Sent and not yet taken: the command lands on the next tick, which closes the offer. If a tick
  // passes and the offer is still open, the run refused it, so Continue is offered again.
  const pending = draft.sentTick === currentTick;
  const nextWave = offer.wave;
  const label = `Choose a modifier for wave ${nextWave}`;
  const sheetPlaced = mobileLayout && sheetPlacement !== undefined;
  const scenePlaced = !mobileLayout && scenePlacement !== undefined;
  const placed = sheetPlaced
    ? ' colosseum-intermission--placed'
    : scenePlaced
      ? ' colosseum-intermission--in-scene'
      : '';
  const placement = sheetPlaced
    ? ({
        '--sheet-top': `${sheetPlacement.top}px`,
        '--sheet-left': `${sheetPlacement.left}px`,
        '--sheet-width': `${sheetPlacement.width}px`,
        '--sheet-max-height': `${sheetPlacement.maxHeight}px`,
      } as React.CSSProperties)
    : scenePlaced
      ? ({
          '--scene-top': `${scenePlacement.top}px`,
          '--scene-bottom': `${scenePlacement.bottom}px`,
          '--panel-left': `${scenePlacement.panelLeft}px`,
          '--panel-width': `${scenePlacement.panelWidth}px`,
        } as React.CSSProperties)
      : undefined;
  const layout = mobileLayout ? 'colosseum-intermission--mobile' : 'colosseum-intermission--center';
  // A desktop scene always has the room; Mobile's sheet only where its band is tall enough.
  const pinFooter = !sheetPlaced || sheetPlacement.maxHeight >= PINNED_FOOTER_MIN_HEIGHT;

  const confirm = () => {
    if (selected === null || pending) return;
    const queued = execute({
      encounter: 'sol_heredit',
      type: 'confirm-modifier',
      wave: offer.wave,
      modifierId: selected,
    });
    if (queued !== false) update({ sentTick: currentTick });
  };
  // Desktop puts it in the header's corner; Mobile at the foot's start, so the sheet's header is one
  // text line and the whole sheet fits between the minimap and the chrome below it in portrait.
  const hideButton = (
    <button
      type="button"
      tabIndex={-1}
      className="colosseum-intermission__hide"
      aria-label="Hide the modifier choice"
      onClick={hide}
    >
      <Chevron direction="up" />
      {mobileLayout && <span aria-hidden="true">Hide</span>}
    </button>
  );
  const continueButton = (
    <OsrsButton
      variant="primary"
      className="colosseum-intermission__continue"
      disabled={selected === null || pending}
      onClick={confirm}
    >
      Continue
    </OsrsButton>
  );

  if (hidden) {
    // Rolled up to a strip the panel's width, in its place: the wave, the choice so far, and
    // Continue once there is one, so the wave can start without showing the panel again.
    return (
      // biome-ignore lint/a11y/useSemanticElements: a fieldset would restyle the bar; the group only names it.
      <div
        className={`colosseum-intermission colosseum-intermission--bar ${layout}${placed}`}
        style={placement}
        role="group"
        aria-label={label}
        onMouseDown={keepFocusOff}
      >
        <button
          type="button"
          tabIndex={-1}
          className="colosseum-intermission__show"
          onClick={() => update({ hidden: false })}
        >
          <span className="colosseum-intermission__bar-wave">Wave {nextWave}</span>
          {selectedChoice ? (
            <>
              <span className="colosseum-intermission__bar-icon" aria-hidden="true">
                <ModifierIcon id={selectedChoice.id} box={CHIP_ICON_BOX} />
              </span>
              <ModifierName
                id={selectedChoice.id}
                tier={selectedChoice.tier}
                className="colosseum-intermission__bar-choice"
              />
            </>
          ) : (
            <span className="colosseum-intermission__bar-prompt">Choose a modifier</span>
          )}
          <Chevron direction="down" />
        </button>
        {selectedChoice && continueButton}
      </div>
    );
  }

  const owned = colosseumOwnedModifiers(run.picks);
  const ownedTier = (id: ColosseumModifierId) => owned.find((modifier) => modifier.id === id)?.tier ?? 0;
  const context =
    nextWave === run.startWave
      ? 'Choose a modifier'
      : `Wave ${nextWave - 1} complete${nextWave === SOL_WAVE ? ' · Sol Heredit is next' : ''}`;

  const choose = (id: ColosseumModifierId) => {
    if (pending) return;
    playSound?.('select');
    update({ inspected: null, choice: selected === id ? null : id });
  };
  // A mouse resting on a pick or an owned entry names it in the detail line; touch has no hover, so
  // a tap (which chooses a pick) is what the line follows there.
  const point = (target: Pointed, sound: boolean) => (event: React.PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    setPointed(target);
    if (sound && !pending) playSound?.('colosseumOptionHover');
  };
  const unpoint = () => setPointed(null);
  // An owned entry is information, not a control: a mouse describes it while resting on it, and a
  // touch (whose pointer leaves again as the finger lifts) keeps it described until a pick is tapped.
  const pointOwned = (id: ColosseumModifierId) => (event: React.PointerEvent) => {
    if (event.pointerType === 'mouse') setPointed({ id, owned: true });
    else update({ inspected: id });
  };
  // Closing drops a choice made among the others, so what Continue sends is always on screen.
  const toggleOthers = () =>
    update({ inspected: null, others: !othersOpen, ...(othersOpen && selectedOther ? { choice: null } : {}) });

  const pickDetail = (id: ColosseumModifierId, tier: number) => {
    const from = ownedTier(id);
    return (
      <>
        <ModifierName id={id} tier={tier} className="colosseum-intermission__detail-name" />{' '}
        {colosseumTierText(id, tier)}
        {from > 0 && <span className="colosseum-intermission__from"> Up from {colosseumModifierLabel(id, from)}.</span>}
      </>
    );
  };
  const pointedPick = pointed && !pointed.owned ? choosable.find((choice) => choice.id === pointed.id) : undefined;
  const pointedOwned = pointed?.owned ? owned.find((modifier) => modifier.id === pointed.id) : undefined;
  const inspectedOwned = owned.find((modifier) => modifier.id === draft.inspected);
  const describedOwned = pointedOwned ?? (pointedPick ? undefined : inspectedOwned);
  const ownedDetail = (modifier: ColosseumOwnedModifier) => (
    <>
      <ModifierName id={modifier.id} tier={modifier.tier} className="colosseum-intermission__detail-name" />{' '}
      {colosseumTierText(modifier.id, modifier.tier)}
      <span className="colosseum-intermission__from"> {ownedSourceText(modifier)}</span>
    </>
  );
  const detail = pointedPick ? (
    pickDetail(pointedPick.id, pointedPick.tier)
  ) : describedOwned ? (
    ownedDetail(describedOwned)
  ) : selectedChoice ? (
    pickDetail(selectedChoice.id, selectedChoice.tier)
  ) : (
    <span className="colosseum-intermission__prompt">
      {mobileLayout ? 'Tap a modifier to see what it does.' : 'Point at a modifier to read it; click to choose.'}
    </span>
  );

  return (
    <section
      className={`colosseum-intermission ${layout}${placed}${pinFooter ? ' colosseum-intermission--pin-foot' : ''}`}
      style={placement}
      aria-label={label}
      onMouseDown={keepFocusOff}
    >
      <header className="colosseum-intermission__head">
        <div className="colosseum-intermission__heading">
          <h2>Wave {nextWave}</h2> <span className="colosseum-intermission__context">{context}</span>
        </div>
        {!mobileLayout && hideButton}
      </header>

      {/* Everything under the header is one scroller, so the panel never outgrows the height it is
          given (the Fixed client's short scene, the band between a short phone's minimap and its
          chrome): nothing below it has a minimum the box cannot hold. Where it fits, nothing scrolls.
          Where there is room the footer stays pinned to the scroller's foot; a short phone's sheet
          scrolls it with the rest, so the tiles are never squeezed out by it. */}
      <div className="colosseum-intermission__scroll">
        <div className={`colosseum-intermission__offer${others.length > 0 ? ' has-others' : ''}`}>
          {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would restyle the row; the group only names the options. */}
          <div className="colosseum-intermission__tiles" role="group" aria-label="Modifiers on offer">
            {offer.options.map(({ id, tier }) => (
              <button
                key={id}
                type="button"
                tabIndex={-1}
                className={`colosseum-tile${selected === id ? ' is-selected' : ''}`}
                aria-pressed={selected === id}
                aria-label={colosseumModifierLabel(id, tier)}
                disabled={pending}
                onPointerEnter={point({ id, owned: false }, true)}
                onPointerLeave={unpoint}
                onClick={() => choose(id)}
              >
                <span className="colosseum-tile__icon" aria-hidden="true">
                  <ModifierIcon id={id} box={mobileLayout ? MOBILE_TILE_ICON_BOX : TILE_ICON_BOX} />
                </span>
                <ModifierName id={id} tier={tier} className="colosseum-tile__name" />
              </button>
            ))}
          </div>
          {others.length > 0 && (
            <button
              type="button"
              tabIndex={-1}
              className="colosseum-tile colosseum-tile--others"
              aria-label="Choose another modifier"
              aria-expanded={othersOpen}
              aria-controls={othersId}
              disabled={pending}
              onClick={toggleOthers}
            >
              <span className="colosseum-tile__count">+{others.length}</span>
              <span className="colosseum-tile__more">more</span>
            </button>
          )}
        </div>
        {othersOpen && (
          // Opened below the fold of a short panel, it scrolls into view.
          // biome-ignore lint/a11y/useSemanticElements: a fieldset would restyle the row; the group only names the picks.
          <div
            id={othersId}
            ref={revealInScroller}
            className="colosseum-intermission__others"
            role="group"
            aria-label="Other modifiers"
          >
            {others.map(({ id, tier }) => {
              const { numeral } = colosseumModifierParts(id, tier);
              return (
                <button
                  key={id}
                  type="button"
                  tabIndex={-1}
                  className={`colosseum-chip colosseum-chip--pick${selected === id ? ' is-selected' : ''}`}
                  aria-pressed={selected === id}
                  aria-label={colosseumModifierLabel(id, tier)}
                  disabled={pending}
                  onPointerEnter={point({ id, owned: false }, true)}
                  onPointerLeave={unpoint}
                  onClick={() => choose(id)}
                >
                  <span className="colosseum-chip__icon" aria-hidden="true">
                    <ModifierIcon id={id} box={CHIP_ICON_BOX} />
                  </span>
                  {numeral && <span aria-hidden="true">{numeral}</span>}
                </button>
              );
            })}
          </div>
        )}

        {/* The line holds the tallest description it can show, so pointing from one pick to another
          never moves Continue: every candidate is laid out in the same cell, and only one shows. */}
        <div className="colosseum-intermission__detail">
          <p className="colosseum-intermission__detail-text" aria-live="polite">
            {detail}
          </p>
          {choosable.map(({ id, tier }) => (
            <p key={id} className="colosseum-intermission__detail-text is-sizer" aria-hidden="true">
              {pickDetail(id, tier)}
            </p>
          ))}
          {owned.map((modifier) => (
            <p key={`owned-${modifier.id}`} className="colosseum-intermission__detail-text is-sizer" aria-hidden="true">
              {ownedDetail(modifier)}
            </p>
          ))}
        </div>

        <footer className="colosseum-intermission__foot">
          {mobileLayout && hideButton}
          {owned.length > 0 ? (
            <div className="colosseum-intermission__owned">
              <span className="colosseum-intermission__owned-label" aria-hidden="true">
                Owned
              </span>
              <ul aria-label="Owned modifiers">
                {owned.map((modifier) => {
                  const { numeral } = colosseumModifierParts(modifier.id, modifier.tier);
                  return (
                    <li
                      key={modifier.id}
                      className={`colosseum-owned${describedOwned?.id === modifier.id ? ' is-described' : ''}`}
                      aria-label={ownedDescription(modifier)}
                      onPointerEnter={pointOwned(modifier.id)}
                      onPointerLeave={unpoint}
                    >
                      <span className="colosseum-owned__icon" aria-hidden="true">
                        <ModifierIcon id={modifier.id} box={CHIP_ICON_BOX} />
                      </span>
                      {numeral && <span aria-hidden="true">{numeral}</span>}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <p className="colosseum-intermission__owned colosseum-intermission__none">No modifiers yet</p>
          )}
          {continueButton}
        </footer>
      </div>
    </section>
  );
};
