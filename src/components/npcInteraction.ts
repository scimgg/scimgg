import type { PickedNpc } from '../render/scene/npcPick';
import type { NpcType } from '../rs/config/npctype/NpcType';
import type { NpcTypeLoader } from '../rs/config/npctype/NpcTypeLoader';
import { log } from '../util/Logger';

/** NPC actions supported by the viewport's actor-click path. */
export type NpcClickAction = 'Attack' | NpcInteractionAction;
/** The actions that walk up to an NPC and interact with it, for the encounter to answer: feeding the sleeping Duke, dousing a Great Olm Fire, disturbing the Odd Figure. */
export type NpcInteractionAction = 'Feed' | 'Douse' | 'Disturb';

export function isNpcInteractionAction(action: string | null | undefined): action is NpcInteractionAction {
  return action === 'Feed' || action === 'Douse' || action === 'Disturb';
}

export function isNpcClickAction(action: string | null | undefined): action is NpcClickAction {
  return action === 'Attack' || isNpcInteractionAction(action);
}

export function hasNpcClickAction(npcType: Pick<NpcType, 'actions'>): boolean {
  return npcType.actions.some(isNpcClickAction);
}

/**
 * The action an ordinary left click on an NPC of this type carries: an NPC whose only click action is
 * Douse (the Great Olm's Fire) or Disturb (the Odd Figure) gets it, exactly as its menu entry does, so the
 * click never falls through to Attack or an armed spell. Undefined leaves the click to the usual
 * resolution (Attack, a manual cast, or an encounter's Feed).
 */
export function ordinaryNpcClickAction(npcType: Pick<NpcType, 'actions'>): NpcClickAction | undefined {
  const actions = npcType.actions.filter(isNpcClickAction);
  const [action] = actions;
  return actions.length === 1 && (action === 'Douse' || action === 'Disturb') ? action : undefined;
}

/**
 * An NPC's display name and color: a cache name wrapped whole in `<col=rrggbb>...</col>` (the Great
 * Olm's Fire, `NpcType 7558`) shows in that color, any other name in `defaultColor`.
 */
export function npcNameAndColor(name: string, defaultColor: string): { name: string; color: string } {
  const tagged = /^<col=([0-9a-f]{6})>([^<>]+)<\/col>$/i.exec(name);
  if (tagged?.[1] && tagged[2] !== undefined) return { name: tagged[2], color: `#${tagged[1]}` };
  return { name, color: defaultColor };
}

// True when the NPC's cache type carries at least one op, i.e. it contributes a
// real menu entry. In game an NPC with no ops adds nothing to the menu (Examine
// alone never outranks "Walk here", let alone an Attack behind it), so an
// op-less NPC - the Zuk Ancestral Glyph, `NpcType 7707`, is `actions=[]` - is
// transparent to the cursor rather than swallowing the click.
function hasNpcMenuActions(npcType: Pick<NpcType, 'actions'>): boolean {
  return npcType.actions.some((action): action is string => action !== undefined && action !== null);
}

/**
 * The one option an NPC offers in place of everything its cache type lists: a lobby statue is drawn as a
 * boss but opens that encounter's setup. The hover text and the menu entry both show exactly this.
 */
export interface NpcOwnOption {
  readonly action: string;
  readonly target: string;
}

/** The NPC a hover or left-click acts on, with its cache type when it loaded. */
export interface ResolvedNpcPick {
  readonly picked: PickedNpc;
  /** The option it offers instead of its cache type's; that type is then neither read nor needed. */
  readonly ownOption?: NpcOwnOption;
  /** Absent when the NPC's cache type failed to load. */
  readonly npcType?: NpcType;
}

/**
 * Reduce the NPCs under the cursor (nearest first) to the one the click belongs to.
 *
 * Op-less NPCs are skipped entirely, so a wall-like NPC in front - the Zuk shield -
 * never blocks an Attack on the healer behind it. The first NPC that does own ops
 * wins even if it is not attackable, matching the client: its entry heads the menu
 * and nothing further back can outrank it. So does an NPC with an option of its own (`npcOwnOption`),
 * whatever its cache type says and whether or not it loads.
 */
export function resolveInteractiveNpcPick(
  picks: readonly PickedNpc[],
  npcTypeLoader: NpcTypeLoader | null | undefined,
  npcOwnOption?: (actorId: string) => NpcOwnOption | undefined,
): ResolvedNpcPick | null {
  // A loader that throws leaves us unable to judge the NPC, which is not a design
  // signal: remember it as a fallback but keep looking for one we can read. Only
  // loaders that throw land here - `BaseTypeLoader` swallows a bad decode and hands
  // back a default, op-less type, which correctly reads as transparent.
  let unresolved: ResolvedNpcPick | null = null;

  for (const picked of picks) {
    const ownOption = npcOwnOption?.(picked.actorId);
    if (ownOption) return { picked, ownOption };
    if (!npcTypeLoader) continue;
    let npcType: NpcType;
    try {
      npcType = npcTypeLoader.load(picked.npcTypeId);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      log.debug('UI', `Failed to load picked NPC type ${picked.npcTypeId}`, error);
      unresolved ??= { picked };
      continue;
    }
    if (hasNpcMenuActions(npcType)) return { picked, npcType };
  }

  return unresolved;
}
