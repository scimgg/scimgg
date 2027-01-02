import type { PlayerEquipment } from '../../../rs/model/PlayerModelLoader';
import type { EquipmentSlot } from '../../actors/types';

/** Pieces a set effect needs, any one id per slot. */
export type RequiredPieces = Readonly<Partial<Record<EquipmentSlot, readonly number[]>>>;

export function wearsRequiredPieces(equipment: Readonly<PlayerEquipment>, required: RequiredPieces): boolean {
  return Object.entries(required).every(([slot, ids]) => {
    const worn = equipment[slot as EquipmentSlot];
    return ids === undefined || (worn !== undefined && ids.includes(worn));
  });
}
