import type React from 'react';
import { findEquipmentCatalogItem } from '../data/equipmentCatalog';
import { describeEquipmentLimitations, getEquipmentVerificationStatus } from '../data/equipmentSupport';
import './LoadoutUnverifiedBadge.css';

/**
 * Which mark a slot carries. `unverified` is the amber warning: the item may not work. `note` is the
 * quiet gray `i` on a verified item that still has something worth saying, an accepted gap such as
 * the atlatl's special attack or an assumed part of a bolt's effect. It must never read as the
 * warning: the item works.
 */
export type LoadoutNotice = 'unverified' | 'note';

/**
 * The gray note for a verified item with an accepted limitation, one line each, or undefined when
 * it has none. An unverified item carries the warning instead, so it never gets a note here.
 */
export function verifiedItemNotes(itemId: number): readonly string[] | undefined {
  const piece = findEquipmentCatalogItem(itemId);
  if (piece === undefined || getEquipmentVerificationStatus(piece) !== 'verified-with-limitations') return undefined;
  return describeEquipmentLimitations(piece);
}

interface LoadoutUnverifiedBadgeProps {
  readonly notice?: LoadoutNotice;
  readonly children: React.ReactNode;
}

/**
 * The `!` drawn rather than typeset, on integer coordinates in a viewBox of whole pixels, so it
 * rasterizes bilevel at DPR 1 and stays sharp at every whole ratio above it. This is the same
 * job `MarkGlyph` does for the `?`: the RuneScape faces rasterize cleanly only at 16px and its
 * multiples, and this mark has 10px of disc to live in, so a font glyph here lands every edge
 * mid-pixel. Set it in a font at any size and it goes soft against the pixel art under it.
 */
const WarningGlyph: React.FC = () => (
  <svg width="2" height="7" viewBox="0 0 2 7" aria-hidden="true" focusable="false">
    <rect x="0" y="0" width="2" height="5" fill="currentColor" />
    <rect x="0" y="6" width="2" height="1" fill="currentColor" />
  </svg>
);

/**
 * The `i`, drawn on the same terms as the `!`. Deliberately not the `!` upside down: a 2x2 dot and
 * a longer stem keep the two apart even where the disc color cannot, and 8px tall centers on
 * whole pixels in the 12px disc.
 */
const InfoGlyph: React.FC = () => (
  <svg width="2" height="8" viewBox="0 0 2 8" aria-hidden="true" focusable="false">
    <rect x="0" y="0" width="2" height="2" fill="currentColor" />
    <rect x="0" y="3" width="2" height="5" fill="currentColor" />
  </svg>
);

/** The disc alone, for a surface that places it itself (the picker sets it inline with its note). */
export const LoadoutNoticeMark: React.FC<{ readonly notice: LoadoutNotice }> = ({ notice }) => (
  <span className={`loadout-slot-${notice}`} aria-hidden="true">
    {notice === 'note' ? <InfoGlyph /> : <WarningGlyph />}
  </span>
);

export const LoadoutUnverifiedBadge: React.FC<LoadoutUnverifiedBadgeProps> = ({ notice = 'unverified', children }) => (
  <span className="loadout-unverified-item">
    {children}
    <LoadoutNoticeMark notice={notice} />
  </span>
);
