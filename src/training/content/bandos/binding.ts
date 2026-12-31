import { isInAttackRange } from '../../../core/combat/distance';
import { getPlayerEffectiveCombatParams } from '../../../core/combat/weaponCombatData';
import type { BandosSnapshot } from '../../../core/encounters/snapshot';
import { isCoreEvent } from '../../../core/events/types';
import { playerMoveToApproachTiles } from '../../../core/movement';
import { EQUIPMENT_PRESETS } from '../../../data/playerPresets';
import { GRAARDOR_ACTOR_ID, sergeantActorId } from '../../../encounters/bandos/BandosEncounter';
import { BANDOS_KIND, BANDOS_LOC_INTERACTIONS, BANDOS_PLAYER_START } from '../../../encounters/bandos/constants';
import {
  BANDOS_APPEARANCE_KEY,
  BANDOS_BOSS_ATTACKS_KEY,
  BANDOS_SERGEANTS_KEY,
} from '../../../encounters/bandos/controls';
import { SERGEANT_ATTACK_SPEED, type SergeantName } from '../../../npcs/bandos/constants';
import { getWeaponCategoryKey } from '../../../types/attackStyles';
import { cloneCombatSupplies, createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createDefaultStats } from '../../../types/playerState';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../../types/simulation';
import type {
  Baseline,
  BeatApplicability,
  BeatContext,
  Comparability,
  CycleContext,
  GroundClickAim,
  GroundClickAnswer,
  Hazard,
  Opportunity,
  Outcome,
  Sample,
  Signal,
  Situation,
  TakeInput,
  TickInput,
  Tile,
} from '../../model';
import { protect } from '../../tech';

/**
 * General Graardor, as training sees it: the pinned respawn preset with the Wiki's ranged setup, the
 * signals a lesson starts on, and checks judged on the fight's own events. Facts:
 * `docs/encounters/bandos-facts-spec.md`; what the simulator decided past them:
 * `docs/encounters/bandos-policy.md`. The door-altar route itself is `doorAltar.ts`.
 */

/**
 * The respawn preset's two ranged-and-magic setups, each on the style its method needs: the bow of
 * Faerdhinen on Rapid, its second style, for an attack every four ticks (facts spec, The altar-door
 * route); Tumeken's shadow on its first style, for an attack every five (facts spec, Shadow 5:0).
 */
const GEAR = {
  bow: { preset: EQUIPMENT_PRESETS.bandos.bowfa, style: 1 },
  shadow: { preset: EQUIPMENT_PRESETS.bandos.shadow, style: 0 },
} as const;
export type Gear = keyof typeof GEAR;
const PLAYER = 'player';

export const GRAARDOR = GRAARDOR_ACTOR_ID;

/** The sergeants in the order the clean-up kills them: the Wiki's (facts spec, Killing the sergeants). */
export const CLEANUP_ORDER = ['steelwill', 'grimspike', 'strongstack'] as const satisfies readonly SergeantName[];
export type Sergeant = (typeof CLEANUP_ORDER)[number];

/** Each sergeant's name in game, his attack style and the protection prayer against it. */
export const SERGEANTS: Readonly<
  Record<
    Sergeant,
    {
      readonly id: string;
      readonly name: string;
      readonly style: 'magic' | 'range' | 'melee';
      readonly prayer: PrayerType;
      readonly prayerName: string;
    }
  >
> = {
  steelwill: {
    id: sergeantActorId('steelwill'),
    name: 'Steelwill',
    style: 'magic',
    prayer: PrayerType.ProtectMagic,
    prayerName: 'Protect from Magic',
  },
  grimspike: {
    id: sergeantActorId('grimspike'),
    name: 'Grimspike',
    style: 'range',
    prayer: PrayerType.ProtectRange,
    prayerName: 'Protect from Missiles',
  },
  strongstack: {
    id: sergeantActorId('strongstack'),
    name: 'Strongstack',
    style: 'melee',
    prayer: PrayerType.ProtectMelee,
    prayerName: 'Protect from Melee',
  },
};

/** The fight's own state on `sample`; null on another encounter's. */
export function bandosState(sample: Sample): BandosSnapshot['state'] | null {
  const { encounter } = sample.state;
  return encounter.kind === BANDOS_KIND ? encounter.state : null;
}

function npcAlive(sample: Sample, id: string): boolean {
  return sample.state.npcs.some((npc) => npc.id === id && npc.alive);
}

export function graardorAlive(sample: Sample): boolean {
  return npcAlive(sample, GRAARDOR);
}

/** Whether `id` died on this sample: the engine's own `actor_died`. */
export function diedOn(sample: Sample, id: string): boolean {
  return sample.events.some((event) => isCoreEvent(event, 'actor_died') && event.actorId === id);
}

/** The sergeants alive on `sample`, in the clean-up order. */
export function livingSergeants(sample: Sample): Sergeant[] {
  return CLEANUP_ORDER.filter((sergeant) => npcAlive(sample, SERGEANTS[sergeant].id));
}

/** The sergeants that died on this sample. */
function sergeantsDiedOn(sample: Sample): Sergeant[] {
  return CLEANUP_ORDER.filter((sergeant) => diedOn(sample, SERGEANTS[sergeant].id));
}

/** Whether `source` started an attack on the player on this sample: the engine's own `attack_started`. */
function attackedPlayer(sample: Sample, source: string): boolean {
  return sample.events.some(
    (event) => isCoreEvent(event, 'attack_started') && event.sourceId === source && event.targetId === PLAYER,
  );
}

/** Whether `sergeant` started an attack on the player on this sample (his launch, policy 5). */
export function sergeantAttacked(sample: Sample, sergeant: Sergeant): boolean {
  return attackedPlayer(sample, SERGEANTS[sergeant].id);
}

/** Ticks between a sergeant's attacks: each keeps his own clock (facts spec, Sergeants; policy 6). */
export const SERGEANT_CLOCK = SERGEANT_ATTACK_SPEED;

/**
 * The tick `sergeant`'s own clock next lets him attack, from the engine's attack timer; null while he
 * is dead or has none. A tick already past means he was due and could not reach the player.
 */
export function sergeantDueOn(sample: Sample, sergeant: Sergeant): number | null {
  const npc = sample.state.npcs.find((each) => each.id === SERGEANTS[sergeant].id && each.alive);
  return npc?.attackTimer?.nextAttackTick ?? null;
}

/** The player's ranged attack on Graardor started on this sample. A zero hit is still the shot. */
export function shotAtGraardor(sample: Sample): boolean {
  return sample.events.some(
    (event) =>
      isCoreEvent(event, 'attack_started') &&
      event.sourceId === PLAYER &&
      event.targetId === GRAARDOR &&
      event.style === 'range',
  );
}

export function standsOn(sample: Sample, tile: Tile): boolean {
  const [x, y] = sample.state.playerPosition;
  return x === tile[0] && y === tile[1];
}

/**
 * The player is attacking `id` now: their target, with the attack still on. A target kept after an
 * equip called the attack off is not an attack (`Sample.attacking`): Guided still asks for the click.
 */
export function attackingNow(sample: Sample, id: string): boolean {
  return sample.attacking && sample.state.attackTarget === id;
}

/** Clicking Graardor: the shot. */
export const SHOOT: TakeInput = { kind: 'action', action: { type: 'attackTarget', targetId: GRAARDOR } };

export function attackSergeant(sergeant: Sergeant): TakeInput {
  return { kind: 'action', action: { type: 'attackTarget', targetId: SERGEANTS[sergeant].id } };
}

const PROTECT_STYLE = { magic: 'magic', range: 'range', melee: 'melee' } as const;

export function protectAgainst(sergeant: Sergeant): TakeInput {
  return protect(PROTECT_STYLE[SERGEANTS[sergeant].style]);
}

/** The player's weapon reaches `id` from where they stand, by the engine's own range: an attack on it takes no step. */
function inReach(sample: Sample, id: string): boolean {
  const { state } = sample;
  const npc = state.npcs.find((each) => each.id === id && each.alive);
  if (npc === undefined) return false;
  const { attackRange, meleeReach } = getPlayerEffectiveCombatParams({
    equipmentStats: state.equipmentStats,
    equipment: state.playerEquipment,
    selectedAttackStyleIndex: state.selectedAttackStyleIndex,
    combatSupplies: state.playerCombatSupplies,
  });
  const from: Coordinate = [state.playerPosition[0], state.playerPosition[1]];
  const at: Coordinate = [npc.position[0], npc.position[1]];
  return isInAttackRange(from, at, npc.size, attackRange, true, meleeReach);
}

/** Graardor is there and the player's weapon does not reach him. */
export function outOfRange(sample: Sample): boolean {
  return graardorAlive(sample) && !inReach(sample, GRAARDOR);
}

/**
 * What a click other than the one a decision asks for does for it (`Guidance.otherAnswer`):
 * - the attack asked for, clicked with Ctrl held: the same attack, where it takes no step to make, or
 *   where when it is made is not judged (`anyTime`);
 * - an object clicked where the floor is asked, judged by `aim` on the route the engine runs to it: the
 *   altar from an A tile runs the row the floor click does.
 */
export function otherClick(
  { sample, resolved }: BeatContext,
  aim: GroundClickAim | null,
  anyTime = false,
): ((input: TakeInput) => GroundClickAnswer | undefined) | undefined {
  if (resolved.kind === 'action' && resolved.action.type === 'attackTarget') {
    const { targetId } = resolved.action;
    if (targetId === null || !(anyTime || inReach(sample, targetId))) return undefined;
    return (input) =>
      input.kind === 'action' && input.action.type === 'attackTarget' && input.action.targetId === targetId
        ? { accepted: true }
        : undefined;
  }
  if (aim === null) return undefined;
  const [x, y] = sample.state.playerPosition;
  const from: Tile = [x, y];
  const { tick } = sample;
  const running = sample.state.isRunEnabled && sample.state.runEnergy.energy > 0;
  return (input) => {
    if (input.kind !== 'action' || input.action.type !== 'locInteraction') return undefined;
    const { key } = input.action;
    const object = BANDOS_LOC_INTERACTIONS.find((each) => each.key === key);
    if (object === undefined) return undefined;
    const at = (on: number): Tile => {
      let tile: Coordinate = [from[0], from[1]];
      for (let t = tick; t < on; t++) tile = playerMoveToApproachTiles(tile, object.approachTiles, running).position;
      return [tile[0], tile[1]];
    };
    return aim.answeredBy({ tellTick: tick, from, to: at((aim.readsThrough ?? tick) + 1), ticks: [], at });
  };
}

/** The cycles Graardor has already attacked in, keyed by the cycle's own start sample: the next is "again". */
const attackedIn = new WeakSet<Sample>();

/**
 * The hazard every door-altar lesson shares: done right from his usual spawn tile, which every lesson
 * pins, Graardor never attacks (facts spec, The altar-door route). From his other spawn tiles the same
 * lap takes hits (policy 4), so no lesson promises more.
 */
const graardorAttack: Hazard = {
  name: "Graardor's attack",
  observe: (sample, cycle) => {
    if (bandosState(sample)?.lastBossAttack?.launchTick !== sample.tick) return null;
    if (attackedIn.has(cycle.start)) return 'Graardor attacked again.';
    attackedIn.add(cycle.start);
    return 'Graardor attacked you.';
  },
};

/**
 * Grimspike's axe, judged as it is thrown: the prayer on its launch tick decides it, whatever is prayed
 * when it lands (policy 5).
 */
const grimspikeUnprotected: Hazard = {
  name: "Grimspike's axe",
  observe: (sample) =>
    attackedPlayer(sample, SERGEANTS.grimspike.id) && sample.state.activePrayer !== PrayerType.ProtectRange
      ? 'Grimspike threw his axe while Protect from Missiles was off.'
      : null,
};

const PROTECTION_REASON: Readonly<Record<Sergeant, string>> = {
  steelwill: 'Steelwill cast a spell while Protect from Magic was off.',
  grimspike: 'Grimspike threw his axe while Protect from Missiles was off.',
  strongstack: 'Strongstack swung while Protect from Melee was off.',
};

/**
 * A clean-up part's sergeant: the one the order puts next as the part opens (`nextTarget` on its start
 * sample), which Guided directs to. In the order taught it is the part's own; after a kill out of order
 * it is the one still first, so the part judges what the learner is then asked to do. A part always
 * opens with one alive: Graardor's death, or a death that leaves one.
 */
function partTarget(cycle: CycleContext): Sergeant | undefined {
  return nextTarget(cycle.start);
}

/**
 * The clean-up part's kill order: the next sergeant to die is the part's (`partTarget`). Passes on his
 * death and fails on another's. A miss stays with the part it happened in; the next part, opened by
 * that death, judges the sergeant then first.
 *
 * Sergeants that die on the same sample died together: none before another. The order holds when the
 * part's sergeant is among them and every one of them comes before every sergeant still alive, so
 * Steelwill and Grimspike together pass, and Steelwill and Strongstack together, with Grimspike alive,
 * do not. A part whose sergeant died together with the one before him opens no cycle and judges
 * nothing (`sergeantDied` ends it on the sample it would open on); the order was kept.
 */
const killOrder: Outcome = {
  name: 'Kill order',
  observe: (sample, cycle) => {
    const target = partTarget(cycle);
    // Settled at once where there is nobody left to order: never left pending.
    if (target === undefined) return { passed: true };
    const died = sergeantsDiedOn(sample);
    if (died.length === 0) return null;
    if (!died.includes(target)) {
      return { passed: false, reason: `${SERGEANTS[died[0]].name} died before ${SERGEANTS[target].name}.` };
    }
    const survivor = livingSergeants(sample)[0];
    const early = survivor === undefined ? undefined : died.find((each) => rankOf(each) > rankOf(survivor));
    if (survivor !== undefined && early !== undefined) {
      return { passed: false, reason: `${SERGEANTS[early].name} died before ${SERGEANTS[survivor].name}.` };
    }
    return { passed: true };
  },
};

/** A sergeant's place in the clean-up order: 0 for the first. */
function rankOf(sergeant: Sergeant): number {
  return CLEANUP_ORDER.indexOf(sergeant);
}

/**
 * The clean-up part's prayer: every attack the part's sergeant (`partTarget`) starts on the player after
 * the part's start sample is launched under his protection prayer (what decides it, policy 5). Read on
 * the launch sample, so a cast in the air as the prayer changes is judged as it was thrown. A launch on
 * the start sample itself, the tick the part opens, came before any answer could. Passes on the sample
 * a sergeant dies on, which ends the part, after reading that sample's launches.
 */
const protectedFrom: Outcome = {
  name: 'Protection prayer',
  observe: (sample, cycle) => {
    const target = partTarget(cycle);
    if (target === undefined) return { passed: true };
    const { id, prayer } = SERGEANTS[target];
    if (cycle.offset > 0 && attackedPlayer(sample, id) && sample.state.activePrayer !== prayer) {
      return { passed: false, reason: PROTECTION_REASON[target] };
    }
    return sergeantsDiedOn(sample).length > 0 ? { passed: true } : null;
  },
};

export const bandos = {
  /**
   * The course's reading copy. Every claim is a fact the lessons prove: the laps' rhythm, the hold
   * and no attack from Graardor on his usual spawn tile (`doorAltarLap.test.ts`,
   * `fiveZeroProof.test.ts`), and the weapons and clean-up order the facts spec cites. The door-altar
   * has no `pattern`: players do not name it by a count.
   */
  trainingMenu: {
    summary: 'Run under Graardor and switch prayers for his sergeants.',
    intro:
      'Click the altar or door with a bow, or a dropped item with a staff. That keeps Graardor still while you run under him.',
    topics: {
      'Door-altar': {
        payoff: 'Keep shooting without letting Graardor attack.',
        intro:
          'When he spawns on his usual tile, run back and forth between the door and the altar. Clicking the door or altar at each end takes you under him.',
      },
      'Shadow 5:0': {
        payoff: 'Get five Shadow casts a lap without giving Graardor an attack.',
        intro:
          'When he spawns on his usual tile, run a loop of five tiles around him. Drop food on the fifth tile before he spawns. Clicking it takes you under him, and you attack before you pick it up.',
      },
      Sergeants: {
        payoff: 'Clear the sergeants after Graardor dies.',
        intro:
          "Focus one at a time, usually Steelwill first, and pray against the one you're killing. Or switch prayers between hits to block two at once.",
      },
    },
    aliases: ['bandos', 'graardor', 'gwd', 'god wars dungeon'],
    methods: {
      'Door-altar': {
        target: 'Graardor',
        weapon: 'Bow of Faerdhinen',
        weaponItemId: GEAR.bow.preset.equipment.weapon,
        speedTicks: 4,
        aliases: ['altar-door', 'altar door', 'door altar', 'bowfa'],
        fullCycleTechId: 'bandos-door-altar-lap',
      },
      'Shadow 5:0': {
        target: 'Graardor',
        weapon: "Tumeken's shadow",
        weaponItemId: GEAR.shadow.preset.equipment.weapon,
        speedTicks: 5,
        aliases: ['5:0', '5:0 kiting', 'shadow', "tumeken's shadow"],
        pattern: { player: 5, opponent: 0 },
        fullCycleTechId: 'bandos-shadow-lap',
      },
      Sergeants: {
        target: 'Steelwill, then Grimspike, then Strongstack',
        aliases: ['minions'],
      },
    },
  },

  /**
   * The respawn preset with the Bow of Faerdhinen setup (`EQUIPMENT_PRESETS.bandos.bowfa`) on Rapid,
   * from Shoot-Altar, with Graardor on his usual spawn tile and his attacks on. `gear: 'shadow'` gives
   * the Tumeken's shadow setup instead, and `start` another tile to start on. The player can
   * neither die nor run dry of prayer. Both seeds are pinned: the encounter seed draws the
   * sergeants' tick and every NPC roll, the combat seed the player's own. No constructor options:
   * the lesson runs on the engine the app mounts for the fight.
   */
  situation(options: {
    readonly sergeants: boolean;
    readonly encounterSeed: number;
    readonly combatSeed: number;
    readonly prefix?: readonly TickInput[];
    readonly throughTick?: number;
    readonly gear?: Gear;
    readonly start?: Tile;
  }): Situation {
    const { preset, style } = GEAR[options.gear ?? 'bow'];
    const mechanics: Partial<MechanicsConfig> = {
      [BANDOS_BOSS_ATTACKS_KEY]: true,
      [BANDOS_SERGEANTS_KEY]: options.sergeants,
      [BANDOS_APPEARANCE_KEY]: 'spawn',
      infiniteHealth: true,
      infinitePrayer: true,
    };
    const baseline: Baseline = {
      mechanics,
      seeds: { encounterSeed: options.encounterSeed },
      combatSeed: options.combatSeed,
      start: options.start === undefined ? BANDOS_PLAYER_START : [options.start[0], options.start[1]],
      stats: createDefaultStats(),
      inventory: preset.inventory.map((slot) => (slot === null ? null : { ...slot })),
      equipment: { ...preset.equipment },
      supplies: cloneCombatSupplies(preset.supplies ?? createEmptyCombatSupplies()),
      attackStylePerCategory: { [getWeaponCategoryKey(preset.equipment.weapon)]: style },
      prepot: false,
      openingCommands: [],
      // Without the game's item stats the weapon has no range or speed, and its hits decide the kill.
      reliesOnItemStats: true,
    };
    return {
      encounter: BANDOS_KIND,
      trainingMenu: bandos.trainingMenu,
      baseline,
      prefix: options.prefix ?? [],
      throughTick: options.throughTick ?? 0,
    };
  },

  /**
   * Graardor appearing, and then every `every` ticks while he lives: a lap's rhythm counts from the
   * tick he appears, whatever the learner did in the lap before (facts spec, Packet-observed laps).
   */
  lapStart(options: { readonly every?: number; readonly within: number }): Opportunity {
    const { every } = options;
    return {
      name: every === undefined ? 'Graardor' : 'the next lap',
      within: options.within,
      matches: (sample) => {
        const state = bandosState(sample);
        if (state === null || !graardorAlive(sample)) return false;
        const since = sample.tick - state.bossSpawnTick;
        return every === undefined ? since === 0 : since >= 0 && since % every === 0;
      },
    };
  },

  /** `lead` ticks before Graardor appears: what a learner does before he is there. */
  beforeAppearing(lead: number): Opportunity {
    return {
      name: 'the respawn',
      within: lead + 1,
      matches: (sample) => {
        const state = bandosState(sample);
        return state !== null && sample.tick === state.bossSpawnTick - lead;
      },
    };
  },

  graardorDied(): Signal {
    return { name: "Graardor's death", matches: (sample) => diedOn(sample, GRAARDOR) };
  },

  /** Graardor's death, as a section's start. */
  graardorDies(within: number): Opportunity {
    return { ...bandos.graardorDied(), within };
  },

  /**
   * A sergeant dying with at most `left` still alive: the clean-up moves on by how many are left, so a
   * section ends however the learner got there.
   */
  sergeantDied(left: number): Signal {
    const names = ['the last sergeant', 'the second sergeant', 'the first sergeant'];
    return {
      name: `${names[left] ?? 'a sergeant'}'s death`,
      matches: (sample) => sergeantsDiedOn(sample).length > 0 && livingSergeants(sample).length <= left,
    };
  },

  /** Each axe Grimspike throws at the player, as he throws it: one every `SERGEANT_CLOCK` ticks while he can. */
  grimspikeThrows(): Opportunity {
    return {
      name: "Grimspike's axe",
      within: SERGEANT_CLOCK,
      matches: (sample) => sergeantAttacked(sample, 'grimspike'),
    };
  },

  /** Any of `sergeants` dying. */
  anyDied(sergeants: readonly Sergeant[]): Signal {
    return {
      name: "a sergeant's death",
      matches: (sample) => sergeants.some((sergeant) => diedOn(sample, SERGEANTS[sergeant].id)),
    };
  },

  graardorAttack,
  grimspikeUnprotected,
  killOrder,
  protectedFrom,
};

/** The sergeant the clean-up's order puts next on `sample`: the first alive. Guided and the ghost both follow it. */
export function nextTarget(sample: Sample): Sergeant | undefined {
  return livingSergeants(sample)[0];
}

/**
 * Guided's say on a clean-up decision: Guided directs to the sergeant the order puts first among the
 * living, and his prayer. A click on him while he is already the target, or his prayer while it is up,
 * is already answered.
 */
export function cleanupApplies(beat: BeatContext): BeatApplicability | undefined {
  const { resolved, sample } = beat;
  if (resolved.kind !== 'action') return undefined;
  const next = nextTarget(sample);
  const asks = CLEANUP_ORDER.find(
    (sergeant) =>
      (resolved.action.type === 'attackTarget' && resolved.action.targetId === SERGEANTS[sergeant].id) ||
      (resolved.action.type === 'protectionPrayer' && resolved.action.prayer === SERGEANTS[sergeant].prayer),
  );
  if (asks === undefined) return undefined;
  if (next === undefined) return { kind: 'not-applicable', reason: 'The sergeants are all dead.' };
  const { id, name, prayer, prayerName } = SERGEANTS[next];
  if (resolved.action.type === 'attackTarget') {
    if (attackingNow(sample, id)) return { kind: 'satisfied', reason: `You are already attacking ${name}.` };
    return next === asks ? undefined : { kind: 'instead', input: attackSergeant(next), prompt: `Attack ${name}.` };
  }
  if (sample.state.activePrayer === prayer) return { kind: 'satisfied', reason: `${prayerName} is already on.` };
  return next === asks
    ? undefined
    : { kind: 'instead', input: protectAgainst(next), prompt: `Switch to ${prayerName}.` };
}

/**
 * The ghost's policy for the clean-up: the example's part for the sergeant the order puts next
 * (`nextTarget`, as Guided directs), from the tick he became next, never past that part (the framework
 * bounds it, and hides it once its frames run out). Steelwill is next from Graardor's death; anyone else
 * from the death that left him first, read on that death's own sample and kept while he stays next, so
 * a death further down the order neither restarts nor moves his part.
 *
 * `openedOn`: the tick the first part opens on, Graardor's death, fixed by the lesson's situation.
 *
 * The tick a sergeant became next is remembered between samples, as no later sample shows it (a dead
 * sergeant soon leaves the state). That memory lives in this closure, on the catalog's Tech, so every
 * session of the lesson shares it. It is right only because one session plays at a time (the app runs
 * one, and the tests one after another) and every attempt opens on Graardor's death, which clears it,
 * before any clean-up sample. Two sessions of this lesson ticking at once would mix their memories;
 * the match context carries no attempt to key it by.
 */
export function cleanupComparability(openedOn: number): Comparability {
  let became: { readonly target: Sergeant; readonly on: number } | null = null;
  return {
    diverged: () => null,
    matchAt: ({ sample, position }) => {
      const target = nextTarget(sample);
      if (diedOn(sample, GRAARDOR)) became = null;
      // He becomes next on the death of the last one before him in the order.
      const rank = target === undefined ? -1 : CLEANUP_ORDER.indexOf(target);
      if (target !== undefined && sergeantsDiedOn(sample).some((died) => CLEANUP_ORDER.indexOf(died) < rank)) {
        became = { target, on: sample.tick };
      }
      if (position === null || target === undefined) return { kind: 'aligned' };
      if (target === CLEANUP_ORDER[0])
        return { kind: 'at', sectionId: target, cycle: 1, offset: sample.tick - openedOn };
      if (became !== null && became.target === target && became.on <= sample.tick) {
        return { kind: 'at', sectionId: target, cycle: 1, offset: sample.tick - became.on };
      }
      // Only where the death that made him next was never read: not guessed.
      return { kind: 'hidden', reason: UNSEEN_TURN };
    },
  };
}

/** Why the clean-up's example is not shown: the tick the sergeant now next became next was not seen. */
export const UNSEEN_TURN = "It's unclear when this sergeant became the next target.";
