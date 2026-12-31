import { controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, Take } from '../../model';
import { beforeOffset, protect } from '../../tech';
import { attackSergeant, protectAgainst } from './binding';
import { GRAARDOR_DIES_ON } from './seeds';
import sergeants from './sergeants.tech';

/** Graardor dies on tick 65, which opens the Steelwill part; offsets count from each part's own death. */
const own = exampleTake(sergeants);
const at = (offset: number) => GRAARDOR_DIES_ON + offset;
const isAttack = (input: OffsetInput) => input.input.kind === 'action' && input.input.action.type === 'attackTarget';
const isPrayer = (input: OffsetInput) =>
  input.input.kind === 'action' && input.input.action.type === 'protectionPrayer';
const without = (inputs: readonly OffsetInput[], drop: (input: OffsetInput) => boolean) =>
  inputs.filter((input) => !drop(input));

/** Each part's take with the attack click `delay` ticks later. */
const slower = (delay: number): Take =>
  Object.fromEntries(
    Object.entries(own).map(([part, inputs]) => [
      part,
      inputs.map((input) => (isAttack(input) ? { ...input, beforeOffset: input.beforeOffset + delay } : input)),
    ]),
  );

export default controls(sergeants, [
  {
    // Steelwill's cast on the tick Graardor dies came before any answer; his next one, five ticks later, is judged.
    name: 'idle',
    take: {},
    failsOn: { sectionId: 'steelwill', evidence: 'Protection prayer', kind: 'outcome', tick: at(5) },
  },
  {
    name: 'kills them in order on Protect from Missiles',
    take: {
      steelwill: without(own.steelwill, isPrayer),
      grimspike: without(own.grimspike, isPrayer),
      strongstack: without(own.strongstack, isPrayer),
    },
    failsOn: { sectionId: 'steelwill', evidence: 'Protection prayer', kind: 'outcome', tick: at(5) },
  },
  {
    // Protect from Missiles is still on from Grimspike's part: no prayer click, which would turn it off.
    name: 'stays on Protect from Missiles for Strongstack',
    take: { ...own, strongstack: [beforeOffset(1, attackSergeant('strongstack'))] },
    failsOn: { sectionId: 'strongstack', evidence: 'Protection prayer', kind: 'outcome' },
  },
  {
    name: 'kills Grimspike first',
    take: { steelwill: [beforeOffset(1, protectAgainst('steelwill')), beforeOffset(1, attackSergeant('grimspike'))] },
    failsOn: { sectionId: 'steelwill', evidence: 'Kill order', kind: 'outcome' },
  },
  {
    name: 'kills Strongstack second',
    take: {
      ...own,
      grimspike: [beforeOffset(1, protectAgainst('grimspike')), beforeOffset(1, attackSergeant('strongstack'))],
    },
    failsOn: { sectionId: 'grimspike', evidence: 'Kill order', kind: 'outcome' },
  },
  {
    // Right for his first casts, then Protect from Melee before he is dead: a later cast is judged on it.
    name: 'switches to Protect from Melee while Steelwill still casts',
    take: { ...own, steelwill: [...own.steelwill, beforeOffset(7, protect('melee'))] },
    failsOn: {
      sectionId: 'steelwill',
      evidence: 'Protection prayer',
      kind: 'outcome',
      tick: at(10),
    },
  },
  { name: 'attacks each a few ticks later', take: slower(3), passes: true },
  {
    name: 'attacks each before praying, on the same tick',
    take: Object.fromEntries(Object.entries(own).map(([part, inputs]) => [part, [...inputs].reverse()])),
    passes: true,
  },
  {
    name: 'Guided takes the attack before the prayer',
    take: own,
    guidedAnswer: { sectionId: 'steelwill', offset: 1, click: attackSergeant('steelwill'), expect: 'accepted' },
  },
]);
