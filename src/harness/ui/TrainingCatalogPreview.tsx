import { useEffect, useRef, useState } from 'react';
import { TRAINING_PANEL_WIDTH_PX, TutorialPickerModal } from '../../components/TutorialPickerModal';
import { type TrainingFight, trainingFights } from '../../components/trainingCourses';
import type { ExampleBookmark, LessonLaunch, LessonSelection, PendingLeave } from '../../training/lessonLaunch';
import type { TrainingControls } from '../../training/session';
import { drillRepeats, type TechListing, type TrainingSessionView } from '../../training/sessionView';
import { TRAINING_STRIP_FIXTURES, type TrainingStripFixture, watchAt } from './trainingStripFixtures';

// Display data only, not Techs: no run, registry entry, storage or encounter setup is created.
const names = [
  'The Inferno',
  'Fortis Colosseum',
  'Vardorvis',
  'Zulrah',
  'The Whisperer',
  'The Leviathan',
  'The Nightmare of Ashihama',
  'Chambers of Xeric: Challenge Mode',
  'The Corrupted Gauntlet',
  'Tombs of Amascut',
  'Theatre of Blood',
  'Great Olm',
  'The Maiden of Sugadinti',
  'Pestilent Bloat',
  'Nylocas Vasilias',
  'Sotetseg',
  'Xarpus',
  'Verzik Vitur',
  'Akkha',
  'Ba-Ba',
  'Kephri',
  'Zebak',
  'The Wardens',
  'Commander Zilyana',
  'General Graardor',
  'Kree’arra',
  'K’ril Tsutsaroth',
  'Alchemical Hydra',
  'Cerberus',
  'Corporeal Beast',
  'Dagannoth Kings',
  'Kalphite Queen',
  'Phantom Muspah',
  'Abyssal Sire',
  'Grotesque Guardians',
  'Phosani’s Nightmare',
  'Vorkath',
  'Zalcano',
  'Yama',
  'Duke Sucellus',
];
const stages = ['Opening waves', 'Range and mage waves', 'Jad', 'Triple Jads', 'Zuk'];
const path = [
  'Choose a starting tile',
  'Move into cover',
  'Find a safe target',
  'Change protection prayers',
  'Return to the pillar',
  'Separate the attackers',
  'Reposition between waves',
  'Read Jad’s attacks',
  'Pick up the healers',
  'Alternate between Jads',
  'Follow the shield',
  'Reach the last healers',
];
const methodPayoffs: Record<string, string> = {
  'Pillar stacks': 'Separate attackers using the north pillar.',
  'Alternating prayers': 'Switch between two protection prayers as you move.',
  'Corner traps': 'Keep one attacker behind the pillar.',
  'Shield turns': 'Stay behind the shield when it changes direction.',
  'Starting side': 'Pick the side of the pillar that gives you a clear shot.',
};
function listing(
  id: string,
  title: string,
  about: string,
  purpose: TechListing['purpose'],
  topic: string | null = null,
): TechListing {
  return {
    id,
    encounter: 'fixture',
    title,
    about,
    purpose,
    drillRepeats: drillRepeats({ purpose: purpose ?? undefined }),
    topic,
    topicInfo:
      topic && methodPayoffs[topic]
        ? {
            payoff: methodPayoffs[topic],
            ...(topic === 'Starting side' && { alternatives: ['fixture-west', 'fixture-east'] }),
          }
        : null,
    buildsOn: null,
    progress: null,
    unit: 'attempt',
  };
}
const longLessons = [
  ...path.map((title, i) => ({
    ...listing(`fixture-path-${i}`, title, `${title} during the wave sequence.`, 'learn'),
    buildsOn: i ? `fixture-path-${i - 1}` : null,
  })),
  listing('fixture-waves', 'The whole fight', 'Play through the waves together.', 'fight'),
  ...['Spot the stack', 'Step out from cover', 'Split the stack and attack'].map((title, i) => ({
    ...listing(`fixture-stack-${i}`, title, `${title} at the north pillar.`, 'method', 'Pillar stacks'),
    buildsOn: i ? `fixture-stack-${i - 1}` : null,
    progress: i === 0 ? { attempts: 1, successes: 0, goalVersion: 1 } : null,
  })),
  ...['Start with Magic', 'Add Ranged', 'Alternate while moving'].map((title, i) => ({
    ...listing(
      `fixture-alternate-${i}`,
      title,
      `${title} against a pair of attackers.`,
      'method',
      'Alternating prayers',
    ),
    buildsOn: i ? `fixture-alternate-${i - 1}` : null,
  })),
  listing('fixture-trap', 'Trap a melee attacker', 'Use the corner of the pillar as cover.', 'method', 'Corner traps'),
  listing('fixture-turn', 'Reverse direction', 'Stay in cover through a turn.', 'method', 'Shield turns'),
  listing('fixture-west', 'West side', 'Start west of the pillar.', 'method', 'Starting side'),
  listing('fixture-east', 'East side', 'Start east of the pillar.', 'method', 'Starting side'),
  ...stages.flatMap((stage, i) =>
    ['Opening position', 'Prayer switches', 'Target order', 'Recovery after a miss'].map((move, j) =>
      listing(`fixture-topic-${i}-${j}`, move, `Work on ${move.toLowerCase()} during ${stage}.`, 'drill', stage),
    ),
  ),
];

export function stressFights(count: 12 | 30 | 40): TrainingFight[] {
  // Exercise real Start here, Continue and miss links even in a full directory.
  const real = trainingFights();
  const remaining = names.filter((name) => !real.some((c) => c.title === name));
  return [
    ...real,
    ...remaining.slice(0, count - real.length).map((title, i) => ({
      id: `fixture-${i}`,
      title,
      summary:
        i === 0
          ? 'Work through the waves, triple Jads and Zuk.'
          : i === 1
            ? 'Practice the waves and the fight with Sol Heredit.'
            : 'Practice positioning and the opening attacks.',
      keywords: i === 0 ? 'Waves 1–68 TzKal-Zuk' : i === 1 ? 'Sol Heredit' : '',
      lessons: () =>
        i === 0
          ? longLessons
          : [listing(`fixture-single-${i}`, 'Opening position', 'Find your starting tile for the fight.', 'drill')],
    })),
  ];
}

export type CatalogPage = 'home' | 'fight' | 'dock' | 'preview' | 'single';

/** Three introductory steps, two three-step methods and three exercises across two groups. */
export function mixedCourse(): TrainingFight {
  const lessons = [
    ...longLessons.slice(0, 3),
    ...longLessons.filter((t) => t.id.startsWith('fixture-stack-') || t.id.startsWith('fixture-alternate-')),
    ...longLessons.filter((t) => ['fixture-topic-0-0', 'fixture-topic-0-1', 'fixture-topic-1-0'].includes(t.id)),
  ];
  return { ...stressFights(12).find((f) => f.id === 'fixture-0')!, lessons: () => lessons };
}

function catalog(count: 12 | 40, sample: string | null) {
  if (sample === 'mixed') return [mixedCourse()];
  if (sample === '30') return stressFights(30);
  if (sample === 'long' || sample === 'expanded') {
    const course = trainingFights().find((c) => c.id === 'great_olm')!;
    const extras = longLessons.slice(0, 12);
    return [
      {
        ...course,
        title: sample === 'long' ? 'Chambers of Xeric: Challenge Mode · Great Olm' : course.title,
        intro: course.intro && `${course.intro} `.repeat(3).trim(),
        lessons: () => [
          ...extras,
          ...course.lessons(),
          { ...longLessons[12], presentation: 'phase' as const, id: 'phase', title: 'Practice the final phase' },
          {
            ...longLessons[12],
            title: 'Practice the whole fight from the first attack through to the end of the final phase',
          },
        ],
      },
    ];
  }
  return sample === 'real' ? trainingFights() : stressFights(count);
}

const inactive = () => {};

// The returning learner saw the melee cue, not the default magic one. These are
// hand-built fixture positions, never engine inputs or persisted practice results.
const bookmarks: readonly ExampleBookmark[] = [
  { techId: 'olm-prayer-spheres', goalVersion: 1, variation: 2, position: 4 },
  { techId: 'olm-melee-cycle', goalVersion: 1, variation: 1, position: 11 },
];

function fixtureExample(selection: LessonSelection) {
  const clip = Object.values(TRAINING_STRIP_FIXTURES).find(
    (v) => v.techId === selection.techId && v.watch?.state === 'opening' && v.transport,
  );
  if (!clip?.watch) return null;
  const variation = selection.variation ?? 0;
  const saved =
    !selection.fromStart && bookmarks.find((b) => b.techId === selection.techId && b.variation === variation);
  if (!saved && !variation) return clip;
  const worlds = trainingFights()
    .flatMap((f) => f.lessons())
    .find((t) => t.id === selection.techId)?.variations;
  const world = worlds?.[variation];
  if (!worlds || !world) return clip;
  return watchAt(
    {
      ...clip,
      variation: { index: variation, name: world.name, count: worlds.length },
      watch: { ...clip.watch, variation, teaching: world.teaching ?? clip.watch.teaching },
    },
    saved ? saved.position : 0,
    saved ? 'paused' : 'opening',
  );
}

// ?trainingCatalog=12&sample=real&course=great_olm&lesson=olm-melee-cycle&layout=panel&study=playing
// Keep this fixture's launch/selection log and player independent of the real engine.
export function TrainingCatalogPreview({ count, page }: { count: 12 | 40; page: CatalogPage }) {
  const [params] = useState(() => new URLSearchParams(window.location.search));
  const [fights] = useState(() => catalog(count, params.get('sample')));
  const [open, setOpen] = useState(true);
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(window.innerWidth);
  const [pending, setPending] = useState<(PendingLeave & { resume?: ExampleBookmark }) | null>(null);
  const study = params.get('study');
  const [view, setView] = useState<TrainingSessionView | null>(() => {
    const key = `watch-${params.get('clip') ?? 'four'}-${study}` as TrainingStripFixture;
    return study ? (TRAINING_STRIP_FIXTURES[key] ?? null) : null;
  });
  const layout = params.get('layout');
  const docked =
    layout === 'auto'
      ? width >= TRAINING_PANEL_WIDTH_PX + 640
      : layout
        ? layout === 'panel'
        : page === 'dock' || page === 'preview';
  const missed = params.has('missed');
  const returning = params.has('bookmarks');
  const [protectedActivity, setProtectedActivity] = useState(params.has('protect') ? 'your Yama fight' : null);
  const [signKeyOpen, setSignKeyOpen] = useState(false);
  const tickMs =
    open && !pending && !signKeyOpen && params.get('trainingStripTicks') === '1' && view?.transport?.playing
      ? view.tickMs
      : null;
  useEffect(() => {
    if (tickMs === null) return;
    const timer = window.setInterval(() => {
      setView((v) => (v?.transport?.playing ? watchAt(v, v.transport.position + 1, 'playing') : v));
    }, tickMs);
    return () => window.clearInterval(timer);
  }, [tickMs]);
  const update = (position: number, play = false) =>
    setView((v) => v && watchAt(v, position, play ? 'playing' : 'paused'));
  const controls: TrainingControls = {
    pause: () => update(view?.transport?.position ?? 0),
    seek: (position) => update(position),
    step: (delta) => update((view?.transport?.position ?? 0) + delta),
    canReview: () => false,
    watch: inactive,
    openExample: inactive,
    play: inactive,
    replay: inactive,
    start: inactive,
    restart: inactive,
    solo: inactive,
    guided: inactive,
    startDrill: inactive,
    startGuided: inactive,
    retryUnaided: inactive,
    review: inactive,
    closeReview: inactive,
    setHelp: inactive,
    exit: inactive,
  };
  function launch(command: LessonLaunch) {
    window.__trainingStripCalls = [...(window.__trainingStripCalls ?? []), JSON.stringify(command)];
    if (protectedActivity) {
      setPending({
        current: protectedActivity,
        resume: command.kind === 'example' ? command.resume : undefined,
        destination:
          command.kind === 'tour'
            ? 'Getting Started'
            : (fights.flatMap((f) => f.lessons()).find((t) => t.id === command.techId)?.title ?? command.techId),
        action:
          command.kind === 'example'
            ? command.resume
              ? 'Open paused example'
              : 'Play example'
            : command.kind === 'tour'
              ? 'Start tour'
              : command.mode === 'guided'
                ? 'Guided'
                : 'Drill',
      });
    } else if (command.kind === 'example' && view?.transport)
      update(view.transport.ended ? 0 : view.transport.position, true);
  }
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', resize);
    if (params.has('layout'))
      document
        .querySelector<HTMLButtonElement>('.mobile-entry-actions .mobile-entry-stone:not(.mobile-entry-stone--primary)')
        ?.click();
    // Direct-load specimens for the LCD verifier, through the same fields and actions as a user.
    const field = host.current?.querySelector('input');
    const query = params.get('find');
    if (field && query) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, query);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const selector = params.has('confirm')
      ? '.ts-watch-actions button'
      : params.has('filters')
        ? '.tp-filter [aria-expanded=false]'
        : params.has('examples')
          ? '.tp-examples button[aria-expanded=false]'
          : params.has('tours')
            ? '.tp-tabs button:last-child'
            : null;
    if (selector) host.current?.querySelector<HTMLButtonElement>(selector)?.click();
    return () => window.removeEventListener('resize', resize);
  }, [params]);
  return (
    <div style={{ display: 'contents' }} ref={host}>
      <TutorialPickerModal
        open={open}
        fights={fights}
        initialCourseId={
          params.get('course') ?? (page === 'home' ? null : page === 'single' ? 'fixture-7' : 'fixture-0')
        }
        dock={docked ? { right: 0 } : null}
        initialTechId={params.get('lesson') ?? (page === 'preview' ? 'fixture-path-0' : null)}
        initialFilter={params.has('west') ? { encounter: 'great_olm', key: 'wall', choice: 'west' } : null}
        session={view && { view, controls }}
        onSignKeyChange={setSignKeyOpen}
        pausedExamples={returning ? bookmarks : undefined}
        onSelectLesson={returning ? (selection) => setView(selection && fixtureExample(selection)) : undefined}
        protectedActivity={protectedActivity}
        next={
          missed
            ? TRAINING_STRIP_FIXTURES['result-clean'].next
            : returning
              ? {
                  courseId: 'great_olm',
                  techId: 'olm-mage-cycle',
                  title: TRAINING_STRIP_FIXTURES['watch-three-opening'].title,
                  revisit: false,
                }
              : null
        }
        lastMiss={
          missed
            ? {
                techId: 'olm-melee-cycle',
                title: TRAINING_STRIP_FIXTURES['result-miss'].title,
                reason: TRAINING_STRIP_FIXTURES['result-miss'].review?.reason,
              }
            : null
        }
        pendingLeave={pending}
        onConfirmLeave={() => {
          if (pending?.resume) {
            setPending(null);
            setProtectedActivity(null);
          } else setOpen(false);
        }}
        onCancelLeave={() => setPending(null)}
        onClose={() => setOpen(false)}
        onLaunch={launch}
      />
    </div>
  );
}
