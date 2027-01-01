import { BASIC_INTERVAL } from '../../../encounters/verzik/hazards';
import { phaseThreeOpeningDelay } from '../../../encounters/verzik/phaseThree';
import { VERZIK_P3_SPECIALS_KEY, VERZIK_START_KEY } from '../../../encounters/verzik/VerzikEncounter';
import type { Tech, Tile } from '../../model';
import { beforeOffset, beforeTick, decision, walkTo } from '../../tech';
import { attackApplies } from './binding';
import {
  ATTACK,
  avoidedFrom,
  CLICK_UNDER,
  CLICK_VERZIK,
  herAttack,
  KEEPS_HER_STILL,
  meleeRisk,
  NO_MELEE_UNDER,
  openers,
  phaseThree,
  prayer,
  stepAim,
  swingCheck,
  tankMeasures,
} from './phase3';

/** The lesson opens the tick after her first attack, with the learner's first swing already made. */
const FIRST_ATTACK = phaseThreeOpeningDelay('phase-three');
const START = FIRST_ATTACK + 1;
/** The attacks the learner steps away from, by when they come after the lesson's start. */
const ATTACKS = Array.from({ length: 6 }, (_, index) => (index + 1) * BASIC_INTERVAL - 1);
/** On the south side of her, where every route starts. */
const SOUTH: Tile = [32, 22];

/** What the example says on one step, as it steps and as it clicks her again. */
interface StepLines {
  readonly step?: string;
  readonly click?: string;
}

const ROUTES = {
  under: {
    title: 'Tank by stepping under',
    prompt: CLICK_UNDER,
    says: [
      { step: 'First swing is tick 6. Go under.' },
      { step: 'Under on tick 6, Verzik on tick 7.' },
      { step: NO_MELEE_UNDER },
      { step: 'Under on 7 is too late.' },
      { click: KEEPS_HER_STILL },
    ],
    tile: (): Tile => [32, 23],
    about: 'Keep her in place and get a swing in between every attack.',
    focus: 'Count her attack as 1. Click under Verzik on 6, then click her again on 7.',
    tip: 'Her attack is 1. Click under on 6, Verzik on 7.',
  },
  away: {
    title: 'Tank by stepping away',
    prompt: 'Step out of melee range.',
    says: [
      { step: 'First swing is tick 6. Step out.' },
      { step: 'Out on tick 6, Verzik on tick 7.' },
      { step: "She can't melee you from there." },
      { step: 'Out on 7 is too late.' },
      { click: 'She follows, so leave room behind you.' },
    ],
    // She follows a tile at a time, so each step lands two tiles south of her.
    tile: (index: number): Tile => [32, 21 - index],
    about: 'Let her follow you and get a swing in between every attack.',
    focus: 'Count her attack as 1. Click out of melee range on 6, then click Verzik on 7.',
    tip: 'Her attack is 1. Click out on 6, Verzik on 7.',
  },
} satisfies Record<string, { says: readonly StepLines[]; [field: string]: unknown }>;

export function tanking(route: keyof typeof ROUTES): Omit<Tech, 'goalVersion'> {
  const { title, prompt, says, tile, about, focus, tip } = ROUTES[route];
  const avoided = avoidedFrom(route);
  const steps = ATTACKS.map((attack, index) => ({ at: attack - 1, input: walkTo(tile(index)) }));
  const example = steps.flatMap(({ at, input }, index) => {
    // The last step says nothing.
    const { step, click }: StepLines = says[index] ?? {};
    return [
      decision(prompt, beforeOffset(at, input), step ?? null),
      decision(CLICK_VERZIK, beforeOffset(at + 1, ATTACK), click ?? null),
    ];
  });
  const worlds = openers({
    sectionId: 'tank',
    route: example,
    attacks: [-1, ...ATTACKS],
    situation: (seed) =>
      phaseThree({
        mechanics: { [VERZIK_START_KEY]: 'phase-three', [VERZIK_P3_SPECIALS_KEY]: false },
        seed,
        start: SOUTH,
        prefix: [beforeTick(FIRST_ATTACK, ATTACK)],
        throughTick: FIRST_ATTACK,
      }),
    range: { seed: 1, shots: 'rmmmmm' },
    magic: { seed: 12, shots: 'mmrrmm' },
  });
  return {
    id: `verzik-p3-tank-${route}`,
    title,
    purpose: 'method',
    topic: 'Tanking',
    pauseAfterAttempt: true,
    about,
    teaching: { focus },
    evidence: [
      'docs/encounters/verzik-facts-spec.md#phase-3-tanking-lessons',
      'docs/encounters/verzik-facts-spec.md#basic-attacks-and-rotation',
      'src/training/content/verzik/__tests__/tanking.test.ts',
    ],
    situation: worlds[0].situation,
    variations: worlds,
    count: { starts: herAttack, length: BASIC_INTERVAL },
    markers: { places: [] },
    tips: [
      {
        text: tip,
        decisions: [prompt, CLICK_VERZIK],
        checks: [meleeRisk.name, avoided.name],
        follow: ({ tick }) => {
          const step = steps.find(({ at }) => tick + 1 === START + at);
          return step ? [step.input] : steps.some(({ at }) => tick === START + at) ? [ATTACK] : [];
        },
      },
    ],
    guidance: {
      applies: attackApplies,
      groundClickAim: ({ sample }) => stepAim(sample, prompt, route),
    },
    sections: [
      {
        id: 'tank',
        name: 'Seven-tick cycle',
        start: { name: 'the count', within: 1, matches: ({ tick }) => tick === START },
        example: worlds[0].example.tank,
        goal: {
          // Each click back out has to swing before the next step.
          expect: ATTACKS.map((attack, index) =>
            swingCheck(
              `Swing before attack ${index + 2}`,
              "You didn't swing your Scythe between Verzik's attacks.",
              START + attack - BASIC_INTERVAL + 1,
              START + attack - 1,
            ),
          ).concat(prayer(ATTACKS.at(-1)!)),
          avoid: [meleeRisk, avoided],
          checkpoints: [],
          measures: tankMeasures,
          within: ATTACKS.at(-1)!,
          timeout: 'Keep swinging between her attacks.',
        },
      },
    ],
  };
}
