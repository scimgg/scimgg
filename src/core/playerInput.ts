import type { Coordinate } from '../types/simulation';
import type { EngineAction, SimulationEngine } from './SimulationEngine';

/**
 * The player's own inputs as data, and the one routine that sends them to the engine as the live
 * click handlers do. Training takes and simulated partners both play through it, so neither can do anything
 * a person at the controls could not.
 */

type InputTile = readonly [number, number];

/**
 * The player's own controls. Debug (boss HP), reset and encounter commands are deliberately absent:
 * an input must be something the player could do.
 */
export const PLAYABLE_ACTION_TYPES = [
  'protectionPrayer',
  'offensivePrayer',
  'independentPrayer',
  'quickPrayerToggle',
  'equipFromInventory',
  'equipAmmoFromInventory',
  'unequip',
  'unequipAmmo',
  'unequipQuiverAmmo',
  'itemAction',
  'specialAttackToggle',
  'runToggle',
  'castMarkOfDarkness',
  'castDeathCharge',
  'castVengeance',
  'castCureMe',
  'castSpellbookSwap',
  'castThrall',
  'swapInventory',
  'attackTarget',
  'manualCast',
  'npcInteraction',
  'equipmentSlotClick',
  'attackStyleChange',
  'selectedSpellChange',
  'dropItem',
  'pickupGroundItem',
  /** A click on a scenery object the encounter declares, by its key: walk there and use it. Never with Ctrl. */
  'locInteraction',
] as const satisfies readonly EngineAction['type'][];

export type PlayableAction = Extract<EngineAction, { type: (typeof PLAYABLE_ACTION_TYPES)[number] }>;

/** A character's own action, with the Ctrl override its world clicks carry. */
export type CharacterAction = PlayableAction | Extract<EngineAction, { type: 'ctrlClick' }>;

/**
 * Whether a simulated partner may make this action: any of a character's own but a thrall cast, since a thrall
 * is the user's alone, and a Spellbook Swap, which no role is written to play through.
 */
export function isPartnerControl(action: EngineAction): action is CharacterAction {
  return (PLAYABLE_ACTIONS.has(action.type) || action.type === 'ctrlClick') && !USER_ONLY_ACTIONS.has(action.type);
}

/** The actions made by clicking an NPC in the world: the only actions a click modifier applies to. */
export const NPC_CLICK_ACTION_TYPES = [
  'attackTarget',
  'npcInteraction',
  'manualCast',
] as const satisfies readonly (typeof PLAYABLE_ACTION_TYPES)[number][];

/**
 * A ground click (walk there, dropping any attack target) or one of the player's own actions, a click
 * on a scenery object (`locInteraction`) among them: the engine walks the player to it and uses it,
 * which a ground click to the same tile does not.
 * `ctrl`: the world click was made with Ctrl held (the run override: walk when running, run when
 * walking). Only a walk or an NPC click (`NPC_CLICK_ACTION_TYPES`) may carry it.
 */
export type PlayerInput =
  | { readonly kind: 'walk'; readonly to: InputTile; readonly ctrl?: true }
  | { readonly kind: 'action'; readonly action: PlayableAction; readonly ctrl?: true };

/** The engine surface {@link applyPlayerInput} reads and writes. */
export type PlayerInputEngine = Pick<
  SimulationEngine,
  'applyAction' | 'getGroundItem' | 'getLocInteractionDestination' | 'acceptsEncounterInput'
>;

const USER_ONLY_ACTIONS: ReadonlySet<string> = new Set(['castThrall', 'castSpellbookSwap']);
const PLAYABLE_ACTIONS: ReadonlySet<string> = new Set(PLAYABLE_ACTION_TYPES);
const NPC_CLICKS: ReadonlySet<string> = new Set(NPC_CLICK_ACTION_TYPES);

/**
 * Applies one input to the engine as the player's own: a walk is a ground click (attack target
 * dropped), clicking an NPC replaces the walk, each with its Ctrl run override (`ctrl`) set or
 * cleared as the live click handlers do, and a Take walks to the pile, and an object click to the
 * object, as the live clicks do. Returns the new walk target, null when the walk ends, or undefined
 * when the walk is unchanged; the caller owns the target the next advances walk to, as the live click
 * target does. An input it cannot apply throws before anything reaches the engine.
 */
export function applyPlayerInput(engine: PlayerInputEngine, input: PlayerInput): InputTile | null | undefined {
  if (input.kind === 'walk') {
    // A ground click, as the live click handler sends it.
    engine.applyAction({ type: 'ctrlClick', ctrlKey: input.ctrl === true });
    engine.applyAction({ type: 'attackTarget', targetId: null });
    return [input.to[0], input.to[1]];
  }
  const { action } = input;
  if (!PLAYABLE_ACTIONS.has(action.type)) {
    throw new Error(`'${action.type}' is not a player input; debug, reset and encounter commands are not controls`);
  }
  if (action.type === 'pickupGroundItem') return applyTake(engine, action.groundItemId);
  const npcClick = NPC_CLICKS.has(action.type);
  if (input.ctrl === true && !npcClick) throw new Error(`'${action.type}' is not a world click; it cannot carry ctrl`);
  if (action.type === 'locInteraction') return applyObjectClick(engine, action.key);
  // An NPC click sets the run override as a ground click does. Only `ctrl` ever sets it, so for an
  // input without one this restates the engine's own state.
  if (npcClick) engine.applyAction({ type: 'ctrlClick', ctrlKey: input.ctrl === true });
  engine.applyAction(action);
  // Clicking an NPC replaces the walk, as it does live.
  return npcClick ? null : undefined;
}

/**
 * A Take, as `handleTakeGroundItem` sends it: no run override, the walk target on the pile's tile,
 * the attack target dropped (which drops a Take in flight), then the Take itself.
 */
function applyTake(engine: PlayerInputEngine, groundItemId: string): InputTile {
  const pile = engine.getGroundItem(groundItemId);
  if (pile === null) throw new Error(`no ground item '${groundItemId}' to take`);
  engine.applyAction({ type: 'ctrlClick', ctrlKey: false });
  engine.applyAction({ type: 'attackTarget', targetId: null });
  engine.applyAction({ type: 'pickupGroundItem', groundItemId });
  return [pile.position[0], pile.position[1]];
}

/**
 * An object click, as `handleLocInteraction` sends it: refused whole unless the encounter declares the
 * object and accepts the click; then no run override, the attack target dropped (which drops an
 * interaction in flight), then the object. The engine routes the walk to it; the returned tile is
 * where that walk ends from here, for the walk target, as the live click target has it.
 */
function applyObjectClick(engine: PlayerInputEngine, key: string): InputTile {
  const destination = engine.getLocInteractionDestination(key);
  if (destination === null) throw new Error(`no object '${key}' to click in this encounter`);
  if (!engine.acceptsEncounterInput({ kind: 'locInteraction', key })) {
    throw new Error(`the encounter does not take a click on object '${key}' now`);
  }
  engine.applyAction({ type: 'ctrlClick', ctrlKey: false });
  engine.applyAction({ type: 'attackTarget', targetId: null });
  engine.applyAction({ type: 'locInteraction', key });
  return [destination[0], destination[1]];
}

/**
 * Plays a person's inputs on an engine and keeps the one thing the engine does not: the ground click
 * still being walked to, held across ticks until the next click or a discard, as the live click target
 * is.
 */
export class PlayerInputDriver {
  private target: Coordinate | null = null;

  constructor(
    private readonly engine: PlayerInputEngine &
      Pick<SimulationEngine, 'advanceTick' | 'currentTick' | 'walkTargetAfterTick'>,
  ) {}

  /** The ground click still in force, or null. */
  get walkTarget(): InputTile | null {
    return this.target === null ? null : [this.target[0], this.target[1]];
  }

  /** Forgets the click in force: a new run starts without one. */
  clearWalk(): void {
    this.target = null;
  }

  apply(input: PlayerInput): void {
    const walk = applyPlayerInput(this.engine, input);
    if (walk !== undefined) this.target = walk === null ? null : [walk[0], walk[1]];
  }

  /**
   * Advances one tick for a player standing on `standingOn`; false when the engine did not advance (a
   * death or the fight's end).
   */
  advance(standingOn: InputTile): boolean {
    const before = this.engine.currentTick;
    this.engine.advanceTick(this.target ?? [standingOn[0], standingOn[1]]);
    if (this.engine.currentTick === before) return false;
    this.target = this.engine.walkTargetAfterTick(this.target);
    return true;
  }
}
