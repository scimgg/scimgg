import { type CSSProperties, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ESC_PRIORITY, useEscapeLayer } from '../hooks/useEscapeLayer';
import { TrainingChevron } from '../training/components/TrainingChevron';
import type { ExampleBookmark, LessonLaunch, LessonSelection, PendingLeave } from '../training/lessonLaunch';
import { type ActiveSetupFilter, EVERY_SETUP } from '../training/model';
import type { TrainingControls } from '../training/session';
import type { TechListing, TrainingSessionView } from '../training/sessionView';
import { watchOpensOn } from '../training/tech';
import { getStartableTutorials, TRAINING_COURSES } from '../tutorial/content';
import { coursePlan, firstLesson, LessonCourse, pausedWorld, worlds } from './LessonCourse';
import { LessonStudy } from './LessonStudy';
import { LauncherIcon } from './launcher/launcherIcons';
import { type LessonSearchResult, searchLessons } from './lessonSearch';
import { type NextStep, type TrainingFight, trainingFights } from './trainingCourses';
import { useBackdropDismiss } from './ui/backdropDismiss';
import { CloseButton } from './ui/CloseButton';
import { sheet } from './ui/mobileSheet';
import { useCenteredModalSnap } from './ui/useCenteredModalSnap';
import './TutorialPickerModal.css';

/** App reserves this width beside the scene. */
export const TRAINING_PANEL_WIDTH_PX = 440;

export interface TutorialPickerModalProps {
  open: boolean;
  fights?: readonly TrainingFight[];
  initialCourseId?: string | null;
  initialTechId?: string | null;
  initialFromStart?: boolean;
  initialFilter?: ActiveSetupFilter | null;
  /** The example to open `initialTechId` on, by index; absent, its paused one or its usual one. */
  initialVariation?: number | null;
  pausedExamples?: readonly ExampleBookmark[];
  runningTourId?: string | null;
  runningTechId?: string | null;
  onClose: () => void;
  onLaunch?: (launch: LessonLaunch) => void;
  onSelectLesson?: (selection: LessonSelection | null) => void;
  next?: NextStep | null;
  lastMiss?: { techId: string; title: string; reason?: string } | null;
  session?: { view: TrainingSessionView; controls: TrainingControls } | null;
  protectedActivity?: string | null;
  pendingLeave?: PendingLeave | null;
  onConfirmLeave?: () => void;
  onCancelLeave?: () => void;
  dock?: { readonly right: number } | null;
  onDockedChange?: (docked: boolean) => void;
  onSignKeyChange?: (open: boolean) => void;
}

// Short chooser labels; the tours themselves own their step copy.
const tourCopy: Record<string, readonly [string, string]> = {
  main: ['Getting Started', 'Choose a boss and start a fight.'],
  advanced: ['Advanced tools', 'Review replays and customize prayers and spells.'],
  plugins: ['Plugins', 'Find and adjust plugins.'],
};
const tours = TRAINING_COURSES.filter((c) => c.surface === 'app').flatMap(getStartableTutorials);

function Choice({
  label,
  detail,
  action,
  status,
  primary,
}: {
  label: string;
  detail?: string;
  action: () => void;
  status?: string;
  primary?: boolean;
}) {
  return (
    <button type="button" tabIndex={-1} className="tp-choice" data-primary={primary || undefined} onClick={action}>
      <span className="tp-choice-text">
        <b>{label}</b>
        {detail && <span>{detail}</span>}
      </span>
      {status && <small>{status}</small>}
      <TrainingChevron />
    </button>
  );
}

function SearchField({
  course,
  value,
  change,
}: {
  course?: TrainingFight;
  value: string;
  change: (q: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const mouse = useRef(false);
  const open = expanded || !!value;
  const label = course ? `Search ${course.title} lessons` : 'Search all lessons';
  useLayoutEffect(() => {
    if (expanded && mouse.current) input.current?.focus();
  }, [expanded]);
  return (
    <div className="tp-search" data-open={open || undefined}>
      <button
        type="button"
        tabIndex={-1}
        className="tp-search-toggle"
        aria-label={label}
        aria-expanded={open}
        onPointerDown={(event) => {
          mouse.current = event.pointerType === 'mouse';
        }}
        onClick={() => {
          if (value) change('');
          setExpanded(!open);
        }}
      >
        <LauncherIcon glyph="search" />
      </button>
      <input
        ref={input}
        hidden={!open}
        type="text"
        tabIndex={-1}
        aria-label={label}
        placeholder={course ? 'Search' : 'Boss, lesson, weapon or tour'}
        value={value}
        onChange={(e) => change(e.target.value)}
      />
      {value && (
        <CloseButton
          tabIndex={-1}
          aria-label="Clear search"
          onClick={() => {
            setExpanded(false);
            change('');
          }}
        />
      )}
    </div>
  );
}

function Home({
  fights,
  next,
  lastMiss,
  pausedExamples,
  runningTourId,
  showTours,
  setShowTours,
  openCourse,
  startTour,
}: Pick<TutorialPickerModalProps, 'next' | 'lastMiss' | 'runningTourId' | 'pausedExamples'> & {
  fights: readonly TrainingFight[];
  showTours: boolean;
  setShowTours: (show: boolean) => void;
  openCourse: (course: TrainingFight, techId?: string, fromStart?: boolean) => void;
  startTour: (id: string) => void;
}) {
  const large = fights.length > 6;
  const active = next && fights.find((f) => f.id === next.courseId && f.lessons().some((t) => t.id === next.techId));
  const start = fights.find((f) => f.startHere);
  const pinned = active || start;
  const missed = lastMiss && fights.find((f) => f.lessons().some((t) => t.id === lastMiss.techId));
  const paused = useMemo(() => {
    for (const bookmark of pausedExamples ?? []) {
      for (const course of fights) {
        const lesson = course.lessons().find((t) => t.id === bookmark.techId);
        if (lesson && pausedWorld(lesson, pausedExamples)) return { course, lesson };
      }
    }
  }, [pausedExamples, fights]);
  const name = (c: TrainingFight) => [c.title, c.subtitle].filter(Boolean).join(' · ');
  return (
    <div className="tp-home">
      {large && (
        <nav className="tp-tabs" aria-label="Lesson directory">
          <button type="button" tabIndex={-1} aria-pressed={!showTours} onClick={() => setShowTours(false)}>
            Boss lessons ({fights.length})
          </button>
          <button type="button" tabIndex={-1} aria-pressed={showTours} onClick={() => setShowTours(true)}>
            Simulator tours
          </button>
        </nav>
      )}
      {(!large || !showTours) && fights.length > 0 && (
        <section>
          {!large && <h2>Boss lessons</h2>}
          {(pinned || paused || missed) && (
            <div className="tp-pinned">
              {pinned && (
                <Choice
                  primary
                  label={name(pinned)}
                  detail={active && next ? `${next.revisit ? 'Revisit' : 'Next'}: ${next.title}` : pinned.summary}
                  status={active ? 'Continue' : 'Start here'}
                  action={() => openCourse(pinned, active ? next?.techId : pinned.startHere?.techId, true)}
                />
              )}
              {paused && (
                <button
                  type="button"
                  tabIndex={-1}
                  className="tp-bookmark"
                  onClick={() => openCourse(paused.course, paused.lesson.id)}
                >
                  <TrainingChevron /> Paused example: {paused.lesson.title}
                </button>
              )}
              {missed && lastMiss && (
                <Choice
                  label={`Last miss: ${lastMiss.title}`}
                  detail={lastMiss.reason}
                  action={() => openCourse(missed, lastMiss.techId)}
                />
              )}
            </div>
          )}
          {fights.map(
            (course) =>
              course !== pinned && (
                <Choice
                  key={course.id}
                  label={name(course)}
                  detail={course.summary}
                  action={() => openCourse(course)}
                />
              ),
          )}
        </section>
      )}
      {(!large || showTours) && (
        <section className="tp-tours">
          {!large && <h2>Simulator tours</h2>}
          {tours.map((tour) => (
            <Choice
              key={tour.id}
              label={tourCopy[tour.id]?.[0] ?? tour.title}
              detail={tourCopy[tour.id]?.[1] ?? tour.description}
              status={runningTourId === tour.id ? 'Resume tour' : undefined}
              action={() => startTour(tour.id)}
            />
          ))}
        </section>
      )}
    </div>
  );
}

function SearchResults({
  fights,
  course,
  query,
  choose,
  clear,
}: {
  fights: readonly TrainingFight[];
  course?: TrainingFight;
  query: string;
  choose: (hit: LessonSearchResult) => void;
  clear: () => void;
}) {
  const { results, notation, sharedIntro } = useMemo(
    () => searchLessons(fights, tours, query, course && { courseId: course.id }),
    [fights, query, course],
  );
  return (
    <section className="tp-matches">
      {notation ? (
        <>
          <h2>No lesson for this one yet.</h2>
          <p>The first number is how many times you attack. The second is how many times the boss attacks.</p>
        </>
      ) : results.length ? (
        <h2>
          {results.length} {results.length === 1 ? 'match' : 'matches'}
        </h2>
      ) : (
        <>
          <h2>No matching lessons</h2>
          <p>Try a boss, weapon or attack name.</p>
        </>
      )}
      {sharedIntro && <p>{sharedIntro}</p>}
      {!results.length && (
        <button type="button" tabIndex={-1} className="tp-link" onClick={clear}>
          {course ? 'Show all lessons' : 'Show all bosses'}
        </button>
      )}
      {results.map((hit) => (
        <Choice
          key={`${hit.kind}:${hit.courseId}:${hit.techId ?? hit.tourId ?? hit.title}:${hit.variation}`}
          label={hit.tourId ? (tourCopy[hit.tourId]?.[0] ?? hit.title) : hit.title}
          detail={hit.subtitle}
          action={() => choose(hit)}
        />
      ))}
    </section>
  );
}

interface Visit {
  course?: TrainingFight;
  methodKey?: string;
  showTours?: boolean;
  techId?: string;
  fromStart?: boolean;
  variation?: number;
  filter?: ActiveSetupFilter | null;
  mode?: LessonSearchResult['mode'];
  lapPart?: string;
  tourId?: string;
}

/** Resolve on entry, not on every playback tick. Retiring a bookmark when Watch ends
 * must not change the world underneath Replay. An explicit search world always wins. */
function openVisit(visit: Visit, pausedExamples?: readonly ExampleBookmark[]): Visit {
  if (!visit.course || !visit.techId || visit.fromStart || visit.variation !== undefined || !pausedExamples?.length)
    return visit;
  const lesson = visit.course.lessons().find((t) => t.id === visit.techId);
  const saved = lesson && pausedWorld(lesson, pausedExamples, visit.filter);
  return saved ? { ...visit, variation: saved.variation } : visit;
}

export function TutorialPickerModal(props: TutorialPickerModalProps) {
  if (!props.open) return null;
  return (
    <Picker
      {...props}
      key={`${props.initialTechId}:${!!props.initialFromStart}`}
      fights={props.fights ?? trainingFights()}
    />
  );
}

/** One navigation owner across the two presentations. Only explicit mode and tour buttons
 * request a launch; App owns permission to replace an activity and the pending command. */
function Picker({
  fights,
  initialCourseId,
  initialTechId,
  initialFromStart,
  initialFilter,
  initialVariation,
  pausedExamples,
  dock,
  runningTourId,
  session,
  next,
  lastMiss,
  protectedActivity,
  onSignKeyChange,
  onClose,
  onDockedChange,
  onLaunch,
  onSelectLesson,
  pendingLeave,
  onCancelLeave,
  onConfirmLeave,
}: TutorialPickerModalProps & { fights: readonly TrainingFight[] }) {
  const [visit, setVisit] = useState<Visit>(() => {
    const initial = initialTechId && fights.find((c) => c.lessons().some((t) => t.id === initialTechId));
    return openVisit(
      {
        course: initial || fights.find((c) => c.id === initialCourseId),
        techId: initialTechId ?? undefined,
        fromStart: initialFromStart,
        filter: initialFilter,
        variation: initialVariation ?? undefined,
      },
      pausedExamples,
    );
  });
  const { course, filter, tourId } = visit;
  const tour = tours.find((t) => t.id === tourId);
  const [query, setQuery] = useState('');
  const [origin, setOrigin] = useState<{ visit: Visit; query: string } | null>(null);
  const [filtering, setFiltering] = useState(false);
  const plan = useMemo(() => course && coursePlan(course, filter), [course, filter]);
  const lesson = plan && (plan.lessons.find((t) => t.id === visit.techId) ?? firstLesson(plan, next));
  const selection = useMemo(() => {
    if (!lesson) return null;
    const eligible = worlds(lesson, filter);
    const world = eligible.find((v) => v.index === visit.variation) ?? watchOpensOn(eligible);
    return {
      techId: lesson.id,
      variation: world?.index ?? 0,
      filter: filter ?? null,
      ...(visit.fromStart ? { fromStart: true } : {}),
    };
  }, [lesson, filter, visit]);
  const shell = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const homeScroll = useRef(0);
  const docked = !!dock && !runningTourId;
  const searching = !!query.trim();
  const dismiss = useBackdropDismiss(shell, onClose);
  useCenteredModalSnap(shell, !docked);
  useEscapeLayer(ESC_PRIORITY.ENCOUNTER_PICKER, true, pendingLeave ? () => onCancelLeave?.() : onClose);
  useLayoutEffect(() => onDockedChange?.(docked), [docked, onDockedChange]);
  useLayoutEffect(() => () => onDockedChange?.(false), [onDockedChange]);
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = !course && !tour && !query ? homeScroll.current : 0;
  }, [course, query, tour]);
  useLayoutEffect(() => {
    // A fresh course starts with the fight, not the preselected example below it.
    if (!searching && lesson && (visit.techId || next?.techId === lesson.id))
      body.current?.querySelector('[data-tech-id][aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [searching, lesson, visit.techId, next?.techId]);
  // Search hides the player, not the live session. Leave its real playhead held.
  const hideWatch =
    searching && !protectedActivity && session?.view.mode === 'watch' && session.view.transport?.playing;
  const pause = session?.controls.pause;
  useLayoutEffect(() => {
    if (hideWatch) pause?.();
  }, [hideWatch, pause]);

  // Do not seek or re-prepare an example on a layout change, playback tick or search keystroke.
  const sent = useRef<LessonSelection | null>(null);
  useLayoutEffect(() => {
    if (searching || protectedActivity || !onSelectLesson) return;
    const prior = sent.current;
    if (
      prior?.techId === selection?.techId &&
      prior?.fromStart === selection?.fromStart &&
      prior?.variation === selection?.variation &&
      prior?.filter === selection?.filter
    )
      return;
    sent.current = selection;
    onSelectLesson(selection);
  }, [searching, protectedActivity, selection, onSelectLesson]);

  function cancelPending() {
    if (pendingLeave) onCancelLeave?.();
    setFiltering(false);
  }
  function navigate(to: Visit, text = '') {
    if (!course && !tour && !query) homeScroll.current = body.current?.scrollTop ?? 0;
    cancelPending();
    setVisit(openVisit(to, pausedExamples));
    setQuery(text);
  }
  function select(t: TechListing) {
    const currentMethod = plan?.methods.find((m) => lesson && m.steps.includes(lesson));
    // Reselecting the current row is also an explicit request for its saved frame.
    if (t === lesson) sent.current = null;
    navigate({ course, filter, techId: t.id, methodKey: currentMethod?.key ?? visit.methodKey });
  }
  function search(text: string) {
    cancelPending();
    setQuery(text);
    setOrigin(null);
  }
  function choose(hit: LessonSearchResult) {
    const destination = fights.find((c) => c.id === hit.courseId);
    setOrigin({ visit, query });
    const applied = hit.filter ?? (destination === course ? filter : null);
    navigate({
      course: destination,
      techId: hit.techId,
      filter: applied,
      variation: hit.variation,
      mode: hit.mode,
      lapPart: hit.lapPart,
      tourId: hit.tourId,
    });
  }
  function back() {
    if (origin) {
      navigate(origin.visit, origin.query);
      setOrigin(null);
    } else navigate({});
  }
  function startTour(id: string) {
    if (id === runningTourId) onClose();
    else onLaunch?.({ kind: 'tour', tourId: id });
  }
  const presentation = docked ? 'panel' : 'centered';
  const detail = !!(course || tour);
  const study = !searching && lesson && selection;
  const protectedBookmark =
    protectedActivity && study && !study.fromStart
      ? pausedExamples?.find((b) => b.techId === study.techId && b.variation === study.variation)
      : undefined;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only a completed outside press dismisses the chooser.
    <div
      className="tp-overlay"
      data-presentation={presentation}
      style={docked ? ({ '--tp-dock-right': `${dock.right}px` } as CSSProperties) : undefined}
      {...(docked ? {} : { ...sheet.overlay, ...dismiss })}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className={docked ? 'tp-shell' : 'tp-shell centered-modal-snap'}
        data-page={course ? 'course' : 'home'}
        data-presentation={presentation}
        data-training-menu=""
        {...(docked ? {} : sheet.card)}
        ref={shell}
        role="dialog"
        aria-modal={docked ? undefined : 'true'}
        aria-labelledby="training-page-title"
        onMouseDown={(e) => {
          if ((e.target as Element).closest('button')) e.preventDefault();
        }}
      >
        <header className="tp-head" {...sheet.head}>
          <h1 id="training-page-title" aria-label={course && `${course.title} lessons`}>
            {course?.title ?? 'Lessons'}
          </h1>
          {detail && (
            <button className="tp-link" type="button" tabIndex={-1} onClick={back}>
              <TrainingChevron back /> {origin ? 'Results' : 'Lessons'}
            </button>
          )}
          {!tour && <SearchField key={`${course?.id}:${!!origin}`} course={course} value={query} change={search} />}
          <CloseButton {...sheet.close} tabIndex={-1} aria-label="Close lessons" onClick={onClose} />
        </header>
        <div className="tp-workspace" data-study={!!study || undefined}>
          <div className="tp-body" ref={body} {...sheet.body}>
            {searching ? (
              <SearchResults fights={fights} course={course} query={query} choose={choose} clear={() => search('')} />
            ) : course && plan ? (
              <LessonCourse
                course={course}
                plan={plan}
                lesson={lesson}
                methodKey={visit.methodKey}
                next={next}
                pausedExamples={pausedExamples}
                select={select}
                filter={filter}
                filtering={filtering}
                toggleFilter={() => {
                  cancelPending();
                  setFiltering(!filtering);
                }}
                applyFilter={(choice) => {
                  const current = course.lessons().find((t) => t.id === visit.techId);
                  const usual = watchOpensOn(current?.variations ?? []);
                  const saved = current && pausedWorld(current, pausedExamples);
                  // One setup restores its own paused example. The default and every setup mixed open the
                  // usual one, so a pause on another setup does not keep the learner there.
                  const elsewhere =
                    (!choice || choice === EVERY_SETUP) &&
                    saved &&
                    current.variations?.find((v) => v.index === saved.variation)?.setup !== usual?.setup;
                  const encounter = course.lessons().find((t) => t.filter?.key === course.filter?.key)?.encounter;
                  navigate({
                    ...visit,
                    fromStart: false,
                    variation: elsewhere ? usual?.index : undefined,
                    filter: choice && course.filter && encounter ? { encounter, key: course.filter.key, choice } : null,
                  });
                }}
              />
            ) : tour ? (
              <section className="tp-tour">
                <h2>{tourCopy[tour.id]?.[0] ?? tour.title}</h2>
                <p>{tour.description}</p>
                <button className="tp-action" type="button" tabIndex={-1} onClick={() => startTour(tour.id)}>
                  {runningTourId === tour.id ? 'Resume tour' : 'Start tour'}
                </button>
              </section>
            ) : (
              <Home
                fights={fights}
                next={next}
                lastMiss={lastMiss}
                pausedExamples={pausedExamples}
                runningTourId={runningTourId}
                showTours={!!visit.showTours}
                setShowTours={(showTours) => navigate({ showTours })}
                openCourse={(destination, techId, fromStart) => navigate({ course: destination, techId, fromStart })}
                startTour={startTour}
              />
            )}
          </div>
          {pendingLeave ? (
            <div className="tp-notice" data-leave-fight="">
              <h2>Leave {pendingLeave.current}?</h2>
              <p>{pendingLeave.destination}</p>
              <button type="button" tabIndex={-1} className="tp-action" data-confirm-leave="" onClick={onConfirmLeave}>
                Leave · {pendingLeave.action}
              </button>
              <button type="button" tabIndex={-1} className="tp-action" onClick={onCancelLeave}>
                Cancel
              </button>
            </div>
          ) : (
            study &&
            lesson && (
              <LessonStudy
                key={`${study.techId}:${study.variation}`}
                lesson={lesson}
                selection={study}
                preferred={visit.mode}
                lapPart={visit.lapPart}
                session={!protectedActivity ? session : null}
                onSignKeyChange={onSignKeyChange}
                protectedBookmark={protectedBookmark}
                onLaunch={onLaunch}
                changeExample={(variation) => navigate({ ...visit, fromStart: false, variation })}
              />
            )
          )}
        </div>
      </div>
    </div>
  );
}
