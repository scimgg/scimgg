import { getMonsterName } from './monsterData';

/** Types with no monster entry that are a boss's first form: the Odd Figure the Whisperer rises from. */
const NAMED_AS = new Map([[12203, 12204]]);

/**
 * Names the monster data has no entry for, as the cache's NPC types give them (cache 2772, colour tags dropped):
 * the Doom of Mokhaiotl's larvae, volatile earth and earthen shield.
 */
const CACHE_NAMES: Readonly<Record<number, string>> = {
  14711: 'Demonic range larva',
  14712: 'Demonic magic larva',
  14713: 'Demonic melee larva',
  14714: 'Volatile earth',
  14715: 'Earthen shield',
  14788: 'Giant demonic range larva',
  14789: 'Giant demonic magic larva',
};

/**
 * The name the game shows for an NPC: the monster's wiki name for its type ("Sol Heredit",
 * "TzKal-Zuk", "Jal-MejJak"), else its cache name where it is listed above. Any other NPC with no
 * monster entry (a shield, a crystal) falls back to its archetype id spelled out, which is only ever a
 * stand-in for a real name.
 */
export function npcDisplayName(npc: { readonly npcTypeId: number; readonly archetypeId: string }): string {
  return (
    getMonsterName(NAMED_AS.get(npc.npcTypeId) ?? npc.npcTypeId) ??
    CACHE_NAMES[npc.npcTypeId] ??
    npc.archetypeId
      .replace(/[_-]+/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/(^|\s)[a-z]/g, (start) => start.toUpperCase())
  );
}
