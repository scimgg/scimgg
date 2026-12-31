// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mixedCourse, stressFights } from '../../harness/ui/TrainingCatalogPreview';
import { TRAINING_STRIP_FIXTURES } from '../../harness/ui/trainingStripFixtures';
import { TECHS } from '../../training/catalog';
import { EVERY_SETUP } from '../../training/model';
import { recordSoloVerdict, resetAllTechProgress } from '../../training/progress';
import type { TrainingControls } from '../../training/session';
import { coursePlan, foldsExercises } from '../LessonCourse';
import { TutorialPickerModal, type TutorialPickerModalProps } from '../TutorialPickerModal';
import { trainingFights } from '../trainingCourses';

const click = (name: RegExp | string) => fireEvent.click(screen.getByRole('button', { name }));
function search(value: string) {
  if (!screen.queryByRole('textbox')) click(/^Search .* lessons$/);
  fireEvent.change(screen.getByRole('textbox'), { target: { value } });
}
const row = (id: string) => document.querySelector<HTMLButtonElement>(`[data-tech-id="${id}"]`)!;
const selected = () => document.querySelector('[data-tech-id][aria-current="true"]');
const west = { encounter: 'great_olm', key: 'wall', choice: 'west' };
const olm = trainingFights().find((c) => c.id === 'great_olm')!;
const initialCourseId = olm.id;
const lesson = (id: string) => olm.lessons().find((t) => t.id === id)!;
const next = { courseId: olm.id, techId: 'olm-melee-setup', title: lesson('olm-melee-setup').title, revisit: false };
const lastMiss = {
  techId: 'olm-melee-cycle',
  title: lesson('olm-melee-cycle').title,
  reason: 'You stopped short of the Turn Olm tile.',
};

function show(extra: Partial<TutorialPickerModalProps> = {}) {
  const props = {
    open: true,
    onLaunch: vi.fn(),
    onSelectLesson: vi.fn(),
    onClose: vi.fn(),
    onDockedChange: vi.fn(),
    onCancelLeave: vi.fn(),
    onConfirmLeave: vi.fn(),
    ...extra,
  };
  return { ...render(<TutorialPickerModal {...props} />), props };
}

afterEach(() => {
  cleanup();
  resetAllTechProgress();
});

describe('Lessons home', () => {
  it('falls back to home from an untrained encounter and keeps course subtitles separate from the intro', () => {
    show({ initialCourseId: 'duke_sucellus' });
    expect(screen.queryByRole('button', { name: /Duke/ })).toBeNull();
    expect(selected()).toBeNull();
    const yama = trainingFights().find((c) => c.id === 'yama_p3')!;
    expect(screen.queryByText(yama.intro!)).toBeNull();
    click(/^Yama · Phase 3/);
    expect(screen.getByRole('heading', { name: 'Yama lessons' })).toBeVisible();
    expect(screen.getAllByText(yama.intro!)).toHaveLength(1);
    click('Lessons');
    expect(screen.getByRole('heading', { name: 'Boss lessons' })).toBeVisible();
  });
  it.each([
    ['Getting Started', 'main'],
    ['Advanced tools', 'advanced'],
    ['Plugins', 'plugins'],
  ])('starts %s directly from home through the shared launch callback', (label, tourId) => {
    const { props } = show();
    click(new RegExp(`^${label}`));
    expect(props.onLaunch).toHaveBeenCalledExactlyOnceWith({ kind: 'tour', tourId });
  });
  it.each([1, 4])('uses only author metadata to recommend an introduction in a %i-course directory', (count) => {
    const fights = stressFights(12)
      .filter((f) => !f.startHere)
      .slice(0, count);
    show({ fights });
    expect(screen.queryByText('Start here')).toBeNull();
    expect(screen.getByRole('button', { name: /^Getting Started/ })).toBeEnabled();
  });
  it('offers outcomes, a single metadata-driven starting point and simulator tours, not a second Start here', () => {
    const { props } = show();
    expect(screen.getByRole('heading', { name: 'Lessons' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Simulator tours' })).toBeVisible();
    for (const course of trainingFights()) expect(screen.getByText(course.summary!)).toBeVisible();
    expect(screen.queryByText(olm.intro!)).toBeNull();
    click(/^Zulrah .*Start here/);
    expect(selected()).toBe(row('zulrah-start-and-tail'));
    expect(props.onSelectLesson).toHaveBeenLastCalledWith(expect.objectContaining({ fromStart: true }));
    expect(screen.queryByText('Selected')).toBeNull();
    expect(screen.queryByText('Start here')).toBeNull();
    click('Lessons');
    expect(screen.getByText('Start here')).toBeVisible();
    expect(props.onSelectLesson).toHaveBeenLastCalledWith(null);
    expect(props.onLaunch).not.toHaveBeenCalled();
  });
  it('pins Continue separately from the missed step, opening either one without a launch', () => {
    const { props } = show({ next, lastMiss });
    expect(screen.getAllByText('Continue')).toHaveLength(1);
    click(`Last miss: ${lastMiss.title} ${lastMiss.reason}`);
    expect(selected()).toBe(row(lastMiss.techId));
    expect(row(next.techId)).toHaveTextContent('Next');
    click('Lessons');
    click(`Great Olm Next: ${next.title} Continue`);
    expect(selected()).toBe(row(next.techId));
    expect(props.onLaunch).not.toHaveBeenCalled();
  });
  it('does not mark a revisit as new', () => {
    show({ next: { ...next, revisit: true } });
    expect(screen.getByText(`Revisit: ${next.title}`)).toBeVisible();
  });
  it.each([30, 40] as const)('keeps all %i outcomes and tours reachable at scale', (count) => {
    const fights = stressFights(count);
    const { props } = show({ fights });
    expect(document.querySelectorAll('.tp-home .tp-choice')).toHaveLength(count);
    expect(document.querySelectorAll('.tp-home .tp-choice-text > span')).toHaveLength(count);
    click('Simulator tours');
    click(/^Getting Started/);
    expect(props.onLaunch).toHaveBeenCalledWith({ kind: 'tour', tourId: 'main' });
    click(`Boss lessons (${count})`);
    search('missingxyz');
    expect(screen.getByText('No matching lessons')).toBeVisible();
    click('Show all bosses');
    expect(document.querySelectorAll('.tp-home .tp-choice')).toHaveLength(count);
  });
  it('resumes the same tour without opening a new one', () => {
    const { props } = show({ runningTourId: 'plugins' });
    click(/^Plugins .*Resume tour/);
    expect(props.onClose).toHaveBeenCalledOnce();
    expect(props.onLaunch).not.toHaveBeenCalled();
  });
});

describe('paused examples and practice paths', () => {
  const sphere = { techId: 'olm-prayer-spheres', variation: 2, goalVersion: 1, position: 4 };
  const cycle = { techId: 'olm-melee-cycle', variation: 1, goalVersion: 1, position: 11 };
  const path = { ...next, techId: cycle.techId, title: lesson(cycle.techId).title };
  it.each([
    'your fight',
    'your lesson',
    'your tour',
  ])('only requests a held restore after an explicit action over %s', (protectedActivity) => {
    const { props, rerender } = show({ protectedActivity, pausedExamples: [sphere], next: path });
    click(`Paused example: ${lesson(sphere.techId).title}`);
    expect(props.onSelectLesson).not.toHaveBeenCalled();
    expect(props.onLaunch).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
    click('Open paused example');
    expect(props.onLaunch).toHaveBeenCalledExactlyOnceWith({
      kind: 'example',
      techId: sphere.techId,
      variation: 2,
      filter: null,
      resume: sphere,
    });
    rerender(
      <TutorialPickerModal
        {...props}
        pendingLeave={{
          current: protectedActivity,
          destination: lesson(sphere.techId).title,
          action: 'Open paused example',
        }}
      />,
    );
    expect(screen.getByRole('button', { name: 'Leave · Open paused example' })).toBeVisible();
    click('Cancel');
    expect(props.onCancelLeave).toHaveBeenCalledOnce();
    expect(props.onConfirmLeave).not.toHaveBeenCalled();
    expect(props.onSelectLesson).not.toHaveBeenCalled();
  });
  it('preserves Play over a protected activity on Continue, then offers a filtered restore on the paused row', () => {
    const { props } = show({
      protectedActivity: 'your fight',
      initialTechId: cycle.techId,
      initialFilter: west,
      initialFromStart: true,
      pausedExamples: [cycle],
    });
    expect(screen.getByRole('button', { name: 'Play' })).toBeVisible();
    fireEvent.click(row('olm-melee-setup'));
    expect(row(cycle.techId)).toHaveTextContent('Paused');
    fireEvent.click(row(cycle.techId));
    click('Open paused example');
    expect(props.onLaunch).toHaveBeenCalledExactlyOnceWith({
      kind: 'example',
      techId: cycle.techId,
      variation: 1,
      filter: west,
      resume: cycle,
    });
  });
  it('pauses but keeps the matching Watch when search hides the player', () => {
    const pause = vi.fn();
    const view = TRAINING_STRIP_FIXTURES['watch-four-playing'];
    const { props } = show({
      initialTechId: view.techId,
      session: { view, controls: { pause } as unknown as TrainingControls },
    });
    search('magic');
    search('magic sphere');
    click('Clear search');
    expect(pause).toHaveBeenCalledOnce();
    expect(props.onSelectLesson).toHaveBeenCalledOnce();
    expect(props.onLaunch).not.toHaveBeenCalled();
    expect(selected()).toBe(row(view.techId));
  });
  it('offers only the most recent paused example beside Continue, even when its exact destination is also Next', () => {
    const { props } = show({ next: path, pausedExamples: [cycle, sphere] });
    expect(screen.getAllByRole('button', { name: /Paused example:/ })).toHaveLength(1);
    click(/Great Olm.*Continue/);
    expect(props.onSelectLesson).toHaveBeenLastCalledWith({
      techId: cycle.techId,
      variation: 0,
      filter: null,
      fromStart: true,
    });
    click('Lessons');
    click(`Paused example: ${path.title}`);
    expect(selected()).toBe(row(cycle.techId));
    expect(props.onSelectLesson).toHaveBeenLastCalledWith({ techId: cycle.techId, variation: 1, filter: null });
    expect(props.onLaunch).not.toHaveBeenCalled();
  });
  it('shows a separate paused destination even with no progress, metadata start or current course', () => {
    const { props } = show({ fights: [olm], pausedExamples: [{ ...sphere, techId: 'gone' }, sphere] });
    expect(screen.queryByText('Continue')).toBeNull();
    click(`Paused example: ${lesson(sphere.techId).title}`);
    expect(props.onSelectLesson).toHaveBeenLastCalledWith({ techId: sphere.techId, variation: 2, filter: null });
    expect(screen.getByRole('button', { name: /Example: Melee sphere/ })).toBeVisible();
    expect(props.onLaunch).not.toHaveBeenCalled();
  });
  it('uses the explicit Next intent only once, not the identity of the lesson, and never forwards it to Play', () => {
    const { props, rerender } = show({
      initialTechId: cycle.techId,
      initialFromStart: true,
      next: path,
      pausedExamples: [cycle],
    });
    expect(props.onSelectLesson).toHaveBeenLastCalledWith({
      techId: cycle.techId,
      variation: 0,
      filter: null,
      fromStart: true,
    });
    click('Play');
    expect(props.onLaunch).toHaveBeenCalledExactlyOnceWith({
      kind: 'example',
      techId: cycle.techId,
      variation: 0,
      filter: null,
      play: true,
    });
    rerender(<TutorialPickerModal {...props} initialFromStart={false} />);
    expect(props.onSelectLesson).toHaveBeenLastCalledWith({ techId: cycle.techId, variation: 1, filter: null });
    fireEvent.click(row('olm-melee-setup'));
    expect(row(cycle.techId)).toHaveTextContent('Next');
    expect(row(cycle.techId)).toHaveTextContent('Paused');
    fireEvent.click(row(cycle.techId));
    expect(row(cycle.techId)).not.toHaveTextContent('Paused');
    expect(props.onSelectLesson).toHaveBeenLastCalledWith({ techId: cycle.techId, variation: 1, filter: null });
  });
  it('retains the chosen world across position updates, bookmark retirement and dock changes without reselecting', () => {
    const { props, rerender } = show({ initialTechId: sphere.techId, pausedExamples: [sphere] });
    rerender(<TutorialPickerModal {...props} pausedExamples={[{ ...sphere, position: 6 }]} dock={{ right: 0 }} />);
    rerender(<TutorialPickerModal {...props} pausedExamples={[]} />);
    expect(props.onSelectLesson).toHaveBeenCalledExactlyOnceWith({ techId: sphere.techId, variation: 2, filter: null });
    click('Play');
    expect(props.onLaunch).toHaveBeenLastCalledWith(expect.objectContaining({ variation: 2 }));
    fireEvent.click(row('olm-mage-cycle'));
    click(/^Handle a special, /);
    expect(row(sphere.techId)).not.toHaveTextContent('Paused');
  });
  it('respects an explicit search world and does not silently replace a filtered example', () => {
    const { props } = show({
      initialTechId: 'olm-melee-setup',
      initialFilter: { ...west, choice: 'east' },
      pausedExamples: [cycle, sphere],
    });
    expect(row(cycle.techId)).not.toHaveTextContent('Paused');
    click(/^Handle a special, /);
    expect(row(sphere.techId)).toHaveTextContent('Paused');
    fireEvent.click(row(cycle.techId));
    expect(props.onSelectLesson).toHaveBeenLastCalledWith({
      techId: cycle.techId,
      variation: 0,
      filter: { ...west, choice: 'east' },
    });
    click('Lessons');
    click(`Paused example: ${path.title}`);
    expect(props.onSelectLesson).toHaveBeenLastCalledWith({ techId: cycle.techId, variation: 1, filter: null });
    search('magic sphere');
    fireEvent.click(document.querySelector('.tp-matches .tp-choice')!);
    expect(props.onSelectLesson).toHaveBeenLastCalledWith({ techId: sphere.techId, variation: 0, filter: null });
    expect(props.onLaunch).not.toHaveBeenCalled();
  });
});

describe('a step with a linked exercise', () => {
  it('offers no separate link: the exercise is its own row, practiced from there', () => {
    const { props } = show({ initialTechId: 'zulrah-steps-together' });
    expect(selected()).toBe(row('zulrah-steps-together'));
    expect(screen.queryByText(/separately/)).toBeNull();
    expect(screen.queryByText(/^Back to/)).toBeNull();
    fireEvent.click(row('zulrah-venom-clouds'));
    click('Drill');
    expect(props.onLaunch).toHaveBeenCalledExactlyOnceWith({
      kind: 'practice',
      techId: 'zulrah-venom-clouds',
      mode: 'drill',
      variation: 0,
      filter: null,
    });
  });
});

describe('data-derived course sections', () => {
  it('shows Yama’s walkthrough, focused exercises, method and destination with one set of start controls', () => {
    show({ initialCourseId: 'yama_p3' });
    expect(selected()).toBe(row('yama-mage-prayers'));
    expect(document.querySelectorAll('[data-tech-id]')).toHaveLength(10);
    expect(row('yama-mage-phase').closest('section')).toHaveTextContent('Full fight');
    expect(row('yama-crash-read').closest('section')).toHaveTextContent('Exercises');
    expect(row('yama-melee-step-out').closest('section')).toHaveTextContent('Methods');
    expect(screen.getAllByRole('button', { name: 'Play' })).toHaveLength(1);
    expect(screen.queryByRole('navigation', { name: 'Course sections' })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Search Yama lessons' })).toBeVisible();
  });
  it('suggests the next unattempted step, then the whole phase, never requiring success', () => {
    const path = ['yama-mage-prayers', 'yama-mage-crash', 'yama-mage-waves', 'yama-mage-flares'];
    for (const [i, techId] of path.entries()) {
      recordSoloVerdict({ techId, goalVersion: TECHS.find((t) => t.id === techId)!.goalVersion, passed: false });
      const { unmount } = show({ initialCourseId: 'yama_p3' });
      expect(selected()).toBe(row(path[i + 1] ?? 'yama-mage-phase'));
      unmount();
    }
  });
  it('compares method explanations without launching, numbering the steps in buildsOn order', () => {
    const course = trainingFights().find((c) => c.title === 'General Graardor')!;
    const { props } = show({ initialCourseId: course.id });
    expect(selected()).toBe(row('bandos-run-under'));
    click(/^Door-altar/);
    const infoOf = (topic: string) => course.lessons().find((t) => t.topic === topic)!.topicInfo!;
    expect(screen.getByText(infoOf('Door-altar').payoff)).toBeVisible();
    const steps = [...document.querySelectorAll('.tp-steps [data-tech-id]')];
    for (const [i, t] of steps.entries()) {
      expect(t.querySelector('.tp-node')).toHaveTextContent(String(i + 1));
      const prerequisite = course.lessons().find((item) => item.id === t.getAttribute('data-tech-id'))!.buildsOn;
      if (prerequisite) expect(steps.slice(0, i)).toContain(row(prerequisite));
    }
    click(/^Shadow 5:0/);
    expect(selected()).toHaveTextContent(/^1/);
    expect(screen.getByText(infoOf('Shadow 5:0').payoff)).toBeVisible();
    expect(screen.getAllByText(course.intro!)).toHaveLength(1);
    expect(props.onLaunch).not.toHaveBeenCalled();
  });
  it('does not invent a course intro for a methods-only course', () => {
    const course = { ...olm, intro: undefined, lessons: () => olm.lessons().filter((t) => t.purpose === 'method') };
    show({ initialCourseId, fights: [course] });
    expect(document.querySelector('.tp-course-intro')).toBeNull();
    expect(screen.queryByText('Walkthrough')).toBeNull();
    expect(screen.getByText('Which hand?')).toBeVisible();
  });
  it.each([20, 21])('keeps search and real sections available across the old %i-lesson cutoff', (count) => {
    const source = stressFights(12).find((c) => c.id === 'fixture-0')!;
    const course = { ...source, lessons: () => source.lessons().slice(0, count) };
    show({ initialCourseId: course.id, fights: [course] });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('button', { name: /^Search .* lessons$/ })).toBeVisible();
    expect(screen.queryByRole('navigation', { name: 'Course sections' })).toBeNull();
    expect(row('fixture-path-10')).toHaveTextContent(/^11/);
    expect(screen.getByRole('heading', { name: 'Methods' })).toBeVisible();
    click(/^Pillar stacks/);
    expect(selected()).toBe(row('fixture-stack-1'));
    click(/^Alternating prayers/);
    expect(selected()).toBe(row('fixture-alternate-0'));
    expect(screen.getAllByRole('button', { name: 'Play' })).toHaveLength(1);
  });
  it('explains the selected hand above its steps and starts both hands at step one', () => {
    show({ initialCourseId });
    const intro = screen.getByText(olm.intro!);
    const hands = screen.getByRole('button', { name: /^Sanguinesti staff.*Mage hand/ });
    expect(screen.queryByRole('navigation', { name: 'Course sections' })).toBeNull();
    expect(intro.compareDocumentPosition(hands) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(hands.querySelector('small')).toHaveTextContent('3:0');
    expect(screen.getByText(lesson('olm-mage-drag').topicInfo!.payoff)).toBeVisible();
    expect(selected()).toBe(row('olm-mage-drag'));
    click(/^Dragon hunter lance/);
    expect(screen.getByText(lesson('olm-melee-cycle').topicInfo!.payoff)).toBeVisible();
    expect(selected()).toBe(row('olm-melee-cycle'));
    expect(row('olm-melee-cycle')).toHaveTextContent(/^1/);
    expect(row('olm-melee-setup')).toHaveTextContent(/^2/);
    expect(row('olm-melee-recover')).toHaveTextContent(/^3/);
    expect(screen.getByRole('heading', { name: 'Exercises' })).toBeVisible();
    expect(screen.queryByText('Full fight')).toBeNull();
    expect(screen.queryByText('Count guide')).toBeNull();
    click(/^Handle a special, /);
    fireEvent.click(document.querySelector('.tp-exercises [data-tech-id]')!);
    expect(row('olm-melee-cycle')).toBeVisible();
    expect(row('olm-mage-cycle')).toBeNull();
  });
  it('names the two Shadow rows by their wall, each with its own steps', () => {
    show({ initialCourseId });
    const rows = [
      [/^Shadow · West wall/, '12:0', ['west-start', 'west-lap']],
      [/^Shadow · East wall/, '8:1', ['east-start', 'east-lap']],
    ] as const;
    for (const [name, count, steps] of rows) {
      const method = screen.getByRole('button', { name });
      expect(method).toHaveTextContent(new RegExp(`Mage hand${count}$`));
      fireEvent.click(method);
      const ids = steps.map((step) => `olm-shadow-${step}`);
      expect(selected()).toBe(row(ids[0]));
      const listed = [...document.querySelectorAll('.tp-steps [data-tech-id]')];
      expect(listed.map((each) => each.getAttribute('data-tech-id'))).toEqual(ids);
      expect(screen.getByText(lesson(ids[0]).topicInfo!.payoff)).toBeVisible();
      for (const id of ids) {
        fireEvent.click(row(id)!);
        const page = document.querySelector('.tp-study')!;
        const lap = lesson(id).lap!;
        expect(page).toHaveTextContent(lap.sign);
        expect(page).toHaveTextContent("Don't stand on it. Numbers name tiles.");
        expect(page).toHaveTextContent('Start at LR.');
        expect(page.querySelector('dt[data-start]')).toHaveTextContent(lap.parts[lap.start].label);
        expect([...page.querySelectorAll('dd')].map((d) => d.textContent)).toEqual(lap.parts.map((p) => p.meaning));
        if (id === ids[0]) {
          expect(page).toHaveTextContent('casts every 5 ticks. Olm turns or attacks every 4');
          expect(page).toHaveTextContent('switch back to Accurate');
          expect(page.querySelectorAll('dt')).toHaveLength(2);
        }
      }
    }
  });
  it("leaves out the other wall's Shadow row under the wall filter", () => {
    show({ initialCourseId });
    click('Wall');
    click('West');
    expect(screen.getByRole('button', { name: /^Shadow · West wall/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Shadow · East wall/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Sanguinesti staff/ })).toBeVisible();
  });
  it('keeps an expanded course’s choice and explanation alongside its steps', () => {
    const extra = mixedCourse()
      .lessons()
      .filter((t) => t.purpose === 'learn');
    show({ initialCourseId, fights: [{ ...olm, lessons: () => [...extra, ...olm.lessons()] }] });
    expect(screen.getByText(olm.intro!)).toBeVisible();
    click(/^Dragon hunter lance/);
    expect(screen.getByText(lesson('olm-melee-cycle').topicInfo!.payoff)).toBeVisible();
    expect(selected()).toBe(row('olm-melee-cycle'));
  });
  it('reaches all 12 mixed-course IDs through the actual sections without inventing phases', () => {
    const course = mixedCourse();
    const { props } = show({ fights: [course], initialCourseId: course.id });
    const found = new Set<string>();
    function walk() {
      for (const button of document.querySelectorAll<HTMLButtonElement>('[data-tech-id]')) {
        fireEvent.click(button);
        found.add(button.dataset.techId!);
        expect(selected()).toBe(button);
      }
    }
    walk();
    click(/^Alternating prayers/);
    walk();
    expect(screen.queryByText('Phases')).toBeNull();
    expect(screen.queryByText('Full fight')).toBeNull();
    expect(found.size).toBe(12);
    expect(found).toEqual(new Set(course.lessons().map((t) => t.id)));
    expect(props.onLaunch).not.toHaveBeenCalled();
  });
  it('keeps a single exercise simple, with no empty groups or filter', () => {
    const course = stressFights(12).find((f) => f.id === 'fixture-2')!;
    show({ fights: [course], initialCourseId: course.id });
    expect(screen.getByRole('heading', { name: 'Exercises' })).toBeVisible();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByText('Filter')).toBeNull();
    expect(selected()).toBe(row('fixture-single-2'));
  });
  it('lists a phase separately from the full fight and keeps contract methods distinct', () => {
    const [one, two, three, four] = mixedCourse().lessons();
    const method = { ...four, topic: 'Pillar stacks' };
    const course = {
      ...olm,
      filter: undefined,
      lessons: () => [
        { ...one, presentation: 'phase' as const, purpose: 'drill' as const },
        { ...two, purpose: 'fight' as const },
        method,
        { ...method, id: three.id, encounter: 'contract' },
      ],
    };
    show({ fights: [course], initialCourseId });
    expect(screen.getByRole('heading', { name: 'Phases' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Full fight' })).toBeVisible();
    const options = screen.getAllByRole('button', { name: /Pillar stacks/ });
    fireEvent.click(options[1]);
    expect(selected()).toBe(row(three.id));
    fireEvent.click(options[0]);
    expect(selected()).toBe(row(method.id));
  });
});

describe('a course with many exercises', () => {
  const RESTART = 'Start again after a mistake';
  const SPECIAL = 'Handle a special';
  const ALONE = 'olm-turn-timing';
  /** The only shipped lesson of its group. */
  const RESTARTS = 'olm-mage-recover';
  // One group of several exercises is shipped: a stand-in moves one of them, for two.
  const course = {
    ...olm,
    lessons: () => olm.lessons().map((t) => (t.id === 'olm-prayer-spheres' ? { ...t, exerciseGroup: RESTART } : t)),
  };
  const group = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}, \\d+ exercises?$`) });
  const listed = () =>
    [...document.querySelectorAll('.tp-exercises [data-tech-id]')].map((each) => each.getAttribute('data-tech-id'));
  it.each(
    trainingFights().map((c) => [c.id, c] as const),
  )('folds the exercises of %s only where they are many', (id, c) => {
    expect(foldsExercises(coursePlan(c))).toBe(id === 'great_olm');
    show({ initialCourseId: id });
    expect(screen.queryAllByRole('button', { name: /, \d+ exercises?$/ })).toHaveLength(id === 'great_olm' ? 1 : 0);
    if (id !== 'great_olm') {
      const drills = c.lessons().filter((t) => t.purpose === 'drill');
      expect(new Set(listed())).toEqual(new Set(drills.map((t) => t.id)));
    }
  });
  it('shows each group’s name and count, one group’s exercises at a time, and selects nothing by it', () => {
    const { props } = show({ initialCourseId, fights: [course] });
    const before = selected();
    vi.mocked(props.onSelectLesson).mockClear();
    const inGroup = (name: string) =>
      course
        .lessons()
        .filter((t) => t.exerciseGroup === name)
        .map((t) => t.id);
    expect(listed()).toEqual([ALONE]);
    for (const [name, other] of [
      [RESTART, SPECIAL],
      [SPECIAL, RESTART],
    ]) {
      expect(group(name)).toHaveAccessibleName(`${name}, ${inGroup(name).length} exercises`);
      fireEvent.click(group(name));
      expect(group(name)).toHaveAttribute('aria-expanded', 'true');
      expect(group(other)).toHaveAttribute('aria-expanded', 'false');
      expect(new Set(listed())).toEqual(new Set([ALONE, ...inGroup(name)]));
    }
    fireEvent.click(group(SPECIAL));
    expect(listed()).toEqual([ALONE]);
    expect(selected()).toBe(before);
    expect(props.onSelectLesson).not.toHaveBeenCalled();
  });
  it('opens the selected lesson’s group by itself, also when a search chose it', () => {
    show({ initialTechId: RESTARTS, fights: [course] });
    expect(group(RESTART)).toHaveAttribute('aria-expanded', 'true');
    expect(selected()).toBe(row(RESTARTS));
    // Looking at the other group leaves the selection, and choosing in it keeps it open.
    fireEvent.click(group(SPECIAL));
    expect(document.querySelector('.tp-study')).toHaveAttribute('data-preview-tech-id', RESTARTS);
    fireEvent.click(row('olm-crystal-burst'));
    expect(group(SPECIAL)).toHaveAttribute('aria-expanded', 'true');
    search('restart the mage lap');
    fireEvent.click(document.querySelector('.tp-matches .tp-choice')!);
    expect(group(RESTART)).toHaveAttribute('aria-expanded', 'true');
    expect(selected()).toBe(row(RESTARTS));
  });
  it('lists an exercise with no other in its group itself, among the closed groups', () => {
    show({ initialCourseId });
    const timing = lesson('olm-turn-timing');
    expect(timing.exerciseGroup).toBeNull();
    expect(lesson(RESTARTS).exerciseGroup).toBe(RESTART);
    expect(listed()).toEqual([timing.id, RESTARTS]);
    for (const id of listed()) {
      fireEvent.click(row(id!));
      expect(selected()).toBe(row(id!));
    }
    expect(screen.queryByRole('button', { name: new RegExp(`^${RESTART}`) })).toBeNull();
    expect(group(SPECIAL)).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('a lesson with many examples', () => {
  it('says the wall and count once, then lists every example by its own name, the one shown among them', () => {
    // No shipped lesson has more than four on a wall: a stand-in with six.
    const few = lesson('olm-melee-recover');
    const [world] = few.variations!.filter((v) => v.setup === 'west');
    const all = Array.from({ length: 6 }, (_, index) => ({ ...world, index, name: `West wall, case ${index + 1}` }));
    const crowded = { ...few, variations: all };
    const { props } = show({
      initialTechId: few.id,
      initialFilter: west,
      fights: [{ ...olm, lessons: () => olm.lessons().map((t) => (t.id === few.id ? crowded : t)) }],
    });
    const shown = all.find((v) => v.watchFirst) ?? all[0];
    const own = (name: string) => {
      const rest = name.replace(/^West wall, /, '');
      return rest.charAt(0).toUpperCase() + rest.slice(1);
    };
    const chooser = screen.getByRole('button', { name: new RegExp(`^West wall · ${all.length} examples`) });
    expect(chooser).toHaveTextContent(own(shown.name));
    fireEvent.click(chooser);
    const options = [...document.querySelectorAll('.tp-examples button')].slice(1);
    expect(options.map((b) => b.textContent)).toEqual(all.map((v) => own(v.name)));
    expect(options.filter((b) => b.getAttribute('aria-current') === 'true').map((b) => b.textContent)).toEqual([
      own(shown.name),
    ]);
    const other = all.find((v) => v !== shown)!;
    click(own(other.name));
    expect(props.onSelectLesson).toHaveBeenLastCalledWith(expect.objectContaining({ variation: other.index }));
  });
  it('keeps a small set by its full names', () => {
    show({ initialTechId: 'olm-mage-repeat' });
    const [first, second] = lesson('olm-mage-repeat').variations!;
    click(/^Example: /);
    expect(document.querySelector('.tp-examples')).toHaveTextContent(first.name);
    expect(document.querySelector('.tp-examples')).toHaveTextContent(second.name);
  });
});

describe('the count of a whole lap', () => {
  it('is on the goal of the lesson that plays it, never on a step’s', () => {
    show({ initialTechId: 'olm-melee-cycle' });
    const goal = () => document.querySelector('.tp-goal')!.textContent;
    expect(goal()).toBe(`Goal (4:1) ${lesson('olm-melee-cycle').about}`);
    fireEvent.click(row('olm-melee-setup'));
    expect(goal()).toBe(`Goal ${lesson('olm-melee-setup').about}`);
  });
});

describe('finding a part of a lap', () => {
  const opening = TRAINING_STRIP_FIXTURES['watch-shadow-opening'];
  const pull = opening.watch!;
  const playing = (view = opening) => ({
    view,
    controls: { seek: vi.fn(), pause: vi.fn() } as never as TrainingControls,
  });
  function find(session: ReturnType<typeof playing>, extra: Partial<TutorialPickerModalProps> = {}) {
    const shown = show({ initialCourseId, session, ...extra });
    search('PULL');
    const hit = screen.getByRole('button', { name: /\(includes PULL\)/ });
    expect(shown.props.onLaunch).not.toHaveBeenCalled();
    fireEvent.click(hit);
    expect(selected()).toBe(row('olm-shadow-west-lap'));
    return shown;
  }
  it('selects the lap and holds its fresh example on that part, once', () => {
    expect(pull.state).toBe('opening');
    const mark = pull.study!.marks.find((m) => m.tag === 'PULL' && !m.repeat)!;
    const session = playing();
    const { props, rerender } = find(session);
    expect(session.controls.seek).toHaveBeenCalledExactlyOnceWith(mark.frame);
    rerender(<TutorialPickerModal {...props} session={{ ...session }} />);
    expect(session.controls.seek).toHaveBeenCalledOnce();
    expect(props.onLaunch).not.toHaveBeenCalled();
  });
  it('leaves a paused example on its own frame, and touches nothing over a protected activity', () => {
    const paused = playing(TRAINING_STRIP_FIXTURES['watch-shadow-paused']);
    find(paused);
    expect(paused.controls.seek).not.toHaveBeenCalled();
    cleanup();
    const kept = playing();
    find(kept, { protectedActivity: 'your fight' });
    expect(kept.controls.seek).not.toHaveBeenCalled();
  });
  it('opens the lap as usual for any other search', () => {
    const session = playing();
    show({ initialCourseId, session });
    search('shadow west full cycle');
    fireEvent.click(document.querySelector('.tp-matches .tp-choice')!);
    expect(session.controls.seek).not.toHaveBeenCalled();
  });
});

describe('subject search and the optional setup filter', () => {
  it('says advice every match shares once, over the matches', () => {
    show({ initialCourseId });
    search('shadow');
    const { intro } = lesson('olm-shadow-west-lap').topicInfo!;
    expect(lesson('olm-shadow-east-lap').topicInfo!.intro).toBe(intro);
    expect(screen.getAllByText(intro!)).toHaveLength(1);
    search('mage hand');
    expect(screen.queryByText(intro!)).toBeNull();
  });
  it('browses without a search field, with search and dismissal available from either header', () => {
    const { props } = show();
    for (const label of ['Search all lessons', 'Search Great Olm lessons']) {
      if (label !== 'Search all lessons') click(/^Great Olm/);
      const toggle = screen.getByRole('button', { name: label });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('textbox')).toBeNull();
      fireEvent.click(toggle);
      expect(screen.getByRole('textbox', { name: label })).toBeVisible();
      fireEvent.click(toggle);
      expect(screen.queryByRole('textbox')).toBeNull();
    }
    expect(props.onLaunch).not.toHaveBeenCalled();
  });
  it('explains an unknown global count without inventing a method', () => {
    show();
    search('4:0');
    expect(screen.getByText(/first number is how many times you attack/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /4:0/ })).toBeNull();
    click('Show all bosses');
    expect(screen.getByText('Boss lessons')).toBeVisible();
  });
  it('keeps a global stage query on Back, without launching a lesson while typing', () => {
    const { props } = show({ fights: stressFights(12) });
    search('Zuk');
    expect(screen.queryByRole('button', { name: /^Yama/ })).toBeNull();
    expect(props.onSelectLesson).not.toHaveBeenCalled();
    fireEvent.click(document.querySelector('.tp-matches .tp-choice')!);
    click('Results');
    expect(screen.getByRole('textbox')).toHaveValue('Zuk');
    expect(props.onLaunch).not.toHaveBeenCalled();
  });
  it.each([
    ['Follow the shield', 'fixture-path-10', '11'],
    ['Split the stack and attack', 'fixture-stack-2', '3'],
  ])('finds %s in the dock and keeps its original step number and selection across a blank search', (title, id, number) => {
    const { props } = show({ fights: stressFights(12), initialCourseId: 'fixture-0', dock: { right: 0 } });
    search(title);
    click(new RegExp(`^${title}`));
    expect(selected()).toBe(row(id));
    expect(row(id).querySelector('.tp-node')).toHaveTextContent(number);
    search('xyzzy');
    expect(screen.getByText('No matching lessons')).toBeVisible();
    click('Clear search');
    expect(selected()).toBe(row(id));
    expect(props.onLaunch).not.toHaveBeenCalled();
  });
  it('applies search intent without starting, then launches the selected example and practice through the shared callback', () => {
    const { props } = show();
    search('4:1 west drill');
    const result = screen.getByText(lesson('olm-melee-cycle').title).closest('button')!;
    expect(result).toHaveTextContent(/Great Olm/);
    fireEvent.click(result);
    expect(selected()).toBe(row('olm-melee-cycle'));
    expect(props.onSelectLesson).toHaveBeenLastCalledWith({ techId: 'olm-melee-cycle', variation: 1, filter: west });
    expect(screen.getByRole('button', { name: 'Drill' })).toHaveClass('osrs-btn--primary');
    expect(props.onLaunch).not.toHaveBeenCalled();
    click('Play');
    expect(props.onLaunch).toHaveBeenLastCalledWith({
      kind: 'example',
      techId: 'olm-melee-cycle',
      variation: 1,
      filter: west,
      play: true,
    });
    click('Drill');
    expect(props.onLaunch).toHaveBeenLastCalledWith({
      kind: 'practice',
      techId: 'olm-melee-cycle',
      mode: 'drill',
      variation: 1,
      filter: west,
    });
    click('Results');
    expect(screen.getByRole('textbox')).toHaveValue('4:1 west drill');
  });
  it('never combines an incompatible wall and recognition outcome', () => {
    const { props } = show();
    search('olm east hit drill');
    fireEvent.click(document.querySelector('.tp-matches .tp-choice')!);
    const call = vi.mocked(props.onSelectLesson).mock.calls.at(-1)![0]!;
    expect(call.filter?.choice).toBe('east');
    const world = olm.lessons().find((t) => t.id === call.techId)?.variations?.[call.variation!];
    expect(world?.setup).toBe('east');
    expect(props.onLaunch).not.toHaveBeenCalled();
  });
  it.each([
    null,
    west,
  ])('opens on the first example of the wall with filter %j, and practices from whichever is shown', (filter) => {
    const { props } = show({ initialCourseId, initialFilter: filter, initialTechId: 'olm-mage-repeat' });
    const examples = olm
      .lessons()
      .find((t) => t.id === 'olm-mage-repeat')!
      .variations!.filter((v) => v.setup === (filter?.choice ?? 'east'));
    expect(examples).toHaveLength(2);
    const [opened, other] = examples;
    expect(screen.getByRole('button', { name: /^Example:/ })).toHaveTextContent(opened.name);
    expect(props.onSelectLesson).toHaveBeenLastCalledWith({
      techId: 'olm-mage-repeat',
      variation: opened.index,
      filter,
    });
    click(/^Example:/);
    click(other.name);
    expect(props.onSelectLesson).toHaveBeenLastCalledWith({
      techId: 'olm-mage-repeat',
      variation: other.index,
      filter,
    });
    expect(props.onLaunch).not.toHaveBeenCalled();
    click('Guided');
    expect(props.onLaunch).toHaveBeenCalledExactlyOnceWith({
      kind: 'practice',
      techId: 'olm-mage-repeat',
      mode: 'guided',
      variation: other.index,
      filter,
    });
  });
  it('keeps the filter for compatible steps, excludes an unavailable world and clears it on leaving', () => {
    const example = olm.lessons().find((t) => t.id === 'olm-melee-recover')!;
    const restricted = { ...example, variations: example.variations?.slice(0, 1) };
    const course = { ...olm, lessons: () => olm.lessons().map((t) => (t.id === example.id ? restricted : t)) };
    const { props } = show({ initialCourseId, fights: [course] });
    click('Wall');
    click('West');
    click(/^Dragon hunter lance/);
    expect(row(example.id)).toBeNull();
    fireEvent.click(row('olm-melee-setup'));
    click('Guided');
    expect(props.onLaunch).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'guided', filter: west }));
    click('Remove West filter');
    expect(row(example.id)).toBeVisible();
    click('Wall');
    click('West');
    click('Lessons');
    click(/^Great Olm/);
    expect(screen.queryByRole('button', { name: 'Remove West filter' })).toBeNull();
    expect(document.querySelector('.tp-study')).not.toHaveTextContent(/Both walls|East wall|West wall/);
  });
  it('offers East, West and Both walls, none of them chosen by default, each with a chip that removes it', () => {
    const { props } = show({ initialCourseId });
    const options = () => [...document.querySelectorAll<HTMLElement>('.tp-filter-options button')];
    const pressed = () => options().flatMap((b) => (b.getAttribute('aria-pressed') === 'true' ? [b.textContent] : []));
    click('Wall');
    expect(options().map((b) => b.textContent)).toEqual(['East', 'West', 'Both walls']);
    expect(pressed()).toEqual([]);
    fireEvent.click(row('olm-mage-splash'));
    const lessons = document.querySelectorAll('[data-tech-id]').length;
    const both = { ...west, choice: EVERY_SETUP };
    click('Wall');
    click('Both walls');
    // Nothing is left out, and the example opens on its usual wall.
    expect(document.querySelectorAll('[data-tech-id]')).toHaveLength(lessons);
    const usual = lesson('olm-mage-splash').variations![0];
    expect(usual.setup).toBe('east');
    const opened = { techId: 'olm-mage-splash', variation: usual.index };
    expect(props.onSelectLesson).toHaveBeenLastCalledWith({ ...opened, filter: both });
    click('Drill');
    expect(props.onLaunch).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'drill', filter: both }));
    click('Wall');
    expect(pressed()).toEqual(['Both walls']);
    click('Remove Both walls filter');
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
    expect(props.onSelectLesson).toHaveBeenLastCalledWith({ ...opened, filter: null });
    click('Drill');
    expect(props.onLaunch).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'drill', filter: null }));
  });
  it('launches practice from the example it shows, also over a fight where it is only text', () => {
    const { props } = show({
      initialTechId: 'olm-melee-cycle',
      initialFilter: west,
      protectedActivity: 'your Great Olm fight',
    });
    const launched = (variation: number, filter: typeof west | null) => {
      for (const mode of ['guided', 'drill'] as const) {
        click(mode === 'guided' ? 'Guided' : 'Drill');
        const launch = { kind: 'practice', techId: 'olm-melee-cycle', mode, variation, filter };
        expect(props.onLaunch).toHaveBeenLastCalledWith(launch);
      }
    };
    launched(1, west);
    click('Remove West filter');
    launched(0, null);
    expect(props.onSelectLesson).not.toHaveBeenCalled();
  });
  it('goes back to the usual wall when West is removed or both are mixed, though its example is paused there', () => {
    const paused = { techId: 'olm-melee-cycle', goalVersion: 1, variation: 1, position: 4 };
    const { props } = show({ initialTechId: 'olm-melee-cycle', initialFilter: west, pausedExamples: [paused] });
    expect(props.onSelectLesson).toHaveBeenLastCalledWith({ techId: 'olm-melee-cycle', variation: 1, filter: west });
    click('Remove West filter');
    expect(props.onSelectLesson).toHaveBeenLastCalledWith({ techId: 'olm-melee-cycle', variation: 0, filter: null });
    click('Wall');
    click('Both walls');
    const both = { ...west, choice: EVERY_SETUP };
    expect(props.onSelectLesson).toHaveBeenLastCalledWith({ techId: 'olm-melee-cycle', variation: 0, filter: both });
    // West asked for again restores its pause.
    click('Wall');
    click('West');
    expect(props.onSelectLesson).toHaveBeenLastCalledWith({ techId: 'olm-melee-cycle', variation: 1, filter: west });
  });
  it.each(['2:0', '13:0', '7:0', '4:0'])('explains %s without offering a nonexistent lesson', (count) => {
    const { props } = show({ initialCourseId });
    search(count);
    expect(screen.getByText('No lesson for this one yet.')).toBeVisible();
    expect(screen.getByText(/first number is how many times you attack/)).toBeVisible();
    expect(document.querySelector('.tp-study')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
    click('Show all lessons');
    expect(selected()).toBe(row('olm-mage-drag'));
    expect(props.onLaunch).not.toHaveBeenCalled();
  });
  it('opens search hits for tours without starting them', () => {
    const { props } = show();
    search('plugins');
    fireEvent.click(document.querySelector('.tp-matches .tp-choice')!);
    expect(props.onLaunch).not.toHaveBeenCalled();
    click('Start tour');
    expect(props.onLaunch).toHaveBeenCalledWith({ kind: 'tour', tourId: 'plugins' });
  });
});

describe('one selection across presentations and leave protection', () => {
  it('keeps the tour’s chooser modal and confirms Play, not selection, before replacing it', () => {
    const { props, rerender } = show({
      initialCourseId,
      dock: { right: 0 },
      runningTourId: 'main',
      protectedActivity: 'Getting Started',
    });
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
    fireEvent.click(row('olm-mage-cycle'));
    expect(props.onLaunch).not.toHaveBeenCalled();
    click('Play');
    expect(props.onLaunch).toHaveBeenCalledWith(expect.objectContaining({ kind: 'example', play: true }));
    rerender(
      <TutorialPickerModal
        {...props}
        pendingLeave={{
          current: 'Getting Started',
          destination: 'Keep Olm turning as you cast',
          action: 'Play example',
        }}
      />,
    );
    click('Leave · Play example');
    expect(props.onConfirmLeave).toHaveBeenCalledOnce();
    expect(props.onLaunch).toHaveBeenCalledOnce();
  });
  it.each(['guided', 'drill'] as const)('switches the selected preview and starts %s directly, never Play', (mode) => {
    const { props } = show({ initialCourseId: 'yama_p3', initialTechId: 'yama-mage-flares', dock: { right: 0 } });
    expect(selected()).toBe(row('yama-mage-flares'));
    for (const techId of ['yama-mage-crash', 'yama-mage-waves']) {
      fireEvent.click(row(techId));
      expect(selected()).toBe(row(techId));
      expect(document.querySelector('[data-preview-tech-id]')).toHaveAttribute('data-preview-tech-id', techId);
      expect(props.onSelectLesson).toHaveBeenLastCalledWith(expect.objectContaining({ techId }));
    }
    expect(props.onLaunch).not.toHaveBeenCalled();
    click(mode === 'guided' ? 'Guided' : 'Drill');
    expect(props.onLaunch).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ kind: 'practice', techId: 'yama-mage-waves', mode }),
    );
    for (const button of screen.getAllByRole('button')) expect(button.tabIndex).toBe(-1);
  });
  it('docks next to the scene without treating scene input as a dismissal', () => {
    const { props, rerender } = show({ initialCourseId, dock: { right: 320 } });
    const overlay = document.querySelector<HTMLElement>('.tp-overlay')!;
    expect(overlay.style.getPropertyValue('--tp-dock-right')).toBe('320px');
    fireEvent.pointerDown(overlay, { button: 0 });
    fireEvent.click(overlay, { button: 0 });
    expect(props.onClose).not.toHaveBeenCalled();
    rerender(<TutorialPickerModal {...props} dock={null} />);
    expect(props.onDockedChange).toHaveBeenLastCalledWith(false);
    rerender(<TutorialPickerModal {...props} />);
    expect(props.onDockedChange).toHaveBeenLastCalledWith(true);
  });
  it('keeps the selected step, pause control and held filter through a dock change', () => {
    const pause = vi.fn();
    const view = TRAINING_STRIP_FIXTURES['watch-four-playing'];
    const { props, rerender, unmount } = show({
      initialCourseId,
      initialTechId: view.techId,
      dock: { right: 32 },
      session: { view, controls: { pause } as unknown as TrainingControls },
    });
    expect(props.onDockedChange).toHaveBeenCalledWith(true);
    expect(screen.getByRole('dialog')).not.toHaveAttribute('aria-modal');
    rerender(<TutorialPickerModal {...props} dock={null} />);
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
    expect(selected()).toBe(row(view.techId));
    click('Pause');
    expect(pause).toHaveBeenCalledOnce();
    expect(props.onSelectLesson).toHaveBeenCalledOnce();
    expect(props.onLaunch).not.toHaveBeenCalled();
    unmount();
    expect(props.onDockedChange).toHaveBeenLastCalledWith(false);
  });
  it('leaves the engine alone while browsing, then names the exact pending launch and cancels stale requests', () => {
    const pendingLeave = {
      current: 'your Yama fight',
      destination: 'Run the full melee cycle',
      action: 'Play example',
    };
    const { props, rerender } = show({ initialCourseId, protectedActivity: pendingLeave.current });
    click(/^Dragon hunter lance/);
    expect(props.onSelectLesson).not.toHaveBeenCalled();
    expect(props.onLaunch).not.toHaveBeenCalled();
    click('Play');
    expect(props.onLaunch).toHaveBeenCalledOnce();
    rerender(<TutorialPickerModal {...props} pendingLeave={pendingLeave} />);
    expect(screen.getByText('Leave your Yama fight?')).toBeVisible();
    expect(document.querySelector('.tp-notice')).toHaveTextContent(pendingLeave.destination);
    click('Cancel');
    expect(props.onCancelLeave).toHaveBeenCalledOnce();
    fireEvent.click(row('olm-melee-setup'));
    expect(props.onCancelLeave).toHaveBeenCalledTimes(2);
    search('mage');
    expect(props.onCancelLeave).toHaveBeenCalledTimes(3);
    expect(props.onConfirmLeave).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
  });
  it('confirms tours inline without issuing a second launch', () => {
    const pendingLeave = { current: 'your lesson', destination: 'Plugins', action: 'Start tour' };
    const { props, rerender } = show({ protectedActivity: pendingLeave.current });
    click(/^Plugins/);
    expect(props.onLaunch).toHaveBeenCalledWith({ kind: 'tour', tourId: 'plugins' });
    rerender(<TutorialPickerModal {...props} pendingLeave={pendingLeave} />);
    click('Cancel');
    expect(props.onCancelLeave).toHaveBeenCalledOnce();
    expect(screen.getByRole('heading', { name: 'Lessons' })).toBeVisible();
    expect(props.onConfirmLeave).not.toHaveBeenCalled();
    click('Leave · Start tour');
    expect(props.onConfirmLeave).toHaveBeenCalledOnce();
    expect(props.onLaunch).toHaveBeenCalledOnce();
  });
  it('closes on ×, Escape or a completed left backdrop click, not a right click, down alone or drag out', () => {
    const { props } = show();
    const overlay = document.querySelector('.tp-overlay')!;
    const inside = screen.getByRole('dialog');
    fireEvent.pointerDown(overlay, { button: 2 });
    fireEvent.contextMenu(overlay);
    fireEvent.click(overlay, { button: 2 });
    fireEvent.pointerDown(inside, { button: 0 });
    fireEvent.click(overlay);
    fireEvent.pointerDown(overlay, { button: 0 });
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.click(overlay, { button: 0 });
    expect(props.onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: 'Escape' });
    click('Close lessons');
    expect(props.onClose).toHaveBeenCalledTimes(3);
    for (const b of screen.getAllByRole('button')) expect(b.tabIndex).toBe(-1);
  });
});
