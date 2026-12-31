import { useState } from 'react';
import { CloseButton } from '../../components/ui/CloseButton';
import {
  cycleName,
  type MissHelp,
  type PracticeOffer,
  type ResultReceipt,
  type TrainingSessionView,
} from '../sessionView';
import { reminderTotals, reportModel, runningLabel, unrecordedReason } from './stripModel';
import { TrainingChevron } from './TrainingChevron';
import type { TrainingStripProps } from './TrainingStrip';

export function receiptTitle(r: ResultReceipt, names: TrainingSessionView['sectionNames']): string {
  if (r.sectionId !== null && r.cycle !== null) return cycleName(names, r.sectionId, r.cycle) ?? `Cycle ${r.cycle}`;
  return r.unit === null ? (r.ending ? 'Fight ending' : 'Attempt') : `Attempt ${r.unit}`;
}

const OUTCOME = { clean: 'Clean', miss: 'Miss', interrupted: 'Interrupted' } as const;

type ResultProps = Pick<TrainingStripProps, 'view' | 'controls' | 'onOpenLesson' | 'wayBack'> & {
  receipt: ResultReceipt;
  close: () => void;
};

/** The way back to the run a miss was made in, once the practice it offered is done. */
export function BackToRun({ to }: { to: NonNullable<TrainingStripProps['wayBack']> }) {
  return (
    <button type="button" tabIndex={-1} className="ts-action-key ts-forward" onClick={to.open}>
      <span>
        Back to: {to.title}
        <small>{to.detail}</small>
      </span>
      <TrainingChevron />
    </button>
  );
}

/** Opens the example of the case a miss was, held at its start. Nothing while the case is not known. */
export function MatchingExampleKey({
  miss,
  view,
  controls,
  close,
}: Pick<ResultProps, 'view' | 'controls' | 'close'> & { miss?: MissHelp | null }) {
  const matching = miss?.matching;
  if (!matching || !view.actions.watch) return null;
  return (
    <button
      type="button"
      tabIndex={-1}
      className="ts-action-key ts-forward"
      onClick={() => {
        close();
        controls.openExample(matching.variation);
      }}
    >
      {matching.recovery ? 'Show how to recover' : 'Show this case done right'}
      <TrainingChevron />
    </button>
  );
}

/**
 * The one next step on a miss itself: the example of the way back in a recovery lesson, otherwise the one
 * lesson that practices what was missed, and either where the other is not to be had. Several lessons are a
 * choice, which stays in Results with whatever is not shown here.
 */
export function MissNextStep({
  offers,
  onPractice,
  ...props
}: Parameters<typeof MatchingExampleKey>[0] &
  Pick<TrainingStripProps, 'onPractice'> & { offers?: readonly PracticeOffer[] }) {
  const example = props.view.actions.watch ? props.miss?.matching : undefined;
  const offer = offers?.length === 1 ? offers[0] : undefined;
  if (!offer || !onPractice || example?.recovery) return <MatchingExampleKey {...props} />;
  return (
    <button type="button" tabIndex={-1} className="ts-action-key ts-forward" onClick={() => onPractice(offer)}>
      Practice: {offer.title}
      <TrainingChevron />
    </button>
  );
}

function resultLine(receipt: ResultReceipt, view: TrainingSessionView) {
  return `${receiptTitle(receipt, view.sectionNames)} ${receipt.outcome === 'miss' ? 'missed' : 'clean'}.`;
}

/** The same receipt can be read at the verdict or later, once a retry has started.
 * Only the latest judgment drives practice actions. Review always targets an exact receipt. */
function ResultActions({
  receipt,
  controls,
  view,
  onOpenLesson,
  wayBack,
  close,
  completion = false,
}: ResultProps & { completion?: boolean }) {
  const current = completion || (view.mode === 'solo' && view.latestJudged?.id === receipt.id);
  const review =
    receipt.outcome === 'miss' &&
    view.mode !== 'review' &&
    view.actions.review &&
    view.reviewableReceipt === receipt.id &&
    controls.canReview(receipt.id);
  const clean = receipt.outcome === 'clean';
  const back = current && clean ? wayBack : undefined;
  const following = current && clean && !receipt.assisted && onOpenLesson && !(back && completion) ? view.next : null;
  const next = following?.techId === back?.techId ? null : following;
  const retry = current && view.actions.restart && (completion || receipt.assisted || view.phase === 'verdict');
  const canRestore = receipt.aids?.ghost || receipt.aids?.stepMarkers;
  const withAids = receipt.assisted && (view.help.ghost || view.help.drillStepMarkers || canRestore);
  function restart() {
    close();
    if (receipt.assisted && !view.help.ghost && !view.help.drillStepMarkers) {
      if (receipt.aids?.ghost) controls.setHelp('ghost', true);
      if (receipt.aids?.stepMarkers) controls.setHelp('drillStepMarkers', true);
    }
    controls.restart();
  }
  // On the miss itself the next step is chosen by MissNextStep.
  const example = !completion && receipt.outcome === 'miss' && receipt.matching && view.actions.watch;
  if (!review && !next && !retry && !back && !example) return null;
  const retryButton = retry && (
    <button
      type="button"
      tabIndex={-1}
      className={withAids || next || back ? 'ts-text-btn' : 'ts-action-key'}
      onClick={restart}
    >
      {withAids ? 'Retry with aids' : back ? 'Retry this step' : 'Retry'}
    </button>
  );
  return (
    <div className="ts-result-actions">
      {back && <BackToRun to={back} />}
      {example && <MatchingExampleKey miss={receipt} view={view} controls={controls} close={close} />}
      {!clean && (review || retry) && (
        <div className="ts-result-pair">
          {review && (
            <button
              type="button"
              tabIndex={-1}
              className="ts-action-key"
              onClick={() => {
                if (!controls.canReview(receipt.id)) return;
                close();
                controls.review(receipt.id);
              }}
            >
              Review miss
            </button>
          )}
          {retryButton}
        </div>
      )}
      {retry && receipt.assisted && (
        <button
          type="button"
          tabIndex={-1}
          className="ts-action-key ts-forward"
          onClick={() => {
            close();
            controls.retryUnaided();
          }}
        >
          Retry unaided
          <TrainingChevron />
        </button>
      )}
      {next && onOpenLesson && (
        <button
          type="button"
          tabIndex={-1}
          className="ts-action-key ts-forward"
          onClick={() => {
            close();
            onOpenLesson(next.techId);
          }}
        >
          {next.revisit ? 'Revisit' : 'Next'}: {next.title}
          <TrainingChevron />
        </button>
      )}
      {clean && retryButton}
    </div>
  );
}

/** This unit just settled. Interrupted attempts and endings alone never come here. */
export function DrillCompletion({
  offers,
  onPractice,
  ...props
}: ResultProps & Pick<TrainingStripProps, 'onPractice'> & { offers?: readonly PracticeOffer[] }) {
  const { view, receipt, controls, close } = props;
  const correction = receipt.outcome === 'miss' && (receipt.tip || receipt.reason);
  return (
    <header className="ts-identity ts-completion">
      <h2>{correction || view.title}</h2>
      {receipt.reason && receipt.reason !== correction && <p>{receipt.reason}</p>}
      {receipt.tip && receipt.tip !== correction && <small className="ts-tip">{receipt.tip}</small>}
      {receipt.outcome && (
        <small>
          {OUTCOME[receipt.outcome]}
          {correction && ` · ${view.title}`}
        </small>
      )}
      {receipt.assisted && <p>{unrecordedReason(receipt)}</p>}
      {receipt.ending && <p className="ts-ending">{receipt.ending}</p>}
      {receipt.outcome === 'miss' && (
        <MissNextStep
          miss={receipt}
          offers={offers}
          onPractice={onPractice}
          view={view}
          controls={controls}
          close={close}
        />
      )}
      <ResultActions {...props} completion />
      {!view.awaitsRestart && <small className="ts-rearm">Next attempt starts soon.</small>}
    </header>
  );
}

/** The selected receipt is a frozen object, not an index into a changing history.
 * Navigation, the exact replay and the current fight's exits follow the live session. */
export function Results({
  receipt,
  view,
  controls,
  select,
  close,
  offers,
  onPractice,
  onOpenLesson,
  wayBack,
  destinations,
}: ResultProps & {
  select: (receipt: ResultReceipt) => void;
  offers?: readonly PracticeOffer[];
  onPractice?: TrainingStripProps['onPractice'];
  destinations?: TrainingStripProps['destinations'];
}) {
  const [detail, setDetail] = useState(false);
  const latest = view.receipts.at(-1);
  const judged = view.latestJudged;
  const running = runningLabel(view);
  const last = judged?.id === receipt.id;
  const history = [...view.receipts].reverse();
  const recorded =
    last && receipt.assisted && history.find((r) => !r.assisted && (r.outcome === 'miss' || r.outcome === 'clean'));
  const finished =
    view.awaitsRestart && view.stats.unit === 'attempt' && latest?.id === receipt.id && view.mode === receipt.mode;
  const earlier = history.find((r) => r.id < receipt.id);
  const models = receipt.reports.map((r) =>
    reportModel(r, view.stats.unit, receipt.reports.length > 1, view.sectionNames),
  );
  const ending = receipt.ending !== null;
  // Advice, not misses: under its own heading after them, whatever the outcome.
  const reminders = reminderTotals(receipt.reports);
  // A slip owns its advice. Two checks can use the same words for what happened.
  const details: { reason: string; tip?: string | null }[] = [];
  for (const slip of receipt.slips) {
    if (slip.reason === receipt.reason && slip.tip === receipt.tip) continue;
    if (!details.some((d) => d.reason === slip.reason && d.tip === slip.tip)) details.push(slip);
  }
  for (const reason of models.flatMap((m) => m.slips.flatMap((s) => s.reasons))) {
    if (reason !== receipt.reason && !details.some((d) => d.reason === reason)) details.push({ reason });
  }
  return (
    <div className="ts-results" data-receipt-outcome={receipt.outcome} role="dialog" aria-label="Results">
      <div className="ts-page-head ts-result-head">
        <h3>Results</h3>
        <h3 className="ts-receipt-title">{running ?? receiptTitle(receipt, view.sectionNames)}</h3>
        {!running && receipt.outcome && <span data-outcome={receipt.outcome}>{OUTCOME[receipt.outcome]}</span>}
        <CloseButton tabIndex={-1} aria-label="Close results" onClick={close} />
      </div>
      <div className="ts-reader">
        {running && (
          <h4 className="ts-receipt-summary">
            {last && 'Last result: '}
            {receipt.outcome === 'clean' || receipt.outcome === 'miss'
              ? resultLine(receipt, view)
              : receiptTitle(receipt, view.sectionNames)}
          </h4>
        )}
        {receipt.tip && <p>{receipt.tip}</p>}
        {receipt.reason && receipt.reason !== receipt.tip && <p>{receipt.reason}</p>}
        {receipt.assisted && <small>{unrecordedReason(receipt)}</small>}
        {receipt.ending && <p className="ts-ending">{receipt.ending}</p>}
        {recorded && <small>Last counted: {resultLine(recorded, view)}</small>}
        <ResultActions
          view={view}
          receipt={receipt}
          controls={controls}
          onOpenLesson={onOpenLesson}
          wayBack={wayBack}
          close={close}
        />
        {judged && !last && (ending || receipt.id > judged.id) && (
          <button type="button" tabIndex={-1} className="ts-action-key" onClick={() => select(judged)}>
            Last result: {resultLine(judged, view)}
          </button>
        )}
        {onPractice && !!offers?.length && (
          <section className="ts-receipt-facts ts-practice-offers">
            <h4>Practice separately</h4>
            {offers.map((offer) => (
              <button
                key={offer.techId}
                type="button"
                tabIndex={-1}
                className="ts-action-key"
                onClick={() => {
                  // A listed lesson is only read about until it is started, so the result stays open.
                  if (offer.unlisted) close();
                  onPractice(offer);
                }}
              >
                {offer.unlisted ? 'Watch' : 'View lesson'}: {offer.title}
              </button>
            ))}
          </section>
        )}
        {models.map((m, index) => (
          <section key={m.key} className="ts-receipt-facts" data-testid="training-cycle-report" data-passed={m.passed}>
            {(models.length > 1 || ending) && (
              <h4>
                {ending
                  ? (cycleName(view.sectionNames, receipt.reports[index].sectionId, receipt.reports[index].cycle) ??
                    m.lead)
                  : m.lead}
              </h4>
            )}
            {m.slips.map((s) => (
              <div key={`${s.kind}:${s.label}`} data-testid="training-report-item" data-kind={s.kind}>
                {s.label}
              </div>
            ))}
            {m.measures.map((v) => (
              <div key={v.name} data-testid="training-report-item" data-kind="measure">
                <span>{v.name}: </span>
                <strong>{v.count}</strong>
              </div>
            ))}
            {detail && m.clean.map((name) => <div key={name}>{name}: None</div>)}
          </section>
        ))}
        {reminders.length > 0 && (
          <section className="ts-receipt-facts" data-testid="training-reminders">
            <h4>Reminders</h4>
            {reminders.map((r) => (
              <div key={r.name} data-testid="training-reminder">
                {r.label}
              </div>
            ))}
          </section>
        )}
        {(details.length > 0 || models.some((m) => m.clean.length > 0)) && (
          <button
            type="button"
            tabIndex={-1}
            className="ts-action-key"
            aria-expanded={detail}
            onClick={() => setDetail(!detail)}
          >
            {detail ? 'Hide details' : 'Details'}
          </button>
        )}
        {detail &&
          details.map(({ reason, tip }) => (
            <div key={`${reason}:${tip ?? ''}`}>
              <p>{reason}</p>
              {tip && <small className="ts-tip">{tip}</small>}
            </div>
          ))}
        {(earlier || (latest && latest.id !== receipt.id)) && (
          <div className="ts-receipt-nav">
            <button type="button" tabIndex={-1} disabled={!earlier} onClick={() => earlier && select(earlier)}>
              Earlier
            </button>
            <button
              type="button"
              tabIndex={-1}
              disabled={!latest || latest.id === receipt.id}
              onClick={() => latest && select(latest)}
            >
              Latest
            </button>
          </div>
        )}
      </div>
      {finished && destinations && (
        <footer className="ts-rail ts-result-exits">
          <button type="button" tabIndex={-1} className="ts-text-btn" onClick={destinations.onReturn}>
            {destinations.returnLabel}
          </button>
          <button type="button" tabIndex={-1} className="ts-btn ts-btn--primary" onClick={controls.exit}>
            Fight {destinations.fightName}
          </button>
        </footer>
      )}
    </div>
  );
}
