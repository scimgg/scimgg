import { cloneElement, type ReactElement, type Ref, useId, useLayoutEffect, useRef } from 'react';
import { describeWeaponVerificationGaps } from '../data/equipmentSupport';
import { type LoadoutNotice, verifiedItemNotes } from './LoadoutUnverifiedBadge';
import { useHoverCard } from './ui/HoverCard';

/** One ordered description for the cell's accessible name and its visible card. */
export function describeLoadoutItem({
  id,
  name,
  verified,
  dartHint,
  unlimited,
}: {
  id?: number;
  name: string;
  verified?: boolean;
  dartHint?: string;
  unlimited?: boolean;
}) {
  const unverified = id !== undefined && !verified;
  const notes = id !== undefined && verified ? verifiedItemNotes(id) : undefined;
  const notice: LoadoutNotice | undefined = unverified ? 'unverified' : notes ? 'note' : undefined;
  const details = id !== undefined && verified === false ? describeWeaponVerificationGaps(id) : notes;
  const facts: string[] = [];
  if (dartHint) facts.push(dartHint);
  if (unverified) facts.push('Unverified. May not work correctly.');
  facts.push(...(details ?? []));
  if (unlimited) facts.push('Never runs out');
  return {
    name: name.charAt(0).toUpperCase() + name.slice(1),
    facts,
    label: facts.length ? `${name}. ${facts.join(' ')}` : name,
    notes,
    notice,
    hasCard: id !== undefined || Boolean(unlimited),
  };
}

// A keyboard-focused warning and the item under the mouse can be different cells. Give
// the latest trigger the card without blurring the grid's keyboard cursor.
let closePrevious: (() => void) | undefined;

export function LoadoutItemCard({
  item,
  children,
  cell = false,
}: {
  item: ReturnType<typeof describeLoadoutItem>;
  children: ReactElement<{ ref?: Ref<HTMLElement> }>;
  cell?: boolean;
}) {
  const anchorRef = useRef<HTMLElement>(null);
  const cardId = useId();
  const { card, close, open } = useHoverCard({
    anchorRef,
    cardId,
    placement: 'block',
    dwellMs: 0,
    dismissOnPress: true,
    regionTouch: false,
    openOnFocus: cell && item.notice !== undefined,
    cardClassName: `loadout-item-card${item.notice === 'unverified' ? ' loadout-item-card--warning' : ''}`,
    content: (
      <>
        <strong>{item.name}</strong>
        {item.facts.length > 0 && (
          <ul>
            {item.facts.map((fact) => (
              <li key={fact}>{fact}</li>
            ))}
          </ul>
        )}
      </>
    ),
  });
  useLayoutEffect(() => {
    if (!open) return;
    closePrevious?.();
    closePrevious = close;
    return () => {
      if (closePrevious === close) closePrevious = undefined;
    };
  }, [open, close]);
  return (
    <>
      {cloneElement(children, { ref: anchorRef })}
      {item.hasCard && card}
    </>
  );
}
