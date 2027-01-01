import { chebyshevDistance } from '../../../core/coordinates';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { reachesInOneTick } from '../../../core/movement';
import { PLAYER_ACTOR_ID } from '../../../core/players/playerIds';
import { getPresetById } from '../../../data/tilePackPresets';
import { VERZIK_ACTOR_ID, VERZIK_NYLOCAS } from '../../../encounters/verzik/constants';
import { canBounce, PHASE_TWO_INTERVAL, PHASE_TWO_OPENING_DELAY } from '../../../encounters/verzik/hazards';
import { VERZIK_START_KEY } from '../../../encounters/verzik/VerzikEncounter';
import { verzikNylocasBlastDamage } from '../../../npcs/verzik/nylocas';
import { verzikNylocasBlast } from '../../../npcs/verzik/scaling';
import type { Hazard, Opportunity, Outcome, Sample, Situation, Tech, Tile } from '../../model';
import { beforeOffset, beforeTick, decision, protect, walkTo } from '../../tech';
import {
  attackApplies,
  attackOn,
  type Footprint,
  landingAim,
  NOT_THE_MARK,
  sameTile,
  scytheLoadout,
  swingsFrom,
  trainingMenu,
} from './binding';

const ATTACK = attackOn(VERZIK_ACTOR_ID);

/** One click of the pattern: the tick it lands on, counted from the purple throw, and its numbered tile (none: Verzik). */
interface Click {
  readonly at: number;
  readonly tile?: string;
  /**
   * Other tiles that do the same as the numbered one: the same crabs pop, with no more damage taken, on every wave,
   * layout and throw (facts spec, Phase 2 Boak lessons).
   */
  readonly also?: readonly Tile[];
  readonly prompt: string;
  /** The line Watch says; none where the line before it covers this click too. */
  readonly say?: string;
}

interface Side {
  readonly start: Tile;
  readonly startName: string;
  readonly about: string;
  /** What the lesson teaches (`LessonTeaching.focus`). */
  readonly focus: string;
  /** The tiles clicked a tick apart after tile 1, and the line that puts them on the count of her attack. */
  readonly burst: { readonly tiles: readonly string[]; readonly text: string };
  /** The reason for the first one missed. */
  readonly missedBurst: string;
  readonly clicks: readonly Click[];
  /** Where a crab goes off as the last step out ends: its south-west tile, in the full wave. */
  readonly lastCrab: Tile;
}

const WAIT_ONE = 'Click Verzik. Wait one tick.';
/** Not the walk's prompt: the walk's count does not hold at the end of the pattern. */
const LAST_CLICK = 'Click Verzik to finish.';
const TILE_ONE = 'Tile 1 instead, then Verzik.';
/** Said as the first blast reaches the example: the pattern takes one from the edge of it. */
const GLANCED = 'A crab hitting 7 is fine.';
const KEEP_GOING = "Don't wait for your Scythe.";
/** The tiles are numbers too, so the count says "tick" throughout these lessons. */
const WALK_COUNT = 'Her attack is 1. Click out on tick 3, Verzik on tick 4.';

/** The pattern each side is taught (facts spec, Phase 2 Boak lessons). The tiles are the pack's. */
const SIDES = {
  west: {
    start: [28, 29],
    startName: 'northwest',
    about: "After tile 1, step out a tick early. Follow the numbered tiles. You don't need to time your swings.",
    focus: 'Count from her attack. Click tiles 2, 3 and 4 on ticks 2, 3 and 4, then Verzik again.',
    burst: { tiles: ['2', '3', '4'], text: 'Click tiles 2, 3 and 4 on ticks 2, 3 and 4' },
    missedBurst:
      'You missed tile 2. After clicking Verzik, wait one tick, then click tiles 2, 3 and 4 on consecutive ticks.',
    lastCrab: [31, 29],
    clicks: [
      {
        at: 3,
        tile: '1',
        also: [
          [29, 29],
          [30, 29],
        ],
        prompt: 'Click tile 1 instead.',
        say: TILE_ONE,
      },
      { at: 4, prompt: WAIT_ONE },
      { at: 6, tile: '2', also: [[30, 26]], prompt: 'Click tile 2.', say: 'Leave one tick early: 2, 3, 4.' },
      { at: 7, tile: '3', prompt: 'Click tile 3.' },
      {
        at: 8,
        tile: '4',
        also: [
          [29, 29],
          [30, 28],
        ],
        prompt: 'Click tile 4.',
      },
      { at: 9, prompt: WAIT_ONE, say: GLANCED },
      {
        at: 11,
        tile: '5',
        also: [
          [29, 29],
          [28, 29],
          [28, 30],
          [28, 31],
          [27, 31],
          [27, 27],
          [27, 26],
          [27, 25],
          [27, 24],
        ],
        prompt: 'Click tile 5. Wait one tick.',
        say: 'Wait a tick on tile 5.',
      },
      { at: 13, prompt: WAIT_ONE, say: KEEP_GOING },
      { at: 15, tile: '2', prompt: 'Click tile 2 again.', say: 'Back to 2, then Verzik.' },
      { at: 16, prompt: LAST_CLICK },
    ],
  },
  east: {
    start: [36, 23],
    startName: 'southeast',
    about: "Step out at the usual time and follow the numbered tiles. You don't need to time your swings.",
    focus: 'Count from her attack. Click tiles 2 and 3 on ticks 3 and 4, then Verzik again.',
    burst: { tiles: ['2', '3'], text: 'Click tiles 2 and 3 on ticks 3 and 4' },
    missedBurst:
      'You missed tile 2. After clicking Verzik, wait two ticks, then click tiles 2 and 3 on consecutive ticks.',
    lastCrab: [31, 23],
    clicks: [
      { at: 3, tile: '1', also: [[36, 26]], prompt: 'Click tile 1 instead.', say: TILE_ONE },
      { at: 4, prompt: 'Click Verzik. Wait two ticks.' },
      { at: 7, tile: '2', prompt: 'Click tile 2.', say: 'Usual timing: tiles 2 and 3.' },
      { at: 8, tile: '3', also: [[35, 23]], prompt: 'Click tile 3.' },
      { at: 9, prompt: WAIT_ONE, say: GLANCED },
      {
        at: 11,
        tile: '4',
        also: [
          [32, 23],
          [33, 23],
        ],
        prompt: 'Click tile 4.',
        say: 'Tile 4, then all the way to 2.',
      },
      { at: 12, tile: '2', prompt: 'Click tile 2. Run all the way.' },
      { at: 14, prompt: LAST_CLICK, say: KEEP_GOING },
    ],
  },
} as const satisfies Record<string, Side>;

/**
 * The attacks purple comes on, so the learner cannot count on one. Always the full wave: Watch shows each in turn. On
 * these two the pattern costs the Scythe a tick at most; on the third attack it costs two (facts spec, Phase 2 Boak
 * lessons).
 */
const WAVES = [4, 5].map((turn) => ({
  name: `Purple on attack ${turn}`,
  seeds: { openingNylocas: 5, openingLayout: 1, openingPurpleTurn: turn },
}));

function situation(start: Tile, seeds: Situation['baseline']['seeds']): Situation {
  return {
    encounter: 'verzik',
    trainingMenu,
    baseline: {
      ...scytheLoadout,
      mechanics: { [VERZIK_START_KEY]: 'phase-two-combat', infiniteHealth: true, infinitePrayer: true },
      seeds,
      combatSeed: 7,
      start,
    },
    prefix: [beforeTick(1, protect('range'))],
    throughTick: 1,
  };
}

/** Each cycle of the walk opens the tick before she attacks. */
const nextAttack: Opportunity = {
  name: "Verzik's next attack",
  within: PHASE_TWO_INTERVAL,
  matches: ({ tick }) => (tick + 1 - PHASE_TWO_OPENING_DELAY) % PHASE_TWO_INTERVAL === 0,
};

const isCrab = ({ npcTypeId }: { readonly npcTypeId?: number }) =>
  VERZIK_NYLOCAS.some((crab) => crab.npcTypeId === npcTypeId);

const purpleThrow: Opportunity = {
  name: 'the crabs',
  within: PHASE_TWO_INTERVAL,
  matches: ({ state, tick }) => state.npcs.some((npc) => npc.spawnTick === tick && isCrab(npc)),
};

const animates = (sample: Sample, clips: readonly string[]) =>
  sample.events.some(
    (event) =>
      isEncounterVisualEvent(event) &&
      event.animations.some(({ actorId, clipId }) => actorId === VERZIK_ACTOR_ID && clips.includes(clipId)),
  );
const bouncing = (sample: Sample) => animates(sample, ['bounce']);
/** Each of her turns is a throw, the purple included, or a bounce, and the encounter says no other attack start. */
const herAttack = (sample: Sample) => animates(sample, ['urnbomb', 'bounce']);

const bounce: Hazard = {
  name: 'Verzik bounce',
  observe: (sample) => (bouncing(sample) ? 'You were too close when Verzik attacked. She knocked you back.' : null),
};

/** The outermost ring of a crab's blast: the pattern takes it, and it is not a miss. */
const GLANCING_BLAST = verzikNylocasBlast(1).at(-1)!;

const hit: Hazard = {
  name: 'Throw or crab hit',
  observe: ({ state, tick }) => {
    for (const { source, targetId, tick: landed, baseDamage } of state.damageHistory) {
      if (landed !== tick || targetId !== PLAYER_ACTOR_ID) continue;
      if (source === 'Verzik Nylocas') {
        if (baseDamage > GLANCING_BLAST) return 'You were too close when a crab exploded.';
      } else if (source === 'Verzik purple projectile') {
        return 'The purple throw caught you where you stepped out. Step out farther from tile 1.';
      } else if (source !== 'Verzik lightning' && source !== 'Verzik bounce') {
        return "Verzik's throw caught you before you got clear.";
      }
    }
    return null;
  },
};

interface Step {
  readonly at: number;
  readonly tile: string;
  /** The tick it is judged on, the last before the next click takes effect: a longer run or a wait ends there. */
  readonly stands: number;
  readonly to: Tile;
  readonly check: string;
  readonly missed: string;
  /** What is wrong with standing on a tile for this step; null where it does what the numbered one does. */
  readonly wrong: (reached: Tile, her: Footprint) => string | null;
}

/** What keeps a step out from being one: she could still bounce the learner, or they could not swing at her next. */
const outOfPlace = (tile: Tile, her: Footprint): string | null =>
  canBounce([...tile], her)
    ? "That's still in Verzik's reach."
    : swingsFrom(tile, her) === null
      ? "That's too far away to click Verzik on the next tick."
      : null;

export function boak(side: keyof typeof SIDES): Omit<Tech, 'goalVersion'> {
  const { start, startName, about, focus, burst, missedBurst, lastCrab }: Side = SIDES[side];
  const preset = getPresetById(`verzik_boak_p2_${side}`);
  if (!preset) throw new Error(`Missing the ${side} Boak pack`);
  // The lesson's own copy: a session freezes what it publishes, and the presets are shared and mutable.
  const pack = structuredClone(preset);
  const tileOf = (label: string): Tile => {
    const marker = pack.markers.find((candidate) => candidate.label === label);
    if (!marker) throw new Error(`The ${side} Boak pack has no tile ${label}`);
    return [marker.x, marker.y];
  };
  const clicks: readonly Click[] = SIDES[side].clicks;
  const last = clicks.length - 2;
  const steps = clicks.flatMap(({ at, tile, also = [] }, index): Step[] => {
    if (tile === undefined) return [];
    const to = tileOf(tile);
    const taken = [to, ...also];
    return [
      {
        at,
        tile,
        stands: clicks[index + 1].at - 1,
        to,
        ...(index === last
          ? {
              // Only the click back at her comes after it, so it is judged like a step out of the walk.
              check: 'Last step out',
              missed: "You weren't clear of Verzik in time, or were too far away to click her next.",
              wrong: outOfPlace,
            }
          : {
              check: `Tile ${tile}`,
              missed: tile === burst.tiles[0] ? missedBurst : `You weren't on tile ${tile} when you needed to be.`,
              wrong: (reached: Tile) => (taken.some((each) => sameTile(each, reached)) ? null : NOT_THE_MARK),
            }),
      },
    ];
  });
  const onTiles = steps.map(
    ({ stands, wrong, check, missed }): Outcome => ({
      name: check,
      observe: ({ state }, { offset }) => {
        if (offset !== stands) return null;
        const her = state.npcs.find(({ id }) => id === VERZIK_ACTOR_ID);
        return her && wrong(state.playerPosition, her) === null ? { passed: true } : { passed: false, reason: missed };
      },
    }),
  );
  const [tileOne] = steps;
  /** What is wrong with stepping out of the walk to `tile`. Any of these steps could be the one she throws purple at. */
  const wrongStepOut = (tile: Tile, her: Footprint): string | null => {
    const misplaced = outOfPlace(tile, her);
    if (misplaced !== null) return misplaced;
    const back = swingsFrom(tile, her)!;
    if (!reachesInOneTick([...back], [...tileOne.to], true)) return "From there, you couldn't get to tile 1 in time.";
    // The purple comes down where they stepped out, as they stand beside her after tile 1.
    return chebyshevDistance([...tile], [...swingsFrom(tileOne.to, her)!]) <= 1
      ? 'That is too close to tile 1. A purple throw there would catch you on the route.'
      : null;
  };
  /** What is wrong with the last step of the pattern, for a learner who has a crab of the full wave behind them. */
  const wrongLastStep = (tile: Tile, her: Footprint): string | null =>
    outOfPlace(tile, her) ??
    ((verzikNylocasBlastDamage({ position: [...lastCrab], size: 2 }, [...tile], 1) ?? 0) > GLANCING_BLAST
      ? 'A crab explodes beside you there.'
      : null);
  /** The burst's clicks: the first on each of its tiles. */
  const burstSteps = burst.tiles.map((tile) => steps.find((step) => step.tile === tile)!);
  const stepOut = `Click the ${startName} tile.`;
  const worlds = WAVES.map(({ name, seeds }) => ({ name, situation: situation(start, seeds) }));

  return {
    id: `verzik-p2-boak-${side}`,
    title: `Run the ${side} Boak route`,
    purpose: 'method',
    topic: 'Boak',
    pauseAfterAttempt: true,
    about,
    teaching: { focus },
    evidence: [
      'docs/encounters/verzik-facts-spec.md#phase-2-boak-lessons',
      'docs/encounters/verzik-facts-spec.md#lightning-and-nylocas',
      'src/data/tilePackPresets.ts',
      'src/training/content/verzik/__tests__/boak.test.ts',
    ],
    situation: worlds[0].situation,
    variations: worlds,
    count: { starts: herAttack, length: PHASE_TWO_INTERVAL },
    markers: { pack },
    tips: [
      {
        text: WALK_COUNT,
        // Not the click on Verzik: the first one comes before there is an attack to count from.
        decisions: [stepOut],
        checks: [bounce.name],
        follow: ({ tick, state }) => {
          // The walk is over once anything else is in the room.
          if (state.npcs.length > 1) return [];
          const count = (tick + 1 - PHASE_TWO_OPENING_DELAY) % PHASE_TWO_INTERVAL;
          return count === 0 ? [ATTACK] : count === 3 ? [walkTo(start)] : [];
        },
      },
      {
        text: `${burst.text}.`,
        decisions: burst.tiles.map((tile) => clicks.find((click) => click.tile === tile)!.prompt),
        checks: burstSteps.map(({ check }) => check),
        follow: ({ tick, state }) => {
          const thrown = state.npcs.find(isCrab)?.spawnTick;
          const step = burstSteps.find(({ at }) => thrown !== undefined && thrown + at === tick + 1);
          return step ? [walkTo(step.to)] : [];
        },
      },
    ],
    guidance: {
      applies: attackApplies,
      groundClickAim: ({ input, sample, sectionId, offset }) => {
        const her = sample.state.npcs.find(({ id }) => id === VERZIK_ACTOR_ID);
        if (input.input.kind !== 'walk' || !her) return undefined;
        const step = sectionId === 'boak' ? steps.find(({ at }) => at === offset) : undefined;
        const lands = sample.tick + 1;
        const stands = step ? lands + step.stands - step.at : lands;
        // A bounce throws the learner the tick after she starts it, so one on the next tick cuts a longer run short.
        if (
          bouncing(sample) ||
          (stands > lands && nextAttack.matches(sample) && canBounce(sample.state.playerPosition, her))
        )
          return { kind: 'not-applicable', reason: 'Verzik is about to knock you back.' };
        const wrong = !step ? wrongStepOut : step === steps.at(-1) ? wrongLastStep : step.wrong;
        return landingAim({
          instruction: input.decision!,
          lands: stands,
          checks: [step?.check ?? bounce.name],
          refuse: (tile) => wrong(tile, her),
          marks: [step?.to ?? start],
        });
      },
    },
    sections: [
      {
        id: 'walk',
        name: 'Walk',
        start: nextAttack,
        example: [
          decision('Click Verzik.', beforeOffset(1, ATTACK), null),
          decision(stepOut, beforeOffset(PHASE_TWO_INTERVAL, walkTo(start)), 'Out on tick 3, Verzik on tick 4.'),
        ],
        until: {
          signal: purpleThrow,
          within: 5 * PHASE_TWO_INTERVAL,
          onTimeout: { passed: false, reason: 'The crabs did not come.' },
        },
        goal: {
          expect: [],
          avoid: [bounce, hit],
          checkpoints: [],
          within: PHASE_TWO_INTERVAL,
          timeout: 'Keep stepping out and in.',
        },
      },
      {
        id: 'boak',
        name: 'Boak',
        start: purpleThrow,
        example: clicks.map(({ at, tile, prompt, say = null }) =>
          decision(prompt, beforeOffset(at, tile === undefined ? ATTACK : walkTo(tileOf(tile))), say),
        ),
        goal: {
          expect: onTiles,
          avoid: [bounce, hit],
          checkpoints: [],
          within: clicks.at(-1)!.at,
          timeout: 'Run the numbered tiles in order.',
        },
      },
    ],
  };
}
