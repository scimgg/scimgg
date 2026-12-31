import { isInAttackRange } from '../../../core/combat/distance';
import { getPlayerEffectiveCombatParams } from '../../../core/combat/weaponCombatData';
import type { ZulrahSnapshot } from '../../../core/encounters/snapshot';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { isCoreEvent } from '../../../core/events/types';
import { EQUIPMENT_PRESETS } from '../../../data/playerPresets';
import {
  cloudCenter,
  isInCloud,
  type ZulrahCloud,
  zulrahBarrageClouds,
  zulrahCloudSequence,
} from '../../../encounters/zulrah/clouds';
import { zulrahIslandTiles } from '../../../encounters/zulrah/constants';
import {
  buildZulrahControls,
  ZULRAH_ATTACKS_KEY,
  ZULRAH_CLOUDS_KEY,
  ZULRAH_ROTATION_KEY,
  ZULRAH_SNAKELINGS_KEY,
  ZULRAH_VENOM_KEY,
} from '../../../encounters/zulrah/controls';
import {
  ZULRAH_FORM_CHANGE_TICKS,
  ZULRAH_SURFACE_PAUSE_TICKS,
  type ZulrahPhase,
  type ZulrahPosition,
  type ZulrahRotationNumber,
  zulrahDiveTick,
  zulrahFirstTurnDelay,
  zulrahPhaseActions,
  zulrahPhaseAt,
} from '../../../encounters/zulrah/rotation';
import { ZULRAH_ACTOR_ID, ZULRAH_PLAYER_START } from '../../../encounters/zulrah/ZulrahEncounter';
import {
  SNAKELING_MAGIC_NPC_ID,
  SNAKELING_MELEE_NPC_ID,
  ZULRAH_ATTACK_SPEED_TICKS,
  ZULRAH_LOS_GIVE_UP_TICKS,
  ZULRAH_MAGIC_NPC_ID,
  ZULRAH_RANGED_NPC_ID,
  ZULRAH_TAIL,
  type ZulrahForm,
} from '../../../npcs/zulrah/constants';
import {
  isInTailArea,
  isTailSafeTile,
  ZULRAH_HIT_DELAY_TICKS,
  type ZulrahStyle,
  zulrahCloudTurn,
  zulrahJadStyle,
  zulrahTailSide,
} from '../../../npcs/zulrah/zulrah';
import { cloneCombatSupplies, createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createDefaultStats } from '../../../types/playerState';
import { type Coordinate, type MechanicsConfig, type NpcState, PrayerType } from '../../../types/simulation';
import { MAX_RUN_DRAIN, type MoveFacts, moveFactsOf, projectGroundClick, STILL } from '../../groundClick';
import type {
  Baseline,
  BeatApplicability,
  BeatContext,
  Comparability,
  CycleContext,
  Goal,
  GroundClickAim,
  Guidance,
  Hazard,
  MissReason,
  OffsetInput,
  Opportunity,
  Outcome,
  ProjectedMove,
  Sample,
  Section,
  Situation,
  TakeInput,
  TickInput,
  Tile,
  Tip,
  TrainingMenu,
} from '../../model';
import { plainClick, someTileAnswers, tileDistance } from '../../stepMarks';
import { beforeOffset, decision, protect, walkTo } from '../../tech';

/**
 * Zulrah, as training sees it: pinned setups, the moments the beginner lessons start on (Zulrah
 * coming up, red Zulrah's stare), and goals judged on what the fight resolved (cloud and tail
 * damage, each attack's recorded protection prayer). Facts: `docs/encounters/zulrah-facts-spec.md`.
 *
 * The method is the community's beginner one, from these sources:
 * - OSRS Wiki, Zulrah/Strategies (https://oldschool.runescape.wiki/w/Zulrah/Strategies; the facts
 *   spec's source WS): the opening's
 *   venom clouds leave both tips, east and west, clear; how the clouds work and moving around them;
 *   the snakelings, and a ring of recoil to deal with them; each form and the prayer it needs.
 * - OSRS Wiki, Zulrah (https://oldschool.runescape.wiki/w/Zulrah; the facts spec's source W): the
 *   forms, their attacks and the tail, as the facts spec (Mechanics) records them.
 * - Gaming Elephant, "OSRS Zulrah Guide" (https://www.gamingelephant.com/osrs-zulrah-guide/): start in
 *   the north-east corner.
 * - The pinned cache's island: the opening's eight clouds leave five of its 69 tiles clear, four of
 *   them at the north-east tip and one at the north-west tip (`__tests__/zulrahArena.test.ts`).
 *
 * The simulator shows why east and not west: the opening's last two clouds cover the whole west arm
 * up to its tip through red Zulrah's two stares, so a player on the west tip has no clear tile two
 * away to dodge the tail onto, while on the east tip the clouds stop two rows short of it
 * (`__tests__/zulrahBinding.test.ts`).
 */

const ZULRAH = ZULRAH_ACTOR_ID;
const PLAYER = 'player';

/** Every Zulrah situation starts from these, so a take relies on nothing rolled. */
const SEEDS = { encounterSeed: 123 } as const;
const COMBAT_SEED = 123;

/** `ZulrahEncounter.resolveHazards` and `landTail` label their damage with these sources. */
const CLOUD_SOURCE = 'Zulrah venom cloud';
const TAIL_SOURCE = 'Zulrah tail';
/** `ZulrahEncounter.getNpcDamageSourceLabel`: every NPC hit, Zulrah's and its snakelings'. */
const NPC_ATTACK_SOURCE = 'ZulrahAttack';

/**
 * The tip of the island's east arm: the tile the lessons stand on. The opening's clouds leave it and
 * the three tiles beside it clear (Wiki, Zulrah/Strategies: both tips; the pinned cache: four of the
 * five clear tiles are here), and community guides start here (Gaming Elephant, "OSRS Zulrah Guide").
 */
export const NE_TIP: Tile = [32, 70];
/** Two tiles from the north-east tip and clear of the opening's clouds: where its tail dodge goes. */
export const TAIL_DODGE: Tile = [34, 69];
/** On the west arm, clear of the clouds green Zulrah spits from the west spot. */
export const WEST_SIDE: Tile = [24, 64];
/**
 * Where the Jad lesson stands: in sight of the west and the east spot on the pinned cache's pillars,
 * so every Jad attack is made (`__tests__/zulrahArena.test.ts`). Safe only from red Zulrah's tail.
 */
export const JAD_TILE: Tile = [32, 64];

const ISLAND = zulrahIslandTiles();
const walkable = (tile: Tile) => ISLAND.has(`${tile[0]},${tile[1]}`);
/** The east arm's top rows: the north-east tip and the tiles beside it. */
const onNorthEastTip = (tile: Tile) => walkable(tile) && tile[0] >= NE_TIP[0] && tile[1] >= TAIL_DODGE[1];
/** West of the island's base and up the west arm. */
const onWestSide = (tile: Tile) => walkable(tile) && tile[0] <= WEST_SIDE[0];

const sameTile = (a: readonly number[], b: readonly number[]) => a[0] === b[0] && a[1] === b[1];

/* ------------------------------------------------------------------------------------------------
 * Reading the fight.
 * --------------------------------------------------------------------------------------------- */

function snapshotOf(sample: Sample): ZulrahSnapshot | null {
  const snapshot = sample.state.encounter;
  return snapshot.kind === 'zulrah' ? snapshot : null;
}

function zulrahIn(sample: Sample): NpcState | undefined {
  return sample.state.npcs.find((npc) => npc.id === ZULRAH && npc.alive);
}

/** Zulrah came up on this sample: its opening rise, or a new form surfacing (`transformZulrah` sets the spawn tick). */
function surfacedOn(sample: Sample): boolean {
  const zulrah = zulrahIn(sample);
  return zulrah !== undefined && zulrah.spawnTick === sample.tick && zulrah.hidden !== true;
}

function damagedBy(sample: Sample, source: string): boolean {
  return sample.state.damageHistory.some(
    (entry) => entry.tick === sample.tick && entry.targetId === PLAYER && entry.source === source,
  );
}

/** Where Zulrah is in its rotations, from the snapshot: the phase whose clouds are spat. */
function positionOf(snapshot: ZulrahSnapshot): ZulrahPosition {
  return { rotation: snapshot.state.rotation, index: snapshot.state.phaseInRotation - 1 };
}

function phaseOf(snapshot: ZulrahSnapshot): ZulrahPhase {
  return zulrahPhaseAt(positionOf(snapshot));
}

/**
 * Green Zulrah on the west spot outside the Jad phase: the one whose clouds the crossing runs
 * through (rotation 2's fourth phase). The Jad phase in rotations 1 and 2 is also green on the west
 * spot, and is not it.
 */
function greenInTheWest(snapshot: ZulrahSnapshot): boolean {
  return snapshot.state.form === 'serpentine' && snapshot.state.spot === 'west' && phaseOf(snapshot).mode !== 'jad';
}

/**
 * The clouds the phase that surfaced on `surfaced` spits before anything else, ahead of the spit, for
 * guidance: its captured sequence (`zulrahCloudSequence`) on the encounter's own schedule, its first
 * turn (`zulrahFirstTurnDelay`), one cloud turn after another (`zulrahCloudTurn`), each barrage's
 * clouds as the encounter places them (`zulrahBarrageClouds`), an orb landing on the dive
 * (`zulrahDiveTick`, when the barrage is the phase's last turn) held for the next form. Cloud turns are
 * never put off, so this is where they land. Null where the phase's barrages are not captured: they are
 * then drawn at random, and nothing can be said of them ahead. Not a general predictor: it covers the
 * barrages a phase opens with, which is what the opening and green Zulrah on the west do. Judging reads
 * the clouds the encounter placed (`ZulrahSnapshot.visuals.clouds`, and the damage they do).
 */
export function plannedClouds(position: ZulrahPosition, surfaced: number): ZulrahCloud[] | null {
  const sequence = zulrahCloudSequence(position);
  if (sequence === null) return null;
  const actions = zulrahPhaseActions(zulrahPhaseAt(position));
  const clouds: ZulrahCloud[] = [];
  let spit = surfaced + zulrahFirstTurnDelay(position);
  for (let turn = 0; turn < actions.length && actions[turn] === 'cloud'; turn++) {
    const sites = sequence[turn];
    if (sites === undefined) return null;
    const next = zulrahCloudTurn(spit);
    const dive = turn === actions.length - 1 ? zulrahDiveTick(next.lastImpact, next.nextTurn) : null;
    clouds.push(...zulrahBarrageClouds(sites.map(cloudCenter), spit, dive));
    spit = next.nextTurn;
  }
  return clouds;
}

/** The clouds on the island or in flight on `sample`, and those its phase has still to spit. */
function cloudsAhead(sample: Sample): ZulrahCloud[] {
  const snapshot = snapshotOf(sample);
  if (snapshot === null) return [];
  const known: ZulrahCloud[] = snapshot.visuals.clouds.map((cloud) => ({
    center: [cloud.center[0], cloud.center[1]],
    landTick: cloud.landTick,
    expireTick: cloud.expireTick,
  }));
  const zulrah = zulrahIn(sample);
  const surfaced = zulrah?.spawnTick;
  const planned =
    surfaced === undefined || snapshot.state.stage === 'diving' || snapshot.state.stage === 'submerged'
      ? null
      : plannedClouds(positionOf(snapshot), surfaced);
  // A planned cloud already spat is in the snapshot: kept once.
  return [
    ...known,
    ...(planned ?? []).filter(
      (cloud) => !known.some((seen) => sameTile(seen.center, cloud.center) && seen.landTick === cloud.landTick),
    ),
  ];
}

/** A cloud catches a player read on `tile` for tick `tick` (hazards read the tile before the tick's movement). */
function cloudCatches(clouds: readonly ZulrahCloud[], tile: Tile, tick: number): boolean {
  return clouds.some((cloud) => isInCloud([tile[0], tile[1]], cloud, tick));
}

/**
 * The first tick from `from` on (inclusive) through `to` on which a cloud hits a player moving as
 * `move` does: a cloud hit on tick k reads the tile sample k - 1 shows (`resolveHazards` runs before
 * the player moves). Null when none does.
 */
function firstCloudHit(clouds: readonly ZulrahCloud[], move: ProjectedMove, from: number, to: number): number | null {
  for (let tick = from; tick <= to; tick++) if (cloudCatches(clouds, move.at(tick - 1), tick)) return tick;
  return null;
}

/* ------------------------------------------------------------------------------------------------
 * Red Zulrah's tail.
 * --------------------------------------------------------------------------------------------- */

type TailSide = 'tailLeft' | 'tailRight';

/** One stare: the tile it locked, the side it whips from, and the tick it lands. */
export interface Stare {
  readonly tick: number;
  readonly target: Tile;
  readonly side: TailSide;
  readonly lands: number;
}

/**
 * The stare that began on this sample, as the encounter cued it: its `tailLeft` or `tailRight` clip
 * (`startTail`), locked on the tile the player stood on before the tick's movement (Zulrah's turn
 * comes first), landing `ZULRAH_TAIL.stareTicks` later for that side. Null on any other sample.
 */
export function stareOn(sample: Sample): Stare | null {
  for (const event of sample.events) {
    if (!isEncounterVisualEvent(event)) continue;
    const clip = event.animations.find(
      (cue) => cue.actorId === ZULRAH && (cue.clipId === 'tailLeft' || cue.clipId === 'tailRight'),
    );
    if (clip === undefined) continue;
    const side = clip.clipId as TailSide;
    const [x, y] = sample.state.playerPreviousPosition;
    return { tick: sample.tick, target: [x, y], side, lands: sample.tick + ZULRAH_TAIL.stareTicks[side] };
  }
  return null;
}

/**
 * The stare that began on `tick`, read on a later sample of the same stare: the tile the player stood
 * on before that tick's movement, from their position history, and the side the encounter picks for
 * it (`zulrahTailSide`). The same stare `stareOn` reads on its own sample (the binding's tests check
 * both on every stare they meet).
 */
export function stareSince(sample: Sample, tick: number): Stare | null {
  if (tick === sample.tick) return stareOn(sample);
  const zulrah = zulrahIn(sample);
  const stood = sample.state.playerHistory.get(tick - 1);
  if (zulrah === undefined || stood === undefined) return null;
  const target: Tile = [stood[0], stood[1]];
  const side = zulrahTailSide(zulrah, [target[0], target[1]]);
  return { tick, target, side, lands: tick + ZULRAH_TAIL.stareTicks[side] };
}

/** The slam of `stare` catches a player read on `tile` (on the tick before it lands). */
function tailCatches(stare: Stare, zulrah: Tile, tile: Tile): boolean {
  return (
    isInTailArea([tile[0], tile[1]], [stare.target[0], stare.target[1]]) &&
    !isTailSafeTile([zulrah[0], zulrah[1]], [tile[0], tile[1]])
  );
}

/**
 * The first tick the player can move again after the last tail that hit them: the stun blocks
 * moving from the hit's tick for `ZULRAH_TAIL.stunTicks` (`landTail`, the engine's `playerStunned`).
 */
function freeToMoveFrom(sample: Sample): number {
  const history = sample.state.damageHistory;
  for (let index = history.length - 1; index >= 0; index--) {
    const entry = history[index];
    if (entry.targetId === PLAYER && entry.source === TAIL_SOURCE) return entry.tick + ZULRAH_TAIL.stunTicks;
  }
  return sample.tick + 1;
}

/** The island tiles two away from `from`: the tiles the lesson teaches for a dodge of a stare at it. */
function twoAway(from: Tile): Tile[] {
  const tiles: Tile[] = [];
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -2; dy <= 2; dy++) {
      const tile: Tile = [from[0] + dx, from[1] + dy];
      if (tileDistance(tile, from) === 2 && walkable(tile)) tiles.push(tile);
    }
  }
  return tiles;
}

/** A tile any of `clouds` covers while it is on the island. */
function underACloud(clouds: readonly ZulrahCloud[], tile: Tile): boolean {
  return clouds.some((cloud) => isInCloud([tile[0], tile[1]], cloud, cloud.landTick));
}

/**
 * A tile to meet red Zulrah's stares on: on the north-east tip, clear of the opening's clouds, with a
 * clear tile two away to dodge the first onto, from which the tile it came from is two away again for
 * the second. Of the tip's tiles, (32, 70), (32, 69) and (34, 69) are; (33, 69) has only clouded tiles
 * or water two away (`start-and-tail.controls.ts`). The clouds miss it all the same, and the north-west
 * tip: a run there is a good opening, and only then has to move on (`openingAim`).
 */
function goodOpeningStart(clouds: readonly ZulrahCloud[], tile: Tile): boolean {
  return (
    onNorthEastTip(tile) && !underACloud(clouds, tile) && twoAway(tile).some((dodge) => !underACloud(clouds, dodge))
  );
}

const TAIL_INSTRUCTIONS = ['Red is staring. Move two tiles.', 'Another stare. Move two tiles.'] as const;
const TAIL_PROMPTS = TAIL_INSTRUCTIONS;

/**
 * The tail dodge's aim on a tell of `stare`: any click that leaves the player outside the slam's
 * 3x3 (or behind a pillar, where it cannot reach) on the tick it reads them, and walks them through
 * no venom cloud on the way. Read through the tick before the slam lands. The cloud check starts on
 * the tick after the click's first step: a cloud already on the learner's tile hits them next tick
 * whatever they click, so the click is not asked to answer it, nor named for it.
 */
function tailAim(sample: Sample, stare: Stare, instruction: string): GroundClickAim | NotApplicable {
  const zulrah = zulrahIn(sample);
  if (zulrah === undefined) return { kind: 'not-applicable', reason: 'Zulrah is gone.' };
  const at: Tile = [zulrah.position[0], zulrah.position[1]];
  const clouds = cloudsAhead(sample);
  const reads = stare.lands - 1;
  const [x, y] = sample.state.playerPosition;
  const inCloudNow = cloudCatches(clouds, [x, y], sample.tick + 1);
  return {
    instruction,
    readsThrough: reads,
    checks: inCloudNow ? [TAIL_HIT] : [TAIL_HIT, DODGE_CLOUD_HIT],
    marks: twoAway(stare.target).filter((tile) => !tailCatches(stare, at, tile)),
    answeredBy: (move) => {
      if (tailCatches(stare, at, move.at(reads))) {
        return { accepted: false, reason: 'The tail would still hit you there. Move two tiles away.' };
      }
      if (firstCloudHit(clouds, move, sample.tick + 2, stare.lands) !== null) {
        return { accepted: false, reason: 'A venom cloud is there. Pick a clear tile.' };
      }
      return { accepted: true };
    },
  };
}

/** The tile the tail tip clicks on a stare's sample: a clear tile two away that a plain click reaches in time, nearest first. */
function tailTipStep(sample: Sample): Tile | null {
  const stare = stareOn(sample);
  if (stare === null || sample.walkHeld) return null;
  const aim = tailAim(sample, stare, TAIL_INSTRUCTIONS[0]);
  if ('kind' in aim) return null;
  const facts = moveFactsOf(sample);
  const from = facts.from;
  const [best] = (aim.marks ?? [])
    .filter((tile) => plainClick(facts, aim, tile)?.reached === true)
    .sort(
      (a, b) =>
        tileDistance(a, from) - tileDistance(b, from) ||
        (a[0] - from[0]) ** 2 + (a[1] - from[1]) ** 2 - ((b[0] - from[0]) ** 2 + (b[1] - from[1]) ** 2) ||
        a[0] - b[0] ||
        a[1] - b[1],
    );
  return best ?? null;
}

/* ------------------------------------------------------------------------------------------------
 * The Jad phase.
 * --------------------------------------------------------------------------------------------- */

/**
 * Late in each rotation green Zulrah makes `attacks` ranged and magic attacks in turn, opening on
 * `opening` (`ZULRAH_ROTATIONS`: on the west spot opening on ranged in rotations 1 and 2, after blue
 * on the south spot; on the east spot opening on magic in rotations 3 and 4, after blue in the
 * middle), alternating from there (`zulrahJadStyle`).
 */
interface JadPhase {
  readonly position: ZulrahPosition;
  /** The tick it surfaced. */
  readonly surfaced: number;
  readonly attacks: number;
  readonly opening: ZulrahStyle;
}

/** The Jad phase Zulrah is in on `sample` (surfacing, attacking, or diving out of it); null in any other. */
function jadPhaseOn(sample: Sample): JadPhase | null {
  const snapshot = snapshotOf(sample);
  if (snapshot === null) return null;
  const phase = phaseOf(snapshot);
  const surfaced = sample.state.npcs.find((npc) => npc.id === ZULRAH)?.spawnTick;
  if (phase.mode !== 'jad' || phase.jadOpening === undefined || surfaced === undefined) return null;
  return { position: positionOf(snapshot), surfaced, attacks: phase.attacks, opening: phase.jadOpening };
}

const PROTECTION: Readonly<Record<ZulrahStyle, PrayerType>> = {
  range: PrayerType.ProtectRange,
  magic: PrayerType.ProtectMagic,
};

/**
 * Green Zulrah's attacks that landed on the player after it surfaced on `surfaced`, through this
 * sample, in order: each as the engine recorded it, with whether the prayer it judged the attack
 * against when it was made protected from its style (`prayedCorrectly`; zero rolls included).
 */
function greenHitsSince(sample: Sample, surfaced: number) {
  return sample.state.damageHistory.filter(
    (entry) =>
      entry.tick > surfaced &&
      entry.tick <= sample.tick &&
      entry.targetId === PLAYER &&
      entry.source === NPC_ATTACK_SOURCE &&
      entry.sourceNpcTypeId === ZULRAH_RANGED_NPC_ID,
  );
}

/** Zulrah made an attack at the player on this sample's tick: its `attack_started`. */
function zulrahAttackedOn(sample: Sample): boolean {
  return sample.events.some(
    (event) => isCoreEvent(event, 'attack_started') && event.sourceId === ZULRAH && event.targetId === PLAYER,
  );
}

/**
 * Zulrah made the Jad phase's next attack on the tick before this sample. A sample carries only its
 * own tick's events, so this reads the turn clock an attack sets (`takeAttack`: the next turn
 * `attackSpeed` later), and takes it for that attack only where that attack could have been made then:
 * from its due tick (the phase's first turn, or the attack before it, read from its hit, plus the attack
 * speed) until Zulrah, out of the player's sight, would give it up (`ZULRAH_LOS_GIVE_UP_TICKS`). Every
 * other way the clock is set misses that window: the give-up's own (next turn on the tick after it,
 * not a full turn later) and the turns after it (later than the window), the surfacing (before it), and
 * a turn after the last attack (the phase has made all its attacks by then).
 */
function jadAttackedBefore(sample: Sample, jad: JadPhase, landed: readonly { readonly tick: number }[]): boolean {
  const timer = zulrahIn(sample)?.attackTimer;
  const made = sample.tick - 1;
  if (timer === undefined || timer.nextAttackTick !== made + timer.attackSpeed) return false;
  const before = landed.at(-1);
  const due =
    before === undefined
      ? jad.surfaced + zulrahFirstTurnDelay(jad.position)
      : before.tick - ZULRAH_HIT_DELAY_TICKS + ZULRAH_ATTACK_SPEED_TICKS;
  return made >= due && made < due + ZULRAH_LOS_GIVE_UP_TICKS;
}

/**
 * The attacks the Jad phase has made by this sample: those that landed, and one in flight that was made
 * on this tick or the one before (`jadAttackedBefore`), the ticks its decisions are asked on. Never more
 * than the phase has.
 */
function jadAttacksMade(sample: Sample, jad: JadPhase): number {
  const landed = greenHitsSince(sample, jad.surfaced);
  if (landed.length >= jad.attacks) return jad.attacks;
  const inFlight = zulrahAttackedOn(sample) || jadAttackedBefore(sample, jad, landed);
  return landed.length + (inFlight ? 1 : 0);
}

/**
 * The example's switch after the Jad phase's `shot`th attack (from 1) is held the tick after Zulrah
 * makes it, and made before the next tick: the attack is made on offset `3 * shot` (its first turn
 * `ZULRAH_SURFACE_PAUSE_TICKS` after it surfaces, one every `ZULRAH_ATTACK_SPEED_TICKS`), its
 * projectile shows 40 client cycles after (`ZULRAH_PROJECTILE_TIMING.delay`), so on the screen of the
 * tick after, and the next attack, the one the switch is for, is made two ticks later. A hold on the
 * attack's own tick would pause the scene before its projectile is drawn.
 */
function jadSwitchOffset(shot: number): number {
  return ZULRAH_SURFACE_PAUSE_TICKS + (shot - 1) * ZULRAH_ATTACK_SPEED_TICKS + 2;
}

/** The attack a Jad decision follows, from its authored offset: 0 for the opener, else `jadSwitchOffset`'s. */
function jadShotOf(input: OffsetInput): number {
  if (!isJadSwitch(input.decision)) return 0;
  return (input.beforeOffset - jadSwitchOffset(1)) / ZULRAH_ATTACK_SPEED_TICKS + 1;
}

const JAD_OPENING_PROMPTS: Readonly<Record<ZulrahStyle, string>> = {
  range: 'Blue south, green west: Protect from Missiles.',
  magic: 'Blue middle, green east: Protect from Magic.',
};
const JAD_SWITCH_PROMPTS: Readonly<Record<ZulrahStyle, string>> = {
  range: 'Switch to Protect from Missiles.',
  magic: 'Switch to Protect from Magic.',
};
const JAD_OPENING_MISS: Readonly<Record<ZulrahStyle, string>> = {
  range: 'Your first prayer needed to be Protect from Missiles.',
  magic: 'Your first prayer needed to be Protect from Magic.',
};
const JAD_OPENING_CHECK = 'opening prayer';
const JAD_SWITCH_CHECK = 'prayer switch';

const isJadSwitch = (decision: string | undefined) => Object.values(JAD_SWITCH_PROMPTS).some((p) => p === decision);
const isJadDecision = (decision: string | undefined) =>
  isJadSwitch(decision) || Object.values(JAD_OPENING_PROMPTS).some((p) => p === decision);

/**
 * What a Jad prayer decision asks on its tell: the opener as Zulrah comes up, before its first
 * attack, and the switch after its `shot`th attack (`jadShotOf`, from the decision's authored offset)
 * on the tick after Zulrah makes that attack, when its projectile is on the screen. Read from the
 * attacks Zulrah made, not the example's ticks: out of its sight it waits, and so does the decision.
 * The prayer asked is the one for the next attack it will make. Past its moment (the attack after it
 * already made, or all of them), and once the Jad phase is over, it does not arise.
 */
function jadPrayerApplies(beat: BeatContext, jad: JadPhase | null): BeatApplicability | undefined {
  const { resolved, sample } = beat;
  if (resolved.kind !== 'action' || resolved.action.type !== 'protectionPrayer') return undefined;
  if (jad === null) return { kind: 'not-applicable', reason: 'The Jad phase is over.' };
  const shot = jadShotOf(beat.input);
  const made = jadAttacksMade(sample, jad);
  if (made >= jad.attacks) return { kind: 'not-applicable', reason: 'Zulrah has made all its attacks.' };
  if (made > shot) return { kind: 'not-applicable', reason: 'Zulrah already fired that attack.' };
  if (made < shot || (shot > 0 && zulrahAttackedOn(sample))) return { kind: 'later' };
  const next = zulrahJadStyle(jad.opening, made);
  const wanted = PROTECTION[next];
  if (sample.state.activePrayer === wanted)
    return { kind: 'satisfied', reason: `${PRAYER_NAME[wanted]} is already on.` };
  if (resolved.action.prayer === wanted) return undefined;
  return {
    kind: 'instead',
    input: protect(next),
    prompt: made === 0 ? JAD_OPENING_PROMPTS[next] : JAD_SWITCH_PROMPTS[next],
  };
}

/* ------------------------------------------------------------------------------------------------
 * Checks.
 * --------------------------------------------------------------------------------------------- */

/**
 * The three venom cloud checks have names of their own: a missed check's tip is found by its name
 * (`tipForCheck`), and the opening's tip ("the first clouds leave room here") answers neither a
 * cloud met while dodging the tail nor one met crossing to the west side.
 */
const OPENING_CLOUD_HIT = 'venom cloud at the start';
const DODGE_CLOUD_HIT = 'venom cloud while dodging';
const CROSSING_CLOUD_HIT = 'venom cloud while crossing';
const TAIL_HIT = 'tail slam';
const PRACTICE_CLOUDS = 'zulrah-venom-clouds';

/**
 * The opening's clouds: any cloud damage before red Zulrah's first stare. Moving to tiles the clouds
 * leave clear, and around them before they land, is the Wiki's advice (Zulrah/Strategies:
 * https://oldschool.runescape.wiki/w/Zulrah/Strategies); where they land is `plannedClouds`.
 */
const openingCloudHit: Hazard = {
  name: OPENING_CLOUD_HIT,
  observe: (sample) => (damagedBy(sample, CLOUD_SOURCE) ? 'The clouds caught you. Run northeast sooner.' : null),
};

/** A cloud while dodging the tail: no tip answers it. */
const dodgeCloudHit: Hazard = {
  name: DODGE_CLOUD_HIT,
  observe: (sample): MissReason | null =>
    damagedBy(sample, CLOUD_SOURCE)
      ? { reason: 'Move onto a clear tile, away from the clouds.', untipped: true }
      : null,
};

const tailHit: Hazard = {
  name: TAIL_HIT,
  observe: (sample) =>
    damagedBy(sample, TAIL_SOURCE) ? 'The tail hit you. Move two tiles as soon as Zulrah stares.' : null,
};

/**
 * The learner started an attack of their own on Zulrah: any style, from any tile `from` takes (any
 * tile, without it).
 */
function attackedZulrah(within: number, missed: string, from: (tile: Tile) => boolean = () => true): Outcome {
  return {
    name: 'attack on Zulrah',
    observe: (sample, cycle) => {
      const [x, y] = sample.state.playerPosition;
      const attacked = sample.events.some(
        (event) => isCoreEvent(event, 'attack_started') && event.sourceId === PLAYER && event.targetId === ZULRAH,
      );
      if (attacked && from([x, y])) return { passed: true };
      return cycle.offset >= within ? { passed: false, reason: missed } : null;
    },
  };
}

/** The protection prayer each attacking form is met with (facts spec, Measured: blue is mostly magic). */
const PRAYER_FOR: Readonly<Record<number, PrayerType>> = {
  [ZULRAH_RANGED_NPC_ID]: PrayerType.ProtectRange,
  [ZULRAH_MAGIC_NPC_ID]: PrayerType.ProtectMagic,
};
const FORM_OF: Readonly<Record<number, ZulrahForm>> = {
  [ZULRAH_RANGED_NPC_ID]: 'serpentine',
  [ZULRAH_MAGIC_NPC_ID]: 'tanzanite',
};
const SNAKELING_IDS: ReadonlySet<number> = new Set([SNAKELING_MELEE_NPC_ID, SNAKELING_MAGIC_NPC_ID]);

/**
 * The attacks of the form Zulrah came up in at the cycle's start (never a snakeling's, nor the next
 * form's) that landed on the player on this sample, each with the protection prayer the engine
 * judged it against: Zulrah's hits are checked when the attack is made (the default launch check),
 * and the damage record keeps that prayer (`SimulationEngine`'s `damageHistory`, from the hit's
 * `judgedProtectionPrayer`), a zero roll included. Its source form is the one that made the attack.
 */
function formHitsOn(sample: Sample, cycle: CycleContext) {
  return formHitsSince(sample, cycle).filter((entry) => entry.tick === sample.tick);
}

/** `formHitsOn`, on every sample of the cycle through this one. */
function formHitsSince(sample: Sample, cycle: CycleContext) {
  const start = snapshotOf(cycle.start);
  return sample.state.damageHistory.filter(
    (entry) =>
      entry.tick > cycle.start.tick &&
      entry.tick <= sample.tick &&
      entry.targetId === PLAYER &&
      entry.source === NPC_ATTACK_SOURCE &&
      entry.sourceNpcTypeId !== undefined &&
      FORM_OF[entry.sourceNpcTypeId] !== undefined &&
      FORM_OF[entry.sourceNpcTypeId] === start?.state.form,
  );
}

/** An attack of `form` made without its prayer on: the wrong one, or none, however it rolled. */
function unprayed(form: ZulrahForm, name: string, reason: string): Hazard {
  return {
    name,
    observe: (sample, cycle) =>
      formHitsOn(sample, cycle).some(
        (entry) =>
          FORM_OF[entry.sourceNpcTypeId ?? -1] === form &&
          entry.activePrayer !== PRAYER_FOR[entry.sourceNpcTypeId ?? -1],
      )
        ? reason
        : null,
  };
}

const GREEN_UNPRAYED = 'green attack without Protect from Missiles';
const BLUE_UNPRAYED = 'blue attack without Protect from Magic';

/**
 * Every attack the form the cycle started on has (`ZulrahPhase.attacks`) landed in the window, so each
 * was judged: the prayer each was made against is the hazards' to judge. Out of the player's sight
 * Zulrah waits to attack (`waitForSight`), and after a while gives the rest up, so an attack hiding
 * put off past the window, or one never made, fails here rather than pass unjudged. Settled as soon as
 * the form dives short of its attacks (every attack it made has landed by its dive, `zulrahDiveTick`):
 * the next form can then come up inside the window, and the cycle is decided before it does.
 */
function everyAttack(within: number): Outcome {
  return {
    name: 'staying in sight for the full attack sequence',
    observe: (sample, cycle) => {
      const start = snapshotOf(cycle.start);
      const attacks = start === null ? 0 : phaseOf(start).attacks;
      if (attacks > 0 && formHitsSince(sample, cycle).length >= attacks) return { passed: true };
      const now = snapshotOf(sample);
      const gone =
        now !== null &&
        start !== null &&
        (now.state.phaseIndex !== start.state.phaseIndex ||
          now.state.stage === 'diving' ||
          now.state.stage === 'submerged');
      return gone || cycle.offset >= within
        ? { passed: false, reason: 'Stay on the marked tile so Zulrah can see you.' }
        : null;
    },
  };
}

/**
 * Advice, never a miss: a click on a snakeling, which the recoil ring deals with (the Wiki's
 * Zulrah/Strategies, https://oldschool.runescape.wiki/w/Zulrah/Strategies; `__tests__/zulrahBinding.test.ts`
 * has it kill one here). Said on the click, not as they come up: a reminder is for something the
 * learner did (the example is never reminded). The prayer lesson's `about` says it to every learner.
 */
const attackedSnakeling: Hazard = {
  name: 'attacked a snakeling',
  reminder: { advice: 'Let your ring of recoil handle the snakelings.' },
  observe: (sample) => {
    const target = sample.state.attackTarget;
    if (target === null) return null;
    const npc = sample.state.npcs.find((candidate) => candidate.id === target);
    return npc !== undefined && SNAKELING_IDS.has(npc.npcTypeId) ? 'You attacked a snakeling.' : null;
  },
};

/* ------------------------------------------------------------------------------------------------
 * Guidance helpers.
 * --------------------------------------------------------------------------------------------- */

type NotApplicable = Extract<BeatApplicability, { readonly kind: 'not-applicable' }>;

const ATTACK_ZULRAH: TakeInput = { kind: 'action', action: { type: 'attackTarget', targetId: ZULRAH } };
const RUN_PROMPT = 'Run to the northeast tip.';
const ATTACK_PROMPT = 'Click Zulrah to attack.';
const ATTACK_AGAIN_PROMPT = 'Attack Zulrah again.';
const CROSS_PROMPT = 'Green surfaced in the west. Run west now.';
const GREEN_PROMPT = 'Green: Protect from Missiles.';
const BLUE_PROMPT = 'Blue: Protect from Magic.';

const CROSSING_STAYED = 'The clouds reached your starting spot. Change sides sooner.';

const PRAYER_NAME: Readonly<Record<string, string>> = {
  [PrayerType.ProtectRange]: 'Protect from Missiles',
  [PrayerType.ProtectMagic]: 'Protect from Magic',
};

/**
 * A run through the clouds the phase on `sample` is spitting, to a place they leave clear: any click
 * whose walk no cloud catches, read until the phase's last cloud has landed (a player standing where
 * one lands is hit as it lands), and that ends where `arrives` says.
 */
function cloudRunAim(
  sample: Sample,
  options: {
    readonly instruction: string;
    readonly check: string;
    readonly arrives: (tile: Tile) => boolean;
    readonly elsewhere: string;
    readonly marks: readonly Tile[];
    readonly marksAt?: number;
    /** Ticks after the last cloud lands on which the learner's place is read and a cloud still judged: 0, as it lands. */
    readonly after?: number;
    /** What a click that `arrives` takes costs the learner next (`GroundClickAnswer.costs`). */
    readonly costs?: (move: ProjectedMove, reads: number) => string | undefined;
  },
): GroundClickAim | NotApplicable {
  const snapshot = snapshotOf(sample);
  const zulrah = zulrahIn(sample);
  const planned =
    snapshot === null || zulrah?.spawnTick === undefined ? null : plannedClouds(positionOf(snapshot), zulrah.spawnTick);
  if (planned === null || planned.length === 0) {
    return { kind: 'not-applicable', reason: 'No venom clouds are coming here.' };
  }
  const clouds = cloudsAhead(sample);
  const lastLands = Math.max(...planned.map((cloud) => cloud.landTick));
  const judged = lastLands + (options.after ?? 0);
  const reads = options.after === undefined ? lastLands - 1 : judged;
  return {
    instruction: options.instruction,
    readsThrough: reads,
    ...(options.marksAt === undefined ? {} : { marksAt: options.marksAt }),
    checks: [options.check],
    marks: options.marks,
    answeredBy: (move) => {
      const hit = firstCloudHit(clouds, move, sample.tick + 1, judged);
      if (hit !== null) {
        return {
          accepted: false,
          reason: sameTile(move.at(hit - 1), move.to)
            ? 'Clouds will land on that tile.'
            : 'You would run through the clouds.',
        };
      }
      if (!options.arrives(move.at(reads))) return { accepted: false, reason: options.elsewhere };
      const costs = options.costs?.(move, reads);
      return costs === undefined ? { accepted: true } : { accepted: true, costs };
    },
  };
}

/** Said of a run the opening's clouds miss, to a tile the tail cannot be dodged from, while there is time to move on. */
export const MOVE_ON = "The clouds miss you there, but the tail won't. Run to the northeast tip straight away.";
/** The same, where the clouds will have closed the way round by the time the learner gets there. */
export const TRAPPED = "The clouds won't hit you there, but you'll have no room to dodge the tail.";
export const MOVE_ON_INSTRUCTION = "You can't dodge the tail from here. Run to the northeast tip.";

/** The opening's clouds and the tick the first lands on; null outside the opening. */
function openingClouds(
  sample: Sample,
): { readonly planned: readonly ZulrahCloud[]; readonly firstLands: number } | null {
  const snapshot = snapshotOf(sample);
  const surfaced = zulrahIn(sample)?.spawnTick;
  if (snapshot === null || snapshot.state.phaseIndex !== 0 || surfaced === undefined) return null;
  const planned = plannedClouds(positionOf(snapshot), surfaced);
  if (planned === null || planned.length === 0) return null;
  return { planned, firstLands: Math.min(...planned.map((cloud) => cloud.landTick)) };
}

/**
 * The opening's run: any click whose walk none of its clouds catches, wherever that leaves the learner,
 * and marked on the north-east tip. Where that is no tile to meet the stares on (`goodOpeningStart`) the
 * click is taken and says so, and the move on from it is asked once they stand there (`moveOnAim`).
 */
function openingAim(sample: Sample): GroundClickAim | NotApplicable {
  const opening = openingClouds(sample);
  const facts = moveFactsOf(sample);
  return cloudRunAim(sample, {
    instruction: RUN_PROMPT,
    check: OPENING_CLOUD_HIT,
    arrives: () => true,
    elsewhere: '',
    marks: [NE_TIP],
    // Shown until the first cloud lands: by then the learner is there.
    ...(opening === null ? {} : { marksAt: opening.firstLands - 1 }),
    costs: (move, reads) => {
      const lands = move.at(reads);
      if (opening === null || goodOpeningStart(opening.planned, lands)) return undefined;
      // Clicked on the tell they arrive on, with the least energy the run there could leave them.
      const arrives = move.ticks.at(-1)?.tick ?? sample.tick;
      const there: MoveFacts = {
        ...facts,
        tick: arrives,
        from: lands,
        energy: Math.max(0, facts.energy - MAX_RUN_DRAIN * (arrives - facts.tick)),
        onward: STILL,
      };
      const back = projectGroundClick(there, { to: NE_TIP }, [], reads);
      const clear = !('unknown' in back) && firstCloudHit(opening.planned, back, arrives + 1, reads + 1) === null;
      return clear && goodOpeningStart(opening.planned, back.at(reads)) ? MOVE_ON : TRAPPED;
    },
  });
}

/**
 * The move on from a tile the opening's clouds miss but the tail cannot be dodged from, before the
 * clouds close the way: asked on every tell some click still makes it, and once, as the learner
 * arrives, where none does. Null where nothing is to be asked.
 */
function moveOnAim(sample: Sample): GroundClickAim | null {
  const opening = openingClouds(sample);
  const [x, y] = sample.state.playerPosition;
  if (opening === null || sample.walkHeld || !walkEnded(sample) || goodOpeningStart(opening.planned, [x, y]))
    return null;
  // The opening's own first tell asks for the run.
  if (surfacedOn(sample)) return null;
  const aim = cloudRunAim(sample, {
    instruction: MOVE_ON_INSTRUCTION,
    check: OPENING_CLOUD_HIT,
    arrives: (tile) => goodOpeningStart(opening.planned, tile),
    elsewhere: 'Click the northeast tip, at the top of the east side.',
    marks: [NE_TIP],
  });
  if ('kind' in aim) return null;
  const facts = moveFactsOf(sample);
  const answers = plainClick(facts, aim, NE_TIP) !== null || someTileAnswers(facts, aim);
  return answers || sample.state.playerIsMoving ? aim : null;
}

/** No click carries the learner on after this sample: they stand, though their last step may have been this tick's. */
function walkEnded(sample: Sample): boolean {
  const { walkTarget } = sample;
  const [x, y] = sample.state.playerPosition;
  return walkTarget === null || sameTile(walkTarget, [x, y]);
}

/* ------------------------------------------------------------------------------------------------
 * The binding.
 * --------------------------------------------------------------------------------------------- */

/** The opening section's id, for what only it asks. */
const OPENING = 'opening';
/** Ticks a start waits for Zulrah's next turn of the kind it names: well over any gap between them. */
const START_WAIT = 10;

/** The first stare's window ends on the tick the second can start: a left slam lands a tick later than a right one. */
const FIRST_STARE_TICKS = ZULRAH_TAIL.stareTicks.tailLeft + ZULRAH_TAIL.recoveryTicks - 1;
const SECOND_STARE_TICKS = ZULRAH_TAIL.stareTicks.tailLeft;
/** The opening runs from Zulrah's rise to red Zulrah's first stare, thirty ticks later, which it hands over. */
const OPENING_TICKS = 30;
/**
 * Whether the attack after the crossing, which has to come before the clouds have landed, can stop the
 * learner's run where they are: across already, clear of the clouds, and with Zulrah in reach, so the
 * click walks them nowhere. The opening's attack has no such hurry: it waits for the run to end.
 */
function canStopToAttack(beat: BeatContext): boolean {
  if (beat.input.decision !== ATTACK_AGAIN_PROMPT) return false;
  const { sample } = beat;
  const { state } = sample;
  const target = zulrahIn(sample);
  if (target === undefined) return false;
  const [x, y] = state.playerPosition;
  const { attackRange, meleeReach } = getPlayerEffectiveCombatParams({
    equipmentStats: state.equipmentStats,
    equipment: state.playerEquipment,
    selectedAttackStyleIndex: state.selectedAttackStyleIndex,
    combatSupplies: state.playerCombatSupplies,
  });
  const at: Coordinate = [target.position[0], target.position[1]];
  if (!isInAttackRange([x, y], at, target.size, attackRange, true, meleeReach)) return false;
  return onWestSide([x, y]) && !underACloud(cloudsAhead(sample), [x, y]);
}
export const zulrah = {
  trainingMenu: {
    summary: 'Dodge the tail, switch prayers and avoid venom.',
    intro: "Watch where Zulrah surfaces and what color it is. That's your cue to move or pray.",
    topics: { 'Venom clouds': { payoff: 'Change sides before venom clouds block your path.' } },
    aliases: ['Zul-Andra', 'snake boss'],
    // The app's beginner recommendation: the first lesson starts at the fight's first tick and asks
    // only for clicks on the island and on Zulrah.
    startHere: {
      techId: 'zulrah-start-and-tail',
      terms: ['beginner', 'basics', 'tutorial', 'new', 'start', 'first', 'learn', 'how to play'],
    },
  } satisfies TrainingMenu,

  attackZulrah: ATTACK_ZULRAH,
  prompts: {
    run: RUN_PROMPT,
    attackAgain: ATTACK_AGAIN_PROMPT,
    tail: TAIL_PROMPTS,
    green: GREEN_PROMPT,
    blue: BLUE_PROMPT,
  },

  /**
   * The fight from its start with a copy of the Max Hybrid Zulrah loadout (`EQUIPMENT_PRESETS.zulrah`)
   * and the encounter's own defaults, `rotation` pinned. The player can neither die nor run out of
   * prayer, and venom is off: the beginner lessons teach where to stand and which prayer to use, not
   * supplies. `attacks`, `clouds` and `snakelings` follow the lesson: a drill of the clouds keeps
   * Zulrah's attacks and its snakelings off, which move nothing of the clouds, and the Jad lesson its
   * clouds and snakelings, which move nothing of its attacks (`__tests__/zulrahBinding.test.ts`).
   */
  situation(options: {
    readonly rotation: ZulrahRotationNumber;
    readonly snakelings: boolean;
    readonly attacks?: boolean;
    readonly clouds?: boolean;
    readonly prefix?: readonly TickInput[];
    readonly throughTick?: number;
  }): Situation {
    const preset = EQUIPMENT_PRESETS.zulrah.max_hybrid;
    const mechanics: Partial<MechanicsConfig> = {
      ...buildZulrahControls().defaultMechanicsConfig,
      [ZULRAH_ROTATION_KEY]: String(options.rotation),
      [ZULRAH_ATTACKS_KEY]: options.attacks !== false,
      [ZULRAH_CLOUDS_KEY]: options.clouds !== false,
      [ZULRAH_SNAKELINGS_KEY]: options.snakelings,
      [ZULRAH_VENOM_KEY]: false,
      infiniteHealth: true,
      infinitePrayer: true,
    };
    const baseline: Baseline = {
      mechanics,
      seeds: SEEDS,
      combatSeed: COMBAT_SEED,
      start: [ZULRAH_PLAYER_START[0], ZULRAH_PLAYER_START[1]],
      stats: createDefaultStats(),
      inventory: preset.inventory.map((slot) => (slot === null ? null : { ...slot })),
      equipment: { ...preset.equipment },
      supplies: cloneCombatSupplies(preset.supplies ?? createEmptyCombatSupplies()),
      attackStylePerCategory: {},
      prepot: false,
      openingCommands: [],
    };
    return {
      encounter: 'zulrah',
      trainingMenu: zulrah.trainingMenu,
      baseline,
      prefix: options.prefix ?? [],
      throughTick: options.throughTick ?? 0,
    };
  },

  /**
   * The last tick of a quiet seek that leads into the form surfacing on `surfaces`: `ticksBefore`
   * ticks before the phase before it dives. Zulrah's sink is cued only by the dive tick's
   * `encounter_visual`, and the app discards the seek's last tick's events (`useSimulationWiring`'s
   * training `prepare`), so a seek ending on the dive tick leaves Zulrah idle until it vanishes and
   * pops up at the next spot. Ending earlier plays the dive live, then the emerge, which the renderer
   * draws from the form's `spawnTick`.
   */
  seekBeforeDive(surfaces: number, ticksBefore = 1): number {
    return surfaces - ZULRAH_FORM_CHANGE_TICKS - ticksBefore;
  },

  /** The beginner route to the north-east tip, by absolute tick: run there, then attack (`startAndTail`). */
  openingRoute(): TickInput[] {
    return [
      { beforeTick: 2, input: walkTo(NE_TIP) },
      { beforeTick: 9, input: ATTACK_ZULRAH },
    ];
  },

  /**
   * Zulrah coming up: its opening rise or a form surfacing, on the tick it does, looked for for
   * `within` ticks.
   */
  surfaces(
    name: string,
    matches: (snapshot: ZulrahSnapshot) => boolean = () => true,
    within = START_WAIT,
  ): Opportunity {
    return {
      name,
      within,
      matches: (sample) => {
        const snapshot = snapshotOf(sample);
        return snapshot !== null && surfacedOn(sample) && matches(snapshot);
      },
    };
  },

  /** Red Zulrah starting a stare: the tail's tell. */
  stare(name: string): Opportunity {
    return { name, within: START_WAIT, matches: (sample) => stareOn(sample) !== null };
  },

  /**
   * The sections the lessons share, each with its example and goal, so a lesson that puts
   * them together plays the same rules as the lessons that teach them one at a time.
   */
  sections: {
    /** The run to the north-east tip and the first attack, from Zulrah's rise to red Zulrah's first stare. */
    opening(): Section {
      return {
        id: OPENING,
        name: 'Opening',
        start: zulrah.surfaces('Zulrah', (snapshot) => snapshot.state.phaseIndex === 0),
        example: [
          decision(RUN_PROMPT, beforeOffset(1, walkTo(NE_TIP)), 'Run northeast for room to dodge.'),
          decision(ATTACK_PROMPT, beforeOffset(8, ATTACK_ZULRAH)),
        ],
        goal: zulrah.openingGoal(OPENING_TICKS),
      };
    },

    /** Red Zulrah's two stares, dodged from the north-east tip and back. */
    stares(): Section[] {
      return [
        {
          id: 'first-stare',
          name: 'First stare',
          start: zulrah.stare("red Zulrah's stare"),
          example: [decision(TAIL_PROMPTS[0], beforeOffset(1, walkTo(TAIL_DODGE)))],
          goal: zulrah.stareGoal(FIRST_STARE_TICKS),
        },
        {
          id: 'second-stare',
          name: 'Second stare',
          start: zulrah.stare("red Zulrah's next stare"),
          example: [decision(TAIL_PROMPTS[1], beforeOffset(1, walkTo(NE_TIP)))],
          goal: zulrah.stareGoal(SECOND_STARE_TICKS),
        },
      ];
    },

    /**
     * The protection prayer for the form Zulrah surfaces in as its `phaseIndex`th phase (from 0), turned
     * on as it comes up, judged on every attack of that form until `within`. `say`, what Watch's figure
     * says for it in place of the prompt (`zulrah.prayerDecision`).
     *
     * `handsOverTo`, the next section's start: it settles this section's cycle where it comes inside the
     * window. On time the next form comes up on the window's last sample (`zulrah.prayerWithin`), after
     * the cycle has closed; it comes earlier only after this form gave up attacks it could not make out
     * of the player's sight and dived, by when the cycle has failed (`everyAttack`). The judge then
     * closes it on that sample and hands the same sample on (`TechJudge`: a section's start coming
     * while its cycle is open settles that cycle), so the next section opens as the form comes up.
     */
    prayer(options: {
      readonly phaseIndex: number;
      readonly color: 'green' | 'blue';
      readonly within: number;
      readonly name?: string;
      readonly say?: string;
      readonly handsOverTo?: Opportunity;
    }): Section {
      const own = zulrah.surfaces("Zulrah's next form", (snapshot) => snapshot.state.phaseIndex === options.phaseIndex);
      const next = options.handsOverTo;
      return {
        id: 'prayer',
        ...(options.name === undefined ? {} : { name: options.name }),
        start: next === undefined ? own : { ...own, matches: (sample) => own.matches(sample) || next.matches(sample) },
        example: [zulrah.prayerDecision(options.color, options.say)],
        goal: zulrah.prayerGoal(options.within),
      };
    },

    /**
     * The run to the west side as green Zulrah comes up on the west spot, through to its last cloud
     * landing. `surfaces` is the tick it does in the lesson's rotation, for the window. With
     * `attackAgain`, the offset of the example's click on Zulrah once the learner stands on the west
     * side, an attack on Zulrah in the window is required too (the fight's loop: cross, then attack).
     * `after`, the attacking phase before it: green comes up only once that form has made its attacks,
     * which the learner can put off out of sight, so its start is looked for that much longer
     * (`zulrah.sightDelayWithin`).
     */
    crossing(options: {
      readonly position: ZulrahPosition;
      readonly surfaces: number;
      readonly name?: string;
      readonly attackAgain?: number;
      readonly after?: ZulrahPosition;
    }): Section {
      const within = zulrah.cloudsLandWithin(options.position, options.surfaces) + 1;
      const run = decision(CROSS_PROMPT, beforeOffset(1, walkTo(WEST_SIDE)));
      return {
        id: 'crossing',
        ...(options.name === undefined ? {} : { name: options.name }),
        start: zulrah.surfaces(
          'green Zulrah on the west side',
          greenInTheWest,
          START_WAIT + (options.after === undefined ? 0 : zulrah.sightDelayWithin(options.after)),
        ),
        example:
          options.attackAgain === undefined
            ? [run]
            : [run, decision(ATTACK_AGAIN_PROMPT, beforeOffset(options.attackAgain, ATTACK_ZULRAH))],
        goal: zulrah.crossingGoal(within, options.attackAgain !== undefined),
      };
    },

    /**
     * The Jad phase, from green Zulrah surfacing in it: its opener as it comes up, then a switch the
     * tick after each attack but the last (`jadSwitchOffset`), each for the attack after.
     */
    jad(position: ZulrahPosition): Section {
      return {
        id: 'jad',
        name: 'Jad phase',
        start: zulrah.surfaces('the Jad phase', (snapshot) => phaseOf(snapshot).mode === 'jad'),
        example: zulrah.jadExample(position),
        goal: zulrah.jadGoal(zulrah.attacksLandWithin(position)),
      };
    },
  },

  /** The prayer for `color` as Zulrah comes up; Watch's figure says `say` for it, where given. */
  prayerDecision(color: 'green' | 'blue', say?: string): OffsetInput {
    const input = beforeOffset(1, color === 'green' ? protect('range') : protect('magic'));
    return decision(color === 'green' ? GREEN_PROMPT : BLUE_PROMPT, input, say);
  },

  /** The Jad phase at `position`'s inputs: its opener before its first attack, then each switch. */
  jadExample(position: ZulrahPosition): OffsetInput[] {
    const phase = zulrahPhaseAt(position);
    const opening = phase.jadOpening;
    if (phase.mode !== 'jad' || opening === undefined) throw new Error('zulrah.jadExample: not a Jad phase');
    const inputs = [decision(JAD_OPENING_PROMPTS[opening], beforeOffset(1, protect(opening)))];
    for (let shot = 1; shot < phase.attacks; shot++) {
      const next = zulrahJadStyle(opening, shot);
      // The first says when, too: each switch after it is the same.
      const say = shot === 1 ? `As Zulrah fires, switch to ${PRAYER_NAME[PROTECTION[next]]}.` : undefined;
      inputs.push(decision(JAD_SWITCH_PROMPTS[next], beforeOffset(jadSwitchOffset(shot), protect(next)), say));
    }
    return inputs;
  },

  /**
   * The opening: no cloud hits the learner before red Zulrah's first stare, and they attack Zulrah.
   * `within` ends on the first stare's own sample, which the next section's cycle opens on.
   */
  openingGoal(within: number): Goal {
    return {
      expect: [attackedZulrah(within, 'Click Zulrah after you reach the tip.')],
      avoid: [openingCloudHit],
      checkpoints: [],
      within,
      timeout: 'The opening did not finish.',
    };
  },

  /** One stare, to the tick its slam lands, whichever side it whips from, or the tick before the next stare. */
  stareGoal(within: number): Goal {
    return {
      expect: [],
      avoid: [tailHit, dodgeCloudHit],
      checkpoints: [],
      within,
      timeout: 'The tail did not land.',
    };
  },

  /** The prayer lesson: every attack of the form Zulrah came up in made against the prayer for its color. */
  prayerGoal(within: number): Goal {
    return {
      expect: [everyAttack(within)],
      avoid: [
        unprayed('serpentine', GREEN_UNPRAYED, 'Green Zulrah attacked before Protect from Missiles was on.'),
        unprayed('tanzanite', BLUE_UNPRAYED, 'Blue Zulrah attacked without Protect from Magic on.'),
        attackedSnakeling,
      ],
      checkpoints: [],
      within,
      timeout: 'Zulrah did not finish its attacks.',
    };
  },

  /**
   * Crossing to the west side through the clouds green Zulrah spits from the west spot: no cloud hits
   * the learner, and once its last cloud has landed they stand on the west side. A hit on the east
   * arm's tip, where the learner started, is staying; anywhere else, being cut off. Missing a cloud
   * here offers the clouds drill. With `attackAgain`, they also attack Zulrah again in the window.
   */
  crossingGoal(within: number, attackAgain = false): Goal {
    const cloudHit: Hazard = {
      name: CROSSING_CLOUD_HIT,
      practicedIn: PRACTICE_CLOUDS,
      observe: (sample) => {
        if (!damagedBy(sample, CLOUD_SOURCE)) return null;
        const [x, y] = sample.state.playerPreviousPosition;
        return onNorthEastTip([x, y]) ? CROSSING_STAYED : 'The clouds cut you off. Run as green Zulrah comes up.';
      },
    };
    // Read on the window's last sample, once the phase's clouds have landed (the window is the
    // authored one, `zulrah.cloudsLandWithin`): the clouds are the ones the encounter placed.
    const crossed: Outcome = {
      name: 'west side',
      observe: (sample, cycle) => {
        if (cycle.offset < within) return null;
        const clouds = snapshotOf(sample)?.visuals.clouds ?? [];
        const settled = clouds.every((cloud) => cloud.landTick <= sample.tick);
        const [x, y] = sample.state.playerPosition;
        return settled && onWestSide([x, y]) ? { passed: true } : { passed: false, reason: CROSSING_STAYED };
      },
    };
    return {
      expect: attackAgain
        ? [crossed, attackedZulrah(within, 'Click Zulrah after you reach the west side.', onWestSide)]
        : [crossed],
      avoid: [cloudHit],
      checkpoints: [],
      within,
      timeout: 'The clouds did not land.',
    };
  },

  /**
   * The Jad phase: every attack met with the prayer for its style, as the engine judged it when the
   * attack was made (zero rolls included), and all of its attacks made. The first is the opener's to
   * answer, the rest the switches'. Out of Zulrah's sight its attacks wait, and after a while it gives
   * the rest up (`waitForSight`): the sequence is not practiced then.
   */
  jadGoal(within: number): Goal {
    const hitsOf = (sample: Sample, cycle: CycleContext) => greenHitsSince(sample, cycle.start.tick);
    const opening: Hazard = {
      name: JAD_OPENING_CHECK,
      observe: (sample, cycle) => {
        const [first] = hitsOf(sample, cycle);
        const jad = jadPhaseOn(cycle.start);
        if (first === undefined || first.tick !== sample.tick || first.prayedCorrectly === true || jad === null)
          return null;
        return JAD_OPENING_MISS[jad.opening];
      },
    };
    const switched: Hazard = {
      name: JAD_SWITCH_CHECK,
      observe: (sample, cycle) =>
        hitsOf(sample, cycle)
          .slice(1)
          .some((entry) => entry.tick === sample.tick && entry.prayedCorrectly !== true)
          ? 'Switch as Zulrah fires, before the next attack starts.'
          : null,
    };
    const whole: Outcome = {
      name: 'whole attack sequence',
      observe: (sample, cycle) => {
        const jad = jadPhaseOn(cycle.start);
        if (jad !== null && hitsOf(sample, cycle).length >= jad.attacks) return { passed: true };
        return cycle.offset >= within
          ? { passed: false, reason: 'Stay in sight to practice the whole attack sequence.' }
          : null;
      },
    };
    return {
      expect: [whole],
      avoid: [opening, switched],
      checkpoints: [],
      within,
      timeout: 'Zulrah did not finish its attacks.',
    };
  },

  /**
   * The ticks from Zulrah surfacing at `position` to its last ranged or magic attack landing, plus one:
   * a prayer section's window. Its leading specials, then its first attack after the surface pause,
   * one a turn (`zulrahPhaseActions`).
   */
  attacksLandWithin(position: ZulrahPosition): number {
    const lastAttack = Math.max(...zulrah.attackOffsets(position));
    return lastAttack + ZULRAH_HIT_DELAY_TICKS + 1;
  },

  /**
   * A prayer section's window from Zulrah surfacing at `position`: to its last attack landing on time,
   * plus a form change. A form with no turns after its attacks dives as that hit lands
   * (`zulrahDiveTick`) and the next comes up a form change later, so on time the next section's start
   * is the window's last sample, which the judge hands on to it. An attack the learner's stepping out
   * of sight put off by up to a form change is still judged; one put off further fails the window
   * (`everyAttack`).
   */
  prayerWithin(position: ZulrahPosition): number {
    return zulrah.attacksLandWithin(position) - 1 + ZULRAH_FORM_CHANGE_TICKS;
  },

  /**
   * The most ticks the learner can put the form at `position` off its schedule by staying out of its
   * sight: each attack waits at most `ZULRAH_LOS_GIVE_UP_TICKS` - 1 ticks to be made, and on the next
   * blocked tick the rest are given up (`waitForSight`), which brings the dive sooner, not later.
   */
  sightDelayWithin(position: ZulrahPosition): number {
    return zulrahPhaseAt(position).attacks * (ZULRAH_LOS_GIVE_UP_TICKS - 1);
  },

  /** The ticks from green Zulrah surfacing on the west spot to its last cloud landing, for the crossing's window. */
  cloudsLandWithin(position: ZulrahPosition, surfaced: number): number {
    const planned = plannedClouds(position, surfaced);
    if (planned === null || planned.length === 0)
      throw new Error('zulrah.cloudsLandWithin: the phase spits no captured clouds');
    return Math.max(...planned.map((cloud) => cloud.landTick)) - surfaced;
  },

  /**
   * What Guided and a drill ask of the learner:
   * - the opening's run takes any click whose walk no opening cloud catches, marked on the north-east
   *   tip; a learner it leaves where the tail cannot be dodged is told, and asked to move on
   *   (`openingAim`, `moveOnAim`);
   * - the attack waits for the learner's run to end, and is not asked of one already attacking Zulrah;
   * - a tail dodge takes any click clear of the slam and the clouds, marked on the clear tiles two
   *   away; a learner the last slam stunned is asked once they can move, or not at all if they cannot
   *   before it lands;
   * - the run to the west side takes any click whose walk the clouds do not catch and that ends on
   *   the west side, marked on the lesson's tile;
   * - the click on Zulrah after the crossing waits only until stopping does no harm (`canStopToAttack`);
   * - a prayer is the one for the color Zulrah came up in; a Jad decision, the one for its next
   *   attack, asked once it has made the attack before, and never once the phase is over
   *   (`jadPrayerApplies`).
   */
  guidance(): Guidance {
    const stareOf = (beat: BeatContext): Stare | null => stareSince(beat.sample, beat.sample.tick - beat.offset + 1);
    const tailIndex = (beat: BeatContext) =>
      (TAIL_PROMPTS as readonly (string | undefined)[]).indexOf(beat.input.decision);
    return {
      applies: (beat) => {
        const { resolved, sample } = beat;
        if (resolved.kind === 'action' && resolved.action.type === 'protectionPrayer') {
          // A Jad decision put off out of Zulrah's sight stays one after the phase: never a color's prayer.
          if (isJadDecision(beat.input.decision)) return jadPrayerApplies(beat, jadPhaseOn(sample));
          const zulrahNow = snapshotOf(sample);
          const form = zulrahNow?.state.form;
          const wanted =
            form === 'serpentine' ? PrayerType.ProtectRange : form === 'tanzanite' ? PrayerType.ProtectMagic : null;
          if (wanted === null) return { kind: 'not-applicable', reason: 'Zulrah is not up to attack you.' };
          if (sample.state.activePrayer === wanted) {
            return { kind: 'satisfied', reason: `${PRAYER_NAME[wanted]} is already on.` };
          }
          if (resolved.action.prayer === wanted) return undefined;
          return wanted === PrayerType.ProtectRange
            ? { kind: 'instead', input: protect('range'), prompt: GREEN_PROMPT }
            : { kind: 'instead', input: protect('magic'), prompt: BLUE_PROMPT };
        }
        if (resolved.kind === 'action' && resolved.action.type === 'attackTarget') {
          // A target kept after gear called the attack off is not an attack.
          if (sample.attacking && sample.state.attackTarget === ZULRAH)
            return { kind: 'satisfied', reason: 'You are already attacking Zulrah.' };
          // A click on Zulrah stops the run: asked once it has ended, or where stopping it does no harm.
          return walkEnded(sample) || canStopToAttack(beat) ? undefined : { kind: 'later' };
        }
        if (tailIndex(beat) >= 0 && sample.walkHeld) {
          const stare = stareOf(beat);
          if (stare === null) return { kind: 'not-applicable', reason: 'No stare is coming at you here.' };
          // A click made now is dropped while stunned; one made on the tell before the player can move
          // first moves them that tick, and must have them clear by the tick before the slam lands.
          return freeToMoveFrom(sample) <= stare.lands - 1
            ? { kind: 'later' }
            : { kind: 'not-applicable', reason: "You're stunned, so you can't move before this tail lands." };
        }
        return undefined;
      },
      groundClickAim: (beat) => {
        const index = tailIndex(beat);
        if (index >= 0) {
          const stare = stareOf(beat);
          if (stare === null) return { kind: 'not-applicable', reason: 'No stare is coming at you here.' };
          return tailAim(beat.sample, stare, TAIL_INSTRUCTIONS[index] ?? TAIL_INSTRUCTIONS[0]);
        }
        if (beat.input.decision === RUN_PROMPT) return openingAim(beat.sample);
        if (beat.input.decision === CROSS_PROMPT) {
          return cloudRunAim(beat.sample, {
            instruction: CROSS_PROMPT,
            check: CROSSING_CLOUD_HIT,
            arrives: onWestSide,
            elsewhere: 'Click a tile on the west side.',
            marks: [WEST_SIDE],
            // Read as the goal reads it (`crossingGoal`): on its window's last sample, the tick after the last cloud lands.
            after: 1,
          });
        }
        return undefined;
      },
      unmarkedGroundClick: ({ sectionId, sample }) => {
        const aim = sectionId === OPENING ? moveOnAim(sample) : null;
        return aim === null ? undefined : { prompt: RUN_PROMPT, aim };
      },
    };
  },

  /**
   * The tail aims at the learner's own tile, so the example stops matching once a stare locks another
   * tile than the example's did on that tick (`stares`, read from the example's performance in the
   * binding's tests), or comes on another tick.
   */
  tailComparability(stares: Readonly<Record<number, Tile>>): Comparability {
    return {
      diverged: (sample) => {
        const stare = stareOn(sample);
        if (stare === null) return null;
        const expected = stares[sample.tick];
        return expected !== undefined && sameTile(expected, stare.target)
          ? null
          : 'Zulrah aimed at a different tile because you stood somewhere else.';
      },
      // A one-off lesson: once the stares differ, the rest of it differs too.
      realigns: () => false,
    };
  },

  /**
   * Zulrah's ranged and magic attacks come on its schedule from the tick it comes up (its first turn,
   * then one a turn: `zulrah.attackOffsets`), as the example's do, until the learner steps out of its
   * sight: an attack it waits to make (`waitForSight`) comes later, every turn after it with it, and the
   * next form comes up later. The example stops matching on the first scheduled attack not made on its
   * tick, or an attack made on a tick the schedule has none, read from Zulrah's own `attack_started`.
   * Only for a lesson with Zulrah's attacks on, whose example makes each on time (the binding's tests).
   */
  attackComparability(): Comparability {
    return {
      diverged: (sample) => {
        const snapshot = snapshotOf(sample);
        const surfaced = zulrahIn(sample)?.spawnTick;
        if (snapshot === null || surfaced === undefined) return null;
        const due = zulrah.attackOffsets(positionOf(snapshot)).includes(sample.tick - surfaced);
        return due === zulrahAttackedOn(sample)
          ? null
          : 'Zulrah waited to see you. Its attacks now come later than in the example.';
      },
      // Once an attack is late, so is every turn after it and the next form: the rest of the lesson differs.
      realigns: () => false,
    };
  },

  /** The offsets from Zulrah coming up at `position` that it makes its ranged or magic attacks on, in its sight. */
  attackOffsets(position: ZulrahPosition): number[] {
    const phase = zulrahPhaseAt(position);
    if (phase.mode !== 'ranged' && phase.mode !== 'mixed' && phase.mode !== 'jad') return [];
    const lead = phase.before?.length ?? 0;
    return Array.from(
      { length: phase.attacks },
      (_, attack) => zulrahFirstTurnDelay(position) + (lead + attack) * ZULRAH_ATTACK_SPEED_TICKS,
    );
  },

  /** Several ways an example can stop matching, as one: the first to say so; back in step only when all are. */
  comparable(...parts: readonly Comparability[]): Comparability {
    return {
      diverged: (sample, world) => {
        for (const part of parts) {
          const reason = part.diverged(sample, world);
          if (reason !== null) return reason;
        }
        return null;
      },
      realigns: (start) => parts.every((part) => part.realigns?.(start) ?? true),
    };
  },

  /** The lessons' rules of thumb, each with the rule as something to do (`Tip`). */
  tips: {
    /** The opening: on Zulrah's rise, off for the north-east tip unless already on it. */
    clouds: {
      text: 'Run northeast. The first clouds leave room to dodge there.',
      checks: [OPENING_CLOUD_HIT],
      decisions: [RUN_PROMPT],
      follow: (sample) => {
        const snapshot = snapshotOf(sample);
        const [x, y] = sample.state.playerPosition;
        return snapshot !== null && snapshot.state.phaseIndex === 0 && surfacedOn(sample) && !sameTile([x, y], NE_TIP)
          ? [walkTo(NE_TIP)]
          : [];
      },
    } satisfies Tip,
    /** On the stare's own sample, a clear tile two away (`tailTipStep`). */
    tail: {
      text: "Prayer won't stop the tail. Move when the stare starts.",
      checks: [TAIL_HIT],
      decisions: [...TAIL_PROMPTS],
      follow: (sample) => {
        const step = tailTipStep(sample);
        return step === null ? [] : [walkTo(step)];
      },
    } satisfies Tip,
    /** As green Zulrah comes up on the west spot, off for the west side if its clouds will cover where the learner stands. */
    crossing: {
      text: 'The east side will fill with clouds. Run around the bottom.',
      checks: [CROSSING_CLOUD_HIT],
      decisions: [CROSS_PROMPT],
      follow: (sample) => {
        const snapshot = snapshotOf(sample);
        if (!surfacedOn(sample) || snapshot === null || !greenInTheWest(snapshot)) return [];
        const surfaced = zulrahIn(sample)?.spawnTick;
        const planned = surfaced === undefined ? null : plannedClouds(positionOf(snapshot), surfaced);
        const [x, y] = sample.state.playerPosition;
        const covered = (planned ?? []).some((cloud) => isInCloud([x, y], cloud, cloud.landTick));
        return covered ? [walkTo(WEST_SIDE)] : [];
      },
    } satisfies Tip,
    /** As the Jad phase comes up: its opener, unless it is already on. */
    jadOpening: {
      text: 'This is the Jad phase. Focus on prayer, not attacking.',
      checks: [JAD_OPENING_CHECK],
      decisions: Object.values(JAD_OPENING_PROMPTS),
      follow: (sample) => {
        const jad = jadPhaseOn(sample);
        if (jad === null || !surfacedOn(sample)) return [];
        return sample.state.activePrayer === PROTECTION[jad.opening] ? [] : [protect(jad.opening)];
      },
    } satisfies Tip,
    /** On the tick Zulrah makes a Jad attack, the prayer for the one after, unless that was the last. */
    jadSwitch: {
      text: "Switch when Zulrah fires. Don't wait for the hit.",
      checks: [JAD_SWITCH_CHECK],
      decisions: Object.values(JAD_SWITCH_PROMPTS),
      follow: (sample) => {
        const jad = jadPhaseOn(sample);
        if (jad === null || !zulrahAttackedOn(sample)) return [];
        const made = jadAttacksMade(sample, jad);
        if (made >= jad.attacks) return [];
        const next = zulrahJadStyle(jad.opening, made);
        return sample.state.activePrayer === PROTECTION[next] ? [] : [protect(next)];
      },
    } satisfies Tip,
    green: {
      text: 'Turn on Protect from Missiles before green Zulrah attacks.',
      checks: [GREEN_UNPRAYED],
      decisions: [GREEN_PROMPT],
      follow: (sample) => prayerFor(sample, 'serpentine', PrayerType.ProtectRange, 'range'),
    } satisfies Tip,
    blue: {
      text: 'Keep Protect from Magic on. Blue sometimes uses Ranged without warning.',
      checks: [BLUE_UNPRAYED],
      decisions: [BLUE_PROMPT],
      follow: (sample) => prayerFor(sample, 'tanzanite', PrayerType.ProtectMagic, 'magic'),
    } satisfies Tip,
  },
};

/** The prayer for `form` while Zulrah is up in it, unless it is already on. */
function prayerFor(sample: Sample, form: ZulrahForm, prayer: PrayerType, style: 'range' | 'magic'): TakeInput[] {
  const snapshot = snapshotOf(sample);
  if (snapshot === null || snapshot.state.form !== form) return [];
  if (snapshot.state.stage !== 'emerging' && snapshot.state.stage !== 'active') return [];
  return sample.state.activePrayer === prayer ? [] : [protect(style)];
}
