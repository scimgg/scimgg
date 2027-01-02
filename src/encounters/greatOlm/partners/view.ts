import type { ActorId } from '../../../core/actors/types';
import { isGreatOlmSnapshot } from '../../../core/encounters/snapshot';
import { isEncounterVisualEvent, type NpcProjectileCue } from '../../../core/events/encounterVisual';
import { isCoreEvent } from '../../../core/events/types';
import type { PartnerObservation, PartnerTick } from '../../../core/partners/observation';
import { type PartnerView, sameTile, type Tile } from '../../../core/partners/view';
import { PLAYER_ACTOR_ID } from '../../../core/players/playerIds';
import { OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID, OLM_SPOTANIMS } from '../../../npcs/olm/constants';
import {
  isInOlmFov,
  lateralOffset,
  OLM_ACTION_INTERVAL_TICKS,
  OLM_CYCLE_STEP,
  OLM_ENTRANCE_Y,
  OLM_P1_FIRST_ACTION_TICKS,
  OLM_PART_UNATTACKABLE_TICKS,
  OLM_RISE_SEQ_DELAY_TICKS,
  type OlmCycleStep,
  type OlmHeadDirection,
  type OlmPhase,
  type OlmSide,
  type PrayerSphereType,
} from '../constants';
import {
  DEEP_BURN_PULSE_INTERVAL_TICKS,
  DEEP_BURN_PULSES,
  FLAME_WALL_BLOCK_TICKS,
  FLAME_WALL_EXPIRY_TICKS,
  OLM_ACID_SPRAY_POOL_TICKS,
  OLM_FALLING_CRYSTAL_LAND_TICKS,
  OLM_LIGHTNING_PRAYER_LOCKOUT_TICKS,
  OLM_TARGETED_CRYSTAL_DROPS,
  OLM_TARGETED_CRYSTAL_FIRST_DROP_TICKS,
  OLM_TARGETED_CRYSTAL_INTERVAL_TICKS,
} from '../hazards';
import { OLM_BODY_TICKS } from '../players';
import type { GreatOlmPublicState } from '../snapshot';

const CYCLES_PER_TICK = 30;
/** The rise animation starts with this many of the snapshot's rising ticks left; until then the parts are below the wall. */
const RISE_SHOWN_TICKS = OLM_PART_UNATTACKABLE_TICKS - OLM_RISE_SEQ_DELAY_TICKS;
/** From the end of a rise to the head's first action, and from a start that opens on a risen head. */
const FIRST_ACTION = {
  afterRise: { p1: OLM_P1_FIRST_ACTION_TICKS - OLM_PART_UNATTACKABLE_TICKS, later: OLM_ACTION_INTERVAL_TICKS },
  risen: { p1: OLM_P1_FIRST_ACTION_TICKS, later: OLM_ACTION_INTERVAL_TICKS },
} as const;
/** An attack on a hand counts as someone's habit this long: two swings of the slowest weapon. */
const HABIT_TICKS = 12;
/** Three loops of sixteen ticks, in each of which a runner crosses and comes back. */
const LED_TICKS = 48;

const SPHERES: ReadonlyMap<number, PrayerSphereType> = new Map([
  [OLM_SPOTANIMS.magicSphere, 'magic'],
  [OLM_SPOTANIMS.rangeSphere, 'range'],
  [OLM_SPOTANIMS.meleeSphere, 'melee'],
]);

const AUTOS: ReadonlyMap<number, AutoStyle> = new Map([
  [OLM_SPOTANIMS.magicAuto, 'magic'],
  [OLM_SPOTANIMS.rangeAuto, 'range'],
]);

export type OlmHand = 'mage' | 'melee';
export type AutoStyle = 'magic' | 'range';

/** Something that reaches one tile, or stands on it, through tick `until` from tick `from`. */
export interface TileHazard {
  readonly tile: Tile;
  readonly from: number;
  readonly until: number;
}

/** What one tick of the fight shows, or a practiced player knows of every one. */
export interface OlmFacts {
  readonly settings: { readonly attacks: boolean; readonly specials: boolean; readonly side: OlmSide | null };
  /** Set by a practice phase jump, which everyone sees: the first tick of the fight it made, whose number stays the same after. */
  readonly jumpedOn: number | null;
  /**
   * The head, from the tick its rise shows until it falls. He acts every fourth tick through a fixed cycle of four
   * steps from his first action, so where he is in it is counted, not hidden: a step he turned on instead of attacking
   * leaves an attack due on the next.
   */
  readonly head: {
    readonly phase: OlmPhase;
    readonly side: OlmSide;
    readonly direction: OlmHeadDirection;
    readonly step: OlmCycleStep;
    readonly attackMissed: boolean;
    /** Ticks left of the rise that is showing, 0 once up. */
    readonly risingTicks: number;
  } | null;
  /** Each hand's health bar on the ticks it is drawn, a hit having landed on it: how full, 0 to 1. */
  readonly bars: Readonly<Partial<Record<OlmHand, number>>>;
  /** The Melee Hand's claw is closed, and nothing can hurt it. */
  readonly clenched: boolean;
  /** Ticks left of the Melee Hand's Auto-Heal: its animation lasts exactly as long. */
  readonly healTicks: number;
  /** The style of an auto that just left the head, at whomever, by its projectile; all of one action share it. */
  readonly auto: AutoStyle | null;
  /** Prayer Spheres that just left for this character: each has its own projectile. */
  readonly spheres: readonly { readonly style: PrayerSphereType; readonly lands: number }[];
  /** Deep Burn projectiles that just left, at whomever: each sets its target alight as it lands. */
  readonly burnShots: readonly { readonly id: ActorId; readonly lands: number }[];
  /** The red glow Targeted Falling Crystals put on this character. */
  readonly targeted: boolean;
  /** Acid Spray's spits that just left, each at the tile it can be seen flying to. */
  readonly spits: readonly { readonly tile: Tile; readonly lands: number }[];
  /** Who is burning, and for how much longer: they say so over their heads every eighth tick. */
  readonly burning: readonly { readonly id: ActorId; readonly ticksLeft: number }[];
  /** This character's own special attack went off on this tick. */
  readonly spentSpecial: boolean;
  /** Ticks this character still drips acid. */
  readonly dripTicks: number;
  /** The tiles its last tick of movement took it over, the one it stands on included: the next drip pools them all. */
  readonly steps: readonly Tile[];
  /** Everything below is drawn on the floor, or on the players it is about. */
  readonly pools: readonly { readonly tile: Tile; readonly ticksLeft: number }[];
  readonly bursts: readonly { readonly tile: Tile; readonly ticksLeft: number }[];
  readonly bombs: readonly { readonly tile: Tile; readonly ticksLeft: number }[];
  readonly bolts: readonly { readonly tile: Tile; readonly dy: 1 | -1 }[];
  readonly falling: readonly { readonly id: string; readonly tile: Tile; readonly ticksLeft: number }[];
  readonly siphons: readonly { readonly tile: Tile; readonly ticksLeft: number }[];
  readonly corridors: readonly number[];
  readonly portals: readonly { readonly tile: Tile; readonly ticksLeft: number }[];
  readonly swap: { readonly withId: ActorId; readonly ticksLeft: number } | null;
}

const flightTicks = ({ endDelayCycles }: NpcProjectileCue): number =>
  Math.max(1, Math.floor((endDelayCycles - 1) / CYCLES_PER_TICK));

/**
 * Reads the fight for a partner. What it leaves out: which wall he will rise on, before he does; the special a
 * head attack rolled, until it leaves; the auto style, which only an auto shows; every seed.
 */
export function olmFacts({ state, events, self }: PartnerTick): OlmFacts {
  const { encounter, mechanicsConfig, currentTick: tick } = state;
  if (!isGreatOlmSnapshot(encounter)) throw new Error(`a Great Olm partner cannot read '${encounter.kind}'`);
  const olm: GreatOlmPublicState = encounter.state;
  const me = self.actor.id;
  const visuals = events.filter(isEncounterVisualEvent);
  const projectiles = visuals.flatMap((batch) => batch.projectiles);
  const atMe = projectiles.filter(({ target }) => target.kind === 'actor' && target.actorId === me);
  const bar = (id: ActorId): number | undefined => {
    const hand = state.npcs.find((npc) => npc.id === id);
    const hit = state.damageHistory.some((entry) => entry.tick === tick && entry.targetId === id);
    return hand === undefined || !hit ? undefined : hand.hp / hand.maxHp;
  };
  const own = me === PLAYER_ACTOR_ID ? olm : olm.partners?.find(({ id }) => id === me);
  const at = ({ x, y }: { readonly x: number; readonly y: number }): Tile => [x, y];
  const dated = (things: readonly { readonly x: number; readonly y: number; readonly ticksRemaining: number }[] = []) =>
    things.map((thing) => ({ tile: at(thing), ticksLeft: thing.ticksRemaining }));
  const swap = olm.portalPairs?.find(({ playerIds }) => playerIds.includes(me));
  const chosenSide = mechanicsConfig.olmSide;
  return {
    settings: {
      attacks: mechanicsConfig.olmAttacks !== false,
      specials: mechanicsConfig.olmSpecials !== false,
      side: chosenSide === 'east' || chosenSide === 'west' ? chosenSide : null,
    },
    jumpedOn: olm.cueCut?.includesAutos ? olm.cueCut.beforeTick : null,
    head:
      olm.head.state === 'active' && olm.risingTicks <= RISE_SHOWN_TICKS && !olm.isComplete
        ? {
            phase: olm.phase,
            side: olm.side,
            direction: olm.headDirection,
            step: olm.cycleStep,
            attackMissed: olm.shiftedAuto,
            risingTicks: olm.risingTicks,
          }
        : null,
    bars: { mage: bar(OLM_RIGHT_CLAW_ACTOR_ID), melee: bar(OLM_LEFT_CLAW_ACTOR_ID) },
    clenched: olm.leftClaw.state === 'clenched',
    healTicks: olm.leftClaw.autoHealTicks,
    auto: projectiles.map(({ spotAnimId }) => AUTOS.get(spotAnimId)).find((style) => style !== undefined) ?? null,
    spheres: atMe.flatMap((cue) => {
      const style = SPHERES.get(cue.spotAnimId);
      return style === undefined ? [] : [{ style, lands: tick + cue.endDelayCycles / CYCLES_PER_TICK }];
    }),
    burnShots: projectiles.flatMap((cue) =>
      cue.spotAnimId === OLM_SPOTANIMS.burnProjectile && cue.target.kind === 'actor'
        ? [{ id: cue.target.actorId, lands: tick + flightTicks(cue) }]
        : [],
    ),
    targeted: visuals.some((batch) =>
      batch.graphics.some(
        ({ spotAnimId, target }) =>
          spotAnimId === OLM_SPOTANIMS.targetedCrystalAura && target.kind === 'attached' && target.actorId === me,
      ),
    ),
    spits: projectiles.flatMap((cue) =>
      cue.spotAnimId === OLM_SPOTANIMS.acidSpit && cue.target.kind === 'tile'
        ? [{ tile: [...cue.target.position] as Tile, lands: tick + flightTicks(cue) + 1 }]
        : [],
    ),
    burning: [
      { id: PLAYER_ACTOR_ID, burnTicksRemaining: olm.burnTicksRemaining ?? 0 },
      ...(olm.partners ?? []),
    ].flatMap(({ id, burnTicksRemaining }) => (burnTicksRemaining > 0 ? [{ id, ticksLeft: burnTicksRemaining }] : [])),
    spentSpecial: events.some(
      (event) => isCoreEvent(event, 'attack_started') && event.sourceId === me && event.usingSpecialAttack === true,
    ),
    dripTicks: own?.acidDripTicks ?? 0,
    steps: (me === PLAYER_ACTOR_ID
      ? state.playerMovementPath
      : (state.partners?.find(({ id }) => id === me)?.movementPath ?? [])
    ).map(([x, y]): Tile => [x, y]),
    pools: dated(olm.acidPools),
    bursts: dated(olm.crystalBursts.filter(({ erupted }) => !erupted)),
    bombs: dated(olm.crystalBombs),
    bolts: olm.lightningBolts.map((bolt) => ({ tile: at(bolt), dy: bolt.dy })),
    falling: olm.fallingCrystals.map((crystal) => ({
      id: crystal.id,
      tile: at(crystal),
      ticksLeft: crystal.ticksRemaining,
    })),
    siphons: dated(olm.lifeSiphons),
    corridors: (olm.flameWalls ?? []).map(({ corridorY }) => corridorY),
    portals: dated(olm.portals),
    swap:
      swap === undefined
        ? null
        : { withId: swap.playerIds.find((id) => id !== me) ?? me, ticksLeft: swap.ticksRemaining },
  };
}

/** The head as it stands, and when it acts next. */
export interface HeadView {
  readonly side: OlmSide;
  readonly direction: OlmHeadDirection;
  /** The step its next action is, and the tick it comes on. */
  readonly step: OlmCycleStep;
  readonly actsOn: number;
  /** An attack is due then: the step's own, or one a turn put off. */
  readonly attackDue: boolean;
  readonly attackMissed: boolean;
}

export interface OlmPartnerView extends PartnerView {
  /** The phase, while his head shows, whether or not it acts. */
  readonly phase: OlmPhase | null;
  /** The head to be kept from looking: null while it does not show, and while Olm's attacks are switched off. */
  readonly head: HeadView | null;
  /** Special attacks are switched on. */
  readonly specials: boolean;
  /** The wall he is on, or will rise on where that is known: he changes walls with every phase. */
  readonly side: OlmSide | null;
  /** How full each hand's health bar was when last seen, 0 to 1. */
  readonly health: Readonly<Record<OlmHand, number>>;
  readonly clenched: boolean;
  /** While hits on the Melee Hand heal it, the first tick one hurts it again; else null. */
  readonly hurtsFrom: number | null;
  /** This character has made no attack on the Melee Hand but special ones since that hand last came up. */
  readonly meleeHandFresh: boolean;
  /** Which hands the others are on, by their latest attacks. */
  readonly othersOn: readonly OlmHand[];
  /** The others Olm sees and aims at: whoever is in the room, a body on its last ticks included. */
  readonly counted: readonly Tile[];
  /** The others who were on the Mage Hand's side for the last attack he made or missed facing it, this phase. */
  readonly lastSetters: readonly ActorId[];
  /** Someone else takes him from side to side: they crossed the centre row within his last {@link LED_TICKS}. */
  readonly led: boolean;
  /** The style of the last auto anyone took, which the next keeps four times in five; null before the first. */
  readonly autoStyle: AutoStyle | null;
  readonly spheres: OlmFacts['spheres'];
  /** The first tick a protection prayer lights again after lightning. */
  readonly prayersFrom: number;
  readonly dripTicks: number;
  readonly steps: OlmFacts['steps'];
  /** The ticks a crystal is still to be dropped on this character's tile. */
  readonly dropsOn: readonly number[];
  /** The tick each burning character burns whoever is beside them next, and every eighth after until `until`. */
  readonly burns: readonly { readonly id: ActorId; readonly next: number; readonly until: number }[];
  readonly acid: readonly TileHazard[];
  readonly bursts: readonly { readonly tile: Tile; readonly tick: number }[];
  readonly bombs: readonly { readonly tile: Tile; readonly tick: number }[];
  readonly bolts: OlmFacts['bolts'];
  readonly falling: readonly { readonly tile: Tile; readonly tick: number; readonly targeted: boolean }[];
  /** The pools of a Life Siphon, one of which has to be stood on as `tick` begins. */
  readonly siphon: { readonly tiles: readonly Tile[]; readonly tick: number } | null;
  /** Flame Walls stand on the rows either side of `corridorY`, close on one tick and scorch who is between them on another. */
  readonly walls: readonly { readonly corridorY: number; readonly blocksOn: number; readonly scorchesOn: number }[];
  /** Where a portal takes this character on `tick`: its own, or the one it changes places with. */
  readonly portal: { readonly withId: ActorId | null; readonly tile: Tile; readonly tick: number } | null;
}

/** The order everyone can agree on without a word: the user, then the partners by slot. */
export const comesBefore = (id: ActorId, other: ActorId): boolean =>
  other !== PLAYER_ACTOR_ID && (id === PLAYER_ACTOR_ID || id < other);

const other = (side: OlmSide): OlmSide => (side === 'east' ? 'west' : 'east');
export const isOlmAutoStep = (step: OlmCycleStep): boolean =>
  step === OLM_CYCLE_STEP.AUTO_1 || step === OLM_CYCLE_STEP.AUTO_2;

/** What a player remembers of one fight, and has no more use for once a phase jump puts another in its place. */
const newFight = () => ({
  before: null as OlmFacts['head'],
  actsOn: 0,
  side: null as OlmSide | null,
  health: { mage: 1, melee: 1 } as Readonly<Record<OlmHand, number>>,
  up: new Set() as ReadonlySet<ActorId>,
  meleeHandFresh: true,
  autoStyle: null as AutoStyle | null,
  lastSetters: [] as readonly ActorId[],
  /** Ticks he has acted since anyone else crossed; to begin with somebody is trusted to. */
  unledFor: 0,
  spheres: [] as OlmFacts['spheres'],
  spits: [] as OlmFacts['spits'],
  targetedOn: null as number | null,
  burnShots: [] as OlmFacts['burnShots'],
  falling: new Map<string, boolean>(),
  walls: [] as OlmPartnerView['walls'],
  lastAttack: new Map<ActorId, { readonly hand: OlmHand; readonly tick: number }>(),
});

export function createOlmObserver(): (seen: PartnerObservation<OlmFacts>) => OlmPartnerView {
  let fight = newFight();
  let jumpedOn: number | null = null;
  // The players' own, which a jump leaves as it is.
  let partyWas: PartnerView['party'] = [];
  let prayersFrom = 0;
  let stoodOn: Tile | null = null;
  const diedOn = new Map<ActorId, number>();

  return ({ facts, attacks, ...view }) => {
    const { tick, self, npcs, party } = view;
    const { settings, head } = facts;
    const opens = facts.jumpedOn !== null && facts.jumpedOn !== jumpedOn;
    if (opens) {
      fight = newFight();
      jumpedOn = facts.jumpedOn;
    }

    fight.side ??= settings.side;
    if (head === null) {
      // He rises on the other wall next, and full.
      if (fight.before !== null) {
        fight.side = other(fight.before.side);
        fight.autoStyle = null;
        fight.lastSetters = [];
      }
    } else {
      fight.side = head.side;
      const pace = head.phase === 1 ? 'p1' : 'later';
      if (head.risingTicks > 0) fight.actsOn = tick + head.risingTicks + FIRST_ACTION.afterRise[pace];
      // A run is first seen before its first tick, a jump's fight after it.
      else if (fight.before === null) fight.actsOn = tick - (opens ? 1 : 0) + FIRST_ACTION.risen[pace];
      else if (fight.before.step !== head.step) fight.actsOn = tick + OLM_ACTION_INTERVAL_TICKS;
      while (fight.actsOn <= tick) fight.actsOn += OLM_ACTION_INTERVAL_TICKS;
      // He looks for them on the tiles they started the tick on.
      if (
        fight.before !== null &&
        fight.before.step !== head.step &&
        fight.before.direction === 'LEFT' &&
        isOlmAutoStep(fight.before.step)
      ) {
        const seen = partyWas.filter(({ alive, tile }) => alive && isInOlmFov('LEFT', head.side, [tile[0], tile[1]]));
        fight.lastSetters = seen.map(({ id }) => id);
      }
    }
    // With his attacks off nobody has a reason to cross.
    if (head !== null && settings.attacks) {
      const { side: wall } = head;
      const half = ({ tile }: { readonly tile: Tile }): number => Math.sign(lateralOffset(wall, tile[1]));
      const crossed = party.some((player) => {
        const was = partyWas.find(({ id }) => id === player.id);
        // Once it leads him itself, it goes on unless someone before it in the roster does: two would both stop.
        const counts = fight.unledFor <= LED_TICKS || comesBefore(player.id, self.id);
        return player.alive && counts && was !== undefined && half(was) !== half(player);
      });
      fight.unledFor = crossed ? 0 : fight.unledFor + 1;
    }
    fight.before = head;
    partyWas = party;

    // A hand that has just come up is full.
    const nowUp = new Set(npcs.map(({ id }) => id));
    if (nowUp.has(OLM_RIGHT_CLAW_ACTOR_ID) && !fight.up.has(OLM_RIGHT_CLAW_ACTOR_ID))
      fight.health = { ...fight.health, mage: 1 };
    if (nowUp.has(OLM_LEFT_CLAW_ACTOR_ID) && !fight.up.has(OLM_LEFT_CLAW_ACTOR_ID)) {
      fight.health = { ...fight.health, melee: 1 };
      fight.meleeHandFresh = true;
    }
    fight.up = nowUp;
    fight.health = { mage: facts.bars.mage ?? fight.health.mage, melee: facts.bars.melee ?? fight.health.melee };

    fight.autoStyle = facts.auto ?? fight.autoStyle;
    for (const { sourceId, targetId } of attacks) {
      if (sourceId === self.id) {
        if (targetId === OLM_LEFT_CLAW_ACTOR_ID && !facts.spentSpecial) fight.meleeHandFresh = false;
        continue;
      }
      if (targetId === OLM_RIGHT_CLAW_ACTOR_ID) fight.lastAttack.set(sourceId, { hand: 'mage', tick });
      if (targetId === OLM_LEFT_CLAW_ACTOR_ID) fight.lastAttack.set(sourceId, { hand: 'melee', tick });
    }
    for (const { id, alive } of party) if (!alive && !diedOn.has(id)) diedOn.set(id, tick);

    fight.spheres = [...fight.spheres, ...facts.spheres].filter(({ lands }) => lands > tick);
    fight.spits = [...fight.spits, ...facts.spits].filter(({ lands }) => lands > tick);
    if (stoodOn !== null && facts.bolts.some(({ tile }) => sameTile(tile, stoodOn!))) {
      prayersFrom = tick + OLM_LIGHTNING_PRAYER_LOCKOUT_TICKS;
    }
    stoodOn = self.tile;

    const lastDrop =
      OLM_TARGETED_CRYSTAL_FIRST_DROP_TICKS + (OLM_TARGETED_CRYSTAL_DROPS - 1) * OLM_TARGETED_CRYSTAL_INTERVAL_TICKS;
    if (facts.targeted && (fight.targetedOn === null || tick > fight.targetedOn + lastDrop)) fight.targetedOn = tick;
    // It can be cut short, by his fall or his specials switched off: then no glow on a tick that had one coming.
    else if (
      fight.targetedOn !== null &&
      tick > fight.targetedOn &&
      (tick - fight.targetedOn) % OLM_TARGETED_CRYSTAL_INTERVAL_TICKS === 0 &&
      !facts.targeted
    ) {
      fight.targetedOn = null;
    }
    const dropsOn =
      fight.targetedOn === null
        ? []
        : Array.from(
            { length: OLM_TARGETED_CRYSTAL_DROPS },
            (_, n) =>
              fight.targetedOn! + OLM_TARGETED_CRYSTAL_FIRST_DROP_TICKS + n * OLM_TARGETED_CRYSTAL_INTERVAL_TICKS,
          ).filter((drop) => drop > tick);

    fight.burnShots = [...fight.burnShots, ...facts.burnShots].filter(({ lands }) => lands > tick);
    const burns = facts.burning.map(({ id, ticksLeft }) => ({
      id,
      next: tick + (((ticksLeft - 1) % DEEP_BURN_PULSE_INTERVAL_TICKS) + 1),
      until: tick + ticksLeft,
    }));
    for (const { id, lands } of fight.burnShots) {
      if (burns.some((burn) => burn.id === id)) continue;
      burns.push({ id, next: lands, until: lands + (DEEP_BURN_PULSES - 1) * DEEP_BURN_PULSE_INTERVAL_TICKS });
    }

    // An ambient crystal is first shown with its whole fall to go; a targeted one, another projectile, with less.
    fight.falling = new Map(
      facts.falling.map(({ id, ticksLeft }) => [
        id,
        fight.falling.get(id) ?? ticksLeft < OLM_FALLING_CRYSTAL_LAND_TICKS,
      ]),
    );
    fight.walls = facts.corridors.map(
      (corridorY) =>
        fight.walls.find((wall) => wall.corridorY === corridorY) ?? {
          corridorY,
          blocksOn: tick + FLAME_WALL_BLOCK_TICKS,
          scorchesOn: tick + FLAME_WALL_EXPIRY_TICKS,
        },
    );

    const inRoom = party.filter(
      ({ id, tile, alive }) => tile[1] >= OLM_ENTRANCE_Y && (alive || tick < (diedOn.get(id) ?? tick) + OLM_BODY_TICKS),
    );
    const swapWith = party.find(({ id }) => id === facts.swap?.withId);
    const lonePortal =
      inRoom.some(({ alive }) => alive) || self.tile[1] < OLM_ENTRANCE_Y ? undefined : facts.portals[0];
    const on = ({ tile, ticksLeft }: { readonly tile: Tile; readonly ticksLeft: number }) => ({
      tile,
      tick: tick + ticksLeft,
    });

    return {
      ...view,
      phase: head?.phase ?? null,
      head:
        head === null || !settings.attacks
          ? null
          : {
              side: head.side,
              direction: head.direction,
              step: head.step,
              actsOn: fight.actsOn,
              attackDue: isOlmAutoStep(head.step) || head.attackMissed,
              attackMissed: head.attackMissed,
            },
      specials: settings.specials,
      side: fight.side,
      health: fight.health,
      clenched: facts.clenched,
      hurtsFrom: facts.healTicks > 0 ? tick + facts.healTicks + 1 : null,
      meleeHandFresh: fight.meleeHandFresh,
      othersOn: party.flatMap(({ id, alive }) => {
        const last = fight.lastAttack.get(id);
        return alive && last !== undefined && tick - last.tick <= HABIT_TICKS ? [last.hand] : [];
      }),
      counted: inRoom.map(({ tile }) => tile),
      lastSetters: fight.lastSetters,
      led: fight.unledFor <= LED_TICKS && party.some(({ alive }) => alive),
      autoStyle: fight.autoStyle,
      spheres: fight.spheres,
      prayersFrom,
      dripTicks: facts.dripTicks,
      steps: facts.steps,
      dropsOn,
      burns,
      acid: [
        ...facts.pools.map(({ tile, ticksLeft }) => ({ tile, from: tick + 1, until: tick + ticksLeft })),
        ...fight.spits.map(({ tile, lands }) => ({ tile, from: lands + 1, until: lands + OLM_ACID_SPRAY_POOL_TICKS })),
      ],
      bursts: facts.bursts.map(on),
      bombs: facts.bombs.map(on),
      bolts: facts.bolts,
      falling: facts.falling.map((crystal) => ({ ...on(crystal), targeted: fight.falling.get(crystal.id) === true })),
      siphon:
        facts.siphons.length === 0
          ? null
          : { tiles: facts.siphons.map(({ tile }) => tile), tick: tick + facts.siphons[0].ticksLeft },
      walls: fight.walls,
      portal:
        facts.swap !== null && swapWith?.alive
          ? { withId: swapWith.id, tile: swapWith.tile, tick: tick + facts.swap.ticksLeft }
          : lonePortal === undefined
            ? null
            : { withId: null, ...on(lonePortal) },
    };
  };
}
