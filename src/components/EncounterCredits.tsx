import { Fragment, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { EncounterCredits as Credits, EncounterContributor } from '../core/encounters/encounterFactory';
import { ESC_PRIORITY, useEscapeLayer } from '../hooks/useEscapeLayer';
import { CloseButton } from './ui/CloseButton';
import { DisclosureChevron } from './ui/DisclosureChevron';
import './EncounterCredits.css';

const INLINE_LIMIT = 4;

function CreditName({ person }: { person: EncounterContributor }) {
  if (!person.github) return <span className="credit-name">{person.name}</span>;
  return (
    <a
      className="credit-name"
      href={`https://github.com/${person.github}`}
      target="_blank"
      rel="noopener noreferrer"
      tabIndex={-1}
      onMouseDown={(event) => event.preventDefault()}
      aria-label={`${person.name} on GitHub`}
    >
      {person.name}
    </a>
  );
}

export function EncounterCredits({
  credits,
  frameRef,
}: {
  credits?: Credits;
  /** The visible encounter frame, outside any scrolling hero or setup columns. */
  frameRef: RefObject<HTMLElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const rosterRef = useRef<HTMLElement>(null);
  const rosterId = useId();
  const groups = [
    { label: 'Built by', people: credits?.authors ?? [] },
    { label: 'With thanks to', people: credits?.thanks ?? [] },
  ].filter(({ people }) => people.length > 0);
  const total = groups.reduce((sum, group) => sum + group.people.length, 0);
  const summarized = total > INLINE_LIMIT;
  const showRoster = open && summarized;
  useEscapeLayer(ESC_PRIORITY.ENCOUNTER_PICKER + 1, showRoster, () => setOpen(false));

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const frame = frameRef.current;
    const roster = rosterRef.current;
    if (!showRoster || !anchor || !frame || !roster) return;
    const place = () => {
      const box = frame.getBoundingClientRect();
      const byline = anchor.getBoundingClientRect();
      const width = Math.max(0, Math.min(528, box.width - 16));
      const left = Math.max(8, Math.min(Math.round(byline.left - box.left), box.width - width - 8));
      const y = byline.bottom - box.top + 6;
      // A short frame may need the roster to overlap the byline to leave room for its scroll area.
      const top = Math.max(8, Math.min(Math.round(y), box.height - 152));
      roster.style.width = `${width}px`;
      roster.style.left = `${left - frame.clientLeft}px`;
      roster.style.top = `${top - frame.clientTop}px`;
      roster.style.maxHeight = `${Math.max(0, box.height - top - 8)}px`;
    };
    place();
    const resize = new ResizeObserver(place);
    resize.observe(frame);
    resize.observe(anchor);
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && event.target.contains(anchor)) place();
    };
    frame.addEventListener('scroll', onScroll, true);
    return () => {
      resize.disconnect();
      frame.removeEventListener('scroll', onScroll, true);
    };
  }, [showRoster, frameRef]);

  useEffect(() => {
    if (!showRoster) return;
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Node && !triggerRef.current?.contains(target) && !rosterRef.current?.contains(target))
        setOpen(false);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [showRoster]);

  if (!total) return null;
  return (
    <div className="encounter-credits" ref={anchorRef}>
      {(summarized ? groups.slice(0, 1) : groups).map(({ label, people }) => (
        <div className="credit-line" key={label}>
          <span className="credit-label">{label}</span>{' '}
          <span className="credit-names">
            {(summarized ? people.slice(0, 1) : people).map((person, i) => (
              <Fragment key={person.github ? `github-${person.github}` : i}>
                {i > 0 && (i === people.length - 1 ? ' and ' : ', ')}
                <CreditName person={person} />
              </Fragment>
            ))}
          </span>
          {summarized && (
            <button
              type="button"
              ref={triggerRef}
              className="credit-more"
              aria-label={`View all ${total} encounter credits`}
              aria-controls={showRoster ? rosterId : undefined}
              aria-expanded={showRoster}
              onClick={() => setOpen(!open)}
              onMouseDown={(event) => event.preventDefault()}
              tabIndex={-1}
            >
              <span className="credit-full-label">All credits ({total})</span>
              <span className="credit-short-label">All {total}</span>
              <DisclosureChevron />
            </button>
          )}
        </div>
      ))}
      {showRoster &&
        frameRef.current &&
        createPortal(
          <section className="credit-roster" ref={rosterRef} id={rosterId} aria-label="Encounter credits">
            <div className="credit-roster-bar">
              <h3>Encounter credits</h3>
              <CloseButton
                aria-label="Close credits"
                tabIndex={-1}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setOpen(false)}
              />
            </div>
            <div className="credit-roster-list" tabIndex={-1}>
              {groups.map(({ label, people }) => (
                <section key={label} aria-label={label}>
                  <h4>{label}</h4>
                  <ul>
                    {people.map((person, index) => (
                      <li key={person.github ? `github-${person.github}` : index}>
                        <CreditName person={person} />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </section>,
          frameRef.current,
        )}
    </div>
  );
}
