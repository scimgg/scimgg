/**
 * A scripted Doom of Mokhaiotl run, tick by tick: the driver behind the encounter's regression tests
 * and its machine-readable traces.
 *
 * Inputs go through the engine's own action path (`SimulationEngine.applyAction` and the tick's walk
 * target), exactly as a click does once it has reached the engine, so the simulation owns the result
 * of each one. Nothing here moves an actor or decides an outcome.
 *
 * Node-safe: no render or UI import.
 */
import type { NpcActor } from '../../core/actors/NpcActor';
import type { PlayerActor } from '../../core/actors/PlayerActor';
import { type EngineAction, SimulationEngine, type SimulationEngineOptions } from '../../core/SimulationEngine';
import type { WorldState } from '../../core/WorldState';
import { doomLarvaState, isDoomEarthenShield, isDoomLarva, isDoomVolatileEarth } from '../../npcs/doom/actors';
import type { ObjType } from '../../rs/config/objtype/ObjType';
import type { ObjTypeLoader } from '../../rs/config/objtype/ObjTypeLoader';
import type { PlayerEquipment } from '../../rs/model/PlayerModelLoader';
import type { CombatSupplies } from '../../types/encounterLoadout';
import { createEmptyInventory, type Inventory } from '../../types/inventory';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../types/simulation';
import { doomArrivalTile } from './arena';
import { DOOM_BOSS_ID, DOOM_KIND } from './constants';
import { type DoomAttackRecord, DoomEncounter } from './DoomEncounter';
import type { DoomPublicState, DoomVisuals } from './snapshot';

// --- Fixture items -----------------------------------------------------------------------------------

/**
 * Combat params of the fixture's items as the pinned cache (OpenRS2 2772) gives them, so a
 * cache-free run has each weapon's real speed, range and bonuses: [param id, value]. Param ids are
 * `equipmentStats.ts`'s (0-4 attack bonuses, 10 melee strength, 12 ammo ranged strength, 13 range,
 * 14 speed, 189 worn ranged strength, 299 magic damage in tenths of a percent).
 */
const ITEM_PARAMS: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  // Scorching bow
  29591: [
    [13, 10],
    [14, 5],
    [4, 124],
    [189, 40],
  ],
  // Twisted bow
  20997: [
    [13, 10],
    [14, 6],
    [4, 70],
    [189, 20],
  ],
  // Crystal halberd
  23987: [
    [10, 118],
    [14, 7],
    [13, 2],
    [0, 85],
    [1, 110],
    [2, 5],
    [3, -4],
  ],
  // Emberlight
  29589: [
    [10, 13],
    [14, 4],
    [0, 63],
    [1, 70],
  ],
  // Purging staff
  29594: [
    [10, 62],
    [14, 5],
    [0, 10],
    [1, -5],
    [2, 83],
    [3, 37],
    [299, 100],
  ],
  // Amethyst arrow
  21326: [[12, 55]],
};

export const DOOM_FIXTURE_ITEMS = {
  scorchingBow: 29591,
  twistedBow: 20997,
  crystalHalberd: 23987,
  emberlight: 29589,
  purgingStaff: 29594,
  amethystArrow: 21326,
  anglerfish: 13441,
  superRestore: 3024,
} as const;

const TWO_HANDED: ReadonlySet<number> = new Set([29591, 20997, 23987]);
const AMMO: ReadonlySet<number> = new Set([21326]);
const WEAR_POS_WEAPON = 3;
const WEAR_POS_SHIELD = 5;
const WEAR_POS_AMMO = 13;

/** A loader for the fixture's items alone: every other id is unequippable and statless. */
export function createDoomFixtureObjTypeLoader(): ObjTypeLoader {
  return {
    load(id: number): ObjType {
      const entries = ITEM_PARAMS[id];
      return {
        id,
        name: `item-${id}`,
        params: new Map<number, number | string>(entries ?? []),
        weight: 0,
        isEquippable: () => entries !== undefined,
        wearPos1: AMMO.has(id) ? WEAR_POS_AMMO : WEAR_POS_WEAPON,
        wearPos2: TWO_HANDED.has(id) ? WEAR_POS_SHIELD : -1,
      } as unknown as ObjType;
    },
    getCount: () => 40000,
    clearCache: () => {},
  };
}

/** Worn: the Scorching bow with amethyst arrows, the Budget set's weapon. */
const FIXTURE_EQUIPMENT: PlayerEquipment = { weapon: DOOM_FIXTURE_ITEMS.scorchingBow };

/**
 * Carried: the melee punish weapon, the two larva answers, the plain bow, and supplies. Slot numbers
 * are what the tests use to check that the loadout is brought back.
 */
export const DOOM_FIXTURE_SLOTS = {
  crystalHalberd: 0,
  emberlight: 1,
  purgingStaff: 2,
  twistedBow: 3,
  firstFood: 4,
  lastFood: 11,
  firstRestore: 12,
  lastRestore: 15,
} as const;

function fixtureInventory(): Inventory {
  const inventory = createEmptyInventory();
  inventory[DOOM_FIXTURE_SLOTS.crystalHalberd] = { id: DOOM_FIXTURE_ITEMS.crystalHalberd };
  inventory[DOOM_FIXTURE_SLOTS.emberlight] = { id: DOOM_FIXTURE_ITEMS.emberlight };
  inventory[DOOM_FIXTURE_SLOTS.purgingStaff] = { id: DOOM_FIXTURE_ITEMS.purgingStaff };
  inventory[DOOM_FIXTURE_SLOTS.twistedBow] = { id: DOOM_FIXTURE_ITEMS.twistedBow };
  for (let slot = DOOM_FIXTURE_SLOTS.firstFood; slot <= DOOM_FIXTURE_SLOTS.lastFood; slot++) {
    inventory[slot] = { id: DOOM_FIXTURE_ITEMS.anglerfish };
  }
  for (let slot = DOOM_FIXTURE_SLOTS.firstRestore; slot <= DOOM_FIXTURE_SLOTS.lastRestore; slot++) {
    inventory[slot] = { id: DOOM_FIXTURE_ITEMS.superRestore };
  }
  return inventory;
}

/** Fire and aether runes for Superior Demonbane, autocast from the Purging staff. */
const FIXTURE_SUPPLIES: CombatSupplies = {
  equippedAmmo: { id: DOOM_FIXTURE_ITEMS.amethystArrow },
  quiverAmmo: null,
  runePouch: { kind: 'divine', slots: [{ id: 560 }, { id: 554 }, { id: 565 }, { id: 30843 }] },
  blowpipe: null,
  selectedSpell: 'Superior Demonbane',
  spellbook: 'arceuus',
};

// --- Inputs ------------------------------------------------------------------------------------------

export type DoomTarget = 'doom' | 'larva' | 'earth' | { readonly id: string };

/** One input, as the engine receives it. */
export type DoomInput =
  | { readonly kind: 'attack'; readonly target: DoomTarget }
  | { readonly kind: 'walk'; readonly to: Coordinate }
  | { readonly kind: 'prayer'; readonly prayer: 'melee' | 'missiles' | 'magic' | 'off' }
  /** Equips the carried item with this id. */
  | { readonly kind: 'equip'; readonly item: number }
  /** Eats or drinks the first carried item with this id. */
  | { readonly kind: 'use'; readonly item: number }
  | { readonly kind: 'spec' };

export const attack = (target: DoomTarget = 'doom'): DoomInput => ({ kind: 'attack', target });
export const walk = (x: number, y: number): DoomInput => ({ kind: 'walk', to: [x, y] });
export const pray = (prayer: 'melee' | 'missiles' | 'magic' | 'off'): DoomInput => ({ kind: 'prayer', prayer });
export const equip = (item: number): DoomInput => ({ kind: 'equip', item });
export const use = (item: number): DoomInput => ({ kind: 'use', item });
export const spec = (): DoomInput => ({ kind: 'spec' });

const PRAYERS = {
  melee: PrayerType.ProtectMelee,
  missiles: PrayerType.ProtectRange,
  magic: PrayerType.ProtectMagic,
  off: null,
} as const;

function describe(input: DoomInput): string {
  switch (input.kind) {
    case 'attack':
      return `attack ${typeof input.target === 'string' ? input.target : input.target.id}`;
    case 'walk':
      return `walk ${input.to[0]},${input.to[1]}`;
    case 'prayer':
      return input.prayer === 'off' ? 'prayer off' : `Protect from ${input.prayer}`;
    case 'equip':
      return `equip ${input.item}`;
    case 'use':
      return `use ${input.item}`;
    case 'spec':
      return 'special attack';
  }
}

// --- Rows --------------------------------------------------------------------------------------------

export interface DoomTraceDamage {
  /** `DoomOfMokhaiotl` for his projectiles and tongue, otherwise the hazard's own name. */
  readonly source: string;
  readonly damage: number;
  /** For a prayable hit: whether the protection prayer up as it was judged matched. */
  readonly prayedCorrectly: boolean | null;
}

export interface DoomTraceRow {
  readonly engineTick: number;
  /** Ticks since the Doom of the delve being fought appeared (T0), or null before he has. */
  readonly tick: number | null;
  readonly stage: DoomPublicState['stage'];
  readonly phase: DoomPublicState['phase'];
  readonly inputs: readonly string[];
  readonly playerTile: Coordinate;
  readonly playerHp: number;
  readonly playerPrayerPoints: number;
  readonly playerPrayer: string | null;
  readonly playerWeapon: number | null;
  readonly specialEnergy: number;
  /** The player's attack started this tick: its target and the tick its hit is due. */
  readonly playerShot: { readonly target: string; readonly impactTick: number } | null;
  readonly bossTile: Coordinate | null;
  readonly bossHp: number | null;
  readonly bossForm: number | null;
  readonly bossHitsplats: readonly number[];
  readonly charge: DoomPublicState['charge'];
  /** Attacks the Doom started this tick. */
  readonly attacks: readonly DoomAttackRecord[];
  /** Damage the player took this tick. */
  readonly damage: readonly DoomTraceDamage[];
  /** `style`: the larva's style, the one it lets through. */
  readonly larvae: readonly {
    readonly id: string;
    readonly tile: Coordinate;
    readonly style: string;
  }[];
  readonly earth: number;
  readonly earthenShield: Coordinate | null;
  readonly acid: number;
  readonly rocks: number;
  readonly demonicCharge: number;
  readonly messages: readonly string[];
}

export interface DoomRunOptions {
  readonly seed: number;
  readonly mechanics?: Partial<MechanicsConfig>;
  /** Labels the engine's combat stream, for a run that has to force the player's rolls. */
  readonly combatDecisions?: SimulationEngineOptions['combatDecisions'];
}

export interface DoomRun {
  readonly engine: SimulationEngine;
  readonly encounter: DoomEncounter;
  readonly world: WorldState;
  readonly player: PlayerActor;
  /** Applies the tick's inputs, advances one tick, and returns its row. */
  step(inputs?: readonly DoomInput[]): DoomTraceRow;
  /** Steps with no input until `done` holds or `limit` ticks have run; returns the rows. */
  stepUntil(
    done: (row: DoomTraceRow) => boolean,
    limit?: number,
    inputs?: (row: DoomTraceRow | null) => readonly DoomInput[],
  ): DoomTraceRow[];
  state(): DoomPublicState;
  visuals(): DoomVisuals;
  boss(): NpcActor | null;
}

function nearest(player: PlayerActor, npcs: readonly NpcActor[]): NpcActor | null {
  let best: NpcActor | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const npc of npcs) {
    const distance = Math.max(
      Math.abs(npc.position[0] - player.position[0]),
      Math.abs(npc.position[1] - player.position[1]),
    );
    if (distance < bestDistance) {
      best = npc;
      bestDistance = distance;
    }
  }
  return best;
}

/** A live run on the fixture loadout, for tests that step it themselves. */
export function startDoomRun(options: DoomRunOptions): DoomRun {
  const encounter = new DoomEncounter(options.seed);
  // Both streams are pinned by the seed: the encounter's (the Doom's choices) and the engine's (the
  // player's own rolls), so a run replays tick for tick.
  const engine = new SimulationEngine({
    encounter,
    startPos: doomArrivalTile(),
    combatSeed: options.seed,
    combatDecisions: options.combatDecisions,
    initialInventory: fixtureInventory(),
    objTypeLoader: createDoomFixtureObjTypeLoader(),
    mechanics: { ...options.mechanics },
  });
  engine.setMechanicsConfig({ ...options.mechanics });
  engine.setCombatSupplies(FIXTURE_SUPPLIES);
  engine.setEquipment({ ...FIXTURE_EQUIPMENT });
  // The engine exposes no world accessor; tests and this driver read it the same way.
  const world = (engine as unknown as { worldState: WorldState }).worldState;
  const player = world.getPlayer();
  if (!player) throw new Error('The run has no player');

  // The tile last clicked on, until the player stands on it; otherwise the click target is their own tile.
  let walkTarget: Coordinate | null = null;

  const snapshot = (): { state: DoomPublicState; visuals: DoomVisuals } => {
    const value = engine.getEncounterSnapshot();
    if (value.kind !== DOOM_KIND) throw new Error('Not a Doom run');
    return value as unknown as { state: DoomPublicState; visuals: DoomVisuals };
  };
  const bossOf = (): NpcActor | null => world.getNpcs().find((npc) => npc.id === DOOM_BOSS_ID) ?? null;

  const targetId = (target: DoomTarget): string | null => {
    if (typeof target !== 'string') return target.id;
    if (target === 'doom') return bossOf()?.id ?? null;
    const pool = world
      .getNpcs()
      .filter((npc) => npc.alive && (target === 'larva' ? isDoomLarva(npc) : isDoomVolatileEarth(npc)));
    return nearest(player, pool)?.id ?? null;
  };

  const act = (action: EngineAction): void => engine.applyAction(action);

  const step = (inputs: readonly DoomInput[] = []): DoomTraceRow => {
    for (const input of inputs) {
      switch (input.kind) {
        case 'attack': {
          const id = targetId(input.target);
          if (id !== null) {
            act({ type: 'attackTarget', targetId: id });
            walkTarget = null;
          }
          break;
        }
        case 'walk':
          act({ type: 'attackTarget', targetId: null });
          walkTarget = [...input.to] as Coordinate;
          break;
        case 'prayer':
          act({ type: 'protectionPrayer', prayer: PRAYERS[input.prayer] });
          break;
        case 'equip': {
          const inventoryIndex = player.inventory.findIndex((item) => item?.id === input.item);
          const slot = engine.getItemEquipSlot(input.item);
          if (inventoryIndex !== -1 && slot !== null)
            act({ type: 'equipFromInventory', inventoryIndex, itemId: input.item, slot });
          break;
        }
        case 'use': {
          const inventoryIndex = player.inventory.findIndex((item) => item?.id === input.item);
          if (inventoryIndex !== -1) act({ type: 'itemAction', inventoryIndex });
          break;
        }
        case 'spec':
          act({ type: 'specialAttackToggle' });
          break;
      }
    }

    const before = world.tick;
    engine.advanceTick(walkTarget ?? ([...player.position] as Coordinate));
    const engineTick = world.tick;
    // A run that cannot advance (the player has died, or it has resolved) is a scenario error, not a tick.
    if (engineTick === before) throw new Error(`The run stopped at engine tick ${before}`);
    const events = engine.getLastTickEvents();
    const { state, visuals } = snapshot();
    // Reached, or moved off it by a landing or a shove: the click is spent either way.
    if (
      walkTarget &&
      (state.stage === 'arrival' || (player.position[0] === walkTarget[0] && player.position[1] === walkTarget[1]))
    ) {
      walkTarget = null;
    }
    const boss = bossOf();
    const shot = events.find(
      (event): event is Extract<typeof event, { type: 'attack_started' }> =>
        event.type === 'attack_started' && event.sourceId === player.id,
    );
    const damage: DoomTraceDamage[] = engine
      .getDamageHistory()
      .filter((entry) => entry.tick === engineTick && entry.targetId === player.id)
      .map((entry) => ({
        source: String(entry.source),
        damage: entry.effectiveDamage,
        prayedCorrectly: entry.prayedCorrectly,
      }));
    const npcs = world.getNpcs();
    const shield = npcs.find((npc) => isDoomEarthenShield(npc));
    return {
      engineTick,
      tick: state.bossSpawnTick !== null && engineTick >= state.bossSpawnTick ? engineTick - state.bossSpawnTick : null,
      stage: state.stage,
      phase: state.phase,
      inputs: inputs.map(describe),
      playerTile: [...player.position] as Coordinate,
      playerHp: player.vitals.hp,
      playerPrayerPoints: player.prayerState.points,
      playerPrayer: player.activePrayer,
      playerWeapon: player.equipment.weapon ?? null,
      specialEnergy: player.specialAttack.energy,
      playerShot: shot ? { target: shot.targetId, impactTick: engineTick + (shot.impactDelayTicks ?? 0) } : null,
      bossTile: boss ? ([...boss.position] as Coordinate) : null,
      bossHp: boss ? boss.vitals.hp : null,
      bossForm: boss ? (boss.npcTypeId ?? null) : null,
      bossHitsplats: events
        .filter(
          (event): event is Extract<typeof event, { type: 'hitsplat_spawned' }> =>
            event.type === 'hitsplat_spawned' && boss !== null && event.targetId === boss.id,
        )
        .map((event) => event.amount),
      charge: state.charge,
      attacks: encounter.getTickAttacks(engineTick),
      damage,
      larvae: npcs
        .filter((npc) => npc.alive && isDoomLarva(npc))
        .map((npc) => {
          const state = doomLarvaState(npc);
          return {
            id: npc.id,
            tile: [...npc.position] as Coordinate,
            style: state?.style ?? 'range',
          };
        }),
      earth: npcs.filter((npc) => npc.alive && isDoomVolatileEarth(npc)).length,
      earthenShield: shield ? ([...shield.position] as Coordinate) : null,
      acid: visuals.acid.length,
      rocks: visuals.rocks.length,
      demonicCharge: state.demonicCharge,
      messages: events
        .filter((event): event is Extract<typeof event, { type: 'game_message' }> => event.type === 'game_message')
        .map((event) => event.segments.map((segment) => segment.text).join('')),
    };
  };

  const stepUntil: DoomRun['stepUntil'] = (done, limit = 400, inputs = () => []) => {
    const rows: DoomTraceRow[] = [];
    let last: DoomTraceRow | null = null;
    for (let count = 0; count < limit; count++) {
      last = step(inputs(last));
      rows.push(last);
      if (done(last)) return rows;
    }
    throw new Error(`Not reached within ${limit} ticks (engine tick ${world.tick})`);
  };

  return {
    engine,
    encounter,
    world,
    player,
    step,
    stepUntil,
    state: () => snapshot().state,
    visuals: () => snapshot().visuals,
    boss: bossOf,
  };
}

// --- CSV ---------------------------------------------------------------------------------------------

const CSV_COLUMNS = [
  'engine_tick',
  'tick',
  'stage',
  'phase',
  'inputs',
  'player_x',
  'player_y',
  'player_hp',
  'player_prayer_points',
  'player_prayer',
  'player_weapon',
  'special_energy',
  'shot_target',
  'shot_impact_tick',
  'boss_x',
  'boss_y',
  'boss_hp',
  'boss_form',
  'boss_hitsplats',
  'charge_kind',
  'charge_fire_tick',
  'attacks',
  'damage',
  'larvae',
  'volatile_earth',
  'earthen_shield',
  'acid_tiles',
  'rocks',
  'demonic_charge',
  'messages',
] as const;

const csvCell = (value: string | number | null): string => {
  const text = value === null ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** One line per tick; lists inside a cell are joined with `|`. */
export function doomTraceCsv(rows: readonly DoomTraceRow[]): string {
  const lines = [CSV_COLUMNS.join(',')];
  for (const row of rows) {
    lines.push(
      [
        row.engineTick,
        row.tick,
        row.stage,
        row.phase,
        row.inputs.join('|'),
        row.playerTile[0],
        row.playerTile[1],
        row.playerHp,
        row.playerPrayerPoints,
        row.playerPrayer,
        row.playerWeapon,
        row.specialEnergy,
        row.playerShot?.target ?? null,
        row.playerShot?.impactTick ?? null,
        row.bossTile?.[0] ?? null,
        row.bossTile?.[1] ?? null,
        row.bossHp,
        row.bossForm,
        row.bossHitsplats.join('|'),
        row.charge?.kind ?? null,
        row.charge?.fireTick ?? null,
        row.attacks
          .map((entry) => `${entry.name}${entry.style ? `:${entry.style}` : ''}@${entry.impactTick}`)
          .join('|'),
        row.damage.map((entry) => `${entry.source}:${entry.damage}`).join('|'),
        row.larvae.map((larva) => `${larva.style}@${larva.tile[0]}/${larva.tile[1]}`).join('|'),
        row.earth,
        row.earthenShield ? `${row.earthenShield[0]}/${row.earthenShield[1]}` : null,
        row.acid,
        row.rocks,
        row.demonicCharge,
        row.messages.join('|'),
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}
