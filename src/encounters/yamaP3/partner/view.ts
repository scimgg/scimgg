import { isNpcTargetable } from '../../../core/actors/NpcActor';
import type { ActorId } from '../../../core/actors/types';
import { SPECIAL_ATTACK_REGISTRY } from '../../../core/combat/player/specialAttacks/registry';
import { isYamaSnapshot } from '../../../core/encounters/snapshot';
import { isCoreEvent } from '../../../core/events/types';
import type { PartnerObservation, PartnerTick } from '../../../core/partners/observation';
import { type PartnerNpc, type PartnerView, sameTile, type Tile } from '../../../core/partners/view';
import { eventOwner, PLAYER_ACTOR_ID } from '../../../core/players/playerIds';
import { YAMA_ACTOR_ID } from '../../../npcs/yama/yama';
import type { Coordinate } from '../../../types/simulation';
import {
  FIREBALL_SET_OFFSETS,
  type FireballAngle,
  getFireballAngle,
  MANUAL_FIREBALL_LEAD_TICKS,
  YAMA_FIREBALL_DELAY,
  YAMA_START_POS,
  type YamaDuoSide,
} from '../constants';
import type { ResolvedYamaEncounterConfig } from '../contractConfig';
import { shadowWaveImmunityTickAfter } from '../fireball';
import { yamaDuoSideOf, yamaPracticeSide } from '../players';
import type { WaveConfig } from '../waves';

const FLARE_ARCHETYPE = 'voidflare';

/** A Shadow Crash set in the air: its line and center are drawn from the tick it is aimed. */
export interface AimedCrash {
  readonly center: Coordinate;
  readonly angle: FireballAngle;
  readonly startTick: number;
}

/** What one tick of the base fight shows, or a practiced player knows of every one. */
export interface YamaFacts {
  /** The mechanics the user has switched on, and which side of the duo this character is. */
  readonly settings: {
    readonly waves: boolean;
    readonly axe: boolean;
    readonly crashes: boolean;
    readonly side: YamaDuoSide;
  };
  /**
   * The sets falling now that were aimed at this character. Each player has their own and takes nothing
   * from another's (`docs/encounters/yama-facts-spec.md` §6), so nobody else's is here. Three make a burst.
   */
  readonly crashes: readonly (AimedCrash & {
    /** The same for a burst's three sets. */
    readonly burst: string;
    readonly set: number;
    /** Spawned with the practice button, so it falls whatever the settings say. */
    readonly manual: boolean;
  })[];
  /** When each flare that can be clicked explodes if left alive: its fuse bar shows from that same tick. */
  readonly fuses: readonly { readonly id: ActorId; readonly detonates: number }[];
  /** The partner just made a perfect dodge: the game flashes and shortens their attack delay. */
  readonly perfectDodge: boolean;
  /** Whom he faces, and goes after once he is free. */
  readonly faces: ActorId;
  /** Someone just used a special attack that ends a bind on him: a thrust like no other. */
  readonly unbinds: boolean;
  /**
   * When and where shadow waves pass and which beats bring what. The base fight runs one fixed schedule
   * from the start of the phase, the same every time, so a practiced player knows it before it begins.
   */
  readonly waves: WaveConfig;
  readonly attackPattern: ResolvedYamaEncounterConfig['attackPattern'];
}

/**
 * Reads the base fight for a partner. What it leaves out: the opening style, which the first attack
 * shows; the line a burst opens on, until it is drawn; and every seed.
 */
export function yamaFacts({ state, events, self }: PartnerTick): YamaFacts {
  const { encounter, mechanicsConfig } = state;
  if (!isYamaSnapshot(encounter)) throw new Error(`a Yama partner cannot read '${encounter.kind}'`);
  const { waveConfig, attackPattern } = encounter.state;
  // The sigil contracts delay each wave's arms at random, which no player knows ahead of the wave.
  if (waveConfig.randomOffsets) throw new Error('the Yama partner knows only the base fight');
  const sets = FIREBALL_SET_OFFSETS.length;
  // What is a partner's own names them; what is the user's names no one.
  const { actorId } = eventOwner(self.actor.id);
  return {
    settings: {
      waves: mechanicsConfig.waves === true,
      axe: mechanicsConfig.yamaMelee === true,
      crashes: mechanicsConfig.fireballs === true,
      side: yamaDuoSideOf(self.actor.id, yamaPracticeSide(mechanicsConfig)),
    },
    crashes: encounter.visuals.fireballStates.flatMap(({ targetId, ...aimed }) => {
      const { phaseIndex, centerPosition, angle, ticksIntoPhase } = aimed;
      if (targetId !== actorId) return [];
      if (phaseIndex === null || centerPosition === null || angle === null) return [];
      // Scheduled sets are numbered up from 0 (`getFireballInstanceId`), spawned ones down from -1.
      const manual = phaseIndex < 0;
      const number = manual ? -phaseIndex - 1 : phaseIndex;
      return [
        {
          burst: `${manual ? 'manual' : 'scheduled'} ${Math.floor(number / sets)}`,
          set: number % sets,
          manual,
          center: [centerPosition[0], centerPosition[1]] as Coordinate,
          angle: angle as FireballAngle,
          startTick: state.currentTick - ticksIntoPhase,
        },
      ];
    }),
    fuses: state.npcs.flatMap((npc) =>
      npc.archetypeId === FLARE_ARCHETYPE &&
      npc.alive &&
      npc.despawnTick !== undefined &&
      isNpcTargetable(npc, state.currentTick)
        ? [{ id: npc.id, detonates: npc.despawnTick }]
        : [],
    ),
    perfectDodge: events.some((event) => event.type === 'yama_perfect_dodge' && event.actorId === actorId),
    faces: state.npcs.find(({ id }) => id === YAMA_ACTOR_ID)?.combatTargetId ?? PLAYER_ACTOR_ID,
    unbinds: events.some(
      (event) =>
        isCoreEvent(event, 'attack_started') &&
        event.targetId === YAMA_ACTOR_ID &&
        event.usingSpecialAttack === true &&
        event.weaponId !== undefined &&
        SPECIAL_ATTACK_REGISTRY[event.weaponId]?.postHitEffects?.some(({ effect }) => effect === 'release_binding'),
    ),
    waves: {
      periodTicks: waveConfig.periodTicks,
      deltas: [...waveConfig.deltas],
      speedTilesPerTick: waveConfig.speedTilesPerTick,
      startDelay: waveConfig.startDelay,
      firstCycleDeltas: [...waveConfig.firstCycleDeltas],
    },
    attackPattern: structuredClone(attackPattern),
  };
}

export interface FlareView extends PartnerNpc {
  /** The tick it explodes if left alive. */
  readonly detonates: number;
  /** The tick the last attack someone else already has in the air at it lands, or null. */
  readonly othersLand: number | null;
}

export interface YamaPartnerView extends PartnerView {
  /**
   * Yama's magic or ranged attack on its way to the partner. Visible from the tick he starts it: his
   * animation and the attack's color show the style, three ticks before it lands.
   */
  readonly cast: { readonly style: 'magic' | 'range'; readonly lands: number } | null;
  readonly crashes: readonly AimedCrash[];
  /**
   * The rest of each burst whose first set has been seen. Known only from then: the second line is
   * always the diagonal of the partner's side and the third always crosses the first. Each is aimed at
   * the tile the partner holds the tick before `startTick`. The first line is a coin flip, so it is
   * never here.
   */
  readonly crashesToCome: readonly Omit<AimedCrash, 'center'>[];
  /** The flares that can be clicked. */
  readonly flares: readonly FlareView[];
  /** Where and when shadow waves pass, for the fight's own `isWaveTile`; null while switched off. */
  readonly waves: WaveConfig | null;
  /** Yama swings on a beat that ends with anyone beside him. */
  readonly axe: boolean;
  /**
   * The tile of the player he walks after, or null while he is held where the phase starts him, as he is until
   * Break Shackles frees him.
   */
  readonly pursues: Tile | null;
  readonly attackPattern: ResolvedYamaEncounterConfig['attackPattern'];
  /** The tick waves spare the partner after a perfect dodge just made, or null. */
  readonly wavesSparedOn: number | null;
}

interface SeenBurst {
  readonly axis: 'vertical' | 'horizontal';
  readonly startTick: number;
  readonly manual: boolean;
  readonly side: YamaDuoSide;
}

const BURST_TICKS = FIREBALL_SET_OFFSETS[FIREBALL_SET_OFFSETS.length - 1];

export function createYamaObserver(): (seen: PartnerObservation<YamaFacts>) => YamaPartnerView {
  let cast: YamaPartnerView['cast'] = null;
  const othersLand = new Map<ActorId, number>();
  const bursts = new Map<string, SeenBurst>();
  const sides = new Map<number, YamaDuoSide>();
  let freed = false;
  return ({ facts, attacks, ...view }) => {
    const { tick, self, npcs } = view;
    const { settings, crashes } = facts;

    if (cast !== null && cast.lands <= tick) cast = null;
    for (const { sourceId, targetId, style, lands } of attacks) {
      if (sourceId !== YAMA_ACTOR_ID || targetId !== self.id) continue;
      if (style === 'magic' || style === 'range') cast = { style, lands };
    }

    for (const [id, lands] of othersLand) if (lands <= tick) othersLand.delete(id);
    for (const { sourceId, targetId, lands } of attacks) {
      if (sourceId === self.id || lands <= tick) continue;
      othersLand.set(targetId, Math.max(lands, othersLand.get(targetId) ?? 0));
    }

    // A burst keeps the side it was called with, however the setting changes while it falls.
    sides.set(tick, settings.side);
    sides.delete(tick - YAMA_FIREBALL_DELAY - 1);
    for (const { burst, set, manual, angle, startTick } of crashes) {
      if (set !== 0 || bursts.has(burst) || (angle !== 'vertical' && angle !== 'horizontal')) continue;
      const called = startTick - (manual ? MANUAL_FIREBALL_LEAD_TICKS : YAMA_FIREBALL_DELAY);
      bursts.set(burst, { axis: angle, startTick, manual, side: sides.get(called) ?? settings.side });
    }
    for (const [name, { startTick }] of bursts) if (startTick + BURST_TICKS <= tick) bursts.delete(name);

    const yama = npcs.find(({ id }) => id === YAMA_ACTOR_ID);
    freed ||= facts.unbinds || (yama !== undefined && !sameTile(yama.tile, YAMA_START_POS));
    const faced = [self, ...view.party].find(({ id }) => id === facts.faces);

    return {
      ...view,
      cast,
      crashes: crashes.map(({ center, angle, startTick }) => ({ center, angle, startTick })),
      crashesToCome: [...bursts.values()]
        .filter(({ manual }) => manual || settings.crashes)
        .flatMap((burst) => setsAfter(burst, tick)),
      flares: npcs.flatMap((npc) => {
        const fuse = npc.clickable ? facts.fuses.find(({ id }) => id === npc.id) : undefined;
        return fuse === undefined
          ? []
          : [{ ...npc, detonates: fuse.detonates, othersLand: othersLand.get(npc.id) ?? null }];
      }),
      waves: settings.waves ? facts.waves : null,
      axe: settings.axe,
      pursues: freed && faced !== undefined ? faced.tile : null,
      attackPattern: facts.attackPattern,
      wavesSparedOn: facts.perfectDodge ? shadowWaveImmunityTickAfter(tick) : null,
    };
  };
}

function setsAfter({ startTick, axis, side }: SeenBurst, tick: number): Omit<AimedCrash, 'center'>[] {
  return FIREBALL_SET_OFFSETS.map((offset, set) => ({
    startTick: startTick + offset,
    // Pinned to the first line seen, the sequence takes nothing from the seed argument.
    angle: getFireballAngle(0, set, 0, axis, side),
  })).filter((set) => set.startTick > tick);
}
