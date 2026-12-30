import { afterEach, beforeEach } from 'vitest';
import type { ActorId } from '../../../core/actors/types';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  setArenaConfig,
  setResolvedArenaConfig,
} from '../../../core/constants';
import { type EncounterVisualEvent, isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import type { GameEvent } from '../../../core/events/types';
import type { PlayerInput } from '../../../core/playerInput';
import type { PartnerSetup } from '../../../core/players/partnerSetup';
import { SimulationEngine } from '../../../core/SimulationEngine';
import type { WorldState } from '../../../core/WorldState';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../types/inventory';
import { createDefaultStats } from '../../../types/playerState';
import type { Coordinate, MechanicsConfig } from '../../../types/simulation';
import { VERZIK_ROOM } from '../arena';
import { VERZIK_ACTOR_ID, VERZIK_PHASE_THREE_ID } from '../constants';
import { VERZIK_START_KEY, VERZIK_TARGETS_USER_KEY, VerzikEncounter, verzikPartnerStart } from '../VerzikEncounter';

/** The room's fight floor, open throughout, for the tests of a file. */
export function installRoomForEachTest(): void {
  let prior: [ReturnType<typeof getArenaConfig>, boolean];
  beforeEach(() => {
    prior = [getArenaConfig(), getArenaAllowUnboundedFallback()];
    clearResolvedArenaConfigs();
    const { minX, maxX, minY, maxY } = VERZIK_ROOM;
    const walkableTiles = new Set<string>();
    for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++) walkableTiles.add(`${x},${y}`);
    setResolvedArenaConfig('verzik', {
      bounds: { minX, maxX, minY, maxY, width: maxX - minX + 1, height: maxY - minY + 1 },
      walkableTiles,
      collisionMap: null,
    });
  });
  afterEach(() => {
    clearResolvedArenaConfigs();
    setArenaConfig(...prior);
  });
}

export const USER = 'player';
export const ONE = 'partner:1';
export const TWO = 'partner:2';
export const THREE = 'partner:3';
export const FOUR = 'partner:4';
export const EVERYONE: readonly ActorId[] = [USER, ONE, TWO, THREE, FOUR];

export type Inputs = Readonly<Record<number, readonly PlayerInput[]>>;

function partnerSetup(slot: number, inputs: Inputs, equipment: Record<string, number>): PartnerSetup {
  return {
    slot,
    roleId: 'scripted',
    label: `Partner ${slot}`,
    params: {},
    options: {},
    loadout: { equipment, inventory: createEmptyInventory(), supplies: createEmptyCombatSupplies() },
    stats: createDefaultStats(),
    startTile: (mechanics) => verzikPartnerStart(slot, mechanics),
    createController: () => {
      let last = 0;
      return {
        observe: (tick) => {
          last = tick.state.currentTick;
        },
        decide: () => inputs[last + 1] ?? [],
      };
    },
  };
}

export interface TeamOptions {
  readonly start?: string;
  readonly mechanics?: Partial<MechanicsConfig>;
  readonly seed?: number;
  /** Every roll of the fight's own stream. Absent, the seed's. */
  readonly roll?: () => number;
  /** What each partner does, and wears, by slot. */
  readonly inputs?: Readonly<Record<number, Inputs>>;
  readonly equipment?: Readonly<Record<number, Record<string, number>>>;
  /** The partners' slots, where they are not the first ones. */
  readonly slots?: readonly number[];
  /** Partners as mortal as in play, rather than able to take any hit. */
  readonly mortal?: boolean;
}

/** The user and `size - 1` partners, who stand where they are put and do what `inputs` says. The user cannot die. */
export class Team {
  readonly encounter = new VerzikEncounter();
  readonly engine: SimulationEngine;
  readonly events: GameEvent[] = [];
  /** The last tick's. */
  lastEvents: readonly GameEvent[] = [];
  readonly ids: readonly ActorId[];

  constructor(size: number, options: TeamOptions = {}) {
    const slots = options.slots ?? Array.from({ length: size - 1 }, (_, index) => index + 1);
    this.ids = [USER, ...slots.map((slot) => EVERYONE[slot])];
    this.engine = new SimulationEngine({
      encounter: this.encounter,
      enableIntro: false,
      combatSeed: options.seed ?? 7,
      ...(options.roll === undefined ? {} : { combatRandom: options.roll }),
      mechanics: {
        [VERZIK_START_KEY]: options.start ?? 'phase-three',
        infiniteHealth: true,
        infinitePrayer: true,
        // Recorded rules, unless a test is about the option.
        [VERZIK_TARGETS_USER_KEY]: false,
        ...options.mechanics,
      },
      partners: slots.map((slot) => partnerSetup(slot, options.inputs?.[slot] ?? {}, options.equipment?.[slot] ?? {})),
    });
    if (!options.mortal) for (const id of this.ids.slice(1)) this.setHp(id, 1_000_000);
  }

  get tick(): number {
    return this.engine.currentTick;
  }
  get world(): WorldState {
    return this.engine['worldState'];
  }
  get phaseTwo() {
    return this.encounter['phaseTwo'];
  }
  get bossTwo() {
    return this.npc(VERZIK_ACTOR_ID);
  }
  get bossThree() {
    return this.npc(VERZIK_PHASE_THREE_ID);
  }
  npc(id: ActorId) {
    const npc = this.world.getNpc(id);
    if (npc === null) throw new Error(`Expected '${id}'`);
    return npc;
  }
  actor(id: ActorId) {
    const actor = this.world.getPlayerById(id);
    if (actor === null) throw new Error(`Expected '${id}'`);
    return actor;
  }
  tileOf(id: ActorId): Coordinate {
    return this.actor(id).position;
  }

  to(tick: number, eachTick?: (tick: number) => void): this {
    while (this.engine.currentTick < tick) {
      const next = this.engine.currentTick + 1;
      eachTick?.(next);
      this.engine.advanceTick([...this.tileOf(USER)]);
      if (this.engine.currentTick !== next) throw new Error(`The fight stopped before tick ${next}`);
      this.lastEvents = this.engine.getLastTickEvents();
      this.events.push(...this.lastEvents);
    }
    return this;
  }
  step(ticks = 1): this {
    return this.to(this.tick + ticks);
  }

  put(id: ActorId, [x, y]: Coordinate): void {
    const actor = this.actor(id);
    actor.position = [x, y];
    actor.previousPosition = actor.position;
  }
  /** Puts the party on `tiles`, in its order. */
  putAll(tiles: readonly Coordinate[]): void {
    for (const [index, id] of this.ids.entries()) this.put(id, tiles[index]);
  }
  setHp(id: ActorId, hp: number, maxHp = 99): void {
    const actor = this.actor(id);
    actor.vitals = { hp, maxHp };
    actor.stats = { ...actor.stats, hitpoints: { current: hp, max: maxHp } };
  }
  /** Kills `id` at the start of the next tick, as a hazard would. */
  killNextTick(id: ActorId): void {
    const { encounter } = this;
    const due = this.tick + 1;
    const resolveHazards = encounter.resolveHazards.bind(encounter);
    encounter.resolveHazards = (ctx) => {
      const damages = resolveHazards(ctx);
      if (ctx.tick !== due) return damages;
      return [
        ...damages,
        { targetId: id, source: 'Verzik urnbomb' as const, attackType: 'typeless' as const, baseDamage: 9_999_999 },
      ];
    };
  }
  /** No more turns of hers until told. */
  hold(boss = this.world.getNpc(VERZIK_ACTOR_ID) ?? this.bossThree): void {
    boss.combat.nextActionTick = Number.POSITIVE_INFINITY;
    boss.combat.attackRange = 0;
  }

  /** Damage of one kind so far: when, on whom, how much was rolled. */
  hits(source: string) {
    return this.engine
      .getDamageHistory()
      .filter((entry) => entry.source === source)
      .map(({ tick, targetId, baseDamage }) => ({ tick, targetId, baseDamage }));
  }
  victims(source: string): ActorId[] {
    return this.hits(source).map(({ targetId }) => targetId);
  }
  /** The clips she starts, with the tick, in what has happened so far. */
  clips(bossId: ActorId): [number, string][] {
    return this.cues().flatMap(({ tick, animations }) =>
      animations.filter(({ actorId }) => actorId === bossId).map(({ clipId }): [number, string] => [tick, clipId]),
    );
  }
  cues(events: readonly GameEvent[] = this.events): readonly EncounterVisualEvent[] {
    return events.filter(isEncounterVisualEvent);
  }
  /** The overhead lines of the mistake tracker: over whom. */
  said(text: string): ActorId[] {
    return this.events.flatMap((event) =>
      event.type === 'overhead_text' && 'overheadText' in event && event.overheadText === text
        ? [(event as unknown as { anchor: { actorId: ActorId } }).anchor.actorId]
        : [],
    );
  }
  chat(): string[] {
    return this.events.flatMap((event) =>
      event.type === 'game_message'
        ? [(event as unknown as { segments: { text: string }[] }).segments.map(({ text }) => text).join('')]
        : [],
    );
  }
}
