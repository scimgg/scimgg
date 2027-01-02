/**
 * The dragon dagger and the bone dagger with their (p), (p+) and (p++), by RuneLite gameval ItemID
 * (commit 31bc6440): DRAGON_DAGGER{,_P,_P_,_P__} and DTTD_BONE_DAGGER{,_P,_P_,_P__}. Each poison state
 * is its own item, so none is a combat-family alias: its poison (`weaponPoison.ts`) and its evidence
 * (`equipmentVerification.ts`) stay per exact id. Every presentation rule (category, poses, swings and
 * sounds) is shared by the whole group through these lists. docs/research/bone-and-dragon-daggers.md.
 */
export const DRAGON_DAGGER_IDS: readonly number[] = [1215, 1231, 5680, 5698];
export const BONE_DAGGER_IDS: readonly number[] = [8872, 8874, 8876, 8878];

/** ABYSSAL_DAGGER{,_P,_P_,_P__}, the abyssal dagger with its (p), (p+) and (p++). */
export const ABYSSAL_DAGGER_IDS: readonly number[] = [13265, 13267, 13269, 13271];

/** `value` for every id in `ids`, to spread into an id-keyed table. */
export function forEachId<T>(ids: readonly number[], value: T): Record<number, T> {
  return Object.fromEntries(ids.map((id) => [id, value]));
}
