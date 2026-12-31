import { describe, expect, it } from 'vitest';
import { selectInfoboxes } from '../../components/InfoBox/selectInfoboxes';
import { RUNE } from '../../data/spellRunes';
import { LobbyEncounter } from '../../encounters/lobby/LobbyEncounter';
import { diffResumableState } from '../../replay/resumableState';
import { createEmptyCombatSupplies } from '../../types/encounterLoadout';
import { createEmptyInventory } from '../../types/inventory';
import { type Coordinate, PrayerType } from '../../types/simulation';
import type { SpellbookType } from '../../types/spellbook';
import type { NpcActor } from '../actors/NpcActor';
import type { PlayerActor } from '../actors/PlayerActor';
import type {
  EncounterContext,
  EncounterEngineRules,
  EnvironmentalDamage,
  NpcAttackRequest,
} from '../encounters/types';
import { isCoreEvent } from '../events/types';
import { PlayerInputDriver } from '../playerInput';
import { VENOM_THRESHOLD } from '../poison';
import { type EngineAction, SimulationEngine } from '../SimulationEngine';
import { activeSpellbook, type SwappableSpellbook } from '../spellbookSwap';

const START: Coordinate = [31, 25];
const NPC_ID = 'target';
const BOOK_OF_THE_DEAD = 25818;
const KARAMBWAN = 3144;
const ALL_RUNES = Object.values(RUNE);
const KARAMBWAN_SLOT = ALL_RUNES.length;
const BOOK_SLOT = KARAMBWAN_SLOT + 1;

/** The lobby with no intro, whose hazards and NPC attacks land on the ticks a test names. */
class ScriptedEncounter extends LobbyEncounter {
  readonly hazards = new Map<number, EnvironmentalDamage>();
  readonly lateHazards = new Map<number, EnvironmentalDamage>();
  readonly attacks = new Map<number, Partial<NpcAttackRequest>>();
  readonly teleports = new Map<number, Coordinate>();
  readonly shoves = new Map<number, Coordinate>();
  readonly locks = new Map<number, number>();
  readonly binds = new Map<number, number>();
  readonly stunned = new Set<number>();

  constructor(private readonly npcs: NpcActor[]) {
    super();
  }

  override getIntroConfig(): null {
    return null;
  }

  getEngineRules(): EncounterEngineRules {
    return { playerStunned: (ctx) => this.stunned.has(ctx.tick) };
  }

  acceptsInput(): boolean {
    return true;
  }

  override createNpcs(): NpcActor[] {
    return this.npcs;
  }

  override resolveHazards(ctx: EncounterContext): EnvironmentalDamage[] {
    const hazard = this.hazards.get(ctx.tick);
    return hazard ? [hazard] : [];
  }

  prepareNpcBand(ctx: EncounterContext): void {
    const teleport = this.teleports.get(ctx.tick);
    if (teleport) ctx.teleportPlayer(teleport, 1024);
    const shove = this.shoves.get(ctx.tick);
    if (shove) ctx.forceMovePlayer(shove);
    const lock = this.locks.get(ctx.tick);
    if (lock !== undefined) ctx.lockPlayerActionsUntil(lock);
    const bind = this.binds.get(ctx.tick);
    if (bind !== undefined) ctx.bindPlayerMovementUntil(bind);
  }

  processNpcTick(npc: NpcActor, ctx: EncounterContext) {
    const attack = this.attacks.get(ctx.tick);
    return {
      npcAttacks: attack
        ? [
            {
              attackerId: npc.id,
              targetId: 'player',
              style: 'melee' as const,
              attackKind: 'melee_crush' as const,
              rolledDamage: 10,
              accuracySucceeded: true,
              impactDelayTicks: 0,
              sourceDeathPolicy: 'cancel-before-impact' as const,
              ...attack,
            },
          ]
        : [],
      environmentalDamages: [],
    };
  }

  override processPostTick(ctx: EncounterContext): EnvironmentalDamage[] {
    const hazard = this.lateHazards.get(ctx.tick);
    return hazard ? [hazard] : [];
  }
}

function makeNpc(position: Coordinate): NpcActor {
  return {
    id: NPC_ID,
    kind: 'npc',
    role: 'boss',
    alive: true,
    position,
    previousPosition: position,
    facing: 0,
    size: 1,
    vitals: { hp: 1000, maxHp: 1000 },
    npcTypeId: 1,
    archetypeId: 'test-swap-target',
    history: new Map(),
    combat: {
      attackSpeed: 4,
      attackRange: 1,
      attackStyle: 'melee',
      nextActionTick: 0,
      lastAttackTick: null,
      targetId: null,
      animations: { idle: null, walk: null, run: null, attack: null, death: null },
    },
  };
}

function boot({
  npcAt = [32, 25] as Coordinate,
  spellbook = 'lunar' as SpellbookType,
  runes = ALL_RUNES as readonly number[],
  infiniteHealth = false,
} = {}) {
  const encounter = new ScriptedEncounter([makeNpc(npcAt)]);
  const inventory = createEmptyInventory();
  runes.forEach((id, index) => {
    inventory[index] = { id, quantity: 1000 };
  });
  inventory[KARAMBWAN_SLOT] = { id: KARAMBWAN };
  inventory[BOOK_SLOT] = { id: BOOK_OF_THE_DEAD };
  const engine = new SimulationEngine({ encounter, startPos: START, initialInventory: inventory, combatSeed: 5 });
  engine.setMechanicsConfig({ infiniteHealth });
  engine.setCombatSupplies({ ...createEmptyCombatSupplies(), spellbook });
  const player = engine['worldState'].getPlayer() as PlayerActor;
  const driver = new PlayerInputDriver(engine);
  const act = (...actions: EngineAction[]) => {
    for (const action of actions) driver.apply({ kind: 'action', action } as Parameters<typeof driver.apply>[0]);
  };
  const walk = (to: Coordinate) => driver.apply({ kind: 'walk', to });
  const step = () => driver.advance([player.position[0], player.position[1]]);
  const swapTo = (book: SwappableSpellbook) => act({ type: 'castSpellbookSwap', book });
  /** Runs quiet ticks first, so ticks can be named before the cast, then casts. T is the tick it returns. */
  const cast = (book: SwappableSpellbook = 'arceuus') => {
    swapTo(book);
    step();
    return engine.currentTick;
  };
  const readyOn = (tick: number) => engine['combatSystem']['nextAttackTickByActor'].set('player', tick);
  /** `run(offsets, each)` steps once per offset after the current tick, returning what `read` says each time. */
  const eachTick = <T>(count: number, read: () => T): T[] =>
    Array.from({ length: count }, () => {
      step();
      return read();
    });
  const attacked = () =>
    engine.getLastTickEvents().some((event) => event.type === 'attack_started' && event.sourceId === 'player');
  const splats = () =>
    engine
      .getLastTickEvents()
      .flatMap((event) => (event.type === 'hitsplat_spawned' && event.targetId === 'player' ? [event.amount] : []));
  const at = () => [...player.position];
  return { engine, encounter, player, driver, act, walk, step, swapTo, cast, readyOn, eachTick, attacked, splats, at };
}

const attack: EngineAction = { type: 'attackTarget', targetId: NPC_ID };
const thrall: EngineAction = { type: 'castThrall', spellName: 'Resurrect Greater Ghost' };
const pray = (prayer: PrayerType): EngineAction => ({ type: 'protectionPrayer', prayer });
const hazard = (baseDamage: number): EnvironmentalDamage => ({ baseDamage, attackType: 'typeless', source: 'Waves' });

// docs/architecture/spellbook-swap.md
describe('casting Spellbook Swap', () => {
  it('lends the chosen book from its tick and shows the cast', () => {
    const { engine, player, cast } = boot();
    cast('ancient');
    expect(activeSpellbook(player)).toBe('ancient');
    expect(player.combatSupplies.spellbook).toBe('lunar');
    expect(engine.getState()).toMatchObject({
      swappedSpellbook: { book: 'ancient', ticksRemaining: 200 },
      playerCombatSupplies: { spellbook: 'lunar' },
    });
    expect(engine.getLastTickEvents().filter((event) => event.type === 'spell_self_cast')).toEqual([
      expect.objectContaining({ animationId: 6299, spotAnimId: 1062 }),
    ]);
    expect(selectInfoboxes(engine.getState()).find((box) => box.id === 'spellbook-swap')).toMatchObject({
      ticksRemaining: 200,
      tooltipTitle: 'Spellbook Swap',
    });
  });

  it.each<[string, Parameters<typeof boot>[0]]>([
    ['off the Lunar book', { spellbook: 'standard' }],
    ['without law runes', { runes: ALL_RUNES.filter((id) => id !== RUNE.law) }],
  ])('refuses the cast %s, and nothing is held up', (_name, options) => {
    const { engine, act, cast, attacked } = boot(options);
    act(attack);
    cast();
    expect(engine.getState().swappedSpellbook).toBeUndefined();
    expect(attacked()).toBe(true);
  });

  it('needs 96 Magic, boosts counted', () => {
    const { player, cast } = boot();
    player.stats = { ...player.stats, magic: { current: 95, max: 99 } };
    cast();
    expect(activeSpellbook(player)).toBe('lunar');
    player.stats = { ...player.stats, magic: { current: 96, max: 90 } };
    cast();
    expect(activeSpellbook(player)).toBe('arceuus');
  });

  it('is refused while already swapped', () => {
    const { player, cast, eachTick } = boot();
    cast('arceuus');
    eachTick(5, () => null);
    cast('ancient');
    expect(activeSpellbook(player)).toBe('arceuus');
  });
});

describe('attacks around a Spellbook Swap', () => {
  it.each([
    [0, 3],
    [3, 3],
    [4, 4],
    [6, 6],
  ])('a target clicked before it, with the weapon ready on T+%i, is attacked on T+%i', (ready, first) => {
    const { engine, act, readyOn, swapTo, step, eachTick, attacked } = boot();
    const castTick = engine.currentTick + 1;
    readyOn(castTick + ready);
    act(attack);
    swapTo('arceuus');
    step();
    const ticks = [attacked(), ...eachTick(7, attacked)].flatMap((hit, offset) => (hit ? [offset] : []));
    expect(ticks[0]).toBe(first);
  });

  it('leaves an attack on the tick before it alone, and adds nothing to its cooldown', () => {
    const { engine, act, step, cast, attacked } = boot();
    act(attack);
    step();
    expect(attacked()).toBe(true);
    const ready = engine.getPlayerNextAttackTick('player');
    cast();
    expect(engine.getPlayerNextAttackTick('player')).toBe(ready);
  });

  it('takes a target clicked on the cast tick in either order', () => {
    const { swapTo, act, step, eachTick, attacked } = boot();
    swapTo('arceuus');
    act(attack);
    step();
    expect([attacked(), ...eachTick(3, attacked)]).toEqual([false, false, false, true]);
  });

  it.each([1, 2, 3])('drops a target first clicked for T+%i', (offset) => {
    const { act, cast, eachTick, attacked, engine } = boot();
    cast();
    eachTick(offset - 1, () => null);
    act(attack);
    expect(eachTick(6 - offset, attacked)).not.toContain(true);
    expect(engine.getAttackTarget()).toBeNull();
  });

  it('attacks a target clicked for T+4 on T+4', () => {
    const { act, cast, step, eachTick, attacked } = boot();
    cast();
    eachTick(3, () => null);
    act(attack);
    step();
    expect(attacked()).toBe(true);
  });

  it('keeps the target when another click is dropped', () => {
    const { act, walk, swapTo, step, eachTick, attacked, at } = boot();
    act(attack);
    swapTo('arceuus');
    step();
    walk([31, 20]);
    expect(eachTick(3, attacked)).toEqual([false, false, true]);
    expect(at()).toEqual(START);
  });
});

describe('walking around a Spellbook Swap', () => {
  it('holds a player who stood on the cast tick until T+4, the clicks before it dropped', () => {
    const { walk, cast, eachTick, step, at } = boot();
    cast();
    walk([31, 33]);
    expect(eachTick(3, at)).toEqual([START, START, START]);
    step();
    expect(at()).toEqual(START);
    walk([31, 33]);
    step();
    expect(at()).toEqual([31, 27]);
  });

  it.each(['before', 'after'])('walks to a tile clicked %s it on its tick, through the delay', (order) => {
    const { walk, swapTo, step, eachTick, at, driver } = boot();
    if (order === 'before') walk([31, 33]);
    swapTo('arceuus');
    if (order === 'after') walk([31, 33]);
    step();
    expect(at()).toEqual([31, 27]);
    // Dropped, without ending the walk under way.
    walk([35, 25]);
    expect(eachTick(3, at)).toEqual([
      [31, 29],
      [31, 31],
      [31, 33],
    ]);
    expect(driver.walkTarget).toEqual([31, 33]);
  });

  describe('toward an NPC out of reach', () => {
    /** Where the player is on T to T+5, and the offset of their first attack. */
    const outcome = ({ step, at, attacked }: ReturnType<typeof boot>) => {
      const tiles: number[][] = [];
      let firstAttack: number | null = null;
      for (let offset = 0; offset <= 5; offset++) {
        step();
        tiles.push(at());
        if (attacked()) firstAttack ??= offset;
      }
      return { tiles, firstAttack };
    };

    it.each(['before', 'after'])('waits for T+3 with a target clicked %s it, and attacks as it arrives', (order) => {
      const run = boot({ npcAt: [31, 28] });
      if (order === 'before') run.act(attack);
      run.swapTo('arceuus');
      if (order === 'after') run.act(attack);
      expect(outcome(run)).toEqual({
        tiles: [START, START, START, [31, 27], [31, 27], [31, 27]],
        firstAttack: 3,
      });
    });

    it.each(['before', 'after'])('waits just the same after stepping back on T-1, clicked %s it', (order) => {
      const run = boot({ npcAt: [31, 28] });
      run.walk([31, 23]);
      run.step();
      expect(run.at()).toEqual([31, 23]);
      if (order === 'before') run.act(attack);
      run.swapTo('arceuus');
      if (order === 'after') run.act(attack);
      expect(outcome(run)).toEqual({
        tiles: [
          [31, 23],
          [31, 23],
          [31, 23],
          [31, 25],
          [31, 27],
          [31, 27],
        ],
        firstAttack: 4,
      });
    });

    it('keeps running to a target it was already running to, clicked again or not', () => {
      for (const again of [false, true]) {
        const run = boot({ npcAt: [31, 34] });
        run.act(attack);
        run.step();
        expect(run.at()).toEqual([31, 27]);
        if (again) run.act(attack);
        run.swapTo('arceuus');
        expect(outcome(run)).toEqual({
          tiles: [
            [31, 29],
            [31, 31],
            [31, 33],
            [31, 33],
            [31, 33],
            [31, 33],
          ],
          firstAttack: 3,
        });
      }
    });

    it('waits for T+3 to follow a target that moved off while the player stood', () => {
      const run = boot();
      run.act(attack);
      run.step();
      expect(run.attacked()).toBe(true);
      const npc = run.engine['worldState'].getNpc(NPC_ID) as NpcActor;
      npc.position = [31, 30];
      npc.previousPosition = npc.position;
      run.swapTo('arceuus');
      expect(outcome(run)).toEqual({
        tiles: [START, START, START, [31, 27], [31, 29], [31, 29]],
        firstAttack: 4,
      });
    });

    it('does the same for an NPC option', () => {
      const run = boot({ npcAt: [31, 30] });
      const talk: EngineAction = { type: 'npcInteraction', targetId: NPC_ID };
      run.act(talk);
      run.swapTo('arceuus');
      expect(outcome(run).tiles.slice(0, 5)).toEqual([START, START, START, [31, 27], [31, 29]]);

      const running = boot({ npcAt: [31, 32] });
      running.act(talk);
      running.step();
      running.swapTo('arceuus');
      expect(outcome(running).tiles.slice(0, 2)).toEqual([
        [31, 29],
        [31, 31],
      ]);
    });
  });

  it('loses the walk to a teleport, a shove or a bind during the delay', () => {
    for (const end of ['teleports', 'shoves', 'binds'] as const) {
      const { walk, encounter, engine, swapTo, step, eachTick, at, driver } = boot();
      walk([31, 33]);
      swapTo('arceuus');
      step();
      const next = engine.currentTick + 1;
      if (end === 'binds') encounter.binds.set(next, next + 1);
      else encounter[end].set(next, [35, 25]);
      step();
      const landed = end === 'binds' ? [31, 27] : [35, 25];
      expect(at(), end).toEqual(landed);
      expect(driver.walkTarget, end).toBeNull();
      expect(eachTick(4, at), end).toEqual([landed, landed, landed, landed]);
    }
  });

  it('says a ground click is held while it would be dropped', () => {
    const { engine, cast, eachTick } = boot();
    cast();
    expect([engine.isWalkHeldNextTick(), ...eachTick(3, () => engine.isWalkHeldNextTick())]).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });
});

describe('other clicks around a Spellbook Swap', () => {
  it('drops food, gear, spells, run and autocast for T+1 to T+3, and takes them for T+4', () => {
    const { engine, player, act, cast, step } = boot();
    player.vitals.hp = 50;
    cast();
    const clicks: EngineAction[] = [
      { type: 'itemAction', inventoryIndex: KARAMBWAN_SLOT },
      { type: 'runToggle' },
      { type: 'castDeathCharge' },
      thrall,
      { type: 'attackStyleChange', index: 2 },
      { type: 'selectedSpellChange', spellName: 'Fire Surge' },
    ];
    for (let offset = 1; offset <= 3; offset++) {
      act(...clicks);
      step();
      expect(player.inventory[KARAMBWAN_SLOT], `T+${offset}`).toEqual({ id: KARAMBWAN });
      expect(player.isRunEnabled).toBe(true);
      expect(player.combatTimers).toMatchObject({ deathChargeCooldownTicks: 0, resurrectCooldownTicks: 0 });
      expect(player.selectedAttackStyleIndex).not.toBe(2);
      expect(player.combatSupplies.selectedSpell).not.toBe('Fire Surge');
      expect(engine.getState().swappedSpellbook?.book).toBe('arceuus');
    }
    act(...clicks.filter((click) => click.type !== 'castDeathCharge'));
    step();
    expect(player.inventory[KARAMBWAN_SLOT]).toBeNull();
    expect(player.isRunEnabled).toBe(false);
    expect(player.combatTimers.resurrectCooldownTicks).toBeGreaterThan(0);
    expect(player.selectedAttackStyleIndex).toBe(2);
  });

  it('drops what is clicked after it on its own tick and takes what is clicked before', () => {
    const eat: EngineAction = { type: 'itemAction', inventoryIndex: KARAMBWAN_SLOT };
    for (const order of ['before', 'after']) {
      const { player, act, swapTo, step } = boot();
      player.vitals.hp = 50;
      if (order === 'before') act(eat);
      swapTo('arceuus');
      if (order === 'after') act(eat);
      step();
      expect(player.inventory[KARAMBWAN_SLOT] === null, order).toBe(order === 'before');
    }
  });

  it('holds prayer clicks and applies them on T+3 in the order they were made', () => {
    const { engine, player, act, swapTo, step, eachTick } = boot();
    swapTo('arceuus');
    act(pray(PrayerType.ProtectMagic));
    step();
    expect(player.activePrayer).toBeNull();
    // The button answers at once, as any prayer click does.
    expect(engine.getState().pendingProtectionPrayer).toEqual([true, PrayerType.ProtectMagic]);
    act(pray(PrayerType.ProtectRange));
    step();
    act({ type: 'offensivePrayer', prayer: PrayerType.Piety }, pray(PrayerType.ProtectMelee));
    step();
    expect(player.activePrayer).toBeNull();
    act(pray(PrayerType.ProtectMagic));
    step();
    expect(player.activePrayer).toBe(PrayerType.ProtectMagic);
    expect(player.boostPrayers).toEqual([PrayerType.Piety]);
    expect(engine.getLastTickEvents().flatMap((event) => (event.type === 'prayer_changed' ? [event.to] : []))).toEqual([
      PrayerType.ProtectMagic,
      PrayerType.ProtectRange,
      PrayerType.Piety,
      PrayerType.ProtectMelee,
      PrayerType.ProtectMagic,
    ]);
    expect(eachTick(1, () => player.activePrayer)).toEqual([PrayerType.ProtectMagic]);
  });

  it('loses held prayer clicks to an action lock', () => {
    const { engine, encounter, player, act, cast, step, eachTick } = boot();
    cast();
    encounter.locks.set(engine.currentTick + 1, engine.currentTick + 5);
    act(pray(PrayerType.ProtectMagic));
    step();
    expect(eachTick(5, () => player.activePrayer)).toEqual([null, null, null, null, null]);
  });

  it('keeps held prayer clicks through a stun', () => {
    const { engine, encounter, player, act, cast, step, eachTick } = boot();
    const castTick = cast();
    for (let tick = castTick + 1; tick <= castTick + 3; tick++) encounter.stunned.add(tick);
    act(pray(PrayerType.ProtectMagic));
    step();
    expect(eachTick(2, () => player.activePrayer)).toEqual([null, PrayerType.ProtectMagic]);
    expect(engine.wasLastTickStunned()).toBe(true);
  });
});

describe('hits around a Spellbook Swap', () => {
  it('lands everything due on T, T+1 and T+2 on T+3, each on its own', () => {
    const { engine, encounter, swapTo, step, eachTick, splats, player } = boot();
    // In flight before the cast, due on T+1.
    encounter.attacks.set(engine.currentTick + 1, {
      rolledDamage: 7,
      impactDelayTicks: 2,
      sourceDeathPolicy: 'persist',
    });
    step();
    const cast = engine.currentTick + 1;
    encounter.hazards.set(cast, hazard(1));
    encounter.attacks.set(cast, { rolledDamage: 2 });
    encounter.hazards.set(cast + 1, hazard(3));
    encounter.attacks.set(cast + 2, { rolledDamage: 4 });
    encounter.lateHazards.set(cast + 2, hazard(5));
    encounter.hazards.set(cast + 3, hazard(6));
    swapTo('arceuus');
    step();
    expect([splats(), ...eachTick(2, splats)]).toEqual([[], [], []]);
    expect(player.vitals.hp).toBe(99);
    step();
    expect(splats()).toEqual([6, 1, 2, 3, 7, 4, 5]);
    expect(player.vitals.hp).toBe(99 - 28);
    expect(engine.getDamageHistory().every((hit) => hit.tick === cast + 3)).toBe(true);
  });

  it('does not hold a hit due before it or after it', () => {
    const { engine, encounter, step, cast, eachTick, splats } = boot();
    encounter.hazards.set(engine.currentTick + 1, hazard(8));
    step();
    expect(splats()).toEqual([8]);
    const castTick = cast();
    encounter.hazards.set(castTick + 4, hazard(9));
    expect(eachTick(4, splats)).toEqual([[], [], [], [9]]);
  });

  it('kills on T+3 with the hit that empties the player, and the rest never land', () => {
    const { engine, encounter, player, step, swapTo, eachTick, splats } = boot();
    player.vitals.hp = 10;
    const cast = engine.currentTick + 1;
    encounter.hazards.set(cast, hazard(6));
    encounter.hazards.set(cast + 1, hazard(6));
    encounter.hazards.set(cast + 2, hazard(6));
    swapTo('arceuus');
    step();
    expect(eachTick(2, () => player.alive)).toEqual([true, true]);
    step();
    expect(player.alive).toBe(false);
    expect(splats()).toEqual([6, 6]);
  });

  it('meets the overhead a hit came due under, not one that waited beside it', () => {
    const { engine, encounter, act, swapTo, step, eachTick, splats, player } = boot();
    act(pray(PrayerType.ProtectMelee));
    const cast = engine.currentTick + 1;
    encounter.attacks.set(cast + 1, { rolledDamage: 10 });
    encounter.hazards.set(cast + 2, { baseDamage: 10, attackType: 'melee', source: 'Waves' });
    swapTo('arceuus');
    act(pray(PrayerType.ProtectMagic));
    step();
    eachTick(3, () => null);
    expect(player.activePrayer).toBe(PrayerType.ProtectMagic);
    expect(splats()).toEqual([0, 0]);
  });

  it('sets off a Redemption clicked during the delay, as the hits land after the prayers', () => {
    const { engine, encounter, player, act, cast, eachTick } = boot();
    player.vitals.hp = 15;
    const castTick = cast();
    encounter.hazards.set(castTick + 1, hazard(10));
    act({ type: 'protectionPrayer', prayer: PrayerType.Redemption });
    eachTick(3, () => null);
    expect(engine.currentTick).toBe(castTick + 3);
    expect(player.vitals.hp).toBeGreaterThan(5);
    expect(player.prayerState.points).toBe(0);
  });

  it('holds a poison hit too', () => {
    const { engine, player, cast, eachTick, splats } = boot();
    player.poisonState = { ...player.poisonState, poisonVarp: 20, poisonTickCounter: 2 };
    cast();
    // The counter steps on T+1, so the hit is due on T+2.
    expect(eachTick(3, splats)).toEqual([[], [], [4]]);
    expect(engine.getDamageHistory()).toHaveLength(1);
  });

  it('lands a held hit whose attacker died meanwhile', () => {
    const { engine, encounter, step, swapTo, eachTick, splats } = boot();
    encounter.attacks.set(engine.currentTick + 1, { rolledDamage: 7 });
    swapTo('arceuus');
    step();
    engine.setBossHp(0);
    expect(eachTick(3, splats)).toEqual([[], [], [7]]);
  });
});

describe('the borrowed book', () => {
  const swapped = (book: SwappableSpellbook, options?: Parameters<typeof boot>[0]) => {
    const run = boot(options);
    run.cast(book);
    run.eachTick(3, () => null);
    return run;
  };

  it.each<[string, SwappableSpellbook, EngineAction]>([
    ['a thrall', 'arceuus', thrall],
    ['Death Charge', 'arceuus', { type: 'castDeathCharge' }],
    ['Mark of Darkness', 'arceuus', { type: 'castMarkOfDarkness' }],
    [
      'a combat spell of the Ancient book',
      'ancient',
      { type: 'manualCast', spellName: 'Ice Barrage', targetId: NPC_ID },
    ],
    [
      'a combat spell of the Standard book',
      'standard',
      { type: 'manualCast', spellName: 'Fire Surge', targetId: NPC_ID },
    ],
  ])('goes back once %s is cast', (_name, book, action) => {
    const { player, act, step } = swapped(book);
    expect(activeSpellbook(player)).toBe(book);
    act(action);
    step();
    expect(activeSpellbook(player)).toBe('lunar');
  });

  it('is kept until a combat spell fires, not when it is clicked', () => {
    const { engine, player, act, readyOn, eachTick } = swapped('ancient');
    readyOn(engine.currentTick + 3);
    act({ type: 'manualCast', spellName: 'Ice Barrage', targetId: NPC_ID });
    expect(eachTick(3, () => activeSpellbook(player))).toEqual(['ancient', 'ancient', 'lunar']);
  });

  it('is kept by casts that fail', () => {
    const { player, act, step } = swapped('arceuus', { runes: ALL_RUNES.filter((id) => id !== RUNE.soul) });
    player.inventory[BOOK_SLOT] = null;
    act(thrall, { type: 'castDeathCharge' }, { type: 'castMarkOfDarkness' });
    step();
    // Of another book than the one lent.
    act({ type: 'castVengeance' }, { type: 'manualCast', spellName: 'Ice Barrage', targetId: NPC_ID });
    step();
    expect(activeSpellbook(player)).toBe('arceuus');
    expect(player.combatTimers.vengeanceActive).toBe(false);
  });

  it('is kept by ordinary attacks', () => {
    const { player, act, eachTick, attacked } = swapped('ancient');
    act(attack);
    expect(eachTick(6, attacked)).toContain(true);
    expect(activeSpellbook(player)).toBe('ancient');
  });

  it('runs out 200 ticks after the cast', () => {
    const { engine, player, cast, step } = boot();
    const castTick = cast('ancient');
    while (engine.currentTick < castTick + 199) step();
    expect(engine.getState().swappedSpellbook).toEqual({ book: 'ancient', ticksRemaining: 1 });
    step();
    expect(engine.getState().swappedSpellbook).toBeUndefined();
    expect(activeSpellbook(player)).toBe('lunar');
  });

  it('cannot set autocast, and leaves the one chosen', () => {
    const { engine, player } = swapped('ancient');
    const before = player.combatSupplies.selectedSpell;
    expect(engine.setSelectedSpell('Ice Barrage')).toBe(false);
    expect(player.combatSupplies.selectedSpell).toBe(before);
  });

  it("goes when the player's own book is changed, and stays through any other supplies change", () => {
    const { engine, player } = swapped('ancient');
    engine.setCombatSupplies({ ...engine.getCombatSupplies(), equippedAmmo: { id: 892 } });
    expect(activeSpellbook(player)).toBe('ancient');
    engine.setCombatSupplies({ ...engine.getCombatSupplies(), spellbook: 'standard' });
    expect(activeSpellbook(player)).toBe('standard');
  });

  it('does not outlive a reset, nor does the delay', () => {
    const { engine, encounter, cast } = boot();
    cast('ancient');
    encounter.hazards.set(engine.currentTick + 1, hazard(5));
    engine.reset(START);
    expect(engine.getState().swappedSpellbook).toBeUndefined();
    expect(engine.isWalkHeldNextTick()).toBe(false);
  });

  it('lets the next swap land on T+5 at the earliest', () => {
    const { player, act, swapTo, step } = swapped('arceuus');
    act(thrall);
    swapTo('ancient');
    step();
    expect(activeSpellbook(player)).toBe('lunar');
    swapTo('ancient');
    step();
    expect(activeSpellbook(player)).toBe('ancient');
  });
});

// https://oldschool.runescape.wiki/w/Cure_Me
describe('casting Cure Me', () => {
  const messages = (engine: SimulationEngine) =>
    engine
      .getLastTickEvents()
      .flatMap((event) => (isCoreEvent(event, 'game_message') ? event.segments.map(({ text }) => text) : []));
  const cures = (engine: SimulationEngine) =>
    engine.getLastTickEvents().filter((event) => event.type === 'spell_self_cast');

  it('cures poison without immunity, once a tick, beside an attack', () => {
    const { engine, player, act, step, attacked } = boot();
    player.poisonState = { ...player.poisonState, poisonVarp: 20, poisonTickCounter: 20 };
    act(attack, { type: 'castCureMe' }, { type: 'castCureMe' });
    step();
    expect(player.poisonState.poisonVarp).toBe(0);
    expect(messages(engine)).toEqual(['Your poison has been cured.']);
    expect(cures(engine)).toEqual([expect.objectContaining({ animationId: 4411, spotAnimId: 742, height: 92 })]);
    expect(attacked()).toBe(true);
  });

  it('leaves a walk under way going on its tick and the next', () => {
    const { engine, player, act, walk, step, at } = boot();
    player.poisonState = { ...player.poisonState, poisonVarp: 20, poisonTickCounter: 20 };
    walk([31, 33]);
    step();
    act({ type: 'castCureMe' });
    step();
    expect(cures(engine)).toHaveLength(1);
    expect(at()).toEqual([31, 29]);
    step();
    expect(at()).toEqual([31, 31]);
  });

  it('turns venom into poison at the same damage, and a second cast on the next tick cures it', () => {
    const { engine, player, act, step } = boot();
    player.poisonState = { ...player.poisonState, poisonVarp: VENOM_THRESHOLD, poisonTickCounter: 20 };
    act({ type: 'castCureMe' }, { type: 'castCureMe' });
    step();
    // Venom's first hit is 6, and poison hits a fifth of its severity.
    expect(player.poisonState.poisonVarp).toBe(30);
    expect(messages(engine)).toEqual([]);
    act({ type: 'castCureMe' });
    step();
    expect(player.poisonState.poisonVarp).toBe(0);
  });

  it.each([0, -20])('does nothing for a player who is not poisoned (counter %i)', (poisonVarp) => {
    const { engine, player, act, step } = boot();
    player.poisonState = { ...player.poisonState, poisonVarp, poisonTickCounter: 20 };
    act({ type: 'castCureMe' });
    step();
    expect(player.poisonState.poisonVarp).toBe(poisonVarp);
    expect(cures(engine)).toEqual([]);
  });

  it('needs the Lunar book, 71 Magic and its runes', () => {
    for (const setup of [
      { spellbook: 'arceuus' as const },
      { runes: ALL_RUNES.filter((id) => id !== RUNE.astral) },
      { magic: 70 },
    ]) {
      const { player, act, step } = boot(setup);
      if ('magic' in setup) player.stats = { ...player.stats, magic: { current: 70, max: 99 } };
      player.poisonState = { ...player.poisonState, poisonVarp: 20, poisonTickCounter: 20 };
      act({ type: 'castCureMe' });
      step();
      expect(player.poisonState.poisonVarp, JSON.stringify(setup)).toBe(20);
    }
  });
});

it('plays the same fight across two swaps from the same inputs', () => {
  const play = () => {
    const run = boot();
    const { engine, encounter, act, walk, swapTo, step } = run;
    encounter.hazards.set(3, hazard(5));
    encounter.attacks.set(4, { rolledDamage: [1, 9] });
    encounter.attacks.set(5, { rolledDamage: [1, 9], impactDelayTicks: 1 });
    const script: Record<number, () => void> = {
      1: () => act(attack),
      3: () => {
        swapTo('ancient');
        act(pray(PrayerType.ProtectMagic));
      },
      4: () => walk([31, 20]),
      5: () => act(pray(PrayerType.ProtectMelee)),
      7: () => act({ type: 'manualCast', spellName: 'Ice Barrage', targetId: NPC_ID }),
      12: () => act({ type: 'castVengeance' }),
      14: () => swapTo('arceuus'),
      18: () => act(thrall),
    };
    const states = Array.from({ length: 24 }, (_, index) => {
      script[index + 1]?.();
      step();
      return structuredClone(engine.getState());
    });
    return states;
  };
  const first = play();
  const second = play();
  first.forEach((state, index) => {
    expect(diffResumableState(state, second[index]), `tick ${index + 1}`).toEqual([]);
  });
  expect(first.map((state) => state.swappedSpellbook?.book)).toContain('ancient');
  expect(first.at(-1)?.swappedSpellbook).toBeUndefined();
  expect(first.some((state) => state.npcs.length > 1)).toBe(true);
});
