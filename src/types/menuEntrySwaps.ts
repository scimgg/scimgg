import { z } from 'zod';

/**
 * Menu Entry Swapper: the left click and the Shift-click the player chose for a kind of NPC, object,
 * item or orb, and the menu order those choices make. Behaves as RuneLite's built-in plugin of the same
 * name does (runelite/runelite 7a36299, BSD-2-Clause, plugins/menuentryswapper), written independently.
 *
 * Every menu with swaps is ordered by {@link orderBySwaps} and its click and hover text are read off
 * the result, so the three cannot disagree.
 */
export type MenuEntrySwapMode = 'left' | 'shift';

export const MENU_ENTRY_SWAP_MODES: readonly MenuEntrySwapMode[] = ['left', 'shift'];

/** What a swap is stored for. Entries of one thing in a menu share one object; stacked NPCs of a type do not. */
export interface MenuSwapTarget {
  readonly kind: 'npc' | 'object' | 'item' | 'orb';
  readonly id: number | string;
}

/** Per click, the chosen option's menu text by `kind:id`. */
export type MenuEntrySwaps = Readonly<Record<MenuEntrySwapMode, Readonly<Record<string, string>>>>;

export const NO_MENU_ENTRY_SWAPS: MenuEntrySwaps = { left: {}, shift: {} };

/** The world menu's own entry, and the option that puts an NPC's or object's entries below it. */
export const WALK_HERE = 'Walk here';

const SwapMapSchema = z
  .record(z.string(), z.unknown())
  .catch({})
  .transform((map) =>
    Object.fromEntries(Object.entries(map).filter((entry): entry is [string, string] => typeof entry[1] === 'string')),
  );

/** A stored value, entry by entry: what is not an option's text is dropped. */
export const MenuEntrySwapsSchema = z
  .object({ left: SwapMapSchema, shift: SwapMapSchema })
  .catch(NO_MENU_ENTRY_SWAPS) satisfies z.ZodType<MenuEntrySwaps>;

/** The plugin while it is on: the stored swaps and how a menu changes them. */
export interface MenuEntrySwapControls {
  readonly swaps: MenuEntrySwaps;
  /** Sets the option a click takes; null resets it to the default. */
  readonly onSwap: (mode: MenuEntrySwapMode, target: MenuSwapTarget, option: string | null) => void;
}

/** The plugin as one menu, click or hover sees it. */
export interface MenuEntrySwapContext extends MenuEntrySwapControls {
  /** The click whose order is wanted: what Shift says now. */
  readonly mode: MenuEntrySwapMode;
  /** The menu also lists the entries that set swaps. */
  readonly offersSwaps: boolean;
}

export function menuEntrySwapContext(
  controls: MenuEntrySwapControls | undefined,
  shift: boolean,
  offersSwaps = false,
): MenuEntrySwapContext | undefined {
  return controls && { ...controls, mode: shift ? 'shift' : 'left', offersSwaps };
}

/** Whether any swap is set for this click; lets a per-frame hover skip building a menu. */
export function hasMenuEntrySwaps(context: MenuEntrySwapContext | undefined): boolean {
  return context !== undefined && Object.keys(context.swaps[context.mode]).length > 0;
}

const swapKey = ({ kind, id }: MenuSwapTarget): string => `${kind}:${id}`;

export function getMenuEntrySwap(
  swaps: MenuEntrySwaps,
  mode: MenuEntrySwapMode,
  target: MenuSwapTarget,
): string | undefined {
  return swaps[mode][swapKey(target)];
}

export function setMenuEntrySwap(
  swaps: MenuEntrySwaps,
  mode: MenuEntrySwapMode,
  target: MenuSwapTarget,
  option: string | null,
): MenuEntrySwaps {
  const { [swapKey(target)]: _previous, ...rest } = swaps[mode];
  return { ...swaps, [mode]: option === null ? rest : { ...rest, [swapKey(target)]: option } };
}

interface OrderableEntry {
  readonly action: string;
  /** Absent on an entry swaps never move: Walk here, a ground item's, a lobby statue's own option. */
  readonly swapTarget?: MenuSwapTarget;
}

export interface SwappedOrder<E> {
  readonly entries: readonly E[];
  /** The entries a swap chose, topmost first. */
  readonly chosen: readonly E[];
  /** Whether any swap applied, a "Walk here" one included. */
  readonly swapped: boolean;
}

/**
 * The menu's entries, top first, in the order their swaps make:
 * - "Walk here" sinks that target's entries just below Walk here. Other targets' stay above it.
 * - An object's, item's or orb's option trades places with the top entry.
 * - An NPC's option moves to the top of the NPC options, below anything else already above them.
 *
 * The nearest of several swapped targets ends up highest. A swap whose option the target does not
 * offer now does nothing.
 */
export function orderBySwaps<E extends OrderableEntry>(
  entries: readonly E[],
  context: MenuEntrySwapContext | undefined,
): SwappedOrder<E> {
  if (!context) return { entries, chosen: [], swapped: false };
  const swapOf = ({ swapTarget }: E) => swapTarget && getMenuEntrySwap(context.swaps, context.mode, swapTarget);

  const walkHere = entries.find(({ action, swapTarget }) => action === WALK_HERE && !swapTarget);
  const sunk = walkHere ? entries.filter((entry) => swapOf(entry) === WALK_HERE) : [];
  const chosen = entries.filter((entry) => swapOf(entry) === entry.action);
  if (sunk.length === 0 && chosen.length === 0) return { entries, chosen, swapped: false };

  let ordered = entries
    .filter((entry) => !sunk.includes(entry))
    .flatMap((entry) => (entry === walkHere ? [entry, ...sunk] : [entry]));

  for (const entry of chosen.filter(({ swapTarget }) => swapTarget?.kind !== 'npc').reverse()) {
    const top = ordered.findIndex(({ swapTarget }) => swapTarget);
    const from = ordered.indexOf(entry);
    [ordered[top], ordered[from]] = [ordered[from], ordered[top]];
  }

  const npcOptions = chosen.filter(({ swapTarget }) => swapTarget?.kind === 'npc');
  if (npcOptions.length > 0) {
    const top = ordered.findIndex(({ swapTarget }) => swapTarget?.kind === 'npc');
    const below = ordered.slice(top).filter((entry) => !npcOptions.includes(entry));
    ordered = [...ordered.slice(0, top), ...npcOptions, ...below];
  }

  return { entries: ordered, chosen: ordered.filter((entry) => chosen.includes(entry)), swapped: true };
}
