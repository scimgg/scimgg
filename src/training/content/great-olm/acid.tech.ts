import { tech } from '../../tech';
import { ACID_GUIDANCE, ACID_TIP, acidExample, acidGoal, acidLands, acidSituation } from './acid';
import { CYCLE_ID, MELEE_COMPARABILITY, MELEE_EVIDENCE, meleePlaces, WALL_NAMES } from './meleeCycle';

/** The half lap from Olm's attack to the turn, when that attack is Acid Drip: out and back between the two swings. */
const TILES = ['Thumb', 'Mage Mid / Turn'] as const;

export default tech({
  id: 'olm-acid',
  title: 'Step out of acid between swings',
  goalVersion: 1,
  purpose: 'drill',
  topic: 'Acid Drip',
  exerciseGroup: 'Handle a special',
  aliases: ['acid drip', 'acid step', 'acid walk', 'acid pools', 'acid phase', 'smothered in acid'],
  buildsOn: CYCLE_ID,
  about: 'Get both swings in and make Olm turn without standing in acid between swings.',
  evidence: [
    ...MELEE_EVIDENCE,
    'src/encounters/greatOlm/__tests__/acidPhase.test.ts',
    'src/training/content/great-olm/__tests__/acid.test.ts',
  ],
  teaching: {
    opening: "You're dripping acid on every tile you cross.",
    focus:
      'After your first swing, run to the Step out tile. Click the melee hand as you get there to avoid your own acid.',
    ending:
      "You got both swings in and made Olm turn. You'll still take damage after each swing. Step out again next cycle while you're dripping acid.",
  },
  situation: acidSituation('east'),
  markers: meleePlaces(TILES, 'east', 'stepOut'),
  tips: [ACID_TIP],
  comparability: MELEE_COMPARABILITY,
  guidance: ACID_GUIDANCE,
  sections: [
    {
      id: 'acid',
      name: 'Acid',
      start: acidLands,
      example: acidExample('east'),
      goal: acidGoal(),
    },
  ],
  variations: [
    { name: WALL_NAMES.east, setup: 'east' },
    {
      name: WALL_NAMES.west,
      setup: 'west',
      markers: meleePlaces(TILES, 'west', 'stepOut'),
      situation: acidSituation('west'),
      example: { acid: acidExample('west') },
    },
  ],
});
