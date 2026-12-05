import type { GameEvent } from '../../core/events/types';
import type { MechanicsConfig } from '../../types/simulation';
import { PrayerType } from '../../types/simulation';
import type { Tutorial } from '../types';
import { clickPrayer, openPanelTab } from './cursorChoreography';
import { buildGuidedDrill } from './guidedDrill';

const ZULRAH_KIND = 'zulrah';
const ZULRAH_ACTOR_ID = 'zulrah';

type ZulrahAttackEvent = GameEvent & { type: 'zulrah_attack'; form: unknown; style: unknown; prayer: unknown };

function isZulrahAttack(event: GameEvent): event is ZulrahAttackEvent {
  return event.type === 'zulrah_attack';
}

/**
 * The prayer the drill asks for against one of Zulrah's attacks. Green's attacks are all ranged (and
 * its jad phase alternates), so the right prayer matches the style. Blue's style is drawn per attack,
 * about two thirds magic (docs/encounters/zulrah-facts-spec.md, "Blue's style"), and protection is
 * decided as the attack is generated, so no prayer can answer it reliably: the drill asks for
 * Protect from Magic, the more frequent style.
 */
function expectedPrayer(event: ZulrahAttackEvent): PrayerType | null {
  if (event.form === 'tanzanite') return PrayerType.ProtectMagic;
  if (event.form === 'serpentine') return event.style === 'magic' ? PrayerType.ProtectMagic : PrayerType.ProtectRange;
  return null;
}

export function isZulrahAttackPrayedRight(event: GameEvent): boolean {
  if (!isZulrahAttack(event)) return false;
  const expected = expectedPrayer(event);
  return expected !== null && event.prayer === expected;
}

export function isZulrahAttackPrayedWrong(event: GameEvent): boolean {
  if (!isZulrahAttack(event)) return false;
  const expected = expectedPrayer(event);
  return expected !== null && event.prayer !== expected;
}

/** Only the slam the practice is about: the tail event is emitted solely while attacks are on. */
export function isZulrahTailDodged(event: GameEvent): boolean {
  return event.type === 'zulrah_tail_slam' && event.hitPlayer === false;
}

export function isZulrahTailHit(event: GameEvent): boolean {
  return event.type === 'zulrah_tail_slam' && event.hitPlayer === true;
}

/**
 * Rotation 4 opens green (no attacks) then blue at the east spot, then green ranged at the south
 * (`ZULRAH_ROTATIONS[4]`), so a prayer drill reaches attacks soonest. Hazards are off so every hit is
 * Zulrah's own.
 */
export const ZULRAH_PRAYER_DRILL_MECHANICS: Partial<MechanicsConfig> = {
  zulrahRotation: '4',
  zulrahAttacks: true,
  zulrahClouds: false,
  zulrahSnakelings: false,
  zulrahVenom: false,
  infiniteHealth: true,
};

/** Rotation 1's second phase is red at the middle, the earliest tail in any rotation. */
export const ZULRAH_TAIL_DRILL_MECHANICS: Partial<MechanicsConfig> = {
  zulrahRotation: '1',
  zulrahAttacks: true,
  zulrahClouds: false,
  zulrahSnakelings: false,
  zulrahVenom: false,
  infiniteHealth: true,
};

/**
 * Every run opens on green's idle phase, which has nothing to drill with clouds off, and the
 * encounter cannot start mid-rotation, so each practice's ready card seeks past the dead time. Green
 * dives on tick 25 and the drilled form surfaces on 28, so each practice starts after 28: its ready
 * card and countdown, which hold the sim, show the drilled form rather than green. Red first stares on 31:
 * the tail practice starts on 29, as its demo does. Blue spends its first four turns (31, 34, 37,
 * 40) on snakeling orbs, which spawn nothing with snakelings off, and first attacks on 43: the
 * prayer practice starts on 38, with five ticks to pray before it.
 */
export const ZULRAH_PRAYER_PRACTICE_START_TICK = 38;
export const ZULRAH_TAIL_PRACTICE_START_TICK = 29;

/** Two tiles east of the start (28, 61): out of the 3x3 the tail locks on the start tile. */
export const ZULRAH_TAIL_DEMO_DODGE_TILE = [30, 61] as const;

/**
 * Rotation 1's ninth phase is the jad phase at the west spot: green alternating ranged and magic for
 * 10 attacks, opening ranged (`ZULRAH_ROTATIONS[1]`). It surfaces on tick 218 and attacks every 3 ticks
 * from 221 (ranged), so its order is fixed and needs no forced styles.
 */
export const ZULRAH_JAD_DRILL_MECHANICS: Partial<MechanicsConfig> = {
  zulrahRotation: '1',
  zulrahAttacks: true,
  zulrahClouds: false,
  zulrahSnakelings: false,
  zulrahVenom: false,
  infiniteHealth: true,
};

/** Rotation 1's jad attacks, every 3 ticks from 221: ranged, magic, ranged, … */
export const ZULRAH_JAD_ATTACK_TICKS = [221, 224, 227, 230, 233, 236, 239, 242, 245, 248] as const;

/** One tick after jad surfaces (218), as the tail practice starts one after red's; it first attacks on 221. Its ready card is seeked here. */
export const ZULRAH_JAD_PRACTICE_START_TICK = 219;

export const zulrahBasicsTutorial: Tutorial = {
  id: 'zulrah-basics',
  title: 'Basics',
  description:
    "Learn Zulrah's three forms: which prayer each needs, how to step out of red's tail, and how to switch through the jad phase.",
  slug: 'basics',
  surface: 'encounter',
  difficulty: 'beginner',
  estimatedDurationMin: 8,
  encounterContext: { kind: ZULRAH_KIND, autoEnter: true, equipmentPresetKey: 'max_hybrid' },
  steps: [
    {
      kind: 'info',
      title: 'Welcome to Zulrah',
      body:
        'Zulrah is one snake that <b>dives and resurfaces</b> in a new form and spot through the fight.<br><br>' +
        '<b>Green</b> uses ranged, <b>blue</b> mixes magic and ranged, and <b>red</b> stares at you and ' +
        'whips its tail. Late in each rotation, green alternates ranged and magic: the <b>jad phase</b>.<br><br>' +
        "We'll learn them one at a time with venom clouds and snakelings switched off.",
    },
    {
      kind: 'info',
      title: 'Meet Zulrah',
      body:
        'Every fight opens with <b>green in the middle</b>, filling the island with venom clouds before ' +
        'it attacks. Then it dives and comes back as the next form in one of four rotations.',
      highlight: { type: 'npc', actorId: ZULRAH_ACTOR_ID },
    },

    ...buildGuidedDrill({
      encounterKind: ZULRAH_KIND,
      mechanics: ZULRAH_PRAYER_DRILL_MECHANICS,
      // Blue's first two attacks are forced to magic then ranged so the demo shows both.
      openingCommandId: 'zulrah-tanzanite-magic-then-range',
      practiceStartTick: ZULRAH_PRAYER_PRACTICE_START_TICK,
      // The card shows blue up at the east spot, as the demo starts.
      previewTick: 36,
      explain: {
        title: 'Green and blue',
        body:
          "Zulrah's damage is decided <b>when it attacks</b>, not when the projectile lands, so your " +
          'prayer must already be up as it attacks.<br><br>' +
          'Against <b>green</b>, pray <b>Protect from Missiles</b>.<br>' +
          'Against <b>blue</b>, pray <b>Protect from Magic</b>. Blue sometimes uses ranged instead, but ' +
          'it uses magic much more often, and you cannot see which is coming.',
        highlight: { type: 'npc', actorId: ZULRAH_ACTOR_ID },
      },
      demo: {
        title: 'Watch: Blue',
        body: 'No input needed. Watch the cursor put up Protect from Magic before blue attacks.',
        // Blue's first attack is generated at engine tick 43. A prayer clicked on tick 40 is up by then.
        cursor: {
          cues: [
            openPanelTab('prayer', { kind: 'ms', ms: 900 }, { label: 'Open the prayer book' }),
            clickPrayer(PrayerType.ProtectMagic, 40, { label: 'Blue\nProtect from Magic' }),
          ],
        },
        // 36 leaves the cursor room to open the book before tick 40. 36 + 14 ends on tick 50, just
        // past the second attack's hit on tick 49: the magic hit is blocked, the ranged one gets through.
        fastForwardToTick: 36,
        stopAtTickOffset: 14,
      },
      ready: {
        title: 'Your turn',
        body:
          'Pray right against <b>five attacks in a row</b>: Magic for blue, Missiles for green.<br><br>' +
          'Blue opens with magic and then ranged, as in the demo. Staying on Magic counts as right even ' +
          'when a ranged attack gets through.',
        continueLabel: 'Start',
      },
      practice: {
        title: 'Five in a row',
        body: 'Magic for blue, Missiles for green. A wrong prayer resets the streak.',
        eventName: 'zulrah_attack',
        matcher: isZulrahAttackPrayedRight,
        count: 5,
        failEventName: 'zulrah_attack',
        failMatcher: isZulrahAttackPrayedWrong,
        failResetsProgress: true,
        successMessage: 'Five in a row. Switch as each form surfaces, before it attacks.',
      },
    }),

    ...buildGuidedDrill({
      encounterKind: ZULRAH_KIND,
      mechanics: ZULRAH_TAIL_DRILL_MECHANICS,
      practiceStartTick: ZULRAH_TAIL_PRACTICE_START_TICK,
      // The card shows red up at the middle, as the demo starts.
      previewTick: 29,
      explain: {
        title: "Red's tail",
        body:
          'Red <b>stares at your tile</b> for a few seconds, then whips its tail there for 20 to 30 damage ' +
          'and a <b>stun</b> that stops you moving and attacking.<br><br>' +
          'When red starts staring, <b>move two tiles away</b>. It stares again at wherever you stand, ' +
          'so move again for the next one.',
        highlight: { type: 'npc', actorId: ZULRAH_ACTOR_ID },
      },
      demo: {
        title: 'Watch: Dodging the tail',
        body: 'No input needed. Watch the player step two tiles away as red stares.',
        // Red's first stare starts on engine tick 31 and its slam lands on 37. Offset 3 (tick 32)
        // walks two tiles east; stopping at offset 9 (tick 38) shows the slam miss.
        scriptedActions: [{ tickOffset: 3, clickTarget: [...ZULRAH_TAIL_DEMO_DODGE_TILE] }],
        fastForwardToTick: 29,
        stopAtTickOffset: 9,
      },
      ready: {
        title: 'Ready?',
        body:
          'Dodge <b>two tail slams in a row</b>. Each time red starts staring, move two tiles away.<br><br>' +
          "Infinite health is on. Press <b>Start</b> when you're ready.",
        continueLabel: 'Start',
      },
      practice: {
        title: 'Two in a row',
        body: 'Move two tiles away whenever red stares. A slam that hits resets the streak.',
        eventName: 'zulrah_tail_slam',
        matcher: isZulrahTailDodged,
        count: 2,
        failEventName: 'zulrah_tail_slam',
        failMatcher: isZulrahTailHit,
        failResetsProgress: true,
        successMessage: 'Two dodged. Keep moving each time red stares.',
      },
    }),

    ...buildGuidedDrill({
      encounterKind: ZULRAH_KIND,
      mechanics: ZULRAH_JAD_DRILL_MECHANICS,
      practiceStartTick: ZULRAH_JAD_PRACTICE_START_TICK,
      // The card shows jad up at the west spot.
      previewTick: ZULRAH_JAD_PRACTICE_START_TICK,
      explain: {
        title: 'The jad phase',
        body:
          'Late in each rotation, green surfaces and <b>alternates ranged and magic</b> with every attack.<br><br>' +
          'In rotations 1 and 2 it opens with <b>ranged</b>; in rotations 3 and 4 with <b>magic</b>. ' +
          'Switch prayer <b>before every attack</b>: Missiles, Magic, Missiles, and so on.',
        highlight: { type: 'npc', actorId: ZULRAH_ACTOR_ID },
      },
      demo: {
        title: 'Watch: The jad phase',
        body: 'No input needed. Watch the cursor switch prayer before each of its ten attacks.',
        // Rotation 1's jad attacks every 3 ticks from 221, opening ranged, ten in all (221-248). Each
        // prayer is clicked two ticks before its attack, so it is up as the attack is generated.
        cursor: {
          cues: [
            openPanelTab('prayer', { kind: 'ms', ms: 150 }, { label: 'Open the prayer book' }),
            ...ZULRAH_JAD_ATTACK_TICKS.map((attackTick, i) =>
              i % 2 === 0
                ? clickPrayer(PrayerType.ProtectRange, attackTick - 2, { label: 'Ranged\nProtect from Missiles' })
                : clickPrayer(PrayerType.ProtectMagic, attackTick - 2, { label: 'Magic\nProtect from Magic' }),
            ),
          ],
        },
        // 218: jad rises as the demo plays, at the west spot. 218 + 34 ends on tick 252, just past the
        // last attack's hit on 251, so the demo covers the whole phase.
        fastForwardToTick: 218,
        stopAtTickOffset: 34,
      },
      ready: {
        title: 'Ready to switch?',
        body:
          'Pray right against <b>six attacks in a row</b>. Jad opens with <b>ranged</b> here, two ticks ' +
          'after the countdown, so start on Missiles.<br><br>' +
          'It makes ten attacks, so missing the first still leaves room.',
        continueLabel: 'Start',
      },
      practice: {
        title: 'Six in a row',
        body: 'Missiles, Magic, Missiles: switch before every attack. A wrong prayer resets the streak.',
        eventName: 'zulrah_attack',
        matcher: isZulrahAttackPrayedRight,
        count: 6,
        failEventName: 'zulrah_attack',
        failMatcher: isZulrahAttackPrayedWrong,
        failResetsProgress: true,
        successMessage: 'Six in a row. Keep that rhythm through every jad phase.',
      },
    }),

    {
      kind: 'info',
      title: 'Put it together',
      body:
        'In the full fight, Zulrah also spits <b>venom clouds</b> that hurt while you stand in them and ' +
        '<b>snakelings</b> you can kill, and its attacks <b>envenom</b> you even through prayer.<br><br>' +
        'Switch your prayer as each form surfaces, alternate through the jad phase, and step away from every tail. Turn the hazards back ' +
        'on from Configure when you want the full fight.',
    },
  ],
};
