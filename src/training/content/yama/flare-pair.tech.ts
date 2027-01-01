import type { OffsetInput } from '../../model';
import { beforeOffset, decision, tech } from '../../tech';
import { phase3 } from './binding';
import { HOME, MAGE_TILES } from './learnerPath';

/**
 * One pair of void flares and nothing else, with Max Mage on the middle mage tile: Yama's own attacks,
 * Shadow Crash and the shadow waves are off, and the pair runs on the fight's clock exactly as in the
 * full phase (`__tests__/oneMechanic.test.ts`). It appears on tick 61 (beat 8) and can be clicked
 * from 64; the player's casts come round on 66, 71 and 76; the fuse runs out on 86. Praying through
 * the flare window is the layered path's ("Add void flares").
 *
 * Flares take every player hit at its maximum and never splash (`voidFlare.ts`), so one cast kills
 * when the max hit reaches 71: with these items Dark Demonbane hits a flare for 42 without Mark of
 * Darkness and kills it with Mark up. The roll reads Mark as the cast goes out, so what matters is
 * Mark before the first cast at a flare, not before the pair appears: cast on the tick before that cast
 * it still kills, cast after it the flare survives. It lasts 1,485 ticks with the Purging staff
 * (`castMarkOfDarkness`), so the learner casts it here, from a fight where it is not yet up.
 *
 * The pair's corners follow a round-robin from a seeded start (facts spec §1). From the mage tiles all
 * four corners are in casting range and the flares share one fuse, so the corner changes neither the
 * method nor the order: it is not a variation.
 */

const SPAWN = 61;
/** The learner has the six ticks before the pair in the fight. */
const THROUGH_TICK = SPAWN - 6;
const OPENER = 'range';
const [firstFlare, otherFlare, backOnYama] = phase3.flareClicks(0);
const example: OffsetInput[] = [
  decision(
    'Cast Mark of Darkness now.',
    beforeOffset(1, phase3.markOfDarkness),
    'Mark of Darkness for one-shot flares.',
  ),
  firstFlare,
  // Clicked on the tick the cast at the first flare leaves.
  { ...otherFlare, say: 'As you cast, click the other flare.' },
  backOnYama,
];

export default tech({
  id: 'yama-flare-pair',
  title: 'Kill each flare in one cast',
  goalVersion: 4,
  purpose: 'drill',
  topic: 'Void flares',
  about: 'Kill both void flares with one cast each.',
  teaching: {
    opening: 'A void flare hurts you and heals Yama if it explodes.',
    focus: 'Cast Mark of Darkness. Attack either flare, then click the other as soon as your spell leaves.',
    ending: 'With this gear and Mark of Darkness, one cast killed each flare.',
  },
  aliases: ['Spellbook', 'void flares', 'Mark of Darkness'],
  evidence: [
    'docs/encounters/yama-facts-spec.md#1-shared-sigil-baseline',
    'src/npcs/yama/voidFlare.ts',
    'src/npcs/yama/timing.ts',
    'src/encounters/yamaP3/voidFlareCoordinator.ts',
    'src/core/combat/player/ordinaryAttackModifiers.ts',
    'src/core/timers.ts',
    'src/data/playerPresets.ts',
  ],
  situation: phase3.situation({
    loadout: 'max-mage',
    layers: { voidFlares: true },
    yamaAttacks: false,
    start: HOME,
    opener: OPENER,
    fireballSeed: 277,
    throughTick: THROUGH_TICK,
    prefix: phase3.inFight({ throughTick: THROUGH_TICK, opener: OPENER, yamaAttacks: false }),
    reliesOnItemStats: true,
  }),
  spawns: { voidflare: phase3.voidFlares() },
  guidance: phase3.guidance([]),
  markers: { places: MAGE_TILES },
  tips: [phase3.tips.flares],
  sections: [
    {
      id: 'pair',
      start: phase3.flaresAppear(),
      example,
      goal: phase3.flarePairGoal(),
    },
  ],
});
