import { useEffect, useRef, useState } from 'react';
import { LapKey, SignKeyButton } from '../training/components/LapKey';
import { watchCue } from '../training/components/stripModel';
import { WatchActions, WatchCue } from '../training/components/TrainingStrip';
import { Transport } from '../training/components/Transport';
import type { ExampleBookmark, LessonSelection } from '../training/lessonLaunch';
import type { TechListing } from '../training/sessionView';
import { setupName, watchOpensOn } from '../training/tech';
import { worlds } from './LessonCourse';
import type { LessonSearchResult } from './lessonSearch';
import type { TutorialPickerModalProps } from './TutorialPickerModal';

/** The most examples listed whole, by their full names; more go two to a line under what they share. */
const LISTED_EXAMPLES = 4;

/** Selection is cheap, including over a protected fight. Until a Watch session owns the
 * matching world, the chooser shows authored text and never exposes a different clip's controls. */
export function LessonStudy({
  lesson,
  selection,
  preferred,
  lapPart,
  session,
  protectedBookmark,
  onSignKeyChange,
  onLaunch,
  changeExample,
}: Pick<TutorialPickerModalProps, 'session' | 'onLaunch' | 'onSignKeyChange'> & {
  lesson: TechListing;
  selection: LessonSelection;
  protectedBookmark?: ExampleBookmark;
  preferred?: LessonSearchResult['mode'];
  /** The part of the lap a search named: a fresh example opens paused on it. */
  lapPart?: string;
  changeExample: (variation: number) => void;
}) {
  const eligible = worlds(lesson, selection.filter);
  const world = eligible.find((v) => v.index === selection.variation) ?? watchOpensOn(eligible);
  // Other setups belong to the course filter, not the recognition examples.
  const examples = eligible.filter((v) => v.setup === world?.setup);
  const [choosing, setChoosing] = useState(false);
  const many = examples.length > LISTED_EXAMPLES;
  const setup = lesson.filter && world?.setup ? setupName(lesson.filter, world.setup) : null;
  /** Its name in the chooser: without the setup every one repeats, where the line above says it. */
  const exampleName = (name: string) => {
    if (!many || setup === null || !name.startsWith(`${setup}, `)) return name;
    const own = name.slice(setup.length + 2);
    return own.charAt(0).toUpperCase() + own.slice(1);
  };
  const [mark, setMark] = useState<number | null>(null);
  const view = session?.view;
  const playing =
    view?.mode === 'watch' &&
    view.techId === lesson.id &&
    view.watch?.variation === (world?.index ?? 0) &&
    view.transport;
  const cue = playing && view ? watchCue(view, mark) : null;
  // Finding a part of the lap selects the lesson, and shows that part of it, held. A frame the learner
  // has already moved to, or left paused, is theirs and stays.
  const sought = useRef(false);
  useEffect(() => {
    if (lapPart === undefined || !session || cue === null || sought.current) return;
    sought.current = true;
    if (cue.state !== 'opening') return;
    const marks = session.view.watch?.study?.marks ?? [];
    const at = marks.findIndex(({ tag, repeat, frame }) => tag === lapPart && !repeat && frame !== null);
    const frame = marks[at]?.frame;
    if (frame == null) return;
    setMark(at);
    session.controls.seek(frame);
  }, [lapPart, session, cue]);
  const teaching = world?.teaching ?? lesson.teaching;
  const lap = lesson.lap;
  // The lesson that plays the whole cycle is the one its count is about.
  const pattern = lesson.method?.fullCycleTechId === lesson.id ? lesson.method.pattern : undefined;
  const openingKey = lap && (!cue || cue.state === 'opening');
  const pane = useRef<HTMLElement>(null);
  const [thrallVisible, setThrallVisible] = useState(false);
  // The method's explanation already names the thrall, but it can scroll out of sight.
  useEffect(() => {
    if (!lap || typeof IntersectionObserver === 'undefined') return;
    const explanation = pane.current?.closest('.tp-workspace')?.querySelector('.tp-steps > p');
    if (!explanation) return;
    const observer = new IntersectionObserver(([entry]) => setThrallVisible(entry.intersectionRatio >= 0.99), {
      threshold: 0.99,
    });
    observer.observe(explanation);
    return () => observer.disconnect();
  }, [lap]);
  const atEnd = cue?.active.key === 'ending' && !!view?.practiceRuleDue;
  const [notice, setNotice] = useState<'new' | 'showing' | 'seen'>('new');
  useEffect(() => {
    if (atEnd && notice === 'new') setNotice('showing');
    if (!atEnd && notice === 'showing') setNotice('seen');
  }, [atEnd, notice]);
  const practice = (mode: 'guided' | 'drill') =>
    onLaunch?.({ kind: 'practice', techId: lesson.id, mode, variation: world?.index ?? 0, filter: selection.filter });
  const onMark = (index: number, frame: number) => {
    setMark(index);
    session?.controls.seek(frame);
  };
  return (
    <footer
      ref={pane}
      className="tp-study training-strip"
      data-mode="watch"
      data-watch={cue?.state}
      data-preview-tech-id={lesson.id}
      data-lap={!!lap || undefined}
      data-key={!!openingKey || undefined}
    >
      {world && examples.length > 1 && (
        <div className="tp-examples" data-many={many || undefined}>
          <button
            type="button"
            className="tp-link"
            tabIndex={-1}
            aria-expanded={choosing}
            onClick={() => setChoosing(!choosing)}
          >
            {many ? (
              <>
                <span>
                  {setup !== null && `${setup} · `}
                  {examples.length} examples
                </span>
                {!choosing && <b>{exampleName(world.name)}</b>}
              </>
            ) : (
              <>Example: {world.name}</>
            )}{' '}
            <span aria-hidden="true">{choosing ? '−' : '+'}</span>
          </button>
          {choosing &&
            examples
              .filter((e) => many || e !== world)
              .map((e) => (
                <button
                  key={e.index}
                  type="button"
                  className="tp-link"
                  tabIndex={-1}
                  aria-current={e === world || undefined}
                  onClick={() => {
                    setChoosing(false);
                    changeExample(e.index);
                  }}
                >
                  {exampleName(e.name)}
                </button>
              ))}
        </div>
      )}
      {openingKey ? (
        <div className="ts-key-body">
          <h2>{lesson.title}</h2>
          <LapKey lap={lap} thrallVisible={thrallVisible} />
        </div>
      ) : cue && view ? (
        lap && view.lap ? (
          <div className="tp-lap-watch">
            <div className="ts-watch-title">
              <h2>{lesson.title}</h2>
              <SignKeyButton lap={view.lap} onSignKeyChange={onSignKeyChange} />
            </div>
            <WatchCue view={view} cue={cue} rule={atEnd && notice !== 'seen'} onMark={onMark} />
          </div>
        ) : (
          <WatchCue
            view={view}
            cue={cue}
            rule={atEnd && notice !== 'seen'}
            onMark={onMark}
            showVariation={examples.length < 2}
          />
        )
      ) : (
        <header className="ts-identity ts-watch-cue">
          <h2>{lesson.title}</h2>
          <p>{teaching ? [teaching.opening, teaching.focus].filter(Boolean).join(' ') : lesson.about}</p>
        </header>
      )}
      {teaching && lesson.about && (!cue || cue.state === 'opening') && (
        <p className="tp-goal">
          <b>Goal{pattern && ` (${pattern.player}:${pattern.opponent})`}</b> {lesson.about}
        </p>
      )}
      {playing && session && cue && !openingKey && (
        <Transport
          transport={playing}
          controls={session.controls}
          watch={{ study: session.view.watch?.study ?? null, inspect: setMark }}
        />
      )}
      <WatchActions
        state={cue?.state ?? 'opening'}
        preferred={preferred}
        openPaused={
          protectedBookmark &&
          (() =>
            onLaunch?.({
              kind: 'example',
              techId: lesson.id,
              filter: selection.filter,
              variation: protectedBookmark.variation,
              resume: protectedBookmark,
            }))
        }
        view={{ actions: { guided: true, solo: true } }}
        run={(action) => {
          setMark(null);
          action();
        }}
        controls={{
          pause: () => session?.controls.pause(),
          watch: () =>
            onLaunch?.({
              kind: 'example',
              techId: selection.techId,
              filter: selection.filter,
              variation: selection.variation,
              play: true,
            }),
          startGuided: () => practice('guided'),
          startDrill: () => practice('drill'),
        }}
      />
    </footer>
  );
}
