import { PrayerType } from '../../../types/simulation';
import type {
  BeatApplicability,
  BeatContext,
  Comparability,
  ExampleMatch,
  Hazard,
  OffsetInput,
  Outcome,
  Sample,
  TickInput,
  Variation,
} from '../../model';
import { beforeOffset, decision, tech, walkTo } from '../../tech';
import {
  attackSergeant,
  bandos,
  livingSergeants,
  protectAgainst,
  SERGEANT_CLOCK,
  SERGEANTS,
  sergeantAttacked,
  sergeantDueOn,
} from './binding';
import { lapsThrough } from './doorAltar';
import { CLEANUP_SEEDS, GRAARDOR_DIES_ON, STEELWILL_DIES_ON } from './seeds';

/**
 * Grimspike and Strongstack attacking on different ticks, after Graardor and Steelwill are dead: the
 * player stands still beside Strongstack and switches between Protect from Missiles and Protect from
 * Melee so each attack is launched into its own prayer (policy 5). The fight is the clean-up's, played
 * with ordinary inputs: the lap up to Graardor's death, Steelwill killed under Protect from Magic, then
 * Protect from Missiles and, in three of the four worlds, a run north as Steelwill dies. Strongstack is
 * due to swing the tick after; the run leaves him a tile behind for each tile past the first, and he
 * swings on the tick he steps back beside the player, so his clock lands that many ticks later. Grimspike
 * keeps his spawn tile and his own clock. Standing still, nothing moves either clock again
 * (`__tests__/offtickProof.test.ts`).
 *
 * Every launch the learner has a hand in is judged once, by the prayer on its launch tick, whatever it
 * rolled. Each cycle starts on one of Grimspike's throws, the cue the learner answers, and judges
 * Strongstack's swing in it and Grimspike's next throw, which starts the next cycle. The learner has the
 * fight from the seek, so the first cycle also judges the throw it starts on, under the Protect from
 * Missiles the situation turns on: a cycle never judges its own start sample, so it reads that sample
 * back on its first tick, and a miss is told then, a tick after the throw.
 */

/** The seek: the tick before Grimspike's first throw of the drill, the arrangement long settled. */
const SEEK = 100;
/** Grimspike's first throw of the drill, in every world: the first cycle's start. */
const FIRST_THROW = SEEK + 1;
/** Where the player stands as Steelwill dies, Strongstack on the tile south of them. */
const STANDING = [54, 52] as const;

interface World {
  readonly name: string;
  /** Ticks from Grimspike's throw to Strongstack's swing. */
  readonly gap: number;
  /** Tiles the player runs north as Steelwill dies. */
  readonly north: number;
}

/** The wide gaps first: Watch opens on the first. */
const WORLDS: readonly World[] = [
  { name: 'Strongstack two ticks after Grimspike', gap: 2, north: 0 },
  { name: 'Strongstack two ticks before Grimspike', gap: 3, north: 2 },
  { name: 'Strongstack one tick after Grimspike', gap: 1, north: 5 },
  { name: 'Strongstack one tick before Grimspike', gap: 4, north: 3 },
];

const PAIR = ['grimspike', 'strongstack'] as const;
const MELEE = protectAgainst('strongstack');
const MISSILES = protectAgainst('grimspike');

function prefix(world: World): TickInput[] {
  return [
    ...lapsThrough(GRAARDOR_DIES_ON - 1),
    { beforeTick: GRAARDOR_DIES_ON + 1, input: protectAgainst('steelwill') },
    { beforeTick: GRAARDOR_DIES_ON + 1, input: attackSergeant('steelwill') },
    { beforeTick: STEELWILL_DIES_ON + 1, input: MISSILES },
    ...(world.north === 0
      ? []
      : [{ beforeTick: STEELWILL_DIES_ON + 1, input: walkTo([STANDING[0], STANDING[1] + world.north]) }]),
  ];
}

const situationOf = (world: World) =>
  bandos.situation({ sergeants: true, ...CLEANUP_SEEDS, prefix: prefix(world), throughTick: SEEK });

const MELEE_PROMPT = 'Switch to Protect from Melee.';
const MISSILES_PROMPT = 'Switch to Protect from Missiles.';

/**
 * Where two switches are a tick apart there is time to read one line, so one says both: the swing a
 * tick after the throw, and the axe a tick after the swing (which opens the next cycle).
 */
function example(world: World): OffsetInput[] {
  const melee = beforeOffset(1, MELEE);
  const missiles = beforeOffset(world.gap + 1, MISSILES);
  if (world.gap === 1) {
    return [
      decision(MELEE_PROMPT, melee, 'Protect from Melee, then Missiles after his swing.'),
      decision(MISSILES_PROMPT, missiles, null),
    ];
  }
  return [
    decision(MELEE_PROMPT, melee),
    world.gap === SERGEANT_CLOCK - 1
      ? decision(MISSILES_PROMPT, missiles, 'Protect from Missiles, then Melee after the axe.')
      : decision(MISSILES_PROMPT, missiles),
  ];
}

const TOGETHER = 'The sergeants are attacking together. Restart to practice switching.';

/**
 * The cycle's launch by `sergeant` after its start sample, judged by the prayer on its launch sample
 * however little it rolled. Both sergeants launching on one sample cannot be prayed against.
 */
function launchedInto(
  sergeant: 'grimspike' | 'strongstack',
  name: string,
  unprotected: string,
  unseen?: string,
): Outcome {
  const other = sergeant === 'grimspike' ? 'strongstack' : 'grimspike';
  return {
    name,
    observe: (sample, cycle) => {
      if (cycle.offset < 1) return null;
      if (sergeantAttacked(sample, sergeant)) {
        if (sergeantAttacked(sample, other)) return { passed: false, reason: TOGETHER };
        return sample.state.activePrayer === SERGEANTS[sergeant].prayer
          ? { passed: true }
          : { passed: false, reason: unprotected };
      }
      return unseen !== undefined && cycle.offset >= SERGEANT_CLOCK ? { passed: false, reason: unseen } : null;
    },
  };
}

const UNPROTECTED_AXE = 'Grimspike threw his axe while Protect from Missiles was off.';
const strongstackSwing = launchedInto(
  'strongstack',
  "Strongstack's swing",
  'Strongstack swung while Protect from Melee was off.',
  'Strongstack could not reach you. Stand still beside him.',
);
const grimspikeAxe = launchedInto('grimspike', "Grimspike's axe", UNPROTECTED_AXE);

/**
 * The throw the first cycle starts on, read from its retained start sample on the cycle's first tick.
 * Only the first cycle's: every later start is the throw the cycle before it judged.
 */
const firstAxe: Hazard = {
  name: 'Unprotected first axe',
  observe: (_sample, cycle) =>
    cycle.offset === 1 &&
    cycle.start.tick === FIRST_THROW &&
    sergeantAttacked(cycle.start, 'grimspike') &&
    cycle.start.state.activePrayer !== SERGEANTS.grimspike.prayer
      ? UNPROTECTED_AXE
      : null,
};

/** The name of a sergeant of the drill who is no longer alive; null while both are. */
function deadSergeant(sample: Sample): string | null {
  const living = livingSergeants(sample);
  const dead = PAIR.find((sergeant) => !living.includes(sergeant));
  return dead === undefined ? null : SERGEANTS[dead].name;
}

/**
 * Guided follows the learner's own fight, not the example's ticks. Strongstack has swung since
 * Grimspike's last axe exactly when his clock is due after Grimspike's (each re-arms five ticks on from
 * his attack), so the switch back waits until he has; a prayer already up is not asked again, since a
 * click on a lit prayer turns it off.
 */
function offtickApplies(beat: BeatContext): BeatApplicability | undefined {
  const { resolved, sample } = beat;
  if (resolved.kind !== 'action' || resolved.action.type !== 'protectionPrayer') return undefined;
  const dead = deadSergeant(sample);
  if (dead !== null) return { kind: 'not-applicable', reason: `${dead} is dead.` };
  const grimspike = sergeantDueOn(sample, 'grimspike');
  const strongstack = sergeantDueOn(sample, 'strongstack');
  if (grimspike !== null && grimspike === strongstack) return { kind: 'not-applicable', reason: TOGETHER };
  const { prayer } = resolved.action;
  const swung = grimspike !== null && strongstack !== null && strongstack > grimspike;
  if (prayer === PrayerType.ProtectRange && !swung) return { kind: 'later' };
  if (sample.state.activePrayer === prayer) {
    const { prayerName } = prayer === PrayerType.ProtectRange ? SERGEANTS.grimspike : SERGEANTS.strongstack;
    return { kind: 'satisfied', reason: `${prayerName} is already on.` };
  }
  return undefined;
}

const OFF_SCHEDULE = "Strongstack's attacking at a different time now. The example no longer matches.";

/**
 * The example, wherever both clocks are where the world has them: Strongstack due the world's gap after
 * Grimspike, neither held back. Read afresh on every sample, so the ghost is back as soon as they are;
 * the prayer is the learner's and never hides it.
 */
const OFFTICK_COMPARABILITY: Comparability = {
  diverged: () => null,
  matchAt: ({ sample, variation }): ExampleMatch => {
    const dead = deadSergeant(sample);
    if (dead !== null) return { kind: 'hidden', reason: `${dead} is dead.` };
    const grimspike = sergeantDueOn(sample, 'grimspike');
    const strongstack = sergeantDueOn(sample, 'strongstack');
    if (grimspike === null || strongstack === null) return { kind: 'hidden', reason: OFF_SCHEDULE };
    const { gap } = WORLDS[variation?.index ?? 0];
    const held = grimspike <= sample.tick || strongstack <= sample.tick;
    const separation = (((strongstack - grimspike) % SERGEANT_CLOCK) + SERGEANT_CLOCK) % SERGEANT_CLOCK;
    return held || separation !== gap ? { kind: 'hidden', reason: OFF_SCHEDULE } : { kind: 'aligned' };
  },
};

const variations: Variation[] = WORLDS.map((world, index) =>
  index === 0
    ? { name: world.name }
    : { name: world.name, situation: situationOf(world), example: { switch: example(world) } },
);

export default tech({
  id: 'bandos-offtick-prayers',
  title: 'Switch prayers between the axe and the swing',
  goalVersion: 1,
  purpose: 'drill',
  topic: 'Sergeants',
  aliases: ['off-tick', 'offtick prayers', 'Grimspike', 'Strongstack'],
  about: "Switch prayers to block both Grimspike's axes and Strongstack's swings.",
  teaching: {
    opening: 'Grimspike and Strongstack attack at different times.',
    focus:
      'When Grimspike throws his axe, switch to Protect from Melee. After Strongstack swings, switch back to Protect from Missiles.',
    ending: 'Switching after each attack let you block the next one.',
  },
  evidence: [
    'docs/encounters/bandos-facts-spec.md#sergeants',
    'docs/encounters/bandos-facts-spec.md#packet-observed-p',
    'docs/encounters/bandos-policy.md#5-sergeant-projectiles',
    'docs/encounters/bandos-policy.md#6-when-the-sergeants-appear-and-act',
    'src/npcs/bandos/sergeants.ts',
    'src/training/content/bandos/__tests__/offtickProof.test.ts',
  ],
  situation: situationOf(WORLDS[0]),
  markers: { places: [] },
  guidance: { applies: offtickApplies },
  comparability: OFFTICK_COMPARABILITY,
  sections: [
    {
      id: 'switch',
      start: bandos.grimspikeThrows(),
      count: 3,
      endsWhen: {
        signal: bandos.anyDied(PAIR),
        ending: 'A sergeant is dead. Restart to practice switching.',
      },
      example: example(WORLDS[0]),
      goal: {
        expect: [strongstackSwing, grimspikeAxe],
        avoid: [firstAxe],
        checkpoints: [],
        within: SERGEANT_CLOCK,
        timeout: "Grimspike's next axe did not come.",
      },
    },
  ],
  variations,
});
