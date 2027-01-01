import { beforeOffset, decision, tech, walkTo } from '../../tech';
import { DRILL_START, olm } from './binding';
import { BURST_ERUPTS_AFTER, BURST_PROMPT, burstDodged, burstGuidance, burstOpportunity } from './drills';

/**
 * A Crystal Burst and nothing else: Phase 2, Olm's attacks and specials off, the burst grown by the
 * encounter's own trigger, which places it as a natural cast does (on the player's tile, erupting
 * four ticks later; not the claw's cast animation). It appears under the learner on tick 1 and
 * erupts on tick 5, hitting whoever stood on its tile as that tick began. Any tile off it answers;
 * a learner whose walk would take them back on is asked again to stay clear. The example steps one
 * tile east (`__tests__/isolatedDrills.test.ts` pins the ticks, the last safe
 * click and that a natural cast is answered the same).
 */

const SEED = 42;
const EAST_OF_START: readonly [number, number] = [DRILL_START[0] + 1, DRILL_START[1]];

export default tech({
  id: 'olm-crystal-burst',
  title: 'Dodge Crystal Burst',
  goalVersion: 1,
  purpose: 'drill',
  topic: 'Crystal Burst',
  exerciseGroup: 'Handle a special',
  evidence: [
    'docs/encounters/great-olm-facts-spec.md#combat-specials--phases',
    'src/encounters/greatOlm/__tests__/specialsAndPhases.test.ts',
    'src/encounters/greatOlm/GreatOlmEncounter.ts',
    'src/training/content/great-olm/__tests__/isolatedDrills.test.ts',
  ],
  about: 'Dodge every Crystal Burst.',
  teaching: {
    focus: 'When small crystals appear under you, step off them. Stay clear until they grow.',
  },
  situation: olm.drillSituation({
    openingCommands: [{ encounter: 'great_olm', type: 'trigger-crystal-burst' }],
    seed: SEED,
  }),
  markers: { places: [] },
  guidance: burstGuidance,
  sections: [
    {
      id: 'burst',
      start: burstOpportunity(3),
      example: [decision(BURST_PROMPT, beforeOffset(1, walkTo(EAST_OF_START)))],
      goal: {
        expect: [burstDodged],
        avoid: [],
        checkpoints: [],
        within: BURST_ERUPTS_AFTER,
        timeout: 'The crystals did not grow.',
      },
    },
  ],
});
