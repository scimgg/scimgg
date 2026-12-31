import type { Variation } from '../../model';
import { tech } from '../../tech';
import { phase3 } from './binding';
import { HOME, WAVE_CUE_TILES } from './learnerPath';

/**
 * Shadow waves and nothing else: Yama's own attacks, Shadow Crash and the void flares are off, and
 * the waves run on the fight's clock exactly as in the full phase (`waves.ts`: they are a function of
 * the tick alone). The learner stands on the middle mage tile, on the column where the two arms of
 * each wave cross, so one step answers both arms.
 *
 * The phase's wave cycle deals a lone wave, then every 70 ticks one wave followed 14 ticks later by
 * two 7 ticks apart (facts spec, Wave timing). So a wave comes either alone, with ticks to spare
 * before the next, or as the first of two close together, where the step back between them is what
 * makes the second answerable. Each attempt plays one of those two, from the fight's own schedule:
 * the opening's lone wave, and the first loop's close pair. The plainest is first, so Watch opens on
 * it. The rule the text states is certified by `__tests__/waveRule.test.ts`.
 */

/** The cycle starts this many ticks before its first wave reaches the middle tile. */
const LEAD = 4;
/** The learner has this many ticks in the fight before the cycle starts. */
const BEFORE = 3;

/** The opening's lone wave, then the first loop's three: one, then two close together. */
const [lone, , second, third] = phase3.waveArrivals(HOME, 140);

/** Each world's ending: how many waves came is read at the tell, so only the ending says it. */
const WORLDS = [
  { name: 'One wave', arrivals: [lone], ending: 'The wave passed under you as you stepped into it.' },
  {
    name: 'Two waves close together',
    arrivals: [second, third],
    ending: 'You returned to the middle between waves, ready to take the same step again.',
  },
] as const;

const plans = WORLDS.map((world) => ({
  ...phase3.waveSetSteps({ section: 'waves', lead: LEAD, home: HOME, arrivals: world.arrivals }),
  situation: phase3.situation({
    loadout: 'learner-mage',
    layers: { waves: true },
    yamaAttacks: false,
    start: HOME,
    opener: 'range',
    fireballSeed: 277,
    throughTick: world.arrivals[0] - LEAD - BEFORE,
  }),
}));

const variations: Variation[] = WORLDS.map((world, index) => {
  const own = { name: world.name, teaching: { ending: world.ending } };
  return index === 0 ? own : { ...own, situation: plans[index].situation, example: { waves: plans[index].inputs } };
});

export default tech({
  id: 'yama-shadow-waves',
  title: 'Step through shadow waves',
  goalVersion: 2,
  purpose: 'drill',
  topic: 'Shadow waves',
  about: 'Skip each shadow wave without getting hit.',
  teaching: {
    opening: 'Start on the middle tile, where the two arms of the wave cross.',
    focus: 'When the wave reaches the marks on either side, click one tile south. Step back before the next wave.',
  },
  aliases: ['wave skipping'],
  evidence: [
    'docs/encounters/yama-facts-spec.md#wave-timing',
    'src/encounters/yamaP3/waves.ts',
    'src/training/content/yama/__tests__/waveRule.test.ts',
    'src/data/tilePackPresets.ts',
  ],
  situation: plans[0].situation,
  places: [HOME, ...WAVE_CUE_TILES],
  cuePlaces: WAVE_CUE_TILES,
  tips: [phase3.tips.waves],
  // A wave here is skipped, not fled: a click Guided takes also leaves the learner where it goes by them.
  guidance: phase3.guidance(
    plans.map((plan) => plan.steps),
    { skip: { at: HOME, lead: LEAD } },
  ),
  sections: [
    {
      id: 'waves',
      name: 'Waves',
      start: phase3.wavesNear(HOME, LEAD),
      // Over the tick after the group's last wave has left the arena, hit or not: a lone wave is a
      // shorter attempt. The bound is counted from the seek, `BEFORE` ticks ahead of the cycle's own
      // start, so it has that allowance and one tick for the signal: the signal always comes first.
      until: {
        signal: phase3.wavesGoneBy(HOME, LEAD + BEFORE + 1),
        within: BEFORE + phase3.wavesGoal(HOME, LEAD).within + 1,
        onTimeout: { passed: true },
      },
      example: plans[0].inputs,
      goal: phase3.wavesGoal(HOME, LEAD),
    },
  ],
  variations,
});
