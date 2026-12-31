import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { PRAYER_GRID } from '../../components/GamePanel/prayerFilterUtils';
import { LauncherIcon } from '../../components/launcher/launcherIcons';
import { PixelSprite } from '../../components/PixelSprite';
import { CloseButton } from '../../components/ui/CloseButton';
import { HoverHintButton } from '../../components/ui/HoverHintControl';
import { MOBILE_UI_ATTRIBUTE } from '../../components/ui/mobileSheet';
import { OsrsButton } from '../../components/ui/OsrsButton';
import { OsrsToggle } from '../../components/ui/OsrsToggle';
import { ESC_PRIORITY, useEscapeLayer } from '../../hooks/useEscapeLayer';
import type { GamePanelTab } from '../../hooks/useGamePanelShortcuts';
import { PRAYER, TAB_ICONS } from '../../resourcePack';
import type { TrainingControls } from '../session';

export type { AuthoringControls, TrainingControls } from '../session';

import type {
  HoldView,
  MissHelp,
  PracticeOffer,
  ResultReceipt,
  SkippedBeatView,
  TrainingSessionView,
} from '../sessionView';
import { CountBar, CycleBar } from './CycleBar';
import { LapCheck } from './LapCheck';
import { SignKeyButton } from './LapKey';
import { LapLine } from './LapLine';
import { BackToRun, DrillCompletion, MatchingExampleKey, MissNextStep, Results, receiptTitle } from './Results';
import { PlayerGlyph, StripGlyphIcon } from './stripGlyphs';
import {
  assistedTag,
  beatCount,
  cycleVerdict,
  drillDetail,
  HELP_LABELS,
  heldSkip,
  helpOrder,
  holdWrong,
  missLine,
  railNote,
  runningLabel,
  showsTrack,
  stripMessage,
  syncNote,
  variationLabel,
  watchCue,
} from './stripModel';
import { TrainingChevron } from './TrainingChevron';
import { StudySteps, Transport } from './Transport';
import { useCueDock } from './useCueDock';
import './TrainingStrip.css';

// Recording a take (development builds only). The leading `import.meta.env.DEV` makes a production
// build drop both, and with them the module and its stylesheet (see src/main.tsx's debug tools).
const AuthoringOptions = import.meta.env.DEV
  ? lazy(() => import('./TrainingAuthoring').then((module) => ({ default: module.AuthoringOptions })))
  : null;
const AuthoringBar = import.meta.env.DEV
  ? lazy(() => import('./TrainingAuthoring').then((module) => ({ default: module.AuthoringBar })))
  : null;

export interface TrainingStripProps {
  view: TrainingSessionView;
  controls: TrainingControls;
  openTab?: GamePanelTab;
  onLessons: () => void;
  onSignKeyChange?: (open: boolean) => void;
  onSaveReplay?: () => void;
  authorTools?: boolean;
  offersFor?: (miss: MissHelp) => readonly PracticeOffer[];
  /** Opens the chooser on a result's next lesson; the run goes on until something is started there. */
  onOpenLesson?: (techId: string) => void;
  /**
   * Goes to the practice a miss offers: the chooser on a listed lesson, as {@link onOpenLesson}; an unlisted
   * one (`PracticeOffer.unlisted`) has no page to open and starts.
   */
  onPractice?: (offer: PracticeOffer) => void;
  /** This lesson is practice a miss offered: the run it was offered in, and how to go back to it. */
  wayBack?: {
    readonly techId: string;
    readonly title: string;
    /** The setup and mode it goes back to ("West wall · Drill"). */
    readonly detail: string;
    /** Its few words on the top row. */
    readonly label: string;
    readonly open: () => void;
  };
  destinations?: { fightName: string; returnLabel: string; onReturn: () => void };
}

const MODE_HINTS = {
  watch: 'See it done.',
  guided: 'Pauses for your clicks.',
};

const PRACTICE_RULE = 'Guided pauses for your clicks. Drill runs without pauses.';

/** Whether the app is in its Mobile layout (`data-mobile-ui` on the root), followed live. */
function useMobileLayout(): boolean {
  const read = () => typeof document !== 'undefined' && document.documentElement.hasAttribute(MOBILE_UI_ATTRIBUTE);
  const [mobile, setMobile] = useState(read);
  useEffect(() => {
    const root = document.documentElement;
    const observer = new MutationObserver(() => setMobile(root.hasAttribute(MOBILE_UI_ATTRIBUTE)));
    observer.observe(root, { attributes: true, attributeFilter: [MOBILE_UI_ATTRIBUTE] });
    setMobile(root.hasAttribute(MOBILE_UI_ATTRIBUTE));
    return () => observer.disconnect();
  }, []);
  return mobile;
}

function SkipMark({ kind }: { readonly kind: SkippedBeatView['kind'] }) {
  return <StripGlyphIcon glyph={kind === 'satisfied' ? 'check' : 'info'} />;
}

/** All readings share one grid cell. Include the first-practice rule when sizing the ending
 * even on a replay, so seeing it once never moves the transport. */
export function WatchCue({
  view,
  cue,
  onMark,
  rule,
  showVariation = true,
}: {
  view: TrainingSessionView;
  cue: ReturnType<typeof watchCue>;
  onMark: (index: number, frame: number) => void;
  rule: boolean;
  showVariation?: boolean;
}) {
  const variation = showVariation && variationLabel(view);
  const count = beatCount(view);
  const study = view.watch?.study;
  const lap = view.lap;
  // A lap can enter the next part during setup, before the cast that its mark seeks to.
  const selected =
    lap && study
      ? study.marks.findIndex(
          (mark) =>
            lap.current !== null &&
            mark.tag === lap.parts[lap.current].label &&
            mark.repeat === (lap.state === 'repeat'),
        )
      : cue.current;
  const steps = study && <StudySteps study={study} selected={selected} onMark={onMark} />;
  if (lap) {
    return (
      <LapLine lap={lap} steps={steps}>
        {cue.active.key === 'overview' ? null : (
          <>
            {cue.active.text}
            {rule && <small className="ts-practice-rule"> {PRACTICE_RULE}</small>}
          </>
        )}
      </LapLine>
    );
  }
  return (
    <header className="ts-identity ts-watch-cue">
      <div className="ts-watch-title">
        <h2 className="ts-lesson-title">{view.title}</h2>
        {variation && <small data-testid="training-variation">{variation}</small>}
      </div>
      {steps}
      {view.check && <LapCheck check={view.check} />}
      {count && <CountBar {...count} running={cue.state === 'playing'} tickMs={view.tickMs} />}
      <div className="ts-observation">
        {cue.readings.map(({ key, lead, text }) => (
          <p key={key} aria-hidden={key !== cue.active.key}>
            {lead && <b>{lead}</b>}
            {text}
            {key === 'ending' && view.practiceRuleDue && (
              <small className="ts-practice-rule" aria-hidden={!rule}>
                {PRACTICE_RULE}
              </small>
            )}
          </p>
        ))}
      </div>
    </header>
  );
}

const PLAYBACK = {
  opening: ['Play', 'play'],
  playing: ['Pause', 'pause'],
  paused: ['Resume', 'play'],
  ended: ['Replay', 'restart'],
} as const;

export function WatchActions({
  view,
  state,
  controls,
  run,
  preferred,
  openPaused,
}: {
  view: { actions: Pick<TrainingSessionView['actions'], 'guided' | 'solo'> };
  controls: Pick<TrainingControls, 'pause' | 'watch' | 'startGuided' | 'startDrill'>;
  preferred?: 'watch' | 'guided' | 'drill';
  /** Over a protected activity the chooser must ask before it can restore the held frame. */
  openPaused?: () => void;
  state: keyof typeof PLAYBACK;
  run: (action: () => void) => void;
}) {
  const [label, glyph] = PLAYBACK[state];
  const primary = (state === 'opening' && preferred) || (state === 'ended' && view.actions.guided ? 'guided' : 'watch');
  return (
    <fieldset className="ts-watch-actions" aria-label="Lesson mode">
      <OsrsButton
        variant={primary === 'watch' ? 'primary' : 'default'}
        onClick={() => run(openPaused ?? (state === 'playing' ? controls.pause : controls.watch))}
      >
        {openPaused ? (
          'Open paused example'
        ) : (
          <>
            <span>
              <PlayerGlyph glyph={glyph} />
              {label}
            </span>
            <small aria-hidden="true">Example</small>
          </>
        )}
      </OsrsButton>
      <OsrsButton
        variant={primary === 'guided' ? 'primary' : 'default'}
        disabled={!view.actions.guided}
        onClick={() => run(controls.startGuided)}
      >
        Guided
        <small aria-hidden="true">Pauses for clicks</small>
      </OsrsButton>
      <OsrsButton
        variant={primary === 'drill' ? 'primary' : 'default'}
        disabled={!view.actions.solo}
        onClick={() => run(controls.startDrill)}
      >
        Drill
        <small aria-hidden="true">Full speed</small>
      </OsrsButton>
    </fieldset>
  );
}

/** Where a hold's target is: the game tab that has it, its name there and its icon. */
function targetControl(target: HoldView['target']) {
  if (target?.kind === 'attack-style') {
    const src = target.icon === undefined ? TAB_ICONS.combat : `/assets/ui/combat-styles/${target.icon}`;
    return { tab: 'combat', tabName: 'Combat', tabIcon: TAB_ICONS.combat, label: target.name, src } as const;
  }
  if (target?.kind !== 'prayer') return null;
  const slot = PRAYER_GRID.find((s) => s.prayer === target.prayer || s.upgrade?.prayer === target.prayer);
  const prayer = slot?.prayer === target.prayer ? slot : slot?.upgrade;
  if (!prayer) return null;
  const src = PRAYER.icon(prayer.icon);
  return { tab: 'prayer', tabName: 'Prayer', tabIcon: TAB_ICONS.prayer, label: prayer.label, src } as const;
}

/** Identify the next real control, never a second way to press it. */
function targetInstruction(target: HoldView['target'], openTab?: GamePanelTab) {
  const control = targetControl(target);
  if (control === null) return null;
  const open = openTab === control.tab;
  return (
    <span className="ts-target">
      <span aria-hidden="true">
        <PixelSprite src={open ? control.src : control.tabIcon} style={{ maxWidth: 26, maxHeight: 26 }} />
      </span>
      {open ? `Click ${control.label}.` : `Click the ${control.tabName} tab.`}
    </span>
  );
}

/**
 * A held beat's steps, inline after its lead: done ones checked, the one it waits for numbered in the
 * accent. The part of the beat that needed no answer (`skipped`) leads them, with why.
 */
function HoldSteps({
  steps,
  skipped,
  instruction,
}: {
  readonly steps: HoldView['steps'];
  readonly skipped: SkippedBeatView | null;
  readonly instruction: ReturnType<typeof targetInstruction>;
}) {
  const next = steps.findIndex((step) => !step.done);
  const first = skipped === null ? 1 : 2;
  return (
    <span className="ts-steps">
      {skipped !== null && (
        <span className="ts-step" data-state="skipped" data-kind={skipped.kind}>
          <span className="ts-step__mark" aria-hidden="true">
            <SkipMark kind={skipped.kind} />
          </span>
          <span className="ts-step__text">{skipped.reason}</span>
        </span>
      )}
      {steps.map((step, index) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: a beat's steps are fixed for the hold, in order.
          key={index}
          className="ts-step"
          data-state={step.done ? 'done' : index === next ? 'next' : 'later'}
        >
          <span className="ts-step__mark" aria-hidden="true">
            {step.done ? <StripGlyphIcon glyph="check" /> : first + index}
          </span>
          <span className="ts-step__text">
            {index === next && instruction ? instruction : step.text}
            {step.done ? <span className="ts-sr"> (done)</span> : null}
          </span>
        </span>
      ))}
    </span>
  );
}

/** The session rail stays anchored; decisions appear only when the clock is waiting.
 * The opened reader holds its receipt object, never a moving index in the session buffer. Its open page
 * and unread ending are one session's (receipt ids start again in the next): key it by the session. */
export function TrainingStrip({
  view,
  controls,
  openTab,
  onLessons,
  onSignKeyChange,
  onSaveReplay,
  authorTools,
  offersFor,
  onPractice,
  onOpenLesson,
  wayBack,
  destinations,
}: TrainingStripProps) {
  const mobile = useMobileLayout();
  const ref = useRef<HTMLElement>(null);
  useCueDock(ref, mobile);
  const [page, setPage] = useState<'aids' | 'recorder' | ResultReceipt | null>(null);
  const [inspectedEnding, setInspectedEnding] = useState(0);
  const [pendingEnding, setPendingEnding] = useState<ResultReceipt | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [selectedMark, setSelectedMark] = useState<number | null>(null);
  const [authorWorld, setAuthorWorld] = useState(0);
  const latest = view.receipts.at(-1);
  // Retain the unread flag even if its receipt ages out of the rolling results window.
  useEffect(() => {
    const receipt = [...view.receipts].reverse().find((r) => r.ending !== null);
    if (receipt) setPendingEnding(receipt);
  }, [view.receipts]);
  const ending = pendingEnding && pendingEnding.id > inspectedEnding ? pendingEnding : null;
  function select(r: ResultReceipt) {
    setPage(r);
    if (r.ending) setInspectedEnding((id) => Math.max(id, r.id));
  }
  const closePage = useCallback(() => setPage(null), []);
  useEscapeLayer(ESC_PRIORITY.LAUNCHER_MENU, page !== null, () => {
    if (ref.current?.hidden) return false;
    closePage();
  });
  const { phase, mode, actions, transport } = view;
  const aidsOpen = page === 'aids';
  const authoringView = view.authoring ?? null;
  const authoring =
    import.meta.env.DEV && authorTools && !mobile && authoringView && controls.authoring
      ? { authoring: authoringView, controls: controls.authoring }
      : null;
  const assist = assistedTag(view);
  const sync = syncNote(view);
  const variation = variationLabel(view);
  const hold = phase === 'holding' ? view.guided?.hold : null;
  // What Guided asks for while the fight runs on. A hold replaces it.
  const flow = phase === 'live' ? view.guided?.flow : null;
  const skipped = heldSkip(view);
  const steps = hold && (skipped || hold.steps.length > 1) ? hold.steps : null;
  const instruction = targetInstruction(hold?.target, openTab);
  const tip = hold?.tip ?? (instruction && !steps ? hold?.prompt : null);
  const wrong = holdWrong(view);
  const guidedDone = mode === 'guided' && (view.guided?.playedThrough || view.guided?.state === 'done');
  // A reminder's advice, or what Guided says between decisions, in the line an issue takes.
  const miss = missLine(view);
  const note = railNote(view);
  const finished = !!transport?.ended && !transport.playing;
  const heldReview = mode === 'review' ? view.reviewReturn : null;
  const watching = mode === 'watch' && transport ? watchCue(view, selectedMark) : null;
  const study = view.watch?.study ?? null;
  const ready = phase === 'ready' && !guidedDone;
  const isDrill = mode === 'solo';
  const hints = { ...MODE_HINTS, solo: drillDetail(view.drillRepeats) };
  const end = view.attemptEnd;
  // Until the player fights on, the end is the attempt's own, its recording too.
  const scored = end && !end.continued ? end : null;
  const running = runningLabel(view);
  // A later interruption or an ending with no judgment is not another copy of the last verdict.
  const settled = latest ?? view.latestJudged;
  const completion =
    !end &&
    isDrill &&
    phase === 'verdict' &&
    settled?.mode === 'solo' &&
    (settled.outcome === 'clean' || settled.outcome === 'miss')
      ? settled
      : null;
  // The progress flag stays true during Guided, aided Drills and replays. Keep the
  // notice up for the first transition only, not each time the lesson re-arms.
  const practiceTransition =
    !!view.practiceRuleDue &&
    (watching?.active.key === 'ending' ||
      ((isDrill || mode === 'guided') && (ready || phase === 'preparing') && !latest));
  const [notice, setNotice] = useState<'new' | 'showing' | 'seen'>('new');
  useEffect(() => {
    if (practiceTransition && notice === 'new') setNotice('showing');
    if (!practiceTransition && notice === 'showing') setNotice('seen');
  }, [practiceTransition, notice]);
  const showRule = practiceTransition && notice !== 'seen';
  const repeat =
    isDrill && view.drillRepeats && (phase === 'live' || phase === 'verdict' || (phase === 'preparing' && !!latest));
  function command(text: string, run: () => void, enabled: boolean, primary = false) {
    if (!enabled) return null;
    const onClick = () => {
      closePage();
      run();
    };
    return primary ? (
      <OsrsButton variant="primary" onClick={onClick}>
        <StripGlyphIcon glyph="play" />
        {text}
      </OsrsButton>
    ) : (
      <button type="button" tabIndex={-1} className="ts-action-key" onClick={onClick}>
        {text}
      </button>
    );
  }
  const modes = [
    ['watch', 'Watch', controls.watch, actions.watch],
    ['guided', 'Guided', controls.startGuided, actions.guided],
    ['solo', 'Drill', controls.startDrill, actions.solo],
  ] as const;
  const actionsRow =
    phase === 'error'
      ? command('Retry', actions.restart ? controls.restart : controls.solo, actions.restart || actions.solo, true)
      : mode === 'review' && !heldReview && finished
        ? command('Replay miss', controls.play, true)
        : null;
  const issue =
    phase === 'error' ||
    (phase === 'preparing' && !repeat && !note) ||
    (isDrill && phase === 'verdict' && !view.ending && !note) ||
    end
      ? stripMessage(view)
      : note;
  // An open unit need not have a receipt yet. Never attach a later slip to the first slip's replay.
  const liveAnchor =
    view.missed &&
    view.review &&
    view.review.tick === view.missed.tick &&
    view.review.sectionId === view.missed.sectionId &&
    view.review.cycle === view.missed.cycle &&
    view.review.reason === view.missed.reason;
  const reviewMiss = miss && phase === 'live' && actions.review && liveAnchor;
  const offerDrill = (guidedDone || (mode === 'review' && !heldReview && finished)) && actions.solo;
  const endingText = view.ending ?? ending?.ending;
  // A miss shown without its result's card: one the fight goes on from, or that ended a scored attempt.
  const missed = scored
    ? !guidedDone && settled?.outcome === 'miss' && settled
    : miss && phase === 'live' && view.missed?.help;
  const reviewed = mode === 'review' ? view.receipts.find((r) => r.id === view.reviewableReceipt) : undefined;
  const reader = typeof page === 'object' && page !== null ? page : null;
  const readTarget = ending ?? view.latestJudged ?? latest;
  // Once the practice is done, going back is the page's main action rather than a link over it.
  const done = reader
    ? isDrill && reader.outcome === 'clean' && view.latestJudged?.id === reader.id
    : !page && (completion?.outcome === 'clean' || !!scored?.passed || (guidedDone && actions.solo));
  const backLink = wayBack && !done ? wayBack : undefined;
  const resultLabel = ending
    ? 'Phase ended, open results'
    : readTarget?.outcome
      ? `Results, ${readTarget.outcome}`
      : 'Results';
  const recorderOpen = !!authoring && page === 'recorder';
  const count = beatCount(view);
  const lap = mode !== 'review' && !guidedDone && !completion && phase !== 'error' ? view.lap : null;
  const holdSteps = steps && <HoldSteps steps={steps} skipped={skipped} instruction={instruction} />;
  const flowCue = flow && (
    <p className="ts-message" data-tone="live">
      <b>{flow.now ? 'Now:' : 'Next:'} </b>
      {flow.wrong ?? flow.text}
    </p>
  );
  const issueCue = issue && (
    <p className="ts-message" data-tone={issue.tone}>
      {issue.lead && <b>{issue.lead} </b>}
      {issue.text}
    </p>
  );
  const missTip = miss && view.missed?.tip && <small className="ts-tip">{view.missed.tip}</small>;
  const toolKeys = (
    <>
      {(readTarget || (isDrill && !ready)) && (
        <HoverHintButton
          type="button"
          tabIndex={-1}
          className="ts-result-key"
          aria-label={resultLabel}
          aria-expanded={!!reader}
          disabled={!readTarget}
          onClick={() => (reader ? closePage() : readTarget && select(readTarget))}
        >
          <span data-outcome={ending ? 'ending' : readTarget?.outcome}>
            <StripGlyphIcon glyph="results" />
          </span>
          <span className="ts-tool-label">Results</span>
        </HoverHintButton>
      )}
      <HoverHintButton
        type="button"
        tabIndex={-1}
        className="ts-text-btn ts-aids-key"
        aria-label="Visual aids"
        aria-expanded={aidsOpen}
        onClick={() => setPage(aidsOpen ? null : 'aids')}
      >
        <LauncherIcon glyph="modifiers" />
        <span className="ts-tool-label">Visual aids</span>
      </HoverHintButton>
    </>
  );
  return (
    <section
      ref={ref}
      className="training-strip"
      data-mode={mode}
      data-phase={phase}
      data-watch={watching?.state}
      data-layout={mobile ? 'mobile' : 'desktop'}
      data-lap={!!lap || undefined}
      data-page={reader ? 'results' : aidsOpen ? 'aids' : recorderOpen ? 'recorder' : undefined}
      data-authoring={authoring?.authoring.state === 'recording' ? 'recording' : undefined}
      aria-label={`Lesson: ${view.title}`}
      onMouseDown={(e) => {
        if ((e.target as Element).closest('button,[role="slider"]')) e.preventDefault();
      }}
    >
      <nav className="ts-session-nav" aria-label="Lesson navigation">
        <HoverHintButton
          type="button"
          tabIndex={-1}
          className="ts-text-btn ts-lessons"
          aria-label="Lessons"
          hint={`Change lesson: ${view.title}`}
          onClick={onLessons}
        >
          <span className="ts-lessons__label">
            <TrainingChevron back /> Lessons
          </span>
          <span className="ts-lessons__title">{view.title}</span>
          <svg
            className="ts-lessons__arrow"
            width="9"
            height="6"
            viewBox="0 0 9 6"
            aria-hidden="true"
            focusable="false"
          >
            <path fill="currentColor" d="M0 0h2v1h1v1h1v1h1V2h1V1h1V0h2v2H8v1H7v1H6v1H5v1H4V5H3V4H2V3H1V2H0z" />
          </svg>
        </HoverHintButton>
        {backLink && (
          <HoverHintButton
            type="button"
            tabIndex={-1}
            className="ts-text-btn ts-back"
            aria-label={backLink.label}
            hint={`${backLink.title} · ${backLink.detail}`}
            onClick={backLink.open}
          >
            {backLink.label}
          </HoverHintButton>
        )}
        {lap && <SignKeyButton lap={lap} onSignKeyChange={onSignKeyChange} />}
        {authoring && (
          <button
            type="button"
            tabIndex={-1}
            className="ts-text-btn"
            aria-expanded={recorderOpen}
            onClick={() => setPage(recorderOpen ? null : 'recorder')}
          >
            Recorder
          </button>
        )}
        {watching && <div className="ts-tools">{toolKeys}</div>}
        {!watching &&
          !completion &&
          (actions.restart || transport) &&
          !view.awaitsRestart &&
          !ready &&
          (!finished || heldReview) &&
          phase !== 'error' && (
            <HoverHintButton
              type="button"
              tabIndex={-1}
              className={lap ? 'ts-text-btn ts-restart-key' : 'ts-icon-btn ts-restart-key'}
              aria-label={transport ? 'Play from the start' : 'Restart'}
              onClick={() => {
                closePage();
                if (transport) controls.replay();
                else controls.restart();
              }}
            >
              {lap ? 'Restart' : <StripGlyphIcon glyph="restart" />}
            </HoverHintButton>
          )}
        <HoverHintButton
          type="button"
          tabIndex={-1}
          className="ts-text-btn ts-exit"
          aria-label="Exit lesson"
          disabled={!actions.exit}
          onClick={controls.exit}
        >
          <span>Exit{!backLink && <span className="ts-exit__context"> lesson</span>}</span>
        </HoverHintButton>
      </nav>
      <div className="ts-content">
        {reader ? (
          <Results
            key={reader.id}
            receipt={reader}
            view={view}
            controls={controls}
            select={select}
            close={closePage}
            offers={offersFor?.(reader)}
            onPractice={onPractice}
            onOpenLesson={onOpenLesson}
            wayBack={wayBack}
            destinations={destinations}
          />
        ) : aidsOpen ? (
          <div className="ts-options" role="dialog" aria-label="Visual aids">
            <div className="ts-page-head">
              <h3>Visual aids</h3>
              <CloseButton tabIndex={-1} aria-label="Close visual aids" onClick={closePage} />
            </div>
            <div className="ts-options__group">
              {helpOrder(view.mode).map((toggle) => (
                // biome-ignore lint/a11y/noLabelWithoutControl: OsrsToggle renders the labelable switch button.
                <label key={toggle} className="ts-options__row">
                  <span>{HELP_LABELS[toggle]}</span>
                  <OsrsToggle
                    tabIndex={-1}
                    checked={view.help[toggle]}
                    accessibleLabel={HELP_LABELS[toggle]}
                    onChange={(on) => controls.setHelp(toggle, on)}
                  />
                </label>
              ))}
              {isDrill && (
                <p className="ts-options__note">
                  Drill results count, even misses, unless you use the ghost or step markers.
                </p>
              )}
              {sync && (
                <p className="ts-options__note">
                  <b>{sync.lead}</b> {sync.text}
                </p>
              )}
            </div>
          </div>
        ) : recorderOpen && AuthoringOptions ? (
          <div role="dialog" aria-label="Recorder">
            <Suspense fallback={null}>
              <AuthoringOptions {...authoring} world={authorWorld} onWorld={setAuthorWorld} onAction={closePage} />
            </Suspense>
          </div>
        ) : watching ? (
          <WatchCue
            view={view}
            cue={watching}
            rule={showRule}
            onMark={(index, frame) => {
              setSelectedMark(index);
              controls.seek(frame);
            }}
          />
        ) : lap ? (
          <>
            <header className="ts-lap-title">
              {showRule ? (
                <small className="ts-practice-rule">{PRACTICE_RULE}</small>
              ) : (
                <>
                  <h2>{view.title}</h2>
                  {reviewMiss ? (
                    command('Review miss', () => controls.review(), true)
                  ) : (
                    <small>{hold ? 'Paused' : (assist ?? running ?? variation)}</small>
                  )}
                </>
              )}
            </header>
            <LapLine lap={lap}>
              {hold ? (
                <>
                  {holdSteps ?? <b>{instruction ?? hold.prompt}</b>}
                  {wrong && <span>{wrong}</span>}
                  {tip && <small>{tip}</small>}
                </>
              ) : (
                (flowCue ??
                (issueCue && (
                  <>
                    {issueCue}
                    {missTip}
                  </>
                )))
              )}
            </LapLine>
          </>
        ) : completion ? (
          <DrillCompletion
            view={view}
            receipt={completion}
            controls={controls}
            offers={offersFor?.(completion)}
            onPractice={onPractice}
            onOpenLesson={onOpenLesson}
            wayBack={wayBack}
            close={closePage}
          />
        ) : (
          <>
            <header
              className={guidedDone ? 'ts-identity ts-completion' : 'ts-identity'}
              key={hold ? stripMessage(view).flashKey : null}
              data-held={!!hold || undefined}
            >
              {hold ? (
                <>
                  <small>Paused</small>
                  {holdSteps ?? <h2>{instruction ?? hold.prompt}</h2>}
                  {wrong && <p>{wrong}</p>}
                  {tip && <small className="ts-tip">{tip}</small>}
                </>
              ) : (
                <>
                  {mode === 'review' && (
                    <small>
                      {finished ? 'Review finished' : 'Review'}
                      {reviewed && ` · ${receiptTitle(reviewed, view.sectionNames)}`}
                    </small>
                  )}
                  {guidedDone ? (
                    <>
                      <h2>{view.title}</h2>
                      <small>Guided finished.</small>
                    </>
                  ) : mode === 'review' && view.review?.evidence ? (
                    <h2>{view.review.evidence}</h2>
                  ) : (
                    <h2 className="ts-lesson-title">{view.title}</h2>
                  )}
                  {repeat && phase !== 'verdict' && <small className="ts-repeat">{running ?? 'Auto-repeat'}</small>}
                  {assist && <small>{assist}</small>}
                  {mode === 'review' && view.review && (!finished || heldReview) && <p>{view.review.reason}</p>}
                  {heldReview && reviewed?.tip && <small className="ts-tip">{reviewed.tip}</small>}
                  {variation && <small data-testid="training-variation">{variation}</small>}
                  {endingText && (isDrill || view.awaitsRestart || (guidedDone && !!view.guided?.handedOver)) && (
                    <p className="ts-ending">
                      {!view.ending && 'Last fight: '}
                      {endingText}
                    </p>
                  )}
                  {flowCue}
                  {issueCue}
                  {scored?.tip && <small className="ts-tip">{scored.tip}</small>}
                  {scored && scored.measures.length > 0 && (
                    <small>{scored.measures.map(({ name, count }) => `${name} ${count}`).join(' · ')}</small>
                  )}
                  {!end && missTip}
                  {missed && (
                    <MissNextStep
                      miss={missed}
                      offers={offersFor?.(missed)}
                      onPractice={onPractice}
                      view={view}
                      controls={controls}
                      close={closePage}
                    />
                  )}
                  {scored?.passed && !guidedDone && wayBack && <BackToRun to={wayBack} />}
                  {end?.fight === 'paused' && <small>Keep fighting for unscored practice.</small>}
                  <div className="ts-verdict-keys">
                    {reviewMiss && command('Review miss', () => controls.review(), true)}
                    {end ? (
                      <>
                        {command('Try again', controls.restart, actions.restart, true)}
                        {controls.keepFighting &&
                          command('Keep fighting', controls.keepFighting, end.fight === 'paused')}
                        {scored &&
                          settled?.outcome === 'miss' &&
                          command('Review miss', () => controls.review(settled.id), controls.canReview(settled.id))}
                        {onSaveReplay && scored && command('Save replay', onSaveReplay, true)}
                        {command('Other lessons', onLessons, true)}
                      </>
                    ) : view.awaitsRestart && !guidedDone ? (
                      command('Play again', controls.restart, actions.restart, true)
                    ) : (
                      repeat && phase === 'verdict' && <small className="ts-rearm">Next attempt starts soon.</small>
                    )}
                  </div>
                  {phase === 'error' && view.error?.detail && (
                    <>
                      <button
                        type="button"
                        tabIndex={-1}
                        className="ts-action-key"
                        aria-expanded={detailsOpen}
                        onClick={() => setDetailsOpen(!detailsOpen)}
                      >
                        Details
                      </button>
                      {detailsOpen && <pre className="ts-detail">{view.error.detail}</pre>}
                    </>
                  )}
                </>
              )}
            </header>
            {mode === 'review' && view.lap && <LapLine lap={view.lap} />}
            {view.check && <LapCheck check={view.check} />}
            {count && view.help.rhythmBar && showsTrack(view) && (
              <CountBar {...count} running={phase === 'live'} tickMs={view.tickMs} />
            )}
            {view.cycle && !count && view.help.rhythmBar && showsTrack(view) && (
              <div className="ts-rhythm">
                <CycleBar
                  cycle={view.cycle}
                  prompt={view.prompt}
                  verdict={cycleVerdict(view, view.cycle)}
                  running={phase === 'live'}
                  tickMs={view.tickMs}
                />
              </div>
            )}
            {offerDrill && (
              <div className="ts-next">
                {guidedDone && wayBack && <BackToRun to={wayBack} />}
                <button
                  type="button"
                  tabIndex={-1}
                  className={guidedDone && wayBack ? 'ts-text-btn' : 'ts-action-key ts-forward'}
                  onClick={() => controls.startDrill()}
                >
                  {mode === 'review' ? 'Back to Drill' : wayBack ? 'Drill this step' : 'Start Drill'}
                  {!(guidedDone && wayBack) && <TrainingChevron />}
                </button>
                {guidedDone && view.awaitsRestart && !end && command('Play again', controls.restart, actions.restart)}
              </div>
            )}
            {actionsRow && <div className="ts-actions">{actionsRow}</div>}
            {showRule && <small className="ts-practice-rule">{PRACTICE_RULE}</small>}
            {AuthoringBar && authoring && authoring.authoring.state !== 'idle' && (
              <Suspense fallback={null}>
                <AuthoringBar {...authoring} optionsOpen={false} world={authorWorld} />
              </Suspense>
            )}
          </>
        )}
      </div>
      {!page && heldReview && (
        <div className="ts-next">
          <MatchingExampleKey miss={reviewed} view={view} controls={controls} close={closePage} />
          <button type="button" tabIndex={-1} className="ts-action-key" onClick={() => controls.closeReview()}>
            <TrainingChevron back />
            {heldReview.mode === 'watch'
              ? 'Back to example'
              : heldReview.mode === 'guided'
                ? 'Back to Guided'
                : `Back to attempt ${heldReview.attempt}`}
          </button>
        </div>
      )}
      {!page && watching && transport && (
        <Transport transport={transport} controls={controls} watch={{ study, inspect: setSelectedMark }} />
      )}
      {!page && transport && !watching && (!finished || heldReview) && (
        <Transport transport={transport} controls={controls} />
      )}
      {watching ? (
        <WatchActions
          view={view}
          state={watching.state}
          controls={controls}
          run={(action) => {
            setSelectedMark(null);
            closePage();
            action();
          }}
        />
      ) : (
        <footer className="ts-rail ts-tools">
          <fieldset className="ts-mode-switch" aria-label="Lesson mode">
            {modes.map(([key, label, run, enabled]) => {
              const selected = mode === key && !ready && !guidedDone;
              return (
                <HoverHintButton
                  key={key}
                  type="button"
                  tabIndex={-1}
                  aria-pressed={selected}
                  aria-label={label}
                  hint={hints[key]}
                  disabled={!enabled || selected}
                  onClick={() => {
                    closePage();
                    run();
                  }}
                >
                  {label}
                </HoverHintButton>
              );
            })}
          </fieldset>
          {toolKeys}
        </footer>
      )}
    </section>
  );
}
