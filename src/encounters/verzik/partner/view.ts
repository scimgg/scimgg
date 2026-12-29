import type { ActorId } from '../../../core/actors/types';
import { exactBearing } from '../../../core/coordinates';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { LOOK_AHEAD_TICKS } from '../../../core/partners/movement';
import type { ObservedAttack, PartnerObservation, PartnerTick } from '../../../core/partners/observation';
import { type PartnerView, sameTile, type Tile } from '../../../core/partners/view';
import { PLAYER_ACTOR_ID } from '../../../core/players/playerIds';
import { createVerzikNpc, footprintDistance } from '../../../npcs/verzik/actors';
import {
  touchesVerzikNylocas,
  VERZIK_NYLOCAS_APPROACH_DELAY,
  VERZIK_NYLOCAS_FUSE_AGE,
  VERZIK_NYLOCAS_FUSE_TICKS,
  VERZIK_NYLOCAS_TIMEOUT_AGE,
} from '../../../npcs/verzik/nylocas';
import {
  VERZIK_ACTOR_ID,
  VERZIK_ATHANATOS_NPC_ID,
  VERZIK_MATOMENOS_NPC_ID,
  VERZIK_NYLOCAS,
  VERZIK_PHASE_THREE_ID,
  VERZIK_PHASE_THREE_POSITION,
  VERZIK_PHASE_THREE_SIZE,
  VERZIK_PHASE_THREE_SPOTS,
  VERZIK_PHASE_TWO_SPOTS,
  VERZIK_TORNADO_NPC_ID,
  VERZIK_URNBOMB_PROJECTILE_ID,
  VERZIK_WEB_ANCHOR,
  VERZIK_WEB_NPC_ID,
} from '../constants';
import { faceTile } from '../cues';
import {
  BASIC_INTERVAL,
  BASICS_BETWEEN_SPECIALS,
  ENRAGE_INTERVAL,
  GREEN_FLIGHT,
  GREEN_PASS_FLIGHT,
  GREEN_RECOVERY,
  PHASE_TWO_INTERVAL,
  PHASE_TWO_OPENING_DELAY,
  RED_HEALING_END_OFFSET,
  RED_INTERVAL,
  RED_RECOVERY,
  SPECIALS,
  TORNADO_FIRST_STEP,
  WEB_DURATION,
  WEB_LIFETIME,
  WEB_SPIN,
  YELLOW_IMPACT,
  YELLOW_RECOVERY,
} from '../hazards';
import { phaseThreeOpeningDelay } from '../phaseThree';
import { VERZIK_P3_SPECIALS_KEY, verzikTargetsUser } from '../VerzikEncounter';
import { type Place, placesFor, poolsFor, redsFor, type Side, sideOf } from './formation';
import {
  at,
  type Chaser,
  type Creature,
  distance,
  NYLOCAS_SIZE,
  type NylocasSeen,
  nylocasStep,
  tornadoStep,
  verzikStep,
} from './steps';

/** A turn of hers, as its animation and what leaves her show it. */
export type VerzikAction =
  | 'bounce'
  | 'reds'
  | 'urns'
  | 'lightning'
  | 'purple'
  | 'blood'
  | 'melee'
  | 'magic'
  | 'range'
  | 'webs'
  | 'yellows'
  | 'green';
export type BasicStyle = 'magic' | 'range';

/** What one tick of the fight shows, or a practiced player knows of every one. */
export interface VerzikFacts {
  /** The form she fights in, null between them and once she is dead. */
  readonly form: 2 | 3 | null;
  /** Her health bar is at the Reds, or has been: they go by the bar over her head. */
  readonly redsBegun: boolean;
  readonly tile: Tile | null;
  readonly facing: number;
  readonly action: VerzikAction | null;
  /** Tiles something just left for, and when it gets there. */
  readonly urns: readonly { readonly tile: Tile; readonly lands: number }[];
  readonly purples: readonly { readonly tile: Tile; readonly lands: number }[];
  readonly thrownWebs: readonly { readonly tile: Tile; readonly lands: number }[];
  /** The pools that just appeared. */
  readonly pools: readonly Tile[];
  /** The green ball as it leaves for somebody. */
  readonly ball: { readonly to: ActorId; readonly lands: number } | null;
  /** Her basic as it leaves for this character. */
  readonly shot: { readonly style: BasicStyle; readonly lands: number } | null;
  readonly webs: readonly Tile[];
  /** Everyone's tornado. That an id says whose it is, is the simulator's own bookkeeping: it is only used to tell them apart. */
  readonly tornadoes: readonly Creature[];
  readonly nylocas: readonly Creature[];
  readonly reds: readonly Creature[];
  readonly purple: Creature | null;
  /** The green glow of a poisoned Athanatos starts. */
  readonly poisoned: boolean;
  /** Health bars on the ticks they are drawn, something having hit: how full, 0 to 1. */
  readonly bars: Readonly<Record<ActorId, number>>;
  readonly settings: { readonly specials: boolean; readonly targetsUser: boolean; readonly raidScale: number };
  /** The tick of the last practice jump, which replaced the fight before everyone's eyes. */
  readonly jumpedOn: number | null;
}

const SHOTS: ReadonlyMap<number, BasicStyle> = new Map([
  [VERZIK_PHASE_THREE_SPOTS.magic, 'magic'],
  [VERZIK_PHASE_THREE_SPOTS.range, 'range'],
]);
const CASTS: ReadonlyMap<number, VerzikAction> = new Map([
  [VERZIK_URNBOMB_PROJECTILE_ID, 'urns'],
  [VERZIK_PHASE_TWO_SPOTS.lightning, 'lightning'],
  [VERZIK_PHASE_TWO_SPOTS.purple, 'purple'],
  [VERZIK_PHASE_TWO_SPOTS.blood, 'blood'],
  [VERZIK_PHASE_THREE_SPOTS.green, 'green'],
]);
const CLIPS: ReadonlyMap<string, VerzikAction> = new Map([
  ['bounce', 'bounce'],
  ['reds', 'reds'],
  ['melee', 'melee'],
  ['magic', 'magic'],
  ['range', 'range'],
  ['web', 'webs'],
  ['yellow', 'yellows'],
]);
const NYLOCAS_IDS: ReadonlySet<number> = new Set(VERZIK_NYLOCAS.map(({ npcTypeId }) => npcTypeId));
const inTicks = (cycles: number): number => Math.ceil(cycles / 30);

/**
 * Reads the fight for a partner. What it leaves out: whom she is fighting and her next attack, whom a Nylocas or a
 * tornado is after, everyone's hitpoints but the character's own, what a turn rolled before it shows, and how hard
 * anything will hit.
 */
export function verzikFacts({ state, events, self }: PartnerTick): VerzikFacts {
  const { encounter, mechanicsConfig, currentTick: tick } = state;
  if (encounter.kind !== 'verzik') throw new Error(`a Verzik partner cannot read '${encounter.kind}'`);
  const npcs = state.npcs.filter(({ alive, hidden }) => alive && hidden !== true);
  const boss = npcs.find(({ id }) => id === VERZIK_ACTOR_ID || id === VERZIK_PHASE_THREE_ID);
  const visuals = events.filter(isEncounterVisualEvent);
  const projectiles = visuals.flatMap((batch) => batch.projectiles);
  const graphics = visuals.flatMap((batch) => batch.graphics);
  const landing = (spot: number) =>
    projectiles.flatMap(({ spotAnimId, target, endDelayCycles }) =>
      spotAnimId === spot && target.kind === 'tile'
        ? [{ tile: tileOf(target.position), lands: tick + inTicks(endDelayCycles) }]
        : [],
    );
  const those = (wanted: (npcTypeId: number) => boolean): Creature[] =>
    npcs.filter((npc) => wanted(npc.npcTypeId)).map(({ id, position }) => ({ id, tile: tileOf(position) }));
  // What leaves her comes with a move of hers. A ball or a bolt going on from a player does not, whatever she does then.
  const hers = visuals.find((batch) => batch.animations.some(({ actorId }) => actorId === boss?.id));
  const clip = hers?.animations.find(({ actorId }) => actorId === boss?.id)?.clipId;
  const cast = hers?.projectiles.map(({ spotAnimId }) => CASTS.get(spotAnimId)).find((kind) => kind !== undefined);
  const ball = projectiles.find(({ spotAnimId }) => spotAnimId === VERZIK_PHASE_THREE_SPOTS.green);
  const shot = projectiles.find(
    ({ spotAnimId, target }) => SHOTS.has(spotAnimId) && target.kind === 'actor' && target.actorId === self.actor.id,
  );
  const poison = npcs.find(({ npcTypeId }) => npcTypeId === VERZIK_ATHANATOS_NPC_ID);
  // It holds the whole fight in order: only this tick's end of it is read.
  const hit = new Set<ActorId>();
  for (let last = state.damageHistory.length - 1; state.damageHistory[last]?.tick === tick; last--) {
    hit.add(state.damageHistory[last].targetId);
  }
  return {
    form: boss === undefined ? null : boss.id === VERZIK_ACTOR_ID ? 2 : 3,
    redsBegun: encounter.state.stage === 2.5,
    tile: boss === undefined ? null : tileOf(boss.position),
    facing: boss?.facingAngle ?? 0,
    action:
      clip === undefined ? null : clip === 'urnbomb' || cast === 'green' ? (cast ?? null) : (CLIPS.get(clip) ?? null),
    urns: landing(VERZIK_URNBOMB_PROJECTILE_ID),
    purples: landing(VERZIK_PHASE_TWO_SPOTS.purple),
    thrownWebs: landing(VERZIK_PHASE_THREE_SPOTS.web),
    pools: graphics.flatMap(({ spotAnimId, target, delayCycles }) =>
      spotAnimId === VERZIK_PHASE_THREE_SPOTS.pool && target.kind === 'tile' && delayCycles === 0
        ? [tileOf(target.position)]
        : [],
    ),
    ball:
      ball?.target.kind === 'actor'
        ? { to: ball.target.actorId, lands: tick + (cast === 'green' ? GREEN_FLIGHT : GREEN_PASS_FLIGHT) }
        : null,
    shot:
      shot === undefined ? null : { style: SHOTS.get(shot.spotAnimId)!, lands: tick + inTicks(shot.endDelayCycles) },
    webs: those((type) => type === VERZIK_WEB_NPC_ID).map(({ tile }) => tile),
    tornadoes: those((type) => type === VERZIK_TORNADO_NPC_ID),
    nylocas: those((type) => NYLOCAS_IDS.has(type)),
    reds: those((type) => type === VERZIK_MATOMENOS_NPC_ID),
    purple: poison === undefined ? null : { id: poison.id, tile: tileOf(poison.position) },
    poisoned: graphics.some(({ spotAnimId }) => spotAnimId === VERZIK_PHASE_TWO_SPOTS.poisonAura),
    bars: Object.fromEntries(npcs.filter(({ id }) => hit.has(id)).map(({ id, hp, maxHp }) => [id, hp / maxHp])),
    settings: {
      specials: mechanicsConfig[VERZIK_P3_SPECIALS_KEY] !== false,
      targetsUser: verzikTargetsUser(mechanicsConfig),
      raidScale: encounter.state.raidScale ?? 1,
    },
    jumpedOn: encounter.state.cueCutBeforeTick ?? null,
  };
}

const tileOf = ([x, y]: readonly [number, number]): Tile => [x, y];

/** What lies or lands on a tile: `from` the first tick it hurts whoever ends one on it, through the one before `until`. */
export interface Web {
  readonly tile: Tile;
  readonly from: number;
  readonly until: number;
}

export interface VerzikPartnerView extends PartnerView {
  readonly form: VerzikFacts['form'];
  readonly redsBegun: boolean;
  readonly raidScale: number;
  /** Her southwest tile. */
  readonly her: Tile | null;
  /** The ticks ahead on which her turn is a throw or a bounce (Phase 2), or a basic, which can be a melee (Phase 3). */
  readonly turns: readonly number[];
  /** The first tick an attack on her is worth making: she takes it, and is not healed by it. */
  readonly openFrom: number;
  /** Whom she faces and follows, or the user where the team has agreed on that (`verzikTargetsUser`). */
  readonly tank: ActorId | null;
  /** She will not turn to anyone else. */
  readonly keepsTank: boolean;
  readonly urns: VerzikFacts['urns'];
  readonly purples: VerzikFacts['purples'];
  readonly webs: readonly Web[];
  /**
   * While she stands on the anchor and nobody can walk through her. Until she walks there, where she goes meanwhile can
   * still change when it starts: `soonest` is the first tick it can.
   */
  readonly spin: { readonly from: number; readonly until: number; readonly soonest: number } | null;
  readonly yellows: { readonly lands: number; readonly mine: Tile | null } | null;
  readonly ball: VerzikFacts['ball'];
  readonly shot: VerzikFacts['shot'];
  /** Without their ids, which name whom each is after. */
  readonly tornadoes: readonly Omit<Chaser, 'id'>[];
  readonly nylocas: readonly NylocasSeen[];
  /** Each with whose it is, the user first, and who has attacked it so far. */
  readonly reds: readonly (Creature & {
    readonly health: number;
    readonly owners: readonly ActorId[];
    readonly attackedBy: readonly ActorId[];
  })[];
  /** What the bar over her head last showed. */
  readonly herHealth: number;
  /** Phase 2's crab, until it is poisoned, and who sees to that. */
  readonly purple: (Creature & { readonly by: ActorId | null }) | null;
  /** This partner's place in Phase 2. */
  readonly place: Place | null;
  /** Players held by a web, and for how long. */
  readonly stuck: readonly { readonly id: ActorId; readonly tile: Tile; readonly until: number }[];
  /** Attacks in the air or about to land, whosever. */
  readonly flying: readonly ObservedAttack[];
}

interface Standing {
  readonly id: ActorId;
  readonly tile: Tile;
  readonly alive: boolean;
}

/** Her turns as a player counts them: Phase 2's by fours, Phase 3's by her attacks and the four specials between them. */
class Clock {
  private form: VerzikFacts['form'] = null;
  /** The first tick of a Phase 3 form that she is on anyone. */
  choosesOn = 0;
  /** The tick of her next turn. */
  next = Number.POSITIVE_INFINITY;
  private nextReds: number | null = null;
  healsUntil = 0;
  private basics = 0;
  private special = 0;
  /** She is on her way to the web anchor: from there on nothing keeps her from the spin, P3 Specials off or not. */
  private walks = false;
  enraged = false;
  /** Her first Phase 3 attack out of Phase 2 is never a melee. */
  private opener = false;
  spin: VerzikPartnerView['spin'] = null;
  yellowsLand: number | null = null;

  read(facts: VerzikFacts, tick: number): void {
    const { form, action, tornadoes } = facts;
    if (form !== this.form) this.begin(facts, tick);
    this.form = form;
    if (form === 2) this.readPhaseTwo(facts, tick);
    if (form !== 3) return;
    const enrages = !this.enraged && tornadoes.length > 0;
    this.enraged ||= enrages;
    if (this.spin !== null && tick >= this.spin.until) this.spin = null;
    const charging = this.yellowsLand !== null && tick < this.yellowsLand;
    if (this.yellowsLand !== null && tick >= this.yellowsLand) this.yellowsLand = null;
    if (action === null) {
      this.walks ||= this.due(facts) === 'webs' && tick >= this.next;
      if (enrages && tick < this.next && !charging && this.spin === null) this.next = tick + ENRAGE_INTERVAL;
      return;
    }
    const slot = this.basics === BASICS_BETWEEN_SPECIALS;
    this.basics = slot ? 0 : this.basics + 1;
    if (slot) this.special = (this.special + 1) % SPECIALS.length;
    this.opener = false;
    this.walks = false;
    switch (action) {
      case 'webs':
        this.spin = { from: tick, until: tick + WEB_SPIN, soonest: tick };
        this.next = tick + WEB_DURATION;
        break;
      case 'yellows':
        this.yellowsLand = tick + YELLOW_IMPACT;
        this.next = tick + YELLOW_RECOVERY;
        break;
      case 'green':
        this.next = tick + GREEN_RECOVERY;
        break;
      default:
        this.next = tick + (this.enraged ? ENRAGE_INTERVAL : BASIC_INTERVAL);
    }
  }

  private begin({ form, tile, tornadoes, redsBegun }: VerzikFacts, tick: number): void {
    this.nextReds = null;
    this.healsUntil = 0;
    this.basics = 0;
    this.special = 0;
    this.spin = null;
    this.yellowsLand = null;
    this.enraged = tornadoes.length > 0;
    this.opener = false;
    if (form === 2) this.next = tick + (redsBegun ? 1 : PHASE_TWO_OPENING_DELAY);
    if (form !== 3) return;
    // Where she appears says which of the practice openings this is.
    const webs = tile !== null && !sameTile(tile, VERZIK_PHASE_THREE_POSITION);
    this.walks = webs;
    if (webs) [this.basics, this.special] = [BASICS_BETWEEN_SPECIALS, SPECIALS.indexOf('webs')];
    this.opener = !webs && !this.enraged;
    this.next = tick + phaseThreeOpeningDelay(webs ? 'webs' : this.enraged ? 'enrage' : 'phase-three');
    this.choosesOn = this.next;
  }

  private readPhaseTwo({ action }: VerzikFacts, tick: number): void {
    if (action === 'reds') {
      this.nextReds = tick + RED_INTERVAL;
      this.healsUntil = tick + RED_HEALING_END_OFFSET;
      this.next = tick + RED_RECOVERY;
      return;
    }
    // A turn that shows nothing (every mark still taken) counts like any other.
    while (this.next <= tick) this.next += PHASE_TWO_INTERVAL;
  }

  /** The special her next turn takes, or null for a basic. */
  private due({ settings }: VerzikFacts): (typeof SPECIALS)[number] | null {
    return this.basics === BASICS_BETWEEN_SPECIALS && (settings.specials || this.walks) ? SPECIALS[this.special] : null;
  }

  /** Her throws, bounces and basics through the partners' look-ahead. */
  turns(facts: VerzikFacts, tick: number): readonly number[] {
    const last = tick + LOOK_AHEAD_TICKS + 1;
    const turns: number[] = [];
    if (this.form === 2) {
      for (let on = this.next; on <= last; on += PHASE_TWO_INTERVAL) {
        // The slot before the next Reds is empty, and theirs throws nothing.
        if (this.nextReds !== null && on >= this.nextReds - PHASE_TWO_INTERVAL) break;
        turns.push(on);
      }
    } else if (this.form === 3) {
      let basics = this.basics;
      let special = this.special;
      for (let on = this.next; on <= last; on += this.enraged ? ENRAGE_INTERVAL : BASIC_INTERVAL) {
        const slot = basics === BASICS_BETWEEN_SPECIALS;
        if (slot && (facts.settings.specials || this.walks) && SPECIALS[special] !== 'nylocas') break;
        basics = slot ? 0 : basics + 1;
        if (slot) special = (special + 1) % SPECIALS.length;
        if (!(this.opener && on === this.next)) turns.push(on);
      }
    }
    return turns;
  }

  /** She walks to the anchor or spins on it, whoever tanks her. */
  awayFromTank(facts: VerzikFacts, tick: number): boolean {
    return this.spin !== null || (this.due(facts) === 'webs' && tick >= this.next);
  }

  /** The web spin, under way or as soon as it is known when she will be on the anchor. */
  spinFrom(facts: VerzikFacts, tick: number): VerzikPartnerView['spin'] {
    if (this.spin !== null || facts.tile === null || this.due(facts) !== 'webs') return this.spin;
    const steps = distance(facts.tile, VERZIK_WEB_ANCHOR);
    const from = tick >= this.next ? tick + 1 + steps : this.next + Math.max(1, steps);
    const nearer = Math.max(0, this.next - 1 - tick);
    const soonest = tick >= this.next ? from : this.next + Math.max(1, steps - nearer);
    return { from, until: from + WEB_SPIN, soonest };
  }

  openFrom(facts: VerzikFacts, tick: number): number {
    // The quickest attack lands a tick after it is made.
    if (this.form === 2) return this.healsUntil - 1;
    if (this.yellowsLand !== null) return this.yellowsLand;
    if (this.next > tick + 1) return 0;
    const due = this.due(facts);
    if (due === 'webs') return this.spinFrom(facts, tick)?.from ?? 0;
    return due === 'yellows' ? this.next + YELLOW_IMPACT : 0;
  }
}

/** The eighth of a turn an NPC of hers looks in towards a player on `to`: from its nearest tile. */
function looksTowards(her: Tile, to: Tile): number | null {
  const last = VERZIK_PHASE_THREE_SIZE - 1;
  const dx = to[0] - Math.max(her[0], Math.min(to[0], her[0] + last));
  const dy = to[1] - Math.max(her[1], Math.min(to[1], her[1] + last));
  return dx === 0 && dy === 0 ? null : exactBearing(Math.sign(dx), Math.sign(dy));
}

/** The exact turn she makes to attack a player on `to`. */
function turnsTo(her: Tile, to: Tile): number {
  const turned = createVerzikNpc({
    ...{ id: '', npcTypeId: 0, size: VERZIK_PHASE_THREE_SIZE, hp: 1, tick: 0 },
    position: at(her),
  });
  faceTile(turned, at(to));
  return turned.facing;
}

/** The webs on the floor and in the air after `tick`, from those before it. */
function seeWebs(before: readonly Web[], { webs, thrownWebs }: VerzikFacts, tick: number): readonly Web[] {
  const lain = before.filter(
    ({ tile, from, until }) => from < tick && until > tick && webs.some((web) => sameTile(web, tile)),
  );
  const flying = [
    ...before.filter(({ from }) => from >= tick),
    ...thrownWebs.map(({ tile, lands: from }) => ({ tile, from })),
  ];
  const left: Web[] = [...lain];
  for (const { tile, from } of flying) {
    // One that lands on a tile that still has one goes when that does.
    const older = left.find((web) => sameTile(web.tile, tile) && web.until > from);
    left.push({ tile, from, until: older?.until ?? from + WEB_LIFETIME });
  }
  return left;
}

/** Everyone in the room, and where those who were there stood as the tick began: whatever moved went by that. */
interface Players {
  readonly living: readonly Standing[];
  readonly stood: readonly Standing[];
}

/** Whoever `fits`, of those it can have been after so far; anyone who does if none of those, and nobody new if nobody does. */
function narrowed(before: readonly ActorId[], players: readonly Standing[], fits: (tile: Tile) => boolean) {
  const fitting = players.filter(({ tile }) => fits(tile)).map(({ id }) => id);
  const left = fitting.filter((id) => before.includes(id));
  return left.length > 0 ? left : fitting.length > 0 ? fitting : before;
}

function seeTornado(
  known: Chaser | undefined,
  { id, tile }: Creature,
  { living, stood }: Players,
  tick: number,
  enrages: boolean,
): Chaser {
  const everyone = living.map((player) => player.id);
  if (known === undefined) {
    return { id, tile, stepsFrom: tick + TORNADO_FIRST_STEP[enrages ? 'opening' : 'respawn'], after: everyone };
  }
  if (tick < known.stepsFrom) return known;
  return { ...known, tile, after: narrowed(known.after, stood, (to) => sameTile(tornadoStep(known.tile, to), tile)) };
}

function seeNylocas(
  known: NylocasSeen | undefined,
  { id, tile }: Creature,
  { living, stood }: Players,
  tick: number,
): NylocasSeen {
  const appeared = known?.appeared ?? tick;
  const stepsFrom = appeared + VERZIK_NYLOCAS_APPROACH_DELAY;
  const everyone = living.map((player) => player.id);
  if (known === undefined || tick <= stepsFrom)
    return { id, tile, appeared, stepsFrom, after: everyone, explodesOn: null };
  // It chooses again on its second step, and then keeps to that one.
  const after = narrowed(tick === stepsFrom + 1 ? everyone : known.after, stood, (to) =>
    sameTile(nylocasStep(known.tile, to), tile),
  );
  const age = tick - appeared;
  const touches = stood.some(
    (player) =>
      after.includes(player.id) && touchesVerzikNylocas({ position: at(tile), size: NYLOCAS_SIZE }, at(player.tile)),
  );
  const lit = age >= VERZIK_NYLOCAS_TIMEOUT_AGE || (age >= VERZIK_NYLOCAS_FUSE_AGE && touches);
  // One that stays where it is was lit when it seemed to be; one that goes on was after somebody else.
  const burning = lit || sameTile(known.tile, tile) ? known.explodesOn : null;
  return { ...known, tile, after, explodesOn: burning ?? (lit ? tick + VERZIK_NYLOCAS_FUSE_TICKS : null) };
}

export function createVerzikObserver(): (seen: PartnerObservation<VerzikFacts>) => VerzikPartnerView {
  let jumpedOn: number | null = null;
  let clock = new Clock();
  let before: readonly Standing[] = [];
  let herBefore: Tile | null = null;
  let tank: ActorId | null = null;
  let urns: VerzikFacts['urns'] = [];
  let purples: VerzikFacts['purples'] = [];
  let webs: readonly Web[] = [];
  let pools: { readonly tiles: readonly Tile[]; readonly lands: number } | null = null;
  let ball: VerzikFacts['ball'] = null;
  let shot: VerzikFacts['shot'] = null;
  let tornadoes: readonly Chaser[] = [];
  let nylocas: readonly NylocasSeen[] = [];
  let health = new Map<ActorId, number>();
  let purple: { readonly id: ActorId; readonly tile: Tile; readonly poisoned: boolean } | null = null;
  let flying: readonly ObservedAttack[] = [];
  let reds: readonly (Creature & { readonly attackedBy: readonly ActorId[] })[] = [];
  /** How many Reds came together, and whose each is. */
  let wave = 0;
  let owners: ReadonlyMap<ActorId, readonly ActorId[]> = new Map();
  let userSide: Side | undefined;
  let sides: ReadonlyMap<ActorId, Side> = new Map();

  const newFight = () => {
    clock = new Clock();
    [herBefore, tank, urns, purples, webs, pools, ball, shot] = [null, null, [], [], [], null, null, null];
    [tornadoes, nylocas, health, purple, flying, sides] = [[], [], new Map(), null, [], new Map()];
    [reds, wave, owners, userSide, before] = [[], 0, new Map(), undefined, []];
  };

  return ({ facts, attacks, ...view }) => {
    const { tick, self, party } = view;
    if (facts.jumpedOn !== jumpedOn) newFight();
    jumpedOn = facts.jumpedOn;
    // In the same order for every partner, so that each shares out sides and pools alike.
    const everyone: readonly Standing[] = [self, ...party].sort((a, b) => (a.id < b.id ? -1 : 1));
    const living = everyone.filter(({ alive }) => alive);
    const stood = before.filter(({ id }) => living.some((player) => player.id === id));

    const wasEnraged = clock.enraged;
    clock.read(facts, tick);
    const enrages = clock.enraged && !wasEnraged;
    const keepsTank = facts.settings.targetsUser && living.some(({ id }) => id === PLAYER_ACTOR_ID);
    if (facts.form !== 3) tank = null;
    else if (tick >= clock.choosesOn) tank = keepsTank ? PLAYER_ACTOR_ID : whoTanks(facts, stood, tick);

    urns = [...urns, ...facts.urns].filter(({ lands }) => lands > tick);
    purples = [...purples, ...facts.purples].filter(({ lands }) => lands > tick);
    webs = seeWebs(webs, facts, tick);
    if (facts.pools.length > 0) pools = { tiles: facts.pools, lands: tick + YELLOW_IMPACT };
    if (pools !== null && pools.lands <= tick) pools = null;
    ball = facts.ball ?? (ball !== null && ball.lands > tick ? ball : null);
    shot = facts.shot ?? (shot !== null && shot.lands > tick ? shot : null);

    const players = { living, stood };
    tornadoes = facts.tornadoes.map((tornado) =>
      seeTornado(
        tornadoes.find(({ id }) => id === tornado.id),
        tornado,
        players,
        tick,
        enrages,
      ),
    );
    nylocas = facts.nylocas.map((one) =>
      seeNylocas(
        nylocas.find(({ id }) => id === one.id),
        one,
        players,
        tick,
      ),
    );

    for (const [id, share] of Object.entries(facts.bars)) health.set(id, share);
    if (facts.purple === null) purple = null;
    else if (purple === null || facts.poisoned) purple = { ...facts.purple, poisoned: facts.poisoned };
    flying = [...flying, ...attacks].filter(({ lands }) => lands > tick);
    const came = facts.reds.filter(({ id }) => !reds.some((red) => red.id === id)).length;
    if (came > 0) wave = came;
    reds = facts.reds.map((red) => {
      const now = attacks.filter(({ targetId }) => targetId === red.id).map(({ sourceId }) => sourceId);
      const sofar = reds.find(({ id }) => id === red.id)?.attackedBy ?? [];
      return { ...red, attackedBy: [...new Set([...sofar, ...now])] };
    });

    // Whoever plays the user's own character leaves nothing to a user: it takes what a user would be left.
    const user = living.find(({ id }) => id === PLAYER_ACTOR_ID) ?? null;
    const partners = living.filter(({ id }) => id !== PLAYER_ACTOR_ID);
    userSide = user === null ? undefined : sideOf(user.tile, userSide);
    const places = placesFor(partners, user, userSide ?? null, sides);
    sides = new Map([...places].map(([id, { side }]) => [id, side]));
    const own =
      self.id === PLAYER_ACTOR_ID && userSide !== undefined
        ? placesFor([self], null, null, new Map([[self.id, userSide]]))
        : places;

    // Once one is gone, the other stays whose it was.
    if (reds.length >= wave) {
      owners = redsFor(reds, [
        ...(user !== null && userSide !== undefined ? [{ ...user, side: userSide }] : []),
        ...partners.flatMap((partner) => {
          const side = sides.get(partner.id);
          return side === undefined ? [] : [{ ...partner, side }];
        }),
      ]);
    }
    const ownersOf = (red: ActorId) =>
      (owners.get(red) ?? []).filter((id) => living.some((player) => player.id === id));

    const stuck = living.flatMap(({ id, tile }) => {
      const web = webs.find(({ tile: on, from, until }) => sameTile(on, tile) && from <= tick && until > tick);
      const stayed = before.some((player) => player.id === id && sameTile(player.tile, tile));
      return web !== undefined && stayed ? [{ id, tile, until: web.until }] : [];
    });
    before = everyone.map(({ id, tile, alive }) => ({ id, tile, alive }));
    herBefore = facts.tile;

    return {
      ...view,
      // Its owner's name is no part of what a tornado shows, and nobody can click one.
      npcs: view.npcs.filter(({ id }) => !facts.tornadoes.some((tornado) => tornado.id === id)),
      form: facts.form,
      redsBegun: facts.redsBegun,
      raidScale: facts.settings.raidScale,
      her: facts.tile,
      turns: clock.turns(facts, tick),
      openFrom: clock.openFrom(facts, tick),
      tank,
      keepsTank,
      urns,
      purples,
      webs,
      spin: facts.form === 3 ? clock.spinFrom(facts, tick) : null,
      yellows:
        pools === null
          ? null
          : { lands: pools.lands, mine: poolsFor(pools.tiles, partners, user).get(self.id) ?? null },
      ball,
      shot,
      tornadoes: tornadoes.map(({ tile, after, stepsFrom }) => ({ tile, after, stepsFrom })),
      nylocas: nylocas.filter(({ explodesOn }) => explodesOn === null || explodesOn > tick),
      reds: reds.map((red) => ({ ...red, health: health.get(red.id) ?? 1, owners: ownersOf(red.id) })),
      herHealth: health.get(VERZIK_ACTOR_ID) ?? 1,
      purple:
        purple === null || purple.poisoned ? null : { id: purple.id, tile: purple.tile, by: poisoner(purple.tile) },
      place: own.get(self.id) ?? null,
      stuck,
      flying,
    };

    /** The partner who poisons the crab: whoever has that side of her, or else the first of them. */
    function poisoner(crab: Tile): ActorId | null {
      const able = partners.length > 0 ? partners : living;
      const side = sideOf([crab[0] + 1, crab[1] + 1]);
      return (able.find(({ id }) => sides.get(id) === side) ?? able[0])?.id ?? null;
    }
  };

  /**
   * The player she is on: whoever her step or her look fits. While it still fits the one it was, it is them. Under her
   * a player gives nothing away, and during her web spin she turns to whomever a web is for.
   */
  function whoTanks(facts: VerzikFacts, stood: readonly Standing[], tick: number): ActorId | null {
    const { tile: her, facing, action } = facts;
    const known = stood.some(({ id }) => id === tank) ? tank : null;
    if (her === null || herBefore === null) return known;
    if (action === 'webs' || action === 'yellows' || action === 'green' || clock.awayFromTank(facts, tick))
      return known;
    const from = herBefore;
    const fits = ({ tile }: Standing): boolean => {
      if (action !== null) return turnsTo(her, tile) === facing;
      if (!sameTile(from, her)) return sameTile(verzikStep(from, tile), her);
      return looksTowards(her, tile) === facing;
    };
    const likely = stood.filter(fits);
    if (likely.length === 0 || likely.some(({ id }) => id === known)) return known;
    const away = ({ tile }: Standing) =>
      footprintDistance({ position: at(her), size: VERZIK_PHASE_THREE_SIZE }, at(tile));
    return likely.reduce((a, b) => (away(b) < away(a) ? b : a)).id;
  }
}
