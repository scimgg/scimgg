import { isNpcTargetable } from '../../../core/actors/NpcActor';
import type { DamageType } from '../../../core/combat/attackTypes';
import { isInAttackRange, isUnderNpc } from '../../../core/combat/distance';
import { getPlayerEffectiveCombatParams } from '../../../core/combat/weaponCombatData';
import { isCoreEvent } from '../../../core/events/types';
import { playerMoveToNpc } from '../../../core/movement';
import { EQUIPMENT_PRESETS } from '../../../data/playerPresets';
import type { GreatOlmEncounterCommand } from '../../../encounters/greatOlm/commands';
import {
  GREAT_OLM_KIND,
  isInOlmFov,
  OLM_CLAW_SPECIAL_EVENT,
  OLM_CYCLE_STEP,
  type OlmClawSpecial,
  type OlmCycleStep,
  type OlmElement,
  type OlmHeadDirection,
  type OlmSide,
  olmHeadAttackSeq,
  olmHeadIdleSeq,
  olmHeadTurnSeq,
} from '../../../encounters/greatOlm/constants';
import { OLM_ELEMENT_KEY, OLM_SIDE_KEY, OLM_START_PHASE_KEY } from '../../../encounters/greatOlm/controls';
import { decideOlmHead } from '../../../encounters/greatOlm/headTurning';
import type { GreatOlmPublicState } from '../../../encounters/greatOlm/snapshot';
import { OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID } from '../../../npcs/olm/constants';
import type { PlayerEquipment } from '../../../rs/model/PlayerModelLoader';
import { getWeaponCategoryKey } from '../../../types/attackStyles';
import { cloneCombatSupplies, createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import type { Inventory } from '../../../types/inventory';
import { createDefaultStats } from '../../../types/playerState';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../../types/simulation';
import type {
  BeatApplicability,
  BeatContext,
  GroundClickAim,
  Hazard,
  Opportunity,
  Sample,
  Situation,
  TakeInput,
  TickInput,
  Tile,
  TrainingMenu,
} from '../../model';
import { beforeTick } from '../../tech';
import { standardTile } from './standardTiles';

/**
 * The Great Olm, as training sees it: the solo methods' pinned setups and the isolated drills', the
 * fight's facts a lesson reads (each hand and the head, the head's facing, turns and attacks, the
 * Left Claw's specials) and the guidance pieces both methods share. Facts:
 * `docs/encounters/great-olm-facts-spec.md`; what the simulator decided past them:
 * `docs/encounters/great-olm-policy.md`. Each method's own route lives beside its lessons.
 */

export type OlmWall = OlmSide;
/** The two claws by the hand players name them for: the mage hand is the Right Claw, the melee hand the Left. */
export type OlmHand = 'mage' | 'melee';
export type OlmPart = OlmHand | 'head';
/** What a method attacks with: the 4-tick staff or Tumeken's shadow on the mage hand, or the lance on the melee hand. */
export type MethodStyle = 'mage' | 'melee' | 'shadow';

/** Each part's NPC id, the one a lesson clicks. */
export const OLM_PART_IDS: Readonly<Record<OlmPart, string>> = {
  mage: OLM_RIGHT_CLAW_ACTOR_ID,
  melee: OLM_LEFT_CLAW_ACTOR_ID,
  head: OLM_HEAD_ACTOR_ID,
};

/** Each part as a learner names it. */
export const OLM_PART_NAMES: Readonly<Record<OlmPart, string>> = {
  mage: 'the mage hand',
  melee: 'the melee hand',
  head: "Olm's head",
};

/**
 * Which side of the room each facing of the head looks toward, the same on both walls: the snapshot's
 * `LEFT` is always toward the mage hand and `RIGHT` toward the melee hand (`lateralOffset` in the
 * encounter's constants; facts spec, 4-Tick Cycle & Head Turning). On the East wall the mage hand is
 * north, on the West wall south.
 */
export const HEAD_FACING: Readonly<
  Record<OlmHeadDirection, { readonly side: OlmHand | 'middle'; readonly words: string }>
> = {
  LEFT: { side: 'mage', words: 'toward the mage hand' },
  MIDDLE: { side: 'middle', words: 'to the middle' },
  RIGHT: { side: 'melee', words: 'toward the melee hand' },
};

const PLAYER = 'player';

/* ------------------------------------------------------------------------------------------------
 * The setups.
 * --------------------------------------------------------------------------------------------- */

/** The Max (Sanguinesti) preset, the isolated drills' own gear and the staff's and the lance's. */
const PRESET = EQUIPMENT_PRESETS.great_olm.max_sang_tbow;

/**
 * The preset each method's gear comes from. Both wear an Elder maul, their special-attack weapon and no
 * method's: each method wears its own switch from the preset's inventory, swapped as a player would, so
 * nothing is in two places. The Shadow's preset carries the Book of the dead and the Arceuus runes its
 * thrall needs.
 */
const METHOD_PRESETS: Readonly<Record<MethodStyle, typeof PRESET>> = {
  mage: PRESET,
  melee: PRESET,
  shadow: EQUIPMENT_PRESETS.great_olm.max_shadow_tbow,
};

const ANCESTRAL_SWITCH: readonly (readonly [keyof PlayerEquipment, number])[] = [
  ['head', 21018], // Ancestral hat
  ['body', 21021], // Ancestral robe top
  ['legs', 21024], // Ancestral robe bottom
  ['hands', 31106], // Confliction gauntlets
  ['cape', 21791], // Imbued saradomin cape
  ['amulet', 12002], // Occult necklace
];

const SWITCHES: Readonly<Record<MethodStyle, readonly (readonly [keyof PlayerEquipment, number])[]>> = {
  mage: [
    ['weapon', 22323], // Sanguinesti staff
    ['shield', 27251], // Elidinis' ward (f)
    ...ANCESTRAL_SWITCH,
  ],
  melee: [
    ['weapon', 22978], // Dragon hunter lance
    ['shield', 22322], // Avernic defender
  ],
  shadow: [
    ['weapon', 27275], // Tumeken's shadow (two-handed)
    ...ANCESTRAL_SWITCH,
  ],
};

/**
 * Each method's attack style, on its weapon: the staff and the Shadow on Accurate (range 7 and 8, for the
 * drag), the lance on Lunge.
 */
export const STYLE_INDEX: Readonly<Record<MethodStyle, number>> = { mage: 0, melee: 0, shadow: 0 };

/** The offensive prayer each method attacks with, beside Protect from Magic. Prayers are not graded in the methods. */
const OFFENSIVE_PRAYER: Readonly<Record<MethodStyle, PrayerType>> = {
  mage: PrayerType.Augury,
  melee: PrayerType.Piety,
  shadow: PrayerType.Augury,
};

/** Its preset with `style`'s switch worn, each displaced piece in the inventory slot its switch left. */
export function methodLoadout(style: MethodStyle): {
  readonly equipment: PlayerEquipment;
  readonly inventory: Inventory;
} {
  const preset = METHOD_PRESETS[style];
  const equipment: PlayerEquipment = { ...preset.equipment };
  const inventory: Inventory = preset.inventory.map((slot) => (slot === null ? null : { ...slot }));
  for (const [slot, id] of SWITCHES[style]) {
    const index = inventory.findIndex((item) => item?.id === id);
    if (index < 0) throw new Error(`Great Olm training: the ${preset.name} preset carries no item ${id}`);
    const displaced = equipment[slot];
    equipment[slot] = id;
    inventory[index] = displaced === undefined ? null : { id: displaced };
  }
  return { equipment, inventory };
}

/** The Start Phase, wall and element setup choices, spelled as the encounter's controls spell them. */
function setupMechanics(options: {
  readonly phase: '1' | '2';
  readonly wall: OlmWall;
  readonly attacks: boolean;
  readonly specials: boolean;
  readonly mageHandDead: boolean;
  readonly fov: boolean;
  readonly element?: OlmElement;
}): Partial<MechanicsConfig> {
  return {
    [OLM_START_PHASE_KEY]: options.phase,
    [OLM_SIDE_KEY]: options.wall,
    // Pinned rather than Random, which every world would draw from its own seed.
    [OLM_ELEMENT_KEY]: options.element ?? 'acid',
    olmAttacks: options.attacks,
    olmSpecials: options.specials,
    olmMageHandDead: options.mageHandDead,
    olmShowFov: options.fov,
    infiniteHealth: true,
    infinitePrayer: true,
    infiniteStamina: true,
  };
}

/** The tile each method starts on: Pinky on its wall. */
export function methodStart(wall: OlmWall): Tile {
  return standardTile(wall, 'Pinky');
}

/** Where every drill starts: the middle of the floor, on Olm's center row. */
export const DRILL_START: Tile = [33, 44];

/** The encounter commands a drill may open with: the mechanics alone, not a phase jump. */
export type OlmDrillCommand = Exclude<GreatOlmEncounterCommand, { readonly type: 'jump-phase' }>;

/* ------------------------------------------------------------------------------------------------
 * Reading the fight.
 * --------------------------------------------------------------------------------------------- */

/** The fight's own state on `sample`; null on another encounter's. */
export function olmState(sample: Sample): GreatOlmPublicState | null {
  const { encounter } = sample.state;
  return encounter.kind === GREAT_OLM_KIND ? encounter.state : null;
}

/** The wall Olm is on. */
export function wallOf(sample: Sample): OlmWall | null {
  return olmState(sample)?.side ?? null;
}

/** The learner's first tick, for a lesson that opens as they take over, on a tick of its own in each world. */
export const yourTurn: Opportunity = {
  name: 'your turn',
  within: 1,
  atTakeover: true,
  matches: (sample) => olmState(sample) !== null,
};

/** Where the head faces (`HEAD_FACING` says which side that is). */
export function headFacing(sample: Sample): OlmHeadDirection | null {
  return olmState(sample)?.headDirection ?? null;
}

function empowered(state: GreatOlmPublicState): boolean {
  return state.element === 'empowered';
}

/**
 * The head started an attack on this sample: an auto, a Prayer Sphere or a phase special, read from
 * its attack seq starting now. Not a turn. Olm's own `attack_started` is not raised for every one, so
 * the seq is the fact.
 */
export function headAttacked(sample: Sample): boolean {
  const state = olmState(sample);
  if (state === null) return false;
  const { head, headDirection } = state;
  return head.seqStartTick === sample.tick && head.seqId === olmHeadAttackSeq(headDirection, empowered(state));
}

const DIRECTIONS: readonly OlmHeadDirection[] = ['LEFT', 'MIDDLE', 'RIGHT'];

/**
 * The turn the head started on this sample, or `ago` ticks before it, from where to where (`to` is its
 * facing now); null when it did not turn. Read from its turn seq starting then.
 */
export function headTurned(
  sample: Sample,
  ago = 0,
): { readonly from: OlmHeadDirection; readonly to: OlmHeadDirection } | null {
  const state = olmState(sample);
  if (state === null || state.head.seqStartTick !== sample.tick - ago) return null;
  const to = state.headDirection;
  const from = DIRECTIONS.find(
    (each) => each !== to && olmHeadTurnSeq(each, to, empowered(state)) === state.head.seqId,
  );
  return from === undefined ? null : { from, to };
}

/** Olm acts once every this many ticks: he turns, attacks, uses a claw special, or lets one pass unseen. */
export const OLM_ACTS_EVERY = 4;
/** After a turn or an attack his head comes back to rest this many ticks on, the tick before he acts again. */
const HEAD_RESTS_AFTER = 3;

/**
 * Where `sample` stands in Olm's count, 1 to {@link OLM_ACTS_EVERY}: 4 on the tick he acts. Read from his
 * head, whose turns and attacks start on an action and come to rest three ticks later, so it holds on an
 * action that shows nothing too (the 4:1's, between its two swings at the hand). Null while he is not
 * up. `turnTiming.test.ts` and the methods' proofs check it against every action the encounter takes.
 */
export function olmCount(sample: Sample): number | null {
  const state = olmState(sample);
  if (state === null || state.head.state !== 'active' || state.risingTicks > 0 || state.transitionTicks > 0)
    return null;
  const { seqId, seqStartTick } = state.head;
  const rests = seqId === olmHeadIdleSeq(state.headDirection, empowered(state));
  const since = sample.tick - seqStartTick + (rests ? HEAD_RESTS_AFTER : 0);
  return since % OLM_ACTS_EVERY || OLM_ACTS_EVERY;
}

/** The Left Claw special Olm cast on this sample, from the encounter's event; null on any other. Which one is never judged. */
export function clawSpecial(sample: Sample): OlmClawSpecial | null {
  for (const event of sample.events) {
    if (event.type === OLM_CLAW_SPECIAL_EVENT && typeof event.special === 'number') {
      return event.special as OlmClawSpecial;
    }
  }
  return null;
}

/** `hand` is down for good on `sample`: defeated, not merely clenched or crippled. */
export function handDefeated(sample: Sample, hand: OlmHand): boolean {
  const state = olmState(sample);
  if (state === null) return false;
  return (hand === 'mage' ? state.rightClaw.state : state.leftClaw.state) === 'defeated';
}

/**
 * The player started an attack on `target` on this sample (the engine's own `attack_started`), in
 * `style` when given. The launch, whatever it rolls or where it lands.
 */
export function playerAttack(sample: Sample, target: OlmPart, style?: DamageType): boolean {
  const id = OLM_PART_IDS[target];
  return sample.events.some(
    (event) =>
      isCoreEvent(event, 'attack_started') &&
      event.sourceId === PLAYER &&
      event.targetId === id &&
      (style === undefined || event.style === style),
  );
}

/** The player could click `part` on `sample`: it is there, alive and targetable by the engine's own rule. */
export function partClickable(sample: Sample, part: OlmPart): boolean {
  const npc = sample.state.npcs.find((each) => each.id === OLM_PART_IDS[part]);
  return npc?.alive === true && npc.hp > 0 && isNpcTargetable(npc, sample.tick);
}

/**
 * The player is attacking `part` now: their target, with the attack still on. A target kept after an
 * equip called the attack off is not an attack (`Sample.attacking`).
 */
export function attackingNow(sample: Sample, part: OlmPart): boolean {
  return sample.attacking && sample.state.attackTarget === OLM_PART_IDS[part];
}

/** Clicking `part`: an attack on it. */
export function attackPart(part: OlmPart): TakeInput {
  return { kind: 'action', action: { type: 'attackTarget', targetId: OLM_PART_IDS[part] } };
}

/* ------------------------------------------------------------------------------------------------
 * Shared checks and guidance.
 * --------------------------------------------------------------------------------------------- */

type NotApplicable = Extract<BeatApplicability, { readonly kind: 'not-applicable' }>;

// Results lists an avoided hazard as "<name>: None", so each name says what is unwanted.
export const HEAD_ATTACK_CHECK = 'extra attack from Olm';
export const CLAW_SPECIAL_CHECK = 'claw special';

/**
 * Any attack the head starts in the cycle, except on the offsets in `permitted` (the one head attack
 * a 4:1 lap lets through): a method that keeps Olm turning keeps his head from attacking. Every head
 * attack, a caught-up one included, and every claw special come only with the player in the head's
 * sight on their tile at the tick's start (`performFourTickAction`; facts spec, 4-Tick Cycle & Head
 * Turning), so both reasons can say he saw them.
 */
export function headAttackHazard(options: { readonly permitted?: readonly number[] } = {}): Hazard {
  const permitted = options.permitted ?? [];
  return {
    name: HEAD_ATTACK_CHECK,
    observe: (sample, cycle) =>
      headAttacked(sample) && !permitted.includes(cycle.offset) ? 'Olm could see you, so he attacked.' : null,
  };
}

/** Any Left Claw special Olm casts in the cycle: both methods keep him turning on his special step. */
export const clawSpecialHazard: Hazard = {
  name: CLAW_SPECIAL_CHECK,
  observe: (sample) => (clawSpecial(sample) === null ? null : 'Olm could see you, so he used a claw special.'),
};

/**
 * The absolute tick of a cycle's sample at `offset`, read from a beat: the beat's tell is the sample
 * before its offset.
 */
export function tickOfOffset(beat: Pick<BeatContext, 'sample' | 'offset'>, offset: number): number {
  return beat.sample.tick - beat.offset + 1 + offset;
}

/** Where an attack on `hand` can be made from, by the engine's own range and step toward a target. */
export interface AttackReach {
  /** In reach from `at`, with no step to take. */
  readonly inReach: (at: Tile) => boolean;
  /** Where an attack clicked on `at` has walked the player `ticks` ticks later: into reach, and no farther. `ctrl`: with Ctrl held. */
  readonly after: (at: Tile, ticks: number, ctrl?: boolean) => Tile;
  /** Clicked on `at`, the attack leaves within `ticks` ticks (1: the tick it is clicked for), its walk into reach included. */
  readonly leavesFrom: (at: Tile, ticks?: number, ctrl?: boolean) => boolean;
}

/**
 * {@link AttackReach} with the weapon worn on `sample`, on the style selected there or on `styleIndex`; null
 * when the hand is not there. Keeps nothing of the sample.
 */
export function attackReach(sample: Sample, hand: OlmHand, styleIndex?: number): AttackReach | null {
  const { state } = sample;
  const npc = state.npcs.find((each) => each.id === OLM_PART_IDS[hand]);
  if (npc === undefined) return null;
  const { attackRange, meleeReach } = getPlayerEffectiveCombatParams({
    equipmentStats: state.equipmentStats,
    equipment: state.playerEquipment,
    selectedAttackStyleIndex: styleIndex ?? state.selectedAttackStyleIndex,
    combatSupplies: state.playerCombatSupplies,
  });
  const target: Coordinate = [npc.position[0], npc.position[1]];
  const { size } = npc;
  const { isRunEnabled } = state;
  const energy = state.runEnergy.energy > 0;
  const inReach = ([x, y]: Tile) =>
    !isUnderNpc([x, y], target, size) && isInAttackRange([x, y], target, size, attackRange, true, meleeReach);
  const after = (at: Tile, ticks: number, ctrl = false): Tile => {
    let on = at;
    for (let tick = 0; tick < ticks && !inReach(on); tick++) {
      const [x, y] = playerMoveToNpc([on[0], on[1]], target, size, isRunEnabled !== ctrl && energy).position;
      on = [x, y];
    }
    return on;
  };
  return { inReach, after, leavesFrom: (at, ticks = 1, ctrl = false) => inReach(after(at, ticks, ctrl)) };
}

/** Said of a click that turns Olm but leaves the learner too far away for their next attack on that hand. */
export const TOO_FAR_NEXT: Readonly<Record<OlmHand, string>> = {
  mage: "Olm will turn, but you're too far away to cast on time. Move closer.",
  melee: "Olm will turn, but you're too far away to swing on time. Move closer.",
};

/** Said for a decision whose tell shows Olm's head somewhere the route's never is: the route no longer fits. */
export const OFF_ROUTE_HOLD = "Olm's facing the wrong way. Start again.";

/** What a run that turns Olm asks for, by the way he faces as he reads it and the way he has to turn. */
export function turnInstruction(from: OlmHeadDirection, to: OlmHeadDirection | null): string {
  if (from === 'RIGHT') return 'Run past the middle so Olm turns instead of attacking.';
  if (from === 'LEFT') return "Run back past the middle so Olm can't see you.";
  return to === 'LEFT'
    ? 'Olm faces the middle. Run farther toward the mage hand, out of sight.'
    : 'Olm faces the middle. Run back to the start, out of his sight.';
}

/** The attack a method makes after a run: clicked for tick `clickOn`, and due to leave on `leavesOn`. */
export interface NextAttack {
  readonly clickOn: number;
  readonly leavesOn: number;
}

/** Olm's head between two of his actions, as a solo learner's next one finds it. */
export interface HeadAhead {
  readonly direction: OlmHeadDirection;
  readonly step: OlmCycleStep;
  readonly shiftedAuto: boolean;
  /** A hit on the hand the method attacks that still counts toward his next turn. */
  readonly hit: boolean;
}

/** Nothing in a lone player's fight is left to a roll here (`decideOlmHead`). */
const NO_TIE = (): number => {
  throw new Error('Great Olm training: a lone player never leaves his head a tie');
};

/**
 * His next action by the encounter's own rule (`decideOlmHead`), with the learner alone on `tile` as the tick
 * starts: whether he saw them there, whether he attacks, and his head after it.
 */
export function actHead(
  wall: OlmWall,
  hand: OlmHand,
  { direction, step, shiftedAuto, hit }: HeadAhead,
  [x, y]: Tile,
): { readonly seen: boolean; readonly attacks: boolean; readonly head: HeadAhead } {
  const seen = isInOlmFov(direction, wall, [x, y]);
  // As the encounter keeps them: a turn in place of an auto leaves it due on the free step after, and hits
  // are forgotten on a free step alone.
  const free = step === OLM_CYCLE_STEP.NULL || step === OLM_CYCLE_STEP.SPECIAL;
  const damage = hit ? 1 : 0;
  const action = decideOlmHead(
    {
      side: wall,
      direction,
      players: [[x, y]],
      attackDue: !free || shiftedAuto,
      handDamage: { left: hand === 'mage' ? damage : 0, right: hand === 'melee' ? damage : 0 },
      solo: true,
    },
    NO_TIE,
  );
  return {
    seen,
    attacks: action.kind === 'attack',
    head: {
      direction: action.kind === 'turn' ? action.to : direction,
      step: ((step + 1) % 4) as OlmCycleStep,
      shiftedAuto: !seen && !free,
      hit: hit && !free,
    },
  };
}

/**
 * A ground click that must have Olm turn: wherever it leaves the learner, the encounter's own rule
 * (`decideOlmHead`) says what his head does there. `acts` are the ticks he acts on from here through the
 * one the step is for, whose turn must end on one of `to`; on each he reads the tile the player stands
 * on as the tick starts. `marks` are the tiles the method teaches, one good answer among them all.
 *
 * Whether the last attack on `hand` hit is the encounter's secret until his head shows it. So a click is
 * refused only where it fails either way, and nothing said here tells the two apart. A hit on the other
 * hand is left out: each method attacks one alone.
 */
export function headTurnAim(
  sample: Sample,
  options: {
    readonly acts: readonly number[];
    readonly to: readonly OlmHeadDirection[];
    readonly instruction: string;
    readonly checks: readonly string[];
    readonly marks: readonly Tile[];
    /** The hand the method attacks. */
    readonly hand: OlmHand;
    /** Its next attack on it, where it makes one: a click that leaves that late is taken, and says so. */
    readonly next?: NextAttack;
  },
): GroundClickAim | NotApplicable {
  const state = olmState(sample);
  if (state === null) return { kind: 'not-applicable', reason: 'Olm is not here.' };
  // Read now: the sample is only the tell's.
  const { side, headDirection, cycleStep, shiftedAuto } = state;
  const { hand, next } = options;
  const last = Math.max(...options.acts);
  const readsThrough = Math.max(last, next?.clickOn ?? last) - 1;
  /** The way he turns on the last of `acts`, not seeing the learner; null when he sees them. Their last attack a hit or not. */
  const turnsTo = (at: (tick: number) => Tile, landed: boolean): OlmHeadDirection | null => {
    let head: HeadAhead = { direction: headDirection, step: cycleStep, shiftedAuto, hit: landed };
    let seen = true;
    for (const tick of options.acts) ({ seen, head } = actHead(side, hand, head, at(tick - 1)));
    return seen ? null : head.direction;
  };
  const reach = attackReach(sample, hand);
  return {
    instruction: options.instruction,
    readsThrough,
    checks: options.checks,
    marks: options.marks,
    // As far as they can run by the time he acts.
    reach: 2 * (last - 1 - sample.tick),
    marksAt: last - 1,
    answeredBy: (move) => {
      const turns = [false, true].map((hit) => turnsTo(move.at, hit));
      if (turns.some((to) => to !== null && options.to.includes(to))) {
        const late =
          next !== undefined &&
          reach !== null &&
          !reach.leavesFrom(move.at(next.clickOn - 1), next.leavesOn - next.clickOn + 1);
        return late ? { accepted: true, costs: TOO_FAR_NEXT[hand] } : { accepted: true };
      }
      return {
        accepted: false,
        reason: turns.some((to) => to !== null)
          ? 'Olm would turn the wrong way from there.'
          : 'Olm would still see you there.',
      };
    },
  };
}

/* ------------------------------------------------------------------------------------------------
 * The binding.
 * --------------------------------------------------------------------------------------------- */

/** What a learner whose lap went wrong looks for: the words that find both lessons that start one again. */
export const RESTART_WORDS = [
  'recover',
  'reset',
  'get back in',
  'lost the lap',
  'off beat',
  'off tick',
  'get back on rhythm',
  'lost rhythm',
  'lost my rhythm',
  'lost your rhythm',
  'off rhythm',
] as const;

/** What players call the two Shadow laps, whichever wall. */
const SHADOW_WORDS = ["Tumeken's shadow", 'shadow method', '5-tick mage hand', '5t'];

/**
 * The course's reading copy. The counts and their meaning are sourced: a solo method is named by "how
 * many times the player attacks versus how many times Olm attacks" per repeating cycle (OSRS Wiki,
 * Chambers of Xeric/Strategies#Great_Olm; facts spec, 4-Tick Cycle & Head Turning). The engine
 * proves the playable ones: 3:0 casts on cycle offsets 1, 5 and 9 with no head attack
 * (`mageCycle.test.ts`; `soloMethods.test.ts`, the 12-tick 3:0), 4:1 swings on 1, 5, 9 and 13 with
 * one head attack on 4 and no claw special (`meleeCycle.test.ts`), and the Shadow's 12:0 and 8:1 casts
 * every five ticks (`shadowCycle.test.ts`). A splash counts: the routes count
 * attack launches, not hitsplats (`playerAttack`). Nothing here names a method without a lesson.
 */
const TRAINING_MENU: TrainingMenu = {
  summary: 'Turn Olm between attacks and dodge his specials.',
  intro:
    'Run out of sight so Olm turns instead of attacking. Solo, start with the mage hand (his right claw), then the melee hand (his left).',
  // The two hands in the order a solo player attacks them, then the Shadow's longer laps.
  topics: {
    'Turn timing': { payoff: 'Click the hand one tick early, so you move as Olm turns.' },
    '3:0 mage hand': {
      // What the lap gets is the full-lap lesson's own line; the weapon it needs is what a chooser has to know.
      payoff: 'Use a four-tick staff to cast three times without letting Olm attack.',
    },
    '4:1 melee hand': {
      payoff: 'Attack the melee hand four times. Olm attacks once and skips the claw special.',
      intro: 'Once the mage hand is down, use a weapon that swings every four ticks.',
    },
    '12:0 mage hand': {
      payoff: 'With a mage thrall, you cast twelve times without letting Olm attack.',
      intro: "Using a Shadow? You can skip the Sanguinesti lessons, but you'll still need the melee cycle.",
    },
    '8:1 mage hand': {
      payoff: 'With a mage thrall, you cast eight times. Olm attacks once.',
      intro: "Using a Shadow? You can skip the Sanguinesti lessons, but you'll still need the melee cycle.",
    },
    'Prayer Spheres': { payoff: "Match Olm's message to the right protection prayer." },
    'Crystal Burst': { payoff: 'Step off the small crystals before they grow.' },
    'Teleport Portal': { payoff: 'Stand on the white portal when it goes off.' },
    'Acid Drip': { payoff: "Keep moving between swings so you don't stand in your own acid." },
    'Flame Wall': { payoff: 'Stop the wall from spawning, or put out a fire and run through the gap.' },
  },
  aliases: ['olm', 'great olm', 'cox', 'chambers of xeric'],
  startHere: { techId: 'olm-mage-drag', terms: ['beginner', 'basics', 'tutorial', 'new', 'start here', 'how to play'] },
  methods: {
    // The weapons are the lessons' own (`SWITCHES`), both 4-tick (`playerPresets.ts`, Max
    // (Sanguinesti)). Solo players take the mage hand down first, and a 5-tick Scythe of vitur drops
    // 4:1 to 3:1 (Wiki, CoX Strategies, "Great Olm").
    '3:0 mage hand': {
      target: 'Mage hand',
      weapon: 'Sanguinesti staff',
      weaponItemId: 22323,
      speedTicks: 4,
      aliases: ['3:0', '4-tick mage hand', '4t', 'Sanguinesti staff', 'sang'],
      pattern: { player: 3, opponent: 0 },
      fullCycleTechId: 'olm-mage-cycle',
    },
    '4:1 melee hand': {
      target: 'Melee hand',
      weapon: 'Dragon hunter lance',
      weaponItemId: 22978,
      speedTicks: 4,
      aliases: ['4:1', '4-tick melee hand', '4t', 'lance', 'DHL'],
      pattern: { player: 4, opponent: 1 },
      fullCycleTechId: 'olm-melee-cycle',
    },
    // Tumeken's shadow is a 5-tick staff. The wall alone decides which of its two laps works, and both are
    // played with a mage thrall (facts spec, Solo Tumeken's shadow cycles).
    '12:0 mage hand': {
      target: 'Mage hand',
      weapon: 'Shadow',
      where: 'West wall',
      weaponItemId: 27275,
      speedTicks: 5,
      aliases: SHADOW_WORDS,
      pattern: { player: 12, opponent: 0 },
      fullCycleTechId: 'olm-shadow-west-lap',
    },
    '8:1 mage hand': {
      target: 'Mage hand',
      weapon: 'Shadow',
      where: 'East wall',
      weaponItemId: 27275,
      speedTicks: 5,
      aliases: SHADOW_WORDS,
      pattern: { player: 8, opponent: 1 },
      fullCycleTechId: 'olm-shadow-east-lap',
    },
  },
  // The method lessons and the turn timing name their wall (`Variation.setup`); the special attack drills have none.
  filter: {
    key: 'wall',
    label: 'Wall',
    choices: [
      { id: 'east', label: 'East', aliases: ['east wall'] },
      { id: 'west', label: 'West', aliases: ['west wall'] },
    ],
    everyLabel: 'Both walls',
  },
};

export const olm = {
  trainingMenu: TRAINING_MENU,

  /**
   * A solo method from the run's start: Phase 1 on `wall`, acid, Olm's attacks and specials on, the
   * player unable to die or run dry of prayer or run energy, started on Pinky or `start` with the method's switch
   * worn on its style and the preset's potions taken. The melee method starts with the mage hand
   * already down (the Start 4:1 setup), Olm risen. Its offensive prayer and Protect from Magic go on
   * before tick 1, ahead of `prefix`, so `throughTick` is at least 1. `seed` pins the encounter and,
   * unless `combatSeed` is given, the player's rolls. `specials: false` turns the claw specials off, for a
   * drill of the lap alone. `element` is the phase's, and `carries` an item put in the first free inventory
   * slot. No constructor options or opening commands.
   */
  methodSituation(options: {
    readonly wall: OlmWall;
    readonly style: MethodStyle;
    readonly seed: number;
    readonly combatSeed?: number;
    readonly prefix?: readonly TickInput[];
    readonly throughTick: number;
    /** Where the run starts; absent, Pinky. */
    readonly start?: Tile;
    readonly fov?: boolean;
    readonly specials?: boolean;
    readonly element?: OlmElement;
    readonly carries?: number;
  }): Situation {
    const { wall, style, carries } = options;
    if (options.throughTick < 1)
      throw new Error('olm.methodSituation: the prayers need a seek through tick 1 at least');
    const { equipment, inventory } = methodLoadout(style);
    if (carries !== undefined) {
      const free = inventory.indexOf(null);
      if (free < 0) throw new Error(`olm.methodSituation: no free slot for item ${carries}`);
      inventory[free] = { id: carries };
    }
    const prayers: TickInput[] = [
      beforeTick(1, { kind: 'action', action: { type: 'protectionPrayer', prayer: PrayerType.ProtectMagic } }),
      beforeTick(1, { kind: 'action', action: { type: 'offensivePrayer', prayer: OFFENSIVE_PRAYER[style] } }),
    ];
    return {
      encounter: GREAT_OLM_KIND,
      trainingMenu: olm.trainingMenu,
      baseline: {
        mechanics: setupMechanics({
          phase: '1',
          wall,
          attacks: true,
          specials: options.specials !== false,
          mageHandDead: style === 'melee',
          fov: options.fov === true,
          ...(options.element === undefined ? {} : { element: options.element }),
        }),
        seeds: { encounterSeed: options.seed },
        combatSeed: options.combatSeed ?? options.seed,
        start: options.start ?? methodStart(wall),
        stats: createDefaultStats(),
        inventory,
        equipment,
        supplies: cloneCombatSupplies(METHOD_PRESETS[style].supplies ?? createEmptyCombatSupplies()),
        attackStylePerCategory: { [getWeaponCategoryKey(equipment.weapon)]: STYLE_INDEX[style] },
        prepot: true,
        openingCommands: [],
        // Without the game's item stats the staff has no range for the drag and neither weapon its speed.
        reliesOnItemStats: true,
      },
      prefix: [...prayers, ...(options.prefix ?? [])],
      throughTick: options.throughTick,
    };
  },

  /**
   * An isolated drill: Phase 2 on the East wall, risen with both hands up, acid, Olm's attacks and
   * specials off so only `openingCommands` (run at the start of tick 1) happen, the player unable to
   * die or run dry, standing on the center row (`DRILL_START`) in the preset's own gear, no potions.
   * Nothing in it relies on item stats.
   */
  drillSituation(options: { readonly openingCommands: readonly OlmDrillCommand[]; readonly seed: number }): Situation {
    return {
      encounter: GREAT_OLM_KIND,
      trainingMenu: olm.trainingMenu,
      baseline: {
        mechanics: setupMechanics({
          phase: '2',
          wall: 'east',
          attacks: false,
          specials: false,
          mageHandDead: false,
          fov: false,
        }),
        seeds: { encounterSeed: options.seed },
        combatSeed: options.seed,
        start: DRILL_START,
        stats: createDefaultStats(),
        inventory: PRESET.inventory.map((slot) => (slot === null ? null : { ...slot })),
        equipment: { ...PRESET.equipment },
        supplies: cloneCombatSupplies(PRESET.supplies ?? createEmptyCombatSupplies()),
        attackStylePerCategory: {},
        prepot: false,
        openingCommands: [...options.openingCommands],
      },
      prefix: [],
      throughTick: 0,
    };
  },

  /**
   * The first sample on which `part` can be clicked after it could not: a P1 rise's claws, for
   * instance. Never matches a part that was clickable from the start.
   */
  partBecomesClickable(part: OlmPart, within: number): Opportunity {
    return {
      name: OLM_PART_NAMES[part],
      within,
      matches: (sample) => {
        const npc = sample.state.npcs.find((each) => each.id === OLM_PART_IDS[part]);
        return npc !== undefined && partClickable(sample, part) && !isNpcTargetable(npc, sample.tick - 1);
      },
    };
  },

  headAttackHazard,
  clawSpecialHazard,
};
