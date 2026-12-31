import { type ReactNode, useState } from 'react';
import { getItemSpriteUrl } from '../services/ItemSpriteService';
import { TrainingChevron } from '../training/components/TrainingChevron';
import type { ExampleBookmark } from '../training/lessonLaunch';
import { type ActiveSetupFilter, EVERY_SETUP, type MethodDetails } from '../training/model';
import type { TechListing } from '../training/sessionView';
import { PixelSprite } from './PixelSprite';
import { type MethodPath, methodName, type NextStep, type TrainingFight, trainingIndex } from './trainingCourses';

/** Only lessons that actually use the filter's dimension can be excluded by it. */
export function worlds(lesson: TechListing, filter?: ActiveSetupFilter | null) {
  const all = lesson.variations ?? [];
  return filter &&
    filter.choice !== EVERY_SETUP &&
    lesson.filter?.key === filter.key &&
    lesson.encounter === filter.encounter
    ? all.filter((v) => v.setup === filter.choice)
    : all;
}

/** A saved example outside this visit's filter remains available from Lessons home. */
export function pausedWorld(
  lesson: TechListing,
  paused: readonly ExampleBookmark[] | undefined,
  filter?: ActiveSetupFilter | null,
) {
  const saved = paused?.find((b) => b.techId === lesson.id);
  if (!saved) return;
  if (!lesson.variations?.length) return saved.variation === 0 ? saved : undefined;
  return worlds(lesson, filter).some((v) => v.index === saved.variation) ? saved : undefined;
}

export function coursePlan(course: TrainingFight, filter?: ActiveSetupFilter | null) {
  const lessons = course.lessons().filter((t) => !t.filter || worlds(t, filter).length);
  const index = trainingIndex(lessons, course.topicOrder);
  const phases = lessons.filter((t) => t.presentation === 'phase');
  const exercises = new Map<string, TechListing[]>();
  for (const [topic, group] of index.topics) {
    for (const lesson of group) {
      if (lesson.presentation === 'phase') continue;
      const label = lesson.exerciseGroup ?? topic;
      if (!exercises.has(label)) exercises.set(label, []);
      exercises.get(label)?.push(lesson);
    }
  }
  const fights = index.fights.filter((t) => t.presentation !== 'phase');
  const sections = [
    { title: 'Walkthrough', rows: index.path },
    { title: 'Methods', rows: index.methods.flatMap((m) => m.steps) },
    { title: 'Exercises', rows: [...exercises.values()].flat() },
    { title: 'Phases', rows: phases },
    { title: 'Full fight', rows: fights },
  ].filter(({ rows }) => rows.length);
  return {
    ...index,
    lessons,
    phases,
    exercises,
    fights,
    sections,
  };
}

export type CoursePlan = ReturnType<typeof coursePlan>;

/** The most exercises a page lists open under their headings. */
const LISTED_EXERCISES = 5;

/**
 * Whether the page folds its exercises, showing its groups' names and one group's exercises at a time: a
 * course with more of them than read at a glance, in several groups that mostly hold more than one.
 */
export function foldsExercises({ exercises }: Pick<CoursePlan, 'exercises'>): boolean {
  const count = [...exercises.values()].reduce((sum, group) => sum + group.length, 0);
  return exercises.size > 1 && count > LISTED_EXERCISES && count >= exercises.size * 2;
}

/**
 * A folded page's exercises: a row for each group, the open one's exercises under it, and for one with no other. Opening a group closes
 * the other and selects nothing.
 */
function ExerciseGroups({
  groups,
  selected,
  row,
}: {
  groups: CoursePlan['exercises'];
  /** The group of the selected lesson, open by itself; null when it is in none. */
  selected: string | null;
  row: (lesson: TechListing) => ReactNode;
}) {
  // What the learner opened (null: closed it), until the selection moves to another group.
  const [chosen, setChosen] = useState<{ name: string | null; over: string | null } | null>(null);
  const open = chosen?.over === selected ? chosen.name : selected;
  return [...groups].map(([name, lessons]) => {
    // One exercise alone needs no name to open.
    if (lessons.length === 1)
      return (
        <div key={name} className="tp-group">
          {row(lessons[0])}
        </div>
      );
    const count = `${lessons.length} exercises`;
    return (
      <div key={name} className="tp-group">
        <button
          type="button"
          tabIndex={-1}
          className="tp-choice tp-group-name"
          aria-label={`${name}, ${count}`}
          aria-expanded={name === open}
          onClick={() => setChosen({ name: name === open ? null : name, over: selected })}
        >
          <span>
            {name}
            <small>{count}</small>
          </span>
        </button>
        {name === open && <div className="tp-group-rows">{lessons.map((t) => row(t))}</div>}
      </div>
    );
  });
}

export function firstLesson(plan: CoursePlan, next?: NextStep | null) {
  return plan.lessons.find((t) => t.id === next?.techId) ?? plan.startHere ?? plan.suggested ?? plan.lessons[0];
}

function Weapon({ details }: { details?: MethodDetails }) {
  return details?.weaponItemId ? (
    <PixelSprite src={getItemSpriteUrl(details.weaponItemId)} alt="" style={{ maxWidth: 32, maxHeight: 28 }} />
  ) : null;
}

export function LessonCourse({
  course,
  plan,
  lesson,
  methodKey,
  next,
  pausedExamples,
  select,
  filter,
  filtering,
  toggleFilter,
  applyFilter,
}: {
  course: TrainingFight;
  plan: CoursePlan;
  lesson?: TechListing;
  methodKey?: string;
  next?: NextStep | null;
  pausedExamples?: readonly ExampleBookmark[];
  select: (lesson: TechListing) => void;
  filter?: ActiveSetupFilter | null;
  filtering: boolean;
  toggleFilter: () => void;
  applyFilter: (choice?: string) => void;
}) {
  const { sections, methods } = plan;
  const active = sections.find((s) => lesson && s.rows.includes(lesson)) ?? sections[0];
  const selectedMethod =
    methods.find((method) => lesson && method.steps.includes(lesson)) ??
    methods.find((m) => m.key === methodKey) ??
    methods[0];
  const hands = methods.length > 1 && methods.every((m) => m.details?.target.toLowerCase().endsWith(' hand'));
  const choices = course.filter && [...course.filter.choices, { id: EVERY_SETUP, label: course.filter.everyLabel }];
  const choice = choices?.find((c) => c.id === filter?.choice);
  function row(t: TechListing, number?: number) {
    const selected = t === lesson;
    const missed = t.progress?.lastResult?.outcome === 'miss';
    const recommended = t.id === next?.techId;
    const paused = !selected && pausedWorld(t, pausedExamples, filter);
    const state = selected
      ? null
      : recommended
        ? next.revisit
          ? 'Revisit'
          : 'Next'
        : t.progress?.attempts && !paused
          ? 'Practiced'
          : null;
    return (
      <button
        key={t.id}
        type="button"
        tabIndex={-1}
        className="tp-choice tp-lesson"
        aria-current={selected || undefined}
        data-tech-id={t.id}
        onClick={() => select(t)}
      >
        {number && <span className="tp-node">{number}</span>}
        <span className="tp-choice-text">
          <b>{t.title}</b>
          {missed && (
            <small>
              Last miss{selected && t.progress?.lastResult?.reason ? `: ${t.progress.lastResult.reason}` : ''}
            </small>
          )}
        </span>
        {state && <small>{state}</small>}
        {paused && <small>Paused</small>}
        {!selected && <TrainingChevron />}
      </button>
    );
  }
  function methodRow(method: MethodPath) {
    const { details, topic, steps } = method;
    const pattern = details?.pattern;
    const name = methodName(method);
    // Named by its weapon and wall, the row says what those are for; named by its topic, the reverse.
    const byWeapon = name !== topic;
    const using = byWeapon ? details?.target : [details?.weapon, details?.where].filter(Boolean).join(' · ');
    return (
      <button
        key={method.key}
        type="button"
        tabIndex={-1}
        className="tp-choice tp-method"
        data-method={method.key}
        data-method-steps={steps.map((t) => t.id).join(' ')}
        aria-pressed={method === selectedMethod && active.title === 'Methods'}
        onClick={() => select(method.next ?? steps[0])}
      >
        <Weapon details={details} />
        <b>{name}</b>
        {using && (
          <span>
            {using}
            {byWeapon && pattern && (
              <small>
                {pattern.player}:{pattern.opponent}
              </small>
            )}
          </span>
        )}
      </button>
    );
  }
  function section(title: string, rows: readonly TechListing[]) {
    switch (title) {
      case 'Methods': {
        const method = selectedMethod;
        return (
          <section key={title} className="tp-methods">
            {(!hands || !course.intro) && <h2>{hands ? 'Which hand?' : title}</h2>}
            {hands ? (
              <div className="tp-hands">{methods.map(methodRow)}</div>
            ) : (
              plan.methodGroups.map(({ heading, methods: group }) => (
                <div key={group[0].key} className="tp-topic">
                  {heading !== group[0].topic && <h3>{heading}</h3>}
                  {group.map(methodRow)}
                </div>
              ))
            )}
            <div className="tp-steps">
              {method.payoff && <p>{method.payoff}</p>}
              {method.intro && <p>{method.intro}</p>}
              {method.steps.map((t, i) => row(t, method.alternatives ? undefined : i + 1))}
            </div>
          </section>
        );
      }
      case 'Exercises':
        return (
          <section key={title} className="tp-exercises">
            <h2>{title}</h2>
            {foldsExercises(plan) ? (
              <ExerciseGroups
                groups={plan.exercises}
                selected={[...plan.exercises].find(([, group]) => lesson && group.includes(lesson))?.[0] ?? null}
                row={row}
              />
            ) : (
              [...plan.exercises].map(([name, group]) => (
                <div key={name} className="tp-topic">
                  {name && group.length > 1 && <h3>{name}</h3>}
                  {group.map((t) => row(t))}
                </div>
              ))
            )}
          </section>
        );
      default:
        return (
          <section key={title}>
            <h2>{title}</h2>
            {rows.map((t, i) => row(t, title === 'Walkthrough' ? i + 1 : undefined))}
          </section>
        );
    }
  }
  return (
    <div className="tp-course">
      {course.filter && (
        <div className="tp-filter">
          {choice && (
            <button
              className="tp-link tp-chip"
              type="button"
              tabIndex={-1}
              aria-label={`Remove ${choice.label} filter`}
              onClick={() => applyFilter()}
            >
              {choice.label} ×
            </button>
          )}
          <button type="button" className="tp-link" tabIndex={-1} aria-expanded={filtering} onClick={toggleFilter}>
            {course.filter.label}
          </button>
        </div>
      )}
      {filtering && course.filter && choices && (
        <div className="tp-filter-options">
          <b>{course.filter.label}</b>
          {choices.map((c) => (
            <button
              key={c.id}
              type="button"
              tabIndex={-1}
              aria-pressed={c === choice}
              onClick={() => applyFilter(c.id)}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}
      {course.intro && <p className="tp-course-intro">{course.intro}</p>}
      {sections.length ? sections.map((s) => section(s.title, s.rows)) : <p>No lessons match this filter.</p>}
    </div>
  );
}
