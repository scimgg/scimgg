import type { Tech } from '../model';
import { TrainingSession } from '../session';
import type { TrainingSessionView } from '../sessionView';
import { variationsOf } from '../tech';
import { type FakeFrame, FakeHost } from './fakeHost';
import { markerNpcs, markers } from './lessonFixtures';
import { engineFor } from './testEngine';

/**
 * A session on a fake host over the real engine, with the lesson fixtures it opens re-exported. Modules
 * that only need the declarations import `lessonFixtures.ts`, which does not load the engine.
 */

export * from './lessonFixtures';

/**
 * Session options that play exactly world `index` of `lesson` in Guided and Drill: its setup's and
 * arrangement's example was shown, and the pick among the worlds they share is this one.
 */
export function inWorld(lesson: Tech, index: number) {
  const worlds = variationsOf(lesson);
  const { variations } = lesson;
  const outcomes = worlds.flatMap((world, at) =>
    world.setup === worlds[index].setup && variations?.[at].arrangement === variations?.[index].arrangement ? [at] : [],
  );
  return { variation: index, pickVariation: () => outcomes.indexOf(index) };
}

export function open(
  subject: Tech,
  mode: 'solo' | 'guided' | 'watch' = 'solo',
  options?: ConstructorParameters<typeof TrainingSession<FakeFrame>>[3],
) {
  const host = new FakeHost(engineFor(subject));
  // The lobby has no NPCs: a Tech clicking the fixture's markers gets them on its samples, as a fight would.
  if (subject.spawns?.marker === markers) host.sampleNpcs = markerNpcs;
  const session = new TrainingSession<FakeFrame>(subject, host, mode, options);
  const views: TrainingSessionView[] = [];
  session.subscribe(() => views.push(session.getSnapshot()));
  return { host, session, views, view: () => session.getSnapshot() };
}
