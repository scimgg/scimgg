import type { NpcActor } from '../../core/actors/NpcActor';
import type { ActorId } from '../../core/actors/types';
import { chebyshevDistanceToRect } from '../../core/combat/chebyshevDistance';
import { resolveDamage } from '../../core/combat/damageCalculation';
import { type AttackPlan, asOneNpcAttack, resolveAttackRequest } from '../../core/combat/npcAttackRequest';
import { applyNpcHealing } from '../../core/combat/npcHealing';
import { getArenaBounds, isWalkableTile } from '../../core/constants';
import { chebyshevDistance, exactBearing } from '../../core/coordinates';
import type { EncounterCommand } from '../../core/encounters/commands';
import { ACTIVE_ENCOUNTER_OUTCOME, type EncounterOutcome } from '../../core/encounters/outcome';
import type { EncounterSnapshotContext } from '../../core/encounters/snapshot';
import type {
  Encounter,
  EncounterCommandContext,
  EncounterCompletionOwnership,
  EncounterContext,
  EncounterControls,
  EncounterEngineRules,
  EncounterNpcDefeat,
  EncounterPartyMember,
  EncounterPlayerAttackContext,
  EncounterPlayerAttackInfo,
  EncounterPlayerAttackStartedInfo,
  EncounterRunStartContext,
  EncounterTickResult,
  EnvironmentalDamage,
  NpcAttackRequest,
  NpcMovementRequest,
} from '../../core/encounters/types';
import { emitEncounterVisual } from '../../core/events/encounterVisual';
import { standardNpcCombatMove } from '../../core/npcCombatMovement';
import { findNpcTileRoute } from '../../core/npcRouteFinding';
import { NpcDefinitionCollection } from '../../core/npcs';
import { eventOwner, PLAYER_ACTOR_ID, partnerActorId } from '../../core/players/playerIds';
import { fmix32 } from '../../core/rng';
import { actorVisualTarget, npcProjectileSource } from '../../npcs/projectileCue';
import { createVerzikNpc, footprintDistance, stepToTile, VERZIK_WEB_STATS } from '../../npcs/verzik/actors';
import {
  advanceVerzikNylocas,
  createVerzikNylocas,
  dismissVerzikNylocas,
  isVerzikNylocas,
  isVerzikNylocasExploding,
  isVerzikNylocasRemovalDue,
  moveVerzikNylocas,
  startVerzikNylocasDismissalIfDue,
  VERZIK_NYLOCAS_APPROACH_DELAY,
  verzikNylocasDefinition,
} from '../../npcs/verzik/nylocas';
import { VERZIK_MAX_RAID_SCALE, verzikMaxHp, verzikWebHp } from '../../npcs/verzik/scaling';
import type { Coordinate, MechanicsConfig } from '../../types/simulation';
import { effectiveRaidScale, RAID_SCALE_KEY, raidScaleRouteQuery } from '../raidScale';
import { refineVerzikArena, VERZIK_ROOM } from './arena';
import type { VerzikPracticePhase } from './commands';
import {
  VERZIK_ACTOR_ID,
  VERZIK_DEATH_FORM_ID,
  VERZIK_DEATH_FORM_NPC_ID,
  VERZIK_DEATH_FORM_TICKS,
  VERZIK_DEATH_MORPH_AFTER_DEATH_TICKS,
  VERZIK_DEATH_MORPH_AFTER_STEP_TICKS,
  VERZIK_DEATH_SOUND_EVENT,
  VERZIK_DEFENCE_DRAIN_MESSAGE,
  VERZIK_IMPACT_AUDIO_EVENT,
  VERZIK_LONE_NYLO_FALLBACK_SPAWN,
  VERZIK_LONE_NYLO_SPAWN,
  VERZIK_MATOMENOS_NPC_ID,
  VERZIK_NPC_HIT_AUDIO_EVENT,
  VERZIK_NPC_HIT_SOUNDS,
  VERZIK_NYLO_WAVES,
  VERZIK_NYLOCAS,
  VERZIK_PHASE_THREE_ID,
  VERZIK_PHASE_THREE_NPC_ID,
  VERZIK_PHASE_THREE_POSITION,
  VERZIK_PHASE_THREE_SIZE,
  VERZIK_PHASE_THREE_SPOTS,
  VERZIK_PLAYER_START,
  VERZIK_TORNADO_NPC_ID,
  VERZIK_TRANSITION_ID,
  VERZIK_TRANSITION_NPC_ID,
  VERZIK_WEB_ANCHOR,
  VERZIK_WEB_NPC_ID,
  VERZIK_WEB_PUSH_SEQ_ID,
  verzikTornadoId,
} from './constants';
import { emitVerzikCue, emitVerzikDialogue, faceTile } from './cues';
import {
  BASICS_BETWEEN_SPECIALS,
  canMeleeTank,
  ENRAGE_INTERVAL,
  GREEN_FLIGHT,
  GREEN_PASS_DAMAGE,
  GREEN_PASS_FLIGHT,
  GREEN_PASS_RANGE,
  GREEN_RECOVERY,
  GREEN_SPLASH_RANGE,
  greenBallDamage,
  meleeHits,
  moveTornado,
  PHASE_TWO_INTERVAL,
  PHASE_TWO_OPENING_DELAY,
  SPECIALS,
  TANK_PATIENCE,
  TORNADO_FIRST_STEP,
  tornadoDamage,
  twoToOneStep,
  WEB_DURATION,
  WEB_LIFETIME,
  WEB_SNAP_DAMAGE,
  WEB_SPIN,
  YELLOW_DAMAGE,
  YELLOW_IMPACT,
  YELLOW_RECOVERY,
} from './hazards';
import { clearVerzikMistake, emitVerzikMistake } from './mistakes';
import { createPhaseTwoBoss, PhaseTwoCombat, phaseTwoBossDefinition, phaseTwoRedsHp } from './PhaseTwoCombat';
import {
  createPhaseThreeBoss,
  DEFAULT_WEBS_HP_PERCENT,
  enrageHp,
  MELEE_CHANCE,
  MELEE_PLAN,
  type PhaseThreeOpening,
  phaseThreeOpeningDelay,
  projectileBasic,
  readWebsHpPercent,
  websHp,
} from './phaseThree';
import {
  advancePhaseTwoOpening,
  createPhaseTwoOpening,
  moveThroneDeparture,
  VERZIK_PHASE_TWO_OPENING_IDS,
  VERZIK_PHASE_TWO_PLAYER_START,
  VERZIK_THRONE_DEPARTURE,
} from './phaseTwoOpening';
import { livingPlayers, pickPlayer, VERZIK_MAX_PARTNERS, type VerzikPlayer, VerzikPlayers } from './players';

export const VERZIK_START_KEY = 'verzikStart';
/** Her health at the Webs start and jump, a whole percent of her maximum (`readWebsHpPercent`). */
export const VERZIK_WEBS_HP_KEY = 'verzikWebsHp';
/** Mechanics keys, live during a run: whether she casts purple in Phase 2, and takes her Phase 3 specials. */
export const VERZIK_PURPLE_NYLOCAS_KEY = 'verzikPurpleNylocas';
export const VERZIK_P3_SPECIALS_KEY = 'verzikP3Specials';
/** Live too: whether her Phase 3 tank is always the user, for them to learn tanking on, rather than whom she picks. */
export const VERZIK_TARGETS_USER_KEY = 'verzikTargetsUser';
export const verzikTargetsUser = (mechanics: Readonly<Partial<MechanicsConfig>>): boolean =>
  mechanics[VERZIK_TARGETS_USER_KEY] !== false;
const YELLOW_IMMUNE_MESSAGE = 'Verzik Vitur is currently immune!';
const ARANEA_MESSAGE = 'Your Aranea boots let you avoid the spider-based attack.';
const YELLOW_PROTECTED_MESSAGE = 'The power resonating here protects you from the blast.';
type Start = 'phase-two-combat' | 'phase-two-entry' | 'phase-three' | 'webs' | 'enrage';
/** The start a run takes without a setup, or with one this build does not know: the Phase 2 entry. */
const DEFAULT_START = 'phase-two-entry' satisfies Start;

export const VERZIK_PHASE_JUMPS = {
  'phase-two-combat': { label: 'P2' },
  reds: { label: 'Reds' },
  'phase-three': { label: 'P3' },
  webs: { label: 'Webs' },
  enrage: { label: 'Enrage' },
} as const satisfies Record<VerzikPracticePhase, { label: string }>;

/** The hitpoints a practice jump opens on. `websHpPercent` is the setup's ({@link VERZIK_WEBS_HP_KEY}). */
export function verzikJumpHp(
  phase: VerzikPracticePhase,
  raidScale: number,
  websHpPercent = DEFAULT_WEBS_HP_PERCENT,
): number {
  const maxHp = verzikMaxHp(raidScale);
  switch (phase) {
    case 'phase-two-combat':
    case 'phase-three':
      return maxHp;
    case 'reds':
      return phaseTwoRedsHp(maxHp);
    case 'webs':
      return websHp(websHpPercent, maxHp);
    case 'enrage':
      return enrageHp(maxHp);
  }
}

/**
 * The opening a run's Start or a practice jump leads into, as the arrival card and the countdown name
 * it beside "Verzik Vitur". The setup and jump buttons keep their short labels (P2, Reds, P3, …).
 */
const OPENING_LABELS = {
  'phase-two-entry': 'Phase 2',
  'phase-two-combat': 'Phase 2',
  reds: 'Phase 2 · Reds',
  'phase-three': 'Phase 3',
  webs: 'Phase 3 · Webs',
  enrage: 'Phase 3 · Enrage',
} as const satisfies Record<Start | VerzikPracticePhase, string>;

/** The opening label of a run's Start or of a practice jump's phase. */
export function verzikOpeningLabel(opening: Start | VerzikPracticePhase): string {
  return OPENING_LABELS[opening];
}

/** A run's start; an absent or unknown value is the default. */
export function readVerzikStart(value: unknown): Start {
  switch (value) {
    case 'phase-two-combat':
    case 'phase-three':
    case 'webs':
    case 'enrage':
      return value;
    default:
      return DEFAULT_START;
  }
}

/** Where the user opens the start `mechanics` names. */
export function verzikPlayerStart(mechanics: Readonly<Partial<MechanicsConfig>>): Coordinate {
  const entry = readVerzikStart(mechanics[VERZIK_START_KEY]) === 'phase-two-entry';
  return [...(entry ? VERZIK_PHASE_TWO_PLAYER_START : VERZIK_PLAYER_START)];
}

/** Each slot's place beside the user, in a line along the side of her they open on. */
const PARTNER_START_OFFSETS = [1, -1, 2, -2] as const;

/** Where the partner in `slot` stands when a run opens. */
export function verzikPartnerStart(slot: number, mechanics: Readonly<Partial<MechanicsConfig>>): Coordinate {
  const [x, y] = verzikPlayerStart(mechanics);
  const offset = PARTNER_START_OFFSETS[slot - 1];
  // The Phase 2 entry stands them east of her, the other starts south of her.
  return readVerzikStart(mechanics[VERZIK_START_KEY]) === 'phase-two-entry' ? [x, y + offset] : [x + offset, y];
}

const SCALE_QUERY = raidScaleRouteQuery(VERZIK_MAX_RAID_SCALE);

export const VERZIK_CONTROLS: EncounterControls = {
  defaultMechanicsConfig: {
    [VERZIK_START_KEY]: DEFAULT_START,
    [VERZIK_WEBS_HP_KEY]: String(DEFAULT_WEBS_HP_PERCENT),
    [VERZIK_PURPLE_NYLOCAS_KEY]: true,
    [VERZIK_P3_SPECIALS_KEY]: true,
    [VERZIK_TARGETS_USER_KEY]: true,
  },
  mechanicsToggles: [
    {
      key: VERZIK_START_KEY,
      label: 'Start at',
      info: 'P2 starts with the pillar collapse.',
      choices: [
        { value: 'phase-two-entry', label: 'P2' },
        { value: 'phase-three', label: 'P3' },
        { value: 'webs', label: 'Webs' },
        { value: 'enrage', label: 'Enrage' },
      ],
      setup: true,
    },
    {
      key: VERZIK_PURPLE_NYLOCAS_KEY,
      label: 'Purple Nylocas',
      info: 'Also disables the small Nylocas when off.',
    },
    {
      key: VERZIK_P3_SPECIALS_KEY,
      label: 'P3 Specials',
      info: 'The tornado and Webs start are unaffected.',
    },
    {
      key: VERZIK_TARGETS_USER_KEY,
      label: 'Verzik always targets you',
      group: 'party',
      setup: true,
      info: 'With partners, Verzik always targets you in P3 so you can practice tanking. Turn this off and she picks a random player, as in the real game.',
      visibleInPractice: ({ encounterSnapshot }) =>
        encounterSnapshot?.kind !== 'verzik' || encounterSnapshot.state.partners !== undefined,
    },
  ],
  debugActions: [],
  maxRaidScale: VERZIK_MAX_RAID_SCALE,
  raidScaleHint: 'Boss HP is the same at scales 1–3.',
  routeQuery: {
    params: ['phase', 'hp', ...SCALE_QUERY.params],
    read: (search) => {
      // An unqualified Verzik link opens at the default, even after visiting a different phase.
      const phase = readVerzikStart(search.get('phase'));
      const scale = SCALE_QUERY.read(search);
      // `?hp=` is the Webs start's health. A Webs link without one opens at the default, not at the
      // health saved here; the other phases leave the saved one alone.
      if (phase === 'webs')
        return {
          [VERZIK_START_KEY]: phase,
          [VERZIK_WEBS_HP_KEY]: String(readWebsHpPercent(search.get('hp'))),
          ...scale,
        };
      return { [VERZIK_START_KEY]: phase === 'phase-two-combat' ? 'phase-two-entry' : phase, ...scale };
    },
    write: (mechanics) => {
      const phase = readVerzikStart(mechanics[VERZIK_START_KEY]);
      const scale = SCALE_QUERY.write(mechanics);
      if (phase === DEFAULT_START) return scale;
      const query = new URLSearchParams({ phase });
      const hp = readWebsHpPercent(mechanics[VERZIK_WEBS_HP_KEY]);
      if (phase === 'webs' && hp !== DEFAULT_WEBS_HP_PERCENT) query.set('hp', String(hp));
      return [query.toString(), scale].filter(Boolean).join('&');
    },
  },
};

const WEB_FOOTPRINT = {
  minX: VERZIK_WEB_ANCHOR[0],
  minY: VERZIK_WEB_ANCHOR[1],
  maxX: VERZIK_WEB_ANCHOR[0] + VERZIK_PHASE_THREE_SIZE - 1,
  maxY: VERZIK_WEB_ANCHOR[1] + VERZIK_PHASE_THREE_SIZE - 1,
};
const PHASE_TWO_DEATH_TICKS = 2;
const PHASE_THREE_TRANSITION_TICKS = 6;
const ARANEA_BOOTS = 29806;
// https://oldschool.runescape.wiki/w/Aranea_boots
const ARANEA_WEB_COOLDOWN = 8;
/** She forgets a tank who has died, and shoots at nobody who has, this many ticks after the lethal hit. */
const DEAD_FORGOTTEN_TICKS = 2;
const TORNADO_RESPAWN = 16;
const TORNADO_DAMAGE = 'Verzik tornado';

// The entry engine builds the opening actors before the room's collision is baked, and the bake
// does not rebuild them, so the opening tile cannot depend on collision or on a prepared start.
// Three tiles north of its owner's start, inside the 2–8 tile solo opening band (see Tornadoes
// in the facts spec). For the user it is the tile the opening sampler drew on the baked room floor.
const ENRAGE_OPENING_TORNADO_OFFSET = 3;

function createTornadoNpc(ownerId: ActorId, position: Coordinate, tick: number): NpcActor {
  return {
    ...createVerzikNpc({
      id: verzikTornadoId(ownerId),
      npcTypeId: VERZIK_TORNADO_NPC_ID,
      position,
      size: 1,
      hp: 1,
      tick,
    }),
    untargetable: true,
    blocksNpcMovement: false,
  };
}

// The captures start each web 0–10 cycles after its volley tick (WEB_DEATH_VOLLEY shows 0, 2 and 4).
// Cosmetic, so it is hashed from the volley tick and shot rather than drawn from the combat stream,
// whose draws decide the destinations.
const WEB_LAUNCH_SALT = 0x5eb1a7e5;
function webLaunchDelay(tick: number, shot: number): number {
  return Math.floor((fmix32((Math.imul(tick, 3) + shot) ^ WEB_LAUNCH_SALT) / 0x100000000) * 11);
}

function emitPlayerGraphic(ctx: EncounterContext, actorId: ActorId, spotAnimId: number, height = 0): void {
  emitEncounterVisual(ctx.tickEvents, {
    animations: [],
    projectiles: [],
    graphics: [{ spotAnimId, target: { kind: 'attached', actorId }, delayCycles: 0, height }],
  });
}
/** A line in the chat of `playerId`, which only the user can read. */
function emitChatLine(ctx: EncounterContext, playerId: ActorId, text: string): void {
  if (playerId === PLAYER_ACTOR_ID) ctx.tickEvents.emit({ type: 'game_message', kind: 'game', segments: [{ text }] });
}

/** The green ball's hit on whoever it stops at. */
function greenBallHit(recipient: EncounterPartyMember, impactDelayTicks: number): NpcAttackRequest {
  return {
    attackerId: VERZIK_PHASE_THREE_ID,
    targetId: recipient.id,
    attackKind: 'typeless',
    style: 'typeless',
    accuracySucceeded: true,
    rolledDamage: greenBallDamage(recipient.actor.stats.hitpoints.max),
    // C:t515 shows the recorder's lethal splat. S1:t888 and H2:t966
    // fit the HP before the same-tick locator orb and Redemption.
    // https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Green_ball
    damageCap: 'impact-hp',
    impactDelayTicks,
    sourceDeathPolicy: 'cancel-before-impact',
  };
}

const NO_DAMAGE: EncounterTickResult = { environmentalDamages: [] };

/** The power blast: a pool for each player, and any of them covers one. */
type Yellow = { tiles: readonly Coordinate[]; impactTick: number; recoverTick: number };
/** The green ball in flight to `recipientId`, whose full hit is already queued ({@link greenBallHit}). */
type GreenBall = {
  readonly recipientId: ActorId;
  readonly landTick: number;
  /** Who passed it on; null from Verzik herself. */
  readonly passedBy: ActorId | null;
  /** How many players it has gone to, `recipientId` included. */
  readonly legs: number;
};
type WebFlight = { tile: Coordinate; landTick: number };
type GroundWeb = { tile: Coordinate; expiresTick: number };

export class VerzikEncounter implements Encounter {
  readonly kind = 'verzik';
  readonly maxPartners = VERZIK_MAX_PARTNERS;
  readonly runStartMechanicsKeys = [VERZIK_START_KEY, VERZIK_WEBS_HP_KEY, RAID_SCALE_KEY];
  readonly refineArenaConfig = refineVerzikArena;
  private start: Start = DEFAULT_START;
  private websHpPercent = DEFAULT_WEBS_HP_PERCENT;
  /** Sizes the hitpoints and the Nylocas's blast (`npcs/verzik/scaling`), and nothing about who is there. */
  private raidScale = 1;
  /** How many characters the run opened with. */
  /** The slots of the run's partners, which can have gaps. */
  private partnerSlots: readonly number[] = [];
  private readonly players = new VerzikPlayers();
  private readonly phaseTwo = new PhaseTwoCombat(this.players);
  private phaseTwoEndedAt: number | null = null;
  private enraged = false;
  /** Whom Phase 3 chases and may melee, kept through her specials. Null until she first picks someone. */
  private tank: ActorId | null = null;
  /** Ticks in a row her tank has been out of her melee reach. */
  private tankMissedTicks = 0;
  /** An Enrage practice jump's opening tornadoes, due in this tick's NPC band preparation. */
  private jumpTornadoDue = false;
  private nextSpecial = 0;
  private basics = 0;
  private previousProjectileStyle: 'magic' | 'range' | null = null;
  private webWalk: { tick: number; spinFacing: number } | null = null;
  private webStart: number | null = null;
  private webSpins = 0;
  /** Whom the next web volley is for: she turns to them the tick before. */
  private webTarget: ActorId | null = null;
  private npcHitSoundTick = -1;
  private npcHitSoundTargets = new Set<string>();
  private webFlights: WebFlight[] = [];
  private webs = new Map<string, GroundWeb>();
  private deathMorph: { tick: number; tile: Coordinate; facing: number } | null = null;
  private yellow: Yellow | null = null;
  private greenBall: GreenBall | null = null;
  /** Whom each combat Nylocas chases, by its id. */
  private readonly nylocasTargets = new Map<ActorId, ActorId>();
  /** A practice take can pin a recorded team layout for the first solo throw. */
  private openingWave: { tiles: readonly Coordinate[]; index: number } | undefined;
  /** A lesson can choose the first eligible purple turn independently of the player's combat rolls. */
  private openingPurpleTurn: number | undefined;
  private openingWaveUsed = false;
  /** The last practice jump's tick; the renderer drops the replaced fight's earlier cues. */
  private cueCutBeforeTick: number | null = null;
  private outcome: EncounterOutcome = ACTIVE_ENCOUNTER_OUTCOME;

  private get usesPhaseTwoCombat(): boolean {
    return this.start === 'phase-two-entry' || this.start === 'phase-two-combat';
  }

  /** The active form's opening for this run's start; a P2 start reaches Phase 3 by natural progression. */
  private get phaseThreeOpening(): PhaseThreeOpening {
    return this.start === 'webs' || this.start === 'enrage' ? this.start : 'phase-three';
  }

  getDefaultPlayerStart(mechanics: Readonly<Partial<MechanicsConfig>>): Coordinate {
    return verzikPlayerStart(mechanics);
  }

  getDefaultPlayerFacing(mechanics: Readonly<Partial<MechanicsConfig>>): number | undefined {
    return readVerzikStart(mechanics[VERZIK_START_KEY]) === 'phase-two-entry' ? 512 : undefined;
  }

  getIntroConfig() {
    return null;
  }

  configureRunStart(mechanics: Readonly<Partial<MechanicsConfig>>, ctx: EncounterRunStartContext): void {
    const start = readVerzikStart(mechanics[VERZIK_START_KEY]);
    const websHpPercent = readWebsHpPercent(mechanics[VERZIK_WEBS_HP_KEY]);
    // The run's partners are in the world before it is set up.
    const partnerSlots = PARTNER_START_OFFSETS.map((_, index) => index + 1).filter(
      (slot) => ctx.world.getPlayerById(partnerActorId(slot)) !== null,
    );
    const raidScale = effectiveRaidScale(mechanics, 1 + partnerSlots.length, VERZIK_MAX_RAID_SCALE);
    const changed =
      start !== this.start ||
      (start === 'webs' && websHpPercent !== this.websHpPercent) ||
      String(partnerSlots) !== String(this.partnerSlots) ||
      raidScale !== this.raidScale;
    this.websHpPercent = websHpPercent;
    this.partnerSlots = partnerSlots;
    this.raidScale = raidScale;
    if (!changed) return;
    const openingIds = [
      VERZIK_ACTOR_ID,
      VERZIK_PHASE_THREE_ID,
      ...ctx.world.getNpcs().flatMap(({ id, npcTypeId }) => (npcTypeId === VERZIK_TORNADO_NPC_ID ? [id] : [])),
      ...VERZIK_PHASE_TWO_OPENING_IDS,
    ];
    const openingExists = openingIds.some((id) => ctx.world.getNpc(id));
    const changesPlayerStart = start === 'phase-two-entry' || this.start === 'phase-two-entry';
    this.start = start;
    this.players.reset();
    this.resetFight();
    if (!openingExists) return;
    for (const id of openingIds) ctx.despawnNpc(id);
    if (changesPlayerStart) ctx.placePlayer(this.getDefaultPlayerStart(mechanics));
    for (const npc of this.createNpcs()) ctx.spawnNpc(npc);
  }

  createNpcs(): NpcActor[] {
    if (this.start === 'phase-two-combat') return [createPhaseTwoBoss(this.raidScale)];
    if (this.start === 'phase-two-entry') return createPhaseTwoOpening();
    const boss = this.createPhaseThreeBoss(this.phaseThreeOpening, 0, this.websHpPercent);
    if (!this.enraged) return [boss];
    const mechanics = { [VERZIK_START_KEY]: this.start };
    const tornado = (ownerId: ActorId, [x, y]: Coordinate) =>
      createTornadoNpc(ownerId, [x, y + ENRAGE_OPENING_TORNADO_OFFSET], 0);
    return [
      boss,
      tornado(PLAYER_ACTOR_ID, verzikPlayerStart(mechanics)),
      ...this.partnerSlots.map((slot) => tornado(partnerActorId(slot), verzikPartnerStart(slot, mechanics))),
    ];
  }

  /** A lone player is her target from the first tick. Among several she picks one on her first turn. */
  private createPhaseThreeBoss(opening: PhaseThreeOpening, tick: number, websHpPercent?: number): NpcActor {
    return createPhaseThreeBoss({
      opening,
      raidScale: this.raidScale,
      tick,
      targetId: this.partnerSlots.length === 0 ? PLAYER_ACTOR_ID : null,
      websHpPercent,
    });
  }

  reset(seeds?: Record<string, unknown>): void {
    const { openingNylocas: count, openingLayout: index, openingPurpleTurn } = seeds ?? {};
    this.openingPurpleTurn =
      typeof openingPurpleTurn === 'number' && Number.isSafeInteger(openingPurpleTurn) && openingPurpleTurn > 0
        ? openingPurpleTurn
        : undefined;
    const wave =
      typeof count === 'number' && typeof index === 'number' && Number.isInteger(index)
        ? VERZIK_NYLO_WAVES.get(count)?.[index]
        : undefined;
    this.openingWave = wave && typeof index === 'number' ? { tiles: wave.tiles, index } : undefined;
    this.players.reset();
    this.resetFight();
  }

  /** Everything about the fight itself, for a new run or a practice jump. */
  private resetFight(): void {
    this.enraged = this.start === 'enrage';
    this.players.clearHazards();
    this.phaseTwo.reset(this.raidScale);
    this.openingWaveUsed = false;
    this.phaseTwoEndedAt = null;
    this.tank = null;
    this.tankMissedTicks = 0;
    this.jumpTornadoDue = false;
    // The Webs start opens on the web walk, north of the anchor and facing south
    // (`createPhaseThreeBoss`). She walks in and spins on arrival, with the first spin's rules
    // (webSpins 0).
    this.nextSpecial = this.start === 'webs' ? SPECIALS.indexOf('webs') : 0;
    this.basics = this.start === 'webs' ? BASICS_BETWEEN_SPECIALS : 0;
    this.previousProjectileStyle = null;
    this.webWalk = this.start === 'webs' ? { tick: Number.NEGATIVE_INFINITY, spinFacing: 0 } : null;
    this.webStart = null;
    this.webSpins = 0;
    this.webTarget = null;
    this.npcHitSoundTick = -1;
    this.npcHitSoundTargets.clear();
    this.webFlights = [];
    this.webs.clear();
    this.deathMorph = null;
    this.yellow = null;
    this.greenBall = null;
    this.nylocasTargets.clear();
    this.cueCutBeforeTick = null;
    this.outcome = ACTIVE_ENCOUNTER_OUTCOME;
  }

  getSeeds(): Record<string, unknown> {
    return {
      ...(this.openingWave && { openingNylocas: this.openingWave.tiles.length, openingLayout: this.openingWave.index }),
      ...(this.openingPurpleTurn !== undefined && { openingPurpleTurn: this.openingPurpleTurn }),
    };
  }

  getDefaultMechanicsConfig() {
    return VERZIK_CONTROLS.defaultMechanicsConfig;
  }

  getNpcDefinitions() {
    return new NpcDefinitionCollection([
      phaseTwoBossDefinition.register(this.phaseTwo),
      verzikNylocasDefinition.register(undefined),
    ]);
  }

  getArenaConfig() {
    return { bounds: null, walkableTiles: null, collisionMap: null };
  }

  getNpcDamageSourceLabel() {
    return 'Verzik';
  }

  getSnapshot({ world }: EncounterSnapshotContext) {
    // The cut outlives the fight: a replay seek after the kill must still drop the replaced fight's cues.
    const cueCut = this.cueCutBeforeTick === null ? {} : { cueCutBeforeTick: this.cueCutBeforeTick };
    const partners = world.getPlayers().flatMap(({ id }) => {
      if (id === PLAYER_ACTOR_ID) return [];
      const bodyLastTick = this.players.bodyLastTick(id);
      return [{ id, ...(bodyLastTick === undefined ? {} : { bodyLastTick }) }];
    });
    const shared = { ...cueCut, ...(partners.length === 0 ? {} : { partners, raidScale: this.raidScale }) };
    if (this.outcome.phase !== 'active') return { kind: this.kind, state: shared, visuals: {} } as const;
    const phaseTwo = world.getNpc(VERZIK_ACTOR_ID);
    const reds =
      this.phaseTwo.redsStarted || (phaseTwo !== null && phaseTwo.vitals.hp <= phaseTwoRedsHp(phaseTwo.vitals.maxHp));
    const stage = this.usesPhaseTwoCombat && !world.getNpc(VERZIK_PHASE_THREE_ID) ? (reds ? 2.5 : 2) : 3;
    return { kind: this.kind, state: { stage, ...shared }, visuals: {} } as const;
  }

  executeCommand(command: EncounterCommand, ctx: EncounterCommandContext) {
    if (command.encounter !== this.kind || command.type !== 'jump-to-phase' || this.outcome.phase !== 'active') return;
    if (!Object.hasOwn(VERZIK_PHASE_JUMPS, command.phase)) return;

    ctx.releasePlayerMovementBind?.();
    // The replacements reuse the old ids, so nothing aimed at the old fight carries over to them.
    ctx.resetPlayerHostileTargets?.();
    for (const npc of ctx.world.getNpcs()) {
      ctx.world.removePendingHitsBySource(npc.id);
      ctx.despawnNpc(npc.id);
    }
    this.start = command.phase === 'reds' ? 'phase-two-combat' : command.phase;
    this.resetFight();
    // A queued command runs at the start of its tick, before any of the tick's cues.
    this.cueCutBeforeTick = ctx.tick;
    // Every jump replaces the fight at once, P3 included: no transition, exit clip or taunt. A jump
    // during a natural transition replaces it too (`resetFight` clears its clock).
    const boss = this.usesPhaseTwoCombat
      ? createPhaseTwoBoss(this.raidScale, ctx.tick)
      : this.createPhaseThreeBoss(this.phaseThreeOpening, ctx.tick);
    boss.vitals.hp = verzikJumpHp(command.phase, this.raidScale, readWebsHpPercent(command.hpPercent));
    if (command.phase === 'reds') {
      // The regular P2 turn takes the first red summon at the next opportunity.
      boss.combat.nextActionTick = ctx.tick + 1;
    }
    ctx.spawnNpc(boss);
    // The command context has no combat stream, so the opening tornadoes are drawn from it later this
    // tick (prepareNpcBand), from the same pre-move tiles and, like the boss, without a turn this tick.
    this.jumpTornadoDue = this.enraged;
    return { gameEvents: ctx.world.getPlayers().map(({ id }) => clearVerzikMistake(id)) };
  }

  getOutcome() {
    return this.outcome;
  }

  onPlayerAttackStarted(info: EncounterPlayerAttackStartedInfo, ctx: EncounterPlayerAttackContext): void {
    if (this.usesPhaseTwoCombat) this.phaseTwo.onPlayerAttackStarted(info, ctx);
  }

  onPlayerAttackResolved(info: EncounterPlayerAttackInfo, { world, tickEvents }: EncounterPlayerAttackContext): void {
    const npc = world.getNpc(info.targetId);
    if (!npc || !VERZIK_NPC_HIT_SOUNDS.has(npc.npcTypeId)) return;
    if (info.hpAfter > info.hpBefore || info.attackType === 'typeless') return;
    if (info.attackType === 'magic' && info.effectiveDamage === 0) return;
    if (this.npcHitSoundTick !== info.tick) {
      this.npcHitSoundTick = info.tick;
      this.npcHitSoundTargets.clear();
    }
    // A:t54 and A:t315 play the hit sound on the first splat and every subsequent block. That is the
    // client's log of local cues; the server packets send one sound per hit
    // (tob-normal-mage-packet-data-1.txt t2313 and t2554), so which the client plays is open.
    // Each attacker's own: thralls are the user's.
    const attackerId = info.via === 'thrall' ? PLAYER_ACTOR_ID : info.sourceId;
    const hit = `${attackerId}>${info.targetId}`;
    if (!this.npcHitSoundTargets.has(hit) || info.effectiveDamage === 0) {
      tickEvents.emit({ type: VERZIK_NPC_HIT_AUDIO_EVENT, npcTypeId: npc.npcTypeId, ...eventOwner(attackerId) });
    }
    this.npcHitSoundTargets.add(hit);
  }

  getEngineRules(): EncounterEngineRules {
    return {
      playerStunned: ({ player, tick }) => tick < this.players.of(player.id).stunUntil,
      playerPathObstacle: ({ tick, world }) => this.spinFootprint(tick, world),
      resolveTargetHitDamage: (hit, ctx) => {
        const { target, damage } = hit;
        // An add committed to its exit (a Nylocas exploding, Athanatos passing on its poison, a
        // Matomenos absorbed) has left the fight: a hit already on its way lands as 0 and kills nothing.
        if (target.untargetable && target.id !== VERZIK_ACTOR_ID && target.id !== VERZIK_PHASE_THREE_ID) {
          return { kind: 'damage', damage: 0 };
        }
        if (this.usesPhaseTwoCombat && target.id !== VERZIK_PHASE_THREE_ID) {
          return this.phaseTwo.resolveTargetHit(hit, ctx) ?? { kind: 'damage', damage };
        }
        if (target.id !== VERZIK_PHASE_THREE_ID) return { kind: 'damage', damage };
        // F:t409–410: queued Scythe hits land before Verzik's turn opens the charge.
        const protectedBySpecial =
          this.webWalk !== null || (this.yellow !== null && ctx.tick <= this.yellow.impactTick);
        return {
          kind: 'damage',
          damage: protectedBySpecial ? 0 : damage,
          blockStatDrains: true,
          defenceDrainBlockedMessage: VERZIK_DEFENCE_DRAIN_MESSAGE,
        };
      },
      // The Reds absorption, Athanatos's reduction and the special immunities are the target's state,
      // so a thrall's hits take them too.
      resolveCreditedTargetHits: true,
      onPlayerDamageTaken: (info, { player }) => {
        if (info.source === TORNADO_DAMAGE) this.players.of(player.id).tornadoHeal += 3 * info.effectiveDamage;
        if (this.usesPhaseTwoCombat) {
          this.phaseTwo.onPlayerDamage(player.id, info.source, info.baseDamage, info.prayedCorrectly);
        }
        if (info.sourceNpcTypeId === VERZIK_PHASE_THREE_NPC_ID && info.attackType === 'typeless') {
          // N:t488 places the unpassed orb graphic 100 units above the player.
          return {
            visual: {
              animations: [],
              projectiles: [],
              graphics: [
                {
                  spotAnimId: VERZIK_PHASE_THREE_SPOTS.greenImpact,
                  target: { kind: 'attached', actorId: player.id },
                  delayCycles: 0,
                  height: 100,
                },
              ],
            },
          };
        }
        return null;
      },
    };
  }

  resolveHazards(ctx: EncounterContext): EnvironmentalDamage[] {
    if (this.usesPhaseTwoCombat && !ctx.world.getNpc(VERZIK_PHASE_THREE_ID) && this.outcome.phase === 'active') {
      return this.phaseTwo.resolveHazards(ctx);
    }
    const result: EnvironmentalDamage[] = [];
    if (this.outcome.phase !== 'active' || !ctx.world.getNpc(VERZIK_PHASE_THREE_ID)?.alive) {
      // O:t298–301 stays bound through the death morph and takes the snap on expiry.
      this.resolveWebs(ctx, result);
      return result;
    }

    if (this.yellow?.impactTick === ctx.tick) this.landPowerBlast(this.yellow.tiles, ctx, result);
    this.landGreenBall(ctx, result);

    for (const { id, actor, position } of ctx.party) {
      // Someone else's tornado passes through.
      const tornado = ctx.world.getNpc(verzikTornadoId(id));
      if (!tornado?.alive || !actor.alive || chebyshevDistance(tornado.position, position) !== 0) continue;
      ctx.despawnNpc(tornado.id);
      this.players.of(id).tornadoRespawnAt = ctx.tick + TORNADO_RESPAWN;
      ctx.tickEvents.emit({ type: VERZIK_IMPACT_AUDIO_EVENT, impact: 'tornado', position });
      // B:t358 attaches 1602 to the player on the contact and removal tick.
      emitPlayerGraphic(ctx, id, VERZIK_PHASE_THREE_SPOTS.tornadoImpact);
      result.push({
        targetId: id,
        source: TORNADO_DAMAGE,
        attackType: 'typeless',
        baseDamage: tornadoDamage(actor.vitals.hp),
      });
    }

    this.resolveWebs(ctx, result);
    return result;
  }

  /** A pool covers the one player on it. Two on the same pool are both hit (facts spec, Phase 3 attacks on a team). */
  private landPowerBlast(pools: readonly Coordinate[], ctx: EncounterContext, damage: EnvironmentalDamage[]): void {
    const players = livingPlayers(ctx).filter(({ actor }) => actor.alive);
    const on = (tile: Coordinate) => players.filter(({ position }) => chebyshevDistance(position, tile) === 0);
    for (const { id, actor, position } of players) {
      // B:t360 steps onto a pool too late. D:t520 steps off a pool and stays protected.
      if (pools.some((pool) => chebyshevDistance(pool, position) === 0) && on(position).length === 1) {
        emitPlayerGraphic(ctx, id, VERZIK_PHASE_THREE_SPOTS.yellowProtect);
        // verzik-normal.txt t2695: the message comes with the protection graphic.
        emitChatLine(ctx, id, YELLOW_PROTECTED_MESSAGE);
        continue;
      }
      // G:t405 shows the graphic and sound on a player hit while stepping away.
      emitPlayerGraphic(ctx, id, VERZIK_PHASE_THREE_SPOTS.yellowHit, 120);
      ctx.tickEvents.emit({ type: VERZIK_IMPACT_AUDIO_EVENT, impact: 'yellow', position });
      // The engine rolls it as it lands and caps it at the previous tick's HP, so a tick-eat keeps its heal and a hit discarded after an earlier lethal hazard draws nothing.
      const { hp } = actor.vitals;
      damage.push({
        targetId: id,
        source: 'Verzik power blast',
        attackType: 'typeless',
        baseDamage: YELLOW_DAMAGE,
        hpAtCalculation: Math.min(this.players.of(id).blastHpCap ?? hp, hp),
      });
    }
  }

  removeNpcIfDue(npc: NpcActor, ctx: EncounterContext): void {
    if (npc.npcTypeId === VERZIK_TORNADO_NPC_ID) {
      const owner = this.tornadoOwner(npc, ctx);
      const bodyLastTick = owner === undefined ? undefined : this.players.bodyLastTick(owner.id);
      if (bodyLastTick !== undefined && ctx.tick > bodyLastTick) ctx.despawnNpc(npc.id);
      return;
    }
    if (!isVerzikNylocas(npc)) return;
    startVerzikNylocasDismissalIfDue(npc, ctx.tick);
    if (isVerzikNylocasRemovalDue(npc, ctx.tick)) ctx.despawnNpc(npc.id);
  }

  prepareNpcBand(ctx: EncounterContext): void {
    // Right after this tick's hazard batch: set only by an applied tornado hit, and spent this tick
    // (processPostTick), so the line never outlives its hit or follows one a death discarded.
    this.players.noteDeaths(ctx.world, ctx.tick);
    for (const { id } of ctx.world.getPlayers()) {
      if (this.players.of(id).tornadoHeal > 0) emitVerzikMistake(ctx.tickEvents, id, 'tornado');
    }
    if (this.usesPhaseTwoCombat) this.phaseTwo.prepareNpcBand(ctx);
    if (this.jumpTornadoDue) {
      this.jumpTornadoDue = false;
      for (const player of livingPlayers(ctx)) this.spawnTornado(player, ctx, false);
    }
    if (this.webStart === null) return;
    const elapsed = ctx.tick - this.webStart;
    const boss = ctx.world.getNpc(VERZIK_PHASE_THREE_ID);
    // A:t410 launches the last volley before the movement step. C:t593
    // launches all three webs on the same tick as Verzik's death sequence.
    if (!boss?.alive || elapsed < 3 || elapsed > WEB_SPIN) return;
    if (elapsed === 3 && this.webSpins === 1) {
      // B:t281 and O:t265 open on the far side. Six first spins that start
      // without a due-west/east facing have no +3 volley (A:t380–384, K:t251–255).
      if (boss.facing === 512) this.throwWeb(boss, ctx, -1);
      if (boss.facing === 1536) this.throwWeb(boss, ctx, 1);
    } else {
      this.throwWeb(boss, ctx);
    }
    // During the spin Verzik turns without a combat target, toward the tornado's 2:1 step from her
    // centre tile to the pre-move tile of whoever her next volley is for, drawn afresh each time: Hard
    // Mode 81/81 and Normal Mode 16/16 recorded turns, against 66/81 and 13/16 for the nearest octant
    // (facts spec, Webs and yellow pools).
    const next = pickPlayer(livingPlayers(ctx), ctx.rollCombat ?? (() => 0));
    this.webTarget = next.id;
    const half = Math.floor(boss.size / 2);
    const [stepX, stepY] = twoToOneStep(
      next.position[0] - (boss.position[0] + half),
      next.position[1] - (boss.position[1] + half),
    );
    if (stepX !== 0 || stepY !== 0) boss.facing = exactBearing(stepX, stepY);
  }

  /**
   * The special this turn takes in Phase 3's rotation, or null for a basic. With P3 Specials off, a web
   * walk already begun still goes on to its spin: only the spin ends the walk's attack block and gives
   * her back her target. `moveNpc` and `processNpcTick` both ask, so her step matches the turn she takes.
   */
  private dueSpecial(mechanics: Readonly<Partial<MechanicsConfig>>): (typeof SPECIALS)[number] | null {
    if (this.basics !== BASICS_BETWEEN_SPECIALS) return null;
    return mechanics[VERZIK_P3_SPECIALS_KEY] !== false || this.webWalk !== null ? SPECIALS[this.nextSpecial] : null;
  }

  moveNpc(npc: NpcActor, ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): NpcMovementRequest[] {
    if (npc.id === VERZIK_THRONE_DEPARTURE.id) return moveThroneDeparture(npc, ctx.tick);
    if (npc.id === VERZIK_PHASE_THREE_ID) {
      this.updateEnrage(npc, ctx);
      if (ctx.tick < (npc.spawnTick ?? 0) + phaseThreeOpeningDelay(this.phaseThreeOpening)) return [];
      const special = ctx.tick >= npc.combat.nextActionTick ? this.dueSpecial(mechanics) : null;
      if (this.webWalk === null && special === 'webs') {
        const dx = VERZIK_WEB_ANCHOR[0] - npc.position[0];
        const dy = VERZIK_WEB_ANCHOR[1] - npc.position[1];
        // In A:t377–380 and C:t393–395, the spin faces the dominant axis
        // of the full walk to center, including when the last step is diagonal.
        const spinFacing =
          dx === 0 && dy === 0
            ? npc.facing
            : exactBearing(Math.abs(dx) >= Math.abs(dy) ? dx : 0, Math.abs(dy) >= Math.abs(dx) ? dy : 0);
        this.webWalk = { tick: ctx.tick, spinFacing };
        npc.combat.targetId = null;
      }
      // All 12 recorded charges hold Verzik on the windup tick.
      if (special === 'yellows') return [];
      if (this.webWalk !== null) return stepToTile(npc, VERZIK_WEB_ANCHOR, findNpcTileRoute);
      if (this.webStart !== null && ctx.tick < this.webStart + WEB_SPIN) return [];
      npc.combat.targetId = this.updateTank(ctx, mechanics);
      if (this.yellow !== null && ctx.tick < this.yellow.impactTick) return [];
      // Verzik stops once cardinally adjacent and can step out of an overlap.
      // In the captures the overlap steps are single cardinals with all four directions represented.
      return ctx.rollCombat
        ? standardNpcCombatMove(npc, { tick: ctx.tick, world: ctx.world, random: ctx.rollCombat })
        : [];
    }

    if (npc.npcTypeId === VERZIK_TORNADO_NPC_ID) {
      const owner = this.tornadoOwner(npc, ctx);
      if (!owner || ctx.tick < this.players.of(owner.id).tornadoMovesAt) return [];
      // Its owner's death stops it. The user's ends the run on this tick, which has always kept its last step.
      if (!owner.actor.alive && owner.id !== PLAYER_ACTOR_ID) return [];
      return moveTornado(npc, owner.position);
    }

    if (npc.npcTypeId === VERZIK_MATOMENOS_NPC_ID) return this.phaseTwo.moveMatomenos(npc, ctx);
    if (isVerzikNylocas(npc)) {
      this.chooseNylocasTarget(npc, ctx);
      return moveVerzikNylocas(npc, ctx.tick, this.nylocasTargetTile(npc, ctx));
    }
    return [];
  }

  /** A random player as it sets off, drawn again on its next tick, and then kept, even once they have died. */
  private chooseNylocasTarget(npc: NpcActor, ctx: EncounterContext): void {
    const age = ctx.tick - (npc.spawnTick ?? 0);
    if (age < VERZIK_NYLOCAS_APPROACH_DELAY) return;
    if (age > VERZIK_NYLOCAS_APPROACH_DELAY + 1 && this.nylocasTargets.has(npc.id)) return;
    this.nylocasTargets.set(npc.id, pickPlayer(livingPlayers(ctx), ctx.rollCombat ?? (() => 0)).id);
  }

  private nylocasTargetTile(npc: NpcActor, ctx: EncounterContext): Coordinate {
    const targetId = this.nylocasTargets.get(npc.id);
    return (targetId === undefined ? undefined : this.playerIn(targetId, ctx)?.position) ?? ctx.playerPos;
  }

  /** The character `id`, dead or alive, where this band sees it. */
  private playerIn(id: ActorId, ctx: EncounterContext): VerzikPlayer | undefined {
    const member = ctx.party.find((candidate) => candidate.id === id);
    if (member) return member;
    const actor = ctx.world.getPlayerById(id);
    return actor ? { id, actor, position: actor.position } : undefined;
  }

  private tornadoOwner(tornado: NpcActor, ctx: EncounterContext): VerzikPlayer | undefined {
    const owner = ctx.world.getPlayers().find(({ id }) => verzikTornadoId(id) === tornado.id);
    return owner && this.playerIn(owner.id, ctx);
  }

  /**
   * Whom she chases this tick: someone at random to begin with, and then the same player until they die or keep out of
   * her melee reach ({@link noteTankReach}), when it is one of the others. With {@link VERZIK_TARGETS_USER_KEY} on it
   * is the user for as long as they live.
   */
  private updateTank(ctx: EncounterContext, mechanics: Readonly<Partial<MechanicsConfig>>): ActorId {
    if (verzikTargetsUser(mechanics) && this.playerIn(PLAYER_ACTOR_ID, ctx)?.actor.alive) {
      this.tank = PLAYER_ACTOR_ID;
      return this.tank;
    }
    const tank = this.tank === null ? undefined : this.playerIn(this.tank, ctx);
    const forgotten = !tank || (this.players.ticksDead(tank, ctx.tick) ?? 0) >= DEAD_FORGOTTEN_TICKS;
    if (tank && !forgotten && this.tankMissedTicks < TANK_PATIENCE) return tank.id;
    this.tankMissedTicks = 0;
    const others = livingPlayers(ctx).filter(({ id }) => id !== this.tank);
    if (others.length > 0) this.tank = pickPlayer(others, ctx.rollCombat ?? (() => 0)).id;
    return this.tank ?? PLAYER_ACTOR_ID;
  }

  /**
   * Counts the ticks her tank has been out of reach, after her step: reach is cardinal contact, so under her is out of
   * it. Her specials, which hold her still, do not count, and nor does any tick the setting keeps her on the user.
   */
  private noteTankReach(boss: NpcActor, ctx: EncounterContext, mechanics: Readonly<Partial<MechanicsConfig>>): void {
    const tank = this.tank === null ? undefined : this.playerIn(this.tank, ctx);
    if (!tank) return;
    const held =
      (verzikTargetsUser(mechanics) && tank.id === PLAYER_ACTOR_ID) ||
      this.webWalk !== null ||
      (this.webStart !== null && ctx.tick < this.webStart + WEB_SPIN) ||
      (this.yellow !== null && ctx.tick < this.yellow.impactTick);
    this.tankMissedTicks = held || footprintDistance(boss, tank.position) === 1 ? 0 : this.tankMissedTicks + 1;
  }

  processNpcTick(npc: NpcActor, ctx: EncounterContext, mechanics: Partial<MechanicsConfig>): EncounterTickResult {
    if (npc.id === VERZIK_ACTOR_ID) {
      if (this.phaseTwoEndedAt !== null) return NO_DAMAGE;
      const practiceTurn =
        this.start === 'phase-two-combat' && this.partnerSlots.length === 0 && !this.openingWaveUsed
          ? this.openingPurpleTurn
          : undefined;
      this.phaseTwo.processNpcTick(npc, ctx, {
        practicePurpleTick:
          practiceTurn === undefined ? undefined : PHASE_TWO_OPENING_DELAY + (practiceTurn - 1) * PHASE_TWO_INTERVAL,
        castsPurple: mechanics[VERZIK_PURPLE_NYLOCAS_KEY] !== false,
        summonCombatNylo: () => this.summonNylocas(ctx),
      });
      this.phaseTwo.resolveAthanatosTransfer(npc, ctx);
      return NO_DAMAGE;
    }
    if (npc.id !== VERZIK_PHASE_THREE_ID) {
      if (!isVerzikNylocas(npc)) return NO_DAMAGE;
      // New fuses need the current boss alive, read now: her kill can land earlier in this NPC band,
      // before the defeat is delivered. Phase 2's adds leave with her, so only Phase 3 is live here.
      const boss = ctx.world.getNpc(VERZIK_PHASE_THREE_ID) ?? ctx.world.getNpc(VERZIK_ACTOR_ID);
      return advanceVerzikNylocas(
        npc,
        ctx,
        this.nylocasTargetTile(npc, ctx),
        livingPlayers(ctx),
        this.raidScale,
        boss?.alive === true,
      );
    }
    if (this.yellow !== null && ctx.tick >= this.yellow.recoverTick) this.yellow = null;
    if (this.webStart !== null && ctx.tick >= this.webStart + WEB_DURATION) this.webStart = null;
    this.noteTankReach(npc, ctx, mechanics);
    if (ctx.tick < npc.combat.nextActionTick) return NO_DAMAGE;

    if (this.basics === BASICS_BETWEEN_SPECIALS) {
      const special = this.dueSpecial(mechanics);
      if (special === 'webs') {
        const atCenter = chebyshevDistance(npc.position, VERZIK_WEB_ANCHOR) === 0;
        if (!atCenter || this.webWalk?.tick === ctx.tick || ctx.npcMovements?.get(npc.id)?.moved) {
          // P:t250–251 and Wiki Sticky webs. Attack clicks drop on the walk. Once she reaches center,
          // the attack gate expires before the next tick's input so a fresh click can hit at spin start.
          npc.attackBlockedUntilTick = atCenter ? ctx.tick + 1 : Number.POSITIVE_INFINITY;
          npc.attackBlockedMessage = undefined;
          return NO_DAMAGE;
        }
      }
      this.basics = 0;
      this.nextSpecial = (this.nextSpecial + 1) % SPECIALS.length;
      switch (special) {
        case 'nylocas':
          this.summonNylocas(ctx);
          return this.basicAttack(npc, ctx);
        case 'webs':
          npc.facing = this.webWalk?.spinFacing ?? npc.facing;
          npc.attackBlockedUntilTick = undefined;
          this.webWalk = null;
          this.webStart = ctx.tick;
          this.webSpins++;
          npc.combat.nextActionTick = ctx.tick + WEB_DURATION;
          this.webTarget = null;
          this.pushPlayersOutOfWebFootprint(npc, ctx);
          emitVerzikCue(ctx, npc, 'web');
          return NO_DAMAGE;
        case 'yellows':
          this.startYellows(npc, ctx);
          return NO_DAMAGE;
        case 'green':
          return this.throwGreenBall(npc, ctx);
        case null:
          // P3 Specials off: a basic in the special's slot. The rotation still advances, so switching
          // back on takes up the next special after four basics.
          return this.basicAttack(npc, ctx);
      }
    }

    this.basics++;
    return this.basicAttack(npc, ctx);
  }

  onNpcDefeated(defeat: EncounterNpcDefeat, ctx: EncounterContext, ownership: EncounterCompletionOwnership): void {
    // A phase jump on the tick of a scripted kill replaces the actors, reusing the boss IDs, before
    // the engine delivers the defeat. Only a defeat of the life still in the world ends anything.
    const defeated = ctx.world.getNpc(defeat.npcId);
    if (defeated?.death?.killTick !== defeat.tick) return;
    this.webs.delete(defeat.npcId);
    this.releaseFromWebs(ctx, (web) => web === defeat.npcId);
    if (this.usesPhaseTwoCombat) this.phaseTwo.onAddDefeated(defeat.npcId);
    if (defeat.npcId === VERZIK_ACTOR_ID && this.usesPhaseTwoCombat) {
      this.phaseTwoEndedAt = defeat.tick;
      this.phaseTwo.onBossDefeated(ctx, defeat.tick);
      for (const npc of ctx.world.getNpcs()) {
        if (isVerzikNylocas(npc)) ctx.despawnNpc(npc.id);
      }
      return;
    }
    if (defeat.npcId !== VERZIK_PHASE_THREE_ID) return;
    // verzik-normal.txt t2786–2789: a Nylocas already exploding finishes its clip and goes at its
    // usual +3, and one already dying finishes its death clip. One still chasing keeps going until
    // her bat (processPostTick). One whose fuse is lit but has not yet blown goes with her, as before:
    // the recordings have no such case.
    for (const npc of ctx.world.getNpcs()) {
      if (
        isVerzikNylocas(npc) &&
        npc.alive &&
        npc.state.explodesAt !== null &&
        !isVerzikNylocasExploding(npc, defeat.tick)
      ) {
        ctx.despawnNpc(npc.id);
      }
    }
    this.yellow = null;
    this.greenBall = null;
    const boss = ctx.world.getNpc(defeat.npcId);
    // Her last step holds the bat back, anchor or not: the four packet captures fit
    // max(death + 2, last step + 5) exactly, and Blert.io's 200 Normal Mode clears support last
    // step + 5 as a floor (its HP readings are estimates, so they do not pin the death tick).
    const lastStep = defeated.lastStepTick;
    const morphTick = Math.max(
      defeat.tick + VERZIK_DEATH_MORPH_AFTER_DEATH_TICKS,
      lastStep === undefined ? Number.NEGATIVE_INFINITY : lastStep + VERZIK_DEATH_MORPH_AFTER_STEP_TICKS,
    );
    if (boss) {
      const [x, y] = boss.position;
      ctx.tickEvents.emit({ type: VERZIK_DEATH_SOUND_EVENT, position: [x, y] });
      this.deathMorph = { tick: morphTick, tile: [x + 2, y + 2], facing: boss.facing };
    }
    if (ownership === 'encounter-owned') {
      this.outcome = {
        phase: 'resolving',
        decisiveTick: defeat.tick,
        completionTick: morphTick + VERZIK_DEATH_FORM_TICKS,
        primaryActorId: VERZIK_PHASE_THREE_ID,
        // A run that fought Phase 2 counts its damage on both forms; the adds never count.
        completionActorIds: this.usesPhaseTwoCombat
          ? [VERZIK_ACTOR_ID, VERZIK_PHASE_THREE_ID]
          : [VERZIK_PHASE_THREE_ID],
      };
    }
  }

  processPostTick(ctx: EncounterContext): EnvironmentalDamage[] {
    this.players.noteDeaths(ctx.world, ctx.tick);
    if (this.start === 'phase-two-entry') advancePhaseTwoOpening(ctx, this.raidScale);
    if (this.usesPhaseTwoCombat && !ctx.world.getNpc(VERZIK_PHASE_THREE_ID)) this.phaseTwo.processPostTick(ctx);
    if (this.webs.size > 0 && ctx.world.getNpc(VERZIK_PHASE_THREE_ID)?.alive) {
      // C:t410 leaves a tile on the landing tick. A:t399 enters an older web and is bound.
      this.bindPlayersOnWebs(ctx);
    }
    if (this.yellow?.impactTick === ctx.tick + 1) {
      // The Wiki shows a late tick-eat while the bolt is over the player.
      // Model the cap before input on the landing tick. Pool cover is checked at impact.
      // https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Power_blast_(yellows)
      for (const { id, vitals } of ctx.world.getPlayers()) this.players.of(id).blastHpCap = vitals.hp;
    }
    if (this.phaseTwoEndedAt !== null && ctx.tick === this.phaseTwoEndedAt + PHASE_TWO_DEATH_TICKS) {
      ctx.despawnNpc(VERZIK_ACTOR_ID);
      ctx.spawnNpc({
        ...createVerzikNpc({
          id: VERZIK_TRANSITION_ID,
          npcTypeId: VERZIK_TRANSITION_NPC_ID,
          position: VERZIK_PHASE_THREE_POSITION,
          size: VERZIK_PHASE_THREE_SIZE,
          hp: 1,
          tick: ctx.tick,
        }),
        untargetable: true,
      });
    } else if (this.phaseTwoEndedAt !== null && ctx.tick === this.phaseTwoEndedAt + PHASE_THREE_TRANSITION_TICKS) {
      ctx.despawnNpc(VERZIK_TRANSITION_ID);
      ctx.spawnNpc(this.createPhaseThreeBoss('phase-three', ctx.tick));
      // A:t308 and B:t205 place the taunt on the active Phase 3 actor's spawn tick.
      emitVerzikDialogue(ctx.tickEvents, VERZIK_PHASE_THREE_ID, 'Behold my true nature!');
      this.phaseTwoEndedAt = null;
      this.phaseTwo.reset(this.raidScale);
    }
    for (const { id } of ctx.world.getPlayers()) {
      const player = this.players.of(id);
      if (player.tornadoHeal === 0) continue;
      applyNpcHealing(ctx.world.getNpc(VERZIK_PHASE_THREE_ID), player.tornadoHeal, ctx.tickEvents);
      player.tornadoHeal = 0;
    }
    if (this.deathMorph?.tick === ctx.tick) {
      const { tile, facing } = this.deathMorph;
      // G:t427 lands a pending bolt on the morph tick. The next one at t428
      // has no splat. Tornadoes also leave on the morph tick in A, B, G and J.
      ctx.world.removePendingHitsBySource(VERZIK_PHASE_THREE_ID);
      for (const npc of ctx.world.getNpcs()) {
        if (npc.npcTypeId === VERZIK_TORNADO_NPC_ID) ctx.despawnNpc(npc.id);
      }
      ctx.despawnNpc(VERZIK_PHASE_THREE_ID);
      for (const npc of ctx.world.getNpcs()) {
        if (isVerzikNylocas(npc)) dismissVerzikNylocas(npc, ctx.tick);
      }
      ctx.spawnNpc({
        ...createVerzikNpc({
          id: VERZIK_DEATH_FORM_ID,
          npcTypeId: VERZIK_DEATH_FORM_NPC_ID,
          position: tile,
          size: 3,
          hp: 1,
          tick: ctx.tick,
        }),
        facing,
        untargetable: true,
        blocksNpcMovement: false,
        despawnTick: ctx.tick + VERZIK_DEATH_FORM_TICKS,
      });
      this.deathMorph = null;
    }
    const deathForm = ctx.world.getNpc(VERZIK_DEATH_FORM_ID);
    if (deathForm?.despawnTick === ctx.tick) {
      // C:t593–601 retains the last volley as well as landed webs until they
      // expire or the death form leaves. F:t557–563 has only landed webs left.
      this.webFlights = [];
      for (const id of this.webs.keys()) ctx.despawnNpc(id);
      this.webs.clear();
      this.releaseFromWebs(ctx, () => true);
      ctx.despawnNpc(deathForm.id);
    }
    if (this.outcome.phase === 'resolving' && ctx.tick >= this.outcome.completionTick) {
      this.outcome = { ...this.outcome, phase: 'victory' };
    }
    return [];
  }

  /** Her footprint while the web spin locks it (anchored at `VERZIK_WEB_ANCHOR`), through +29. */
  private spinFootprint(tick: number, world: EncounterContext['world']): typeof WEB_FOOTPRINT | undefined {
    return this.webStart !== null && tick < this.webStart + WEB_SPIN && world.getNpc(VERZIK_PHASE_THREE_ID)?.alive
      ? WEB_FOOTPRINT
      : undefined;
  }

  /**
   * Her footprint on spin +0 during her own turn, before `processNpcTick` starts the spin and sets
   * `webStart`: the web walk began on an earlier tick, she stands on the anchor so she takes no step,
   * and her action is due, which is exactly when that turn starts the spin. It holds only before her
   * step this tick, so it stays out of `spinFootprint`: the player's path reads that after the NPC
   * turns, and on the tick she arrives at the anchor this test would already pass there, locking the
   * player a tick before the spin.
   */
  private spinStartingFootprint(ctx: EncounterContext): typeof WEB_FOOTPRINT | undefined {
    const boss = ctx.world.getNpc(VERZIK_PHASE_THREE_ID);
    return this.webWalk !== null &&
      this.webWalk.tick !== ctx.tick &&
      boss?.alive &&
      chebyshevDistance(boss.position, VERZIK_WEB_ANCHOR) === 0 &&
      ctx.tick >= boss.combat.nextActionTick
      ? WEB_FOOTPRINT
      : undefined;
  }

  private spawnTornado(owner: EncounterPartyMember, ctx: EncounterContext, respawn: boolean): void {
    // First spawns move at +1. Replacements wait through +1 and move at +2 (B:t374–376).
    const state = this.players.of(owner.id);
    state.tornadoMovesAt = ctx.tick + (respawn ? TORNADO_FIRST_STEP.respawn : TORNADO_FIRST_STEP.opening);
    state.tornadoRespawnAt = null;
    // Blert S4:t1108 and H12:t1238 extend the opening range to eight tiles from the
    // pre-move tile. Group captures put replacement spawns three to five tiles away. The uniform draw
    // is a known approximation: Blert.io's Normal Mode openings rarely reach eight tiles (7/570) and
    // favor the owner's west (86.8%). See the open questions.
    // While the spin locks her footprint, no spawn lands in it (Blert.io: 0/151 first and 0/11
    // replacement Normal Mode spawns, against 138/472 and 25/142 outside the spin; the +30 end is
    // inferred from the lock).
    const minimum = respawn ? 3 : 2;
    const maximum = respawn ? 5 : 8;
    const playerTile = owner.position;
    const locked = this.spinFootprint(ctx.tick, ctx.world) ?? this.spinStartingFootprint(ctx);
    const candidates: Coordinate[] = [];
    for (let x = playerTile[0] - maximum; x <= playerTile[0] + maximum; x++) {
      for (let y = playerTile[1] - maximum; y <= playerTile[1] + maximum; y++) {
        if (chebyshevDistance([x, y], playerTile) < minimum || !isWalkableTile(x, y)) continue;
        if (locked && x >= locked.minX && x <= locked.maxX && y >= locked.minY && y <= locked.maxY) continue;
        candidates.push([x, y]);
      }
    }
    const position = candidates[Math.floor(owner.rollCombat() * candidates.length)] ?? playerTile;
    ctx.spawnNpc(createTornadoNpc(owner.id, position, ctx.tick));
  }

  private updateEnrage(boss: NpcActor, ctx: EncounterContext): void {
    const enrageStarts = !this.enraged && boss.vitals.hp <= enrageHp(boss.vitals.maxHp);
    if (enrageStarts) {
      this.enraged = true;
      boss.combat.attackSpeed = ENRAGE_INTERVAL;
      // A:t469 and B:t336 show the taunt on the first tornado's spawn tick.
      emitVerzikDialogue(ctx.tickEvents, boss.id, "I'm not finished with you just yet!");
      // An action already due goes ahead on the enrage tick (Blert.io, 20/20 including H:t313 and
      // J:t310 at the end of web recovery). Otherwise a mobile Verzik restarts on the five-tick timer,
      // including during yellow recovery once she can move (13/13). The yellow charge and the web walk
      // and spin keep their scheduled recovery. See the facts spec, Tornadoes.
      const immobile =
        (this.yellow !== null && ctx.tick < this.yellow.impactTick) ||
        this.webWalk !== null ||
        (this.webStart !== null && ctx.tick < this.webStart + WEB_SPIN);
      if (!immobile && ctx.tick < boss.combat.nextActionTick) {
        boss.combat.nextActionTick = ctx.tick + ENRAGE_INTERVAL;
      }
    }
    for (const player of livingPlayers(ctx)) {
      const { tornadoRespawnAt } = this.players.of(player.id);
      const respawn = tornadoRespawnAt !== null && ctx.tick >= tornadoRespawnAt;
      if ((enrageStarts || respawn) && !ctx.world.getNpc(verzikTornadoId(player.id))) {
        this.spawnTornado(player, ctx, respawn);
      }
    }
  }

  /**
   * A basic is for everyone: a projectile of the one style at each player, or a melee, which only her tank's place
   * makes possible, at whoever is beside or under her.
   */
  private basicAttack(boss: NpcActor, ctx: EncounterContext): EncounterTickResult {
    const players = this.players.livingAndDying(ctx, DEAD_FORGOTTEN_TICKS - 1);
    if (!ctx.rollCombat || !players.some(({ actor }) => actor.alive)) return NO_DAMAGE;
    const tank = players.find(({ id }) => id === boss.combat.targetId);
    const roll = ctx.rollCombat();
    // The windup uses Verzik's updated footprint and the tank's tile before player movement: a late
    // step under or away from cardinal is still in reach, and so is a diagonal she ends cardinal
    // (E:t487, H:t318). Her step does not bring a player who was clear of her footprint as the turn
    // began into reach: every recorded melee had the tank touching the footprint before her move. A
    // turn that started with the player underneath has no melee option either, as for every NPC
    // (`canNpcAttack`), even when her step leaves them cardinal (tob-normal-mage-packet-data-1.txt
    // t2603–2604 casts magic there). One predicate for the style roll and the tracker's line.
    // The Blert set: the first P3 attack after all 465 natural transitions is never melee (244 range,
    // 221 magic), though 446 targets touched her; later eligible attacks melee 494 of 2,077 times.
    const opener = this.phaseThreeOpening === 'phase-three' && boss.combat.lastAttackTick === null;
    const meleeEligible =
      !opener &&
      tank?.actor.alive === true &&
      canMeleeTank(tank.position, { position: boss.previousPosition, size: boss.size }, boss);
    // The eligibility geometry above fits 238/238.
    const meleeChance = meleeEligible ? MELEE_CHANCE : 0;
    // Solo repeats the previous projectile style in 461/602 adjacent slots and
    // 60/83 after specials. A:t321–328 also carries the ranged preference across melee.
    const magicChance =
      this.previousProjectileStyle === 'magic' ? 0.75 : this.previousProjectileStyle === 'range' ? 0.25 : 0.5;
    const projectileRoll = (roll - meleeChance) / (1 - meleeChance);
    const style = roll < meleeChance ? 'melee' : projectileRoll < magicChance ? 'magic' : 'range';
    // The tank's hit comes first: it starts the attack, and the others' are further hits of it.
    const targets = [...players].sort((a, b) => Number(b === tank) - Number(a === tank));
    const shots =
      style === 'melee'
        ? []
        : targets.map((player) => ({ player, flight: projectileBasic(boss, style, player.position) }));
    const hits =
      style === 'melee'
        ? targets
            .filter(({ position }) => meleeHits(position, boss))
            .flatMap(({ id }) => this.basicHit(boss, id, MELEE_PLAN, ctx))
        : shots.flatMap(({ player, flight }) => {
            const flightTicks = Math.ceil(flight.endDelayCycles / 30);
            return this.basicHit(
              boss,
              player.id,
              {
                formulaStyle: style === 'magic' ? 'magic' : 'ranged',
                damageType: style,
                attackKind: style === 'magic' ? 'magic_water' : 'range_arrow',
                impactDelayTicks: flightTicks,
                // E:t364–369 and F:t315–319 show overhead changes on the splat
                // tick are too late. B:t325–330 shows a change one tick earlier.
                prayerCheckAt: { afterLaunchTicks: flightTicks - 1 },
                maxHit: this.enraged ? 34 : 33,
                // G:t422–427 shows a cast whose release and hit both outlive the death cue.
                sourceDeathPolicy: 'persist',
              },
              ctx,
            );
          });
    if (hits.length === 0) return NO_DAMAGE;
    // An eligible tank made the mistake whichever style she rolled: melee punishes it, a projectile was luck.
    if (meleeEligible) emitVerzikMistake(ctx.tickEvents, tank.id, style === 'melee' ? 'meleeTanked' : 'meleeChanced');
    if (style !== 'melee') this.previousProjectileStyle = style;
    faceTile(boss, targets[0].position);
    boss.combat.nextActionTick = ctx.tick + boss.combat.attackSpeed;
    boss.combat.lastAttackTick = ctx.tick;
    emitVerzikCue(ctx, boss, style, {
      projectiles: shots.map(({ player, flight }) => ({ ...flight, target: actorVisualTarget(player.actor) })),
      // 425 of 426 magic flights carry 1581 on the target at the projectile's end cycle.
      graphics:
        style === 'magic'
          ? shots.map(({ player, flight }) => ({
              spotAnimId: VERZIK_PHASE_THREE_SPOTS.magicImpact,
              target: { kind: 'attached' as const, actorId: player.id },
              delayCycles: flight.endDelayCycles,
              height: 0,
            }))
          : [],
    });
    return { environmentalDamages: [], npcAttacks: asOneNpcAttack(hits) };
  }

  /** One player's hit of a basic, with rolls of their own; none for someone who has died, whose projectile hits nobody. */
  private basicHit(
    boss: NpcActor,
    playerId: ActorId,
    plan: AttackPlan,
    { party }: EncounterContext,
  ): readonly NpcAttackRequest[] {
    const player = party.find(({ id }) => id === playerId);
    if (!player?.actor.alive) return [];
    const attack = resolveAttackRequest({ attacker: boss, target: player.actor, random: player.rollCombat, plan });
    if (!attack) return [];
    const prayerReduction =
      plan === MELEE_PLAN ? ({ type: 'bypass' } as const) : ({ type: 'reduce', value: 0.5 } as const);
    return [{ ...attack, prayerReduction }];
  }

  private startYellows(boss: NpcActor, ctx: EncounterContext): void {
    // They hold her from this very tick, and she goes on with the same tank after them (facts spec, Her tank).
    this.tankMissedTicks = 0;
    // A player who has just died still gets a pool (facts spec, Webs and yellow pools).
    const players = this.players.livingAndDying(ctx);
    // All 40 A–P pool placements are at least two tiles from the footprint and the nearest player
    // at windup, though Blert.io has a few closer ones. The model draws from that part of the floor.
    const { minX, maxX, minY, maxY } = getArenaBounds() ?? VERZIK_ROOM;
    const candidates: Coordinate[] = [];
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        const tile: Coordinate = [x, y];
        if (
          isWalkableTile(x, y) &&
          chebyshevDistanceToRect(x, y, ...boss.position, boss.size) >= 2 &&
          players.every(({ position }) => chebyshevDistance(position, tile) >= 2)
        ) {
          candidates.push(tile);
        }
      }
    }
    const tiles = players.map(({ position }) => {
      const [tile] = candidates.splice(Math.floor((ctx.rollCombat?.() ?? 0) * candidates.length), 1);
      return tile ?? position;
    });
    this.yellow = { tiles, impactTick: ctx.tick + YELLOW_IMPACT, recoverTick: ctx.tick + YELLOW_RECOVERY };
    // J:t332–333 drops an attack during the charge. D:t520–521 swings on the blast tick and hits at +1.
    boss.attackBlockedUntilTick = this.yellow.impactTick;
    // verzik-normal.txt t2681 refuses an attack during the charge with this message. The web walk's
    // block drops attacks silently.
    boss.attackBlockedMessage = YELLOW_IMMUNE_MESSAGE;
    boss.combat.nextActionTick = this.yellow.recoverTick;
    emitVerzikCue(ctx, boss, 'yellow', {
      graphics: tiles.flatMap((position) =>
        [0, 60, 150, 240, 330].map((delayCycles) => ({
          spotAnimId: VERZIK_PHASE_THREE_SPOTS.pool,
          target: { kind: 'tile' as const, position },
          delayCycles,
          height: 0,
        })),
      ),
      projectiles: players.map(({ actor }) => ({
        spotAnimId: VERZIK_PHASE_THREE_SPOTS.yellow,
        sourcePosition: npcProjectileSource({ position: boss.previousPosition, size: boss.size }),
        target: actorVisualTarget(actor),
        startDelayCycles: 261,
        endDelayCycles: 405,
        startHeight: 1000,
        endHeight: 120,
        slope: 50,
        startOffset: 0,
      })),
    });
  }

  /** The green ball at one player, whoever she is tanked by and still faces. */
  private throwGreenBall(boss: NpcActor, ctx: EncounterContext): EncounterTickResult {
    const recipient = pickPlayer(livingPlayers(ctx), ctx.rollCombat ?? (() => 0));
    const tank = boss.combat.targetId === null ? undefined : this.playerIn(boss.combat.targetId, ctx);
    faceTile(boss, (tank ?? recipient).position);
    boss.combat.nextActionTick = ctx.tick + GREEN_RECOVERY;
    emitChatLine(ctx, recipient.id, 'Verzik Vitur fires a powerful projectile in your direction...');
    emitVerzikCue(ctx, boss, 'range', {
      projectiles: [
        {
          spotAnimId: VERZIK_PHASE_THREE_SPOTS.green,
          sourcePosition: npcProjectileSource({ position: boss.previousPosition, size: boss.size }),
          target: actorVisualTarget(recipient.actor),
          startDelayCycles: 62,
          endDelayCycles: 242,
          startHeight: 400,
          endHeight: 120,
          slope: 20,
          startOffset: 100,
        },
      ],
    });
    this.greenBall = { recipientId: recipient.id, landTick: ctx.tick + GREEN_FLIGHT, passedBy: null, legs: 1 };
    return { environmentalDamages: [], npcAttacks: [greenBallHit(recipient, GREEN_FLIGHT)] };
  }

  /**
   * As the ball lands, it passes on if someone is close to its recipient, and its queued hit is withdrawn. Once it has
   * gone to as many players as are left, or with nobody close, that hit stands. On someone who has died it just ends.
   */
  private landGreenBall(ctx: EncounterContext, damage: EnvironmentalDamage[]): void {
    const ball = this.greenBall;
    if (ball?.landTick !== ctx.tick) return;
    this.greenBall = null;
    const recipient = ctx.party.find(({ id }) => id === ball.recipientId);
    if (!recipient?.actor.alive) return;
    const others = livingPlayers(ctx).filter(({ id }) => id !== recipient.id);
    const within = (range: number) =>
      others.filter(({ position }) => chebyshevDistance(position, recipient.position) <= range);
    const near = within(GREEN_PASS_RANGE);
    if (near.length === 0 || ball.legs > others.length || !ctx.rollCombat || !ctx.queueNpcHit) return;

    const { pendingHits } = ctx.world;
    // Nothing else of hers is typeless.
    const queued = pendingHits.findIndex(
      ({ sourceId, attackKind }) => sourceId === VERZIK_PHASE_THREE_ID && attackKind === 'typeless',
    );
    if (queued >= 0) pendingHits.splice(queued, 1);
    const hit = resolveDamage(GREEN_PASS_DAMAGE, ctx.rollCombat);
    for (const { id } of [recipient, ...within(GREEN_SPLASH_RANGE)]) {
      damage.push({ targetId: id, source: 'Verzik green ball', attackType: 'typeless', baseDamage: hit });
    }
    emitPlayerGraphic(ctx, recipient.id, VERZIK_PHASE_THREE_SPOTS.greenPass, 100);

    // Back to whoever passed it only when nobody else is near.
    const onward = near.filter(({ id }) => id !== ball.passedBy);
    const next = pickPlayer(onward.length > 0 ? onward : near, ctx.rollCombat);
    emitEncounterVisual(ctx.tickEvents, {
      animations: [],
      graphics: [],
      projectiles: [
        {
          spotAnimId: VERZIK_PHASE_THREE_SPOTS.green,
          sourcePosition: [recipient.position[0] + 0.5, recipient.position[1] + 0.5],
          target: actorVisualTarget(next.actor),
          startDelayCycles: 0,
          endDelayCycles: 205,
          startHeight: 100,
          endHeight: 100,
          slope: 50,
          startOffset: 0,
        },
      ],
    });
    ctx.queueNpcHit(greenBallHit(next, GREEN_PASS_FLIGHT));
    this.greenBall = {
      recipientId: next.id,
      landTick: ctx.tick + GREEN_PASS_FLIGHT,
      passedBy: recipient.id,
      legs: ball.legs + 1,
    };
  }

  private pushPlayersOutOfWebFootprint(boss: NpcActor, ctx: EncounterContext): void {
    const half = Math.floor(boss.size / 2);
    const centerX = boss.position[0] + half;
    const centerY = boss.position[1] + half;
    for (const { actor, position, forceMove } of ctx.party) {
      if (!actor.alive || footprintDistance(boss, position) !== 0) continue;
      const dx = position[0] - centerX;
      const dy = position[1] - centerY;
      // C:t395 places the player just beyond the middle of the south edge.
      // F:t342 and H:t273 choose the horizontal edge on a tie.
      const to: Coordinate =
        dx !== 0 && Math.abs(dx) >= Math.abs(dy)
          ? [centerX + Math.sign(dx) * (half + 1), centerY]
          : [centerX, centerY + (Math.sign(dy) || -1) * (half + 1)];
      forceMove(to, { sequenceId: VERZIK_WEB_PUSH_SEQ_ID });
    }
  }

  private throwWeb(boss: NpcActor, ctx: EncounterContext, openingSide?: -1 | 1): void {
    const roll = ctx.rollCombat;
    if (!roll) return;
    const sourcePosition = npcProjectileSource(boss);
    const center: Coordinate = [Math.floor(sourcePosition[0]), Math.floor(sourcePosition[1])];
    const candidates: Coordinate[] = [];
    if (openingSide !== undefined) {
      // B:t281 and O:t265 bound the far wall placements. Sample the same
      // band on either side of the room without assuming exact tile weights.
      for (let offset = 9; offset <= 14; offset++) {
        const x = center[0] + openingSide * offset;
        for (let y = center[1] - 6; y <= center[1] + 5; y++) {
          if (isWalkableTile(x, y)) candidates.push([x, y]);
        }
      }
    } else {
      const living = livingPlayers(ctx);
      const target = living.find(({ id }) => id === this.webTarget) ?? pickPlayer(living, roll);
      const [playerX, playerY] = target.position;
      // Ordinary volleys target the [−3,+2] square around one player's pre-move tile, outside her
      // footprint (Hard Mode 243/243 shots). It always holds at least nine tiles on the room floor.
      for (let x = playerX - 3; x <= playerX + 2; x++) {
        for (let y = playerY - 3; y <= playerY + 2; y++) {
          if (isWalkableTile(x, y) && footprintDistance(boss, [x, y]) > 0) candidates.push([x, y]);
        }
      }
    }
    const projectiles = [];
    for (let shot = 0; shot < 3 && candidates.length > 0; shot++) {
      const [tile] = candidates.splice(Math.floor(roll() * candidates.length), 1);
      const flightTicks = Math.floor(chebyshevDistance(center, tile) / 2);
      this.webFlights.push({ tile, landTick: ctx.tick + flightTicks });
      projectiles.push({
        spotAnimId: VERZIK_PHASE_THREE_SPOTS.web,
        sourcePosition,
        target: { kind: 'tile' as const, position: tile },
        startDelayCycles: webLaunchDelay(ctx.tick, shot),
        endDelayCycles: 30 * flightTicks,
        startHeight: 350,
        endHeight: 0,
        slope: 15,
        startOffset: 0,
      });
    }
    emitEncounterVisual(ctx.tickEvents, { animations: [], graphics: [], projectiles });
  }

  private resolveWebs(ctx: EncounterContext, damage: EnvironmentalDamage[]): void {
    for (const [index, flight] of this.webFlights.entries()) {
      if (flight.landTick !== ctx.tick) continue;
      const id = `verzik-web-${ctx.tick}-${index}`;
      // B:t285–299 shows an undamaged web's lifetime after it reaches the target tile.
      // B:t287/288–301 and all other overlaps share the deadline of the first web on the tile.
      let expiresTick = ctx.tick + WEB_LIFETIME;
      for (const web of this.webs.values()) {
        if (web.expiresTick > ctx.tick && chebyshevDistance(web.tile, flight.tile) === 0) {
          expiresTick = web.expiresTick;
          break;
        }
      }
      this.webs.set(id, { tile: flight.tile, expiresTick });
      ctx.spawnNpc({
        ...createVerzikNpc({
          id,
          npcTypeId: VERZIK_WEB_NPC_ID,
          position: flight.tile,
          size: 1,
          hp: verzikWebHp(this.raidScale),
          tick: ctx.tick,
        }),
        archetypeId: 'Web',
        formulaStats: structuredClone(VERZIK_WEB_STATS),
        blocksNpcMovement: false,
      });
    }
    this.webFlights = this.webFlights.filter(({ landTick }) => landTick > ctx.tick);
    for (const [id, web] of this.webs) {
      if (ctx.tick < web.expiresTick) continue;
      const npc = ctx.world.getNpc(id);
      ctx.despawnNpc(id);
      this.webs.delete(id);
      for (const { id: playerId, actor, rollCombat } of ctx.party) {
        const player = this.players.of(playerId);
        if (player.boundWeb !== id) continue;
        player.boundWeb = null;
        if (!actor.alive || !npc?.alive) continue;
        if (actor.equipment.boots === ARANEA_BOOTS && ctx.tick >= player.araneaWebReadyAt) {
          player.araneaWebReadyAt = ctx.tick + ARANEA_WEB_COOLDOWN;
          // https://oldschool.runescape.wiki/w/Aranea_boots?oldid=15192520
          emitChatLine(ctx, playerId, ARANEA_MESSAGE);
          continue;
        }
        // E:t423–428 takes 26 from a half-health web. Use proportional damage
        // as the solo policy; the Normal Mode scaling formula is unmeasured.
        const rolledDamage = resolveDamage(WEB_SNAP_DAMAGE, rollCombat);
        damage.push({
          targetId: playerId,
          source: 'Verzik webs',
          attackType: 'typeless',
          baseDamage: Math.floor((rolledDamage * npc.vitals.hp) / npc.vitals.maxHp),
        });
      }
    }
  }

  private bindPlayersOnWebs(ctx: EncounterContext): void {
    for (const { id: playerId, actor, position, bindMovementUntil } of ctx.party) {
      const player = this.players.of(playerId);
      if (player.boundWeb !== null || !actor.alive) continue;
      for (const [id, web] of this.webs) {
        if (chebyshevDistance(web.tile, position) !== 0 || !ctx.world.getNpc(id)?.alive) continue;
        player.boundWeb = id;
        bindMovementUntil(web.expiresTick);
        emitVerzikMistake(ctx.tickEvents, playerId, 'web');
        break;
      }
    }
  }

  /** Frees everyone whose web is `gone`. */
  private releaseFromWebs(ctx: EncounterContext, gone: (web: string) => boolean): void {
    for (const { id, releaseMovementBind } of ctx.party) {
      const player = this.players.of(id);
      if (player.boundWeb === null || !gone(player.boundWeb)) continue;
      player.boundWeb = null;
      releaseMovementBind();
    }
  }

  /** One to as many as there are players, evenly, each of a random kind and on a tile of its own. */
  private summonNylocas(ctx: EncounterContext): void {
    const roll = ctx.rollCombat ?? (() => 0);
    const living = livingPlayers(ctx).length;
    const practice =
      living === 1 && this.start === 'phase-two-combat' && !this.openingWaveUsed ? this.openingWave : undefined;
    this.openingWaveUsed = true;
    const count = living === 1 ? 1 : 1 + Math.floor(roll() * living);
    const tiles = practice?.tiles ?? this.nylocasTiles(count, ctx, roll);
    for (const [index, position] of tiles.entries()) {
      const variant = VERZIK_NYLOCAS[Math.floor(roll() * VERZIK_NYLOCAS.length)];
      const id = `verzik-nylo-${ctx.tick}${index === 0 ? '' : `-${index + 1}`}`;
      ctx.spawnNpc(createVerzikNylocas({ id, variant, position, tick: ctx.tick, raidScale: this.raidScale }));
    }
  }

  private nylocasTiles(count: number, ctx: EncounterContext, roll: () => number): readonly Coordinate[] {
    const waves = VERZIK_NYLO_WAVES.get(count);
    if (waves) {
      let left = roll() * waves.reduce((total, { weight }) => total + weight, 0);
      for (const { weight, tiles } of waves) {
        left -= weight;
        if (left < 0) return tiles;
      }
    }
    // An empirical solo rule (Blert.io): Phase 3 summons go north-east while her footprint, after her
    // step, is within two tiles of the north anchor tile (4/4), and north otherwise (93/93). Phase 2's
    // fixed footprint is three tiles away, so its summons stay north (169/169). A lone one in a team follows
    // it too. Normal Mode only; not generalised to Hard Mode.
    const boss = ctx.world.getNpc(VERZIK_PHASE_THREE_ID);
    const nearNorth =
      boss?.alive === true && chebyshevDistanceToRect(...VERZIK_LONE_NYLO_SPAWN, ...boss.position, boss.size) <= 2;
    return [nearNorth ? VERZIK_LONE_NYLO_FALLBACK_SPAWN : VERZIK_LONE_NYLO_SPAWN];
  }
}
