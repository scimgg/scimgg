import type React from 'react';
import { useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { missingRunes } from '../../core/combat/runeAvailability';
import type { ReplayClickType } from '../../core/ReplayRecorder';
import { SWAPPABLE_SPELLBOOKS, type SwappableSpellbook } from '../../core/spellbookSwap';
import { getThrallVariant } from '../../core/thralls/thrallData';
import { findSupportedRune } from '../../data/runePouch';
import {
  CURE_ME_SPELL,
  DEATH_CHARGE_SPELL,
  MARK_OF_DARKNESS_SPELL,
  SPELLBOOK_SWAP_SPELL,
  VENGEANCE_SPELL,
} from '../../data/spellRunes';
import { useRafDrag } from '../../hooks/useRafDrag';
import { pressWithoutFocus } from '../../input/focus';
import { isLayoutKeyHeld } from '../../input/holdKeys';
import { pressedMouseButton } from '../../input/mouseButton';
import { THEME } from '../../theme';
import type { SpellFilterOptions } from '../../types/panelFilters';
import { ALL_SPELL_CATEGORIES, type SpellCategory } from '../../types/panelFilters';
import type { SpellbookType } from '../../types/spellbook';
import { unstretchedClientPoint } from '../../util/viewportBounds';
import {
  buildSpellbookSwapMenu,
  buildSpellContextMenu,
  buildSpellReorderContextMenu,
  useContextMenu,
} from '../ContextMenu';
import { NineSliceBg } from '../NineSliceBg';
import { PixelSprite } from '../PixelSprite';
import { type LayerSprite, PixelSpriteLayer } from '../PixelSpriteLayer';
import { usePanelContentScale } from '../panelContentScale';
import { buildSpellTooltip, useTooltip } from '../Tooltip';
import { FilterMenu, type FilterMenuRow } from './FilterMenu';
import {
  calculateSpellbookLayout,
  filterSpellGrid,
  getSpellIconPath,
  isSpellSimulated,
  isSpellSlotEnabled,
  SPELLBOOKS,
  type SpellbookCastContext,
  type SpellSlot,
  sortSpellGrid,
  spellIconOpacity,
} from './spellbookFilterUtils';

// Re-exported so call sites that already reach for these here keep working;
// their home is src/types/panelFilters.ts, which is what the replay contract imports.
export { SPELLBOOKS } from './spellbookFilterUtils';
export type { SpellbookType };

interface SpellbookContentProps {
  spellbook?: SpellbookType;
  onMarkOfDarknessCast?: () => void;
  onHomeTeleportCast?: () => void;
  onDeathChargeCast?: () => void;
  onVengeanceCast?: () => void;
  onCureMeCast?: () => void;
  onSpellbookSwapCast?: (book: SwappableSpellbook) => void;
  onThrallCast?: (spellName: string) => void;
  onReplayCursorClick?: (clientX: number, clientY: number, type: ReplayClickType, nowMs?: number) => void;
  /**
   * Runes/gear the player has right now, and the running spell cooldowns. A spell they cannot pay
   * for has the dark icon and cannot be used; one on cooldown has a faded icon and can.
   */
  runeContext?: SpellbookCastContext | null;
  /** Spell armed for a manual cast, awaiting a target click. */
  armedSpell?: string | null;
  /** Arm (or, when passed the armed spell, disarm) a combat spell for manual casting. */
  onArmSpell?: (spellName: string | null) => void;
  reorderMode: boolean;
  filteringEnabled: boolean;
  /** Playback owns the whole arrangement, so the controls that would edit it are withheld. */
  replayControlled?: boolean;
  /**
   * Whether the filter screen is up. Owned by `GamePanel` rather than here so a replay
   * can restore it: the screen REPLACES the grid, and a cursor recorded over an icon
   * otherwise lands on a filter row.
   */
  filterViewOpen: boolean;
  onFilterViewOpenChange: (open: boolean) => void;
  filterSettings: {
    hidden: Record<string, string[]>;
    order: Record<string, string[] | null>;
    activeCategories: SpellCategory[];
    filterOptions: SpellFilterOptions;
  };
  /**
   * The base (unboosted) Magic level. The level filter passes a spell whose requirement
   * EITHER the base or the boosted level meets, so it needs both and `runeContext` carries
   * the boosted one.
   */
  baseMagicLevel?: number;
  onToggleHidden: (spellbook: SpellbookType, icon: string) => void;
  onReorder: (spellbook: SpellbookType, order: string[] | null) => void;
  onToggleCategory: (category: SpellCategory) => void;
  onToggleFilterOption: (key: keyof SpellFilterOptions) => void;
  antiDragEnabled?: boolean;
  dragOnShiftOnly?: boolean;
  antiDragDelay?: number;
  antiDragCtrlToDrag?: boolean;
  /** Filled with what a tab switch or panel close under a held press must call first; see `GamePanel`. */
  heldPressRef?: React.Ref<() => void>;
}

interface DragState {
  sourceIndex: number;
  startX: number;
  startY: number;
  startTime: number;
  currentX: number;
  currentY: number;
  isDragging: boolean;
  canDrag: boolean;
  dragThresholdMs: number;
}

const HOME_TELEPORT_ICON = 'home_teleport';

/** Cast on the click itself, unlike a combat spell, which arms and waits for a target. */
const SELF_CAST_SPELLS: ReadonlySet<string> = new Set([
  MARK_OF_DARKNESS_SPELL,
  DEATH_CHARGE_SPELL,
  VENGEANCE_SPELL,
  CURE_ME_SPELL,
  SPELLBOOK_SWAP_SPELL,
]);

const SWAP_CHOICE_LABELS: Readonly<Record<SwappableSpellbook, string>> = {
  standard: 'Standard',
  ancient: 'Ancient',
  arceuus: 'Arceuus',
};

const DRAG_TIME_THRESHOLD_MS = 100;
const DRAG_PIXEL_THRESHOLD = 5;

function getSlotIndexFromPoint(
  clientX: number,
  clientY: number,
  containerRect: DOMRect,
  scale: number,
  cols: number,
  slotCount: number,
  slotSize: number,
  startX: number,
  startY: number,
  gapX: number,
  gapY: number,
): number | null {
  const relX = (clientX - containerRect.left) / scale - startX;
  const relY = (clientY - containerRect.top) / scale - startY;
  const stepX = slotSize + gapX;
  const stepY = slotSize + gapY;

  const col = Math.floor(relX / stepX);
  const row = Math.floor(relY / stepY);
  if (col < 0 || col >= cols || row < 0) return null;

  const inCellX = relX - col * stepX;
  const inCellY = relY - row * stepY;
  if (inCellX < 0 || inCellX > slotSize || inCellY < 0 || inCellY > slotSize) return null;

  const index = row * cols + col;
  return index >= 0 && index < slotCount ? index : null;
}

/** The client's category row labels, which are not the `spell_type` param names. */
const CATEGORY_LABELS: Record<SpellCategory, string> = {
  combat: 'Combat',
  teleport: 'Teleport',
  utility: 'Utility',
};

/** Matches the client's `<col=ffffff>` runs inside a filter label. */
const LabelHighlight: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span style={{ color: THEME.colors.textHighlight }}>{children}</span>
);

export const SpellbookContent: React.FC<SpellbookContentProps> = ({
  spellbook = 'arceuus',
  onMarkOfDarknessCast,
  onHomeTeleportCast,
  onDeathChargeCast,
  onVengeanceCast,
  onCureMeCast,
  onSpellbookSwapCast,
  onThrallCast,
  onReplayCursorClick,
  runeContext,
  armedSpell = null,
  onArmSpell,
  reorderMode,
  filteringEnabled,
  replayControlled = false,
  filterViewOpen,
  onFilterViewOpenChange,
  filterSettings,
  onToggleHidden,
  onReorder,
  onToggleCategory,
  onToggleFilterOption,
  baseMagicLevel,
  antiDragEnabled,
  dragOnShiftOnly,
  antiDragDelay,
  antiDragCtrlToDrag,
  heldPressRef,
}) => {
  const { bindTooltip } = useTooltip();
  const uiScale = usePanelContentScale();
  const { bindContextMenu, showContextMenu } = useContextMenu();
  const def = SPELLBOOKS[spellbook];

  const [dragState, setDragState] = useState<DragState | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const floatRef = useRef<HTMLDivElement>(null);
  const hoverOverlayRef = useRef<HTMLDivElement>(null);
  const scaleRef = useRef(uiScale);
  const committedDragRef = useRef(false);
  scaleRef.current = uiScale;
  const hiddenIcons = filterSettings.hidden[spellbook] ?? [];
  const customOrder = filterSettings.order[spellbook] ?? null;
  const { activeCategories, filterOptions } = filterSettings;
  const hiddenSet = useMemo(() => new Set(hiddenIcons), [hiddenIcons]);
  const activeCategorySet = useMemo(() => new Set(activeCategories), [activeCategories]);
  const availability = useMemo(() => ({ baseMagicLevel, runeContext }), [baseMagicLevel, runeContext]);

  const sortedGrid = useMemo(() => sortSpellGrid(customOrder, def.grid), [customOrder, def.grid]);

  const displayGrid = useMemo(
    () =>
      filterSpellGrid(
        sortedGrid,
        hiddenSet,
        activeCategorySet,
        filterOptions,
        filteringEnabled,
        reorderMode,
        availability,
      ),
    [hiddenSet, activeCategorySet, filterOptions, filteringEnabled, reorderMode, sortedGrid, availability],
  );
  const displayGridDragResetKey = useMemo(
    () => [spellbook, reorderMode, replayControlled, ...displayGrid.map((slot) => slot.icon)].join('|'),
    [displayGrid, spellbook, reorderMode, replayControlled],
  );
  const displayGridRef = useRef(displayGrid);
  displayGridRef.current = displayGrid;
  const previousDisplayGridDragResetKeyRef = useRef(displayGridDragResetKey);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;
  const spellbookRef = useRef(spellbook);
  spellbookRef.current = spellbook;

  // A press belongs to the grid it began on. A layout effect, so no release can land in between.
  useLayoutEffect(() => {
    if (previousDisplayGridDragResetKeyRef.current === displayGridDragResetKey) return;
    previousDisplayGridDragResetKeyRef.current = displayGridDragResetKey;
    if (dragRef.current) {
      dragRef.current = null;
      setDragState(null);
    }
  }, [displayGridDragResetKey]);

  const layout = useMemo(
    () => calculateSpellbookLayout(filteringEnabled, displayGrid.length, spellbook, filterOptions.iconResizing),
    [filteringEnabled, displayGrid.length, spellbook, filterOptions.iconResizing],
  );
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const getPosition = useCallback(
    (index: number) => {
      const col = index % layout.cols;
      const row = Math.floor(index / layout.cols);
      return {
        x: layout.startX + col * (layout.slotSize + layout.gapX),
        y: layout.startY + row * (layout.slotSize + layout.gapY),
      };
    },
    [layout],
  );

  /**
   * What using a spell does now, or undefined while it does nothing. The press, the reorder press and
   * the menus all go through it, so a spell the player cannot pay for is inert everywhere at once: the
   * engine would refuse the cast, and an ungated click would look like a dead button. A spell on cooldown is
   * faded but used all the same: the engine answers with the game's message. `x, y` is where it was
   * used, for a spell that asks for more there.
   */
  const resolveActivation = (slot: SpellSlot): ((x: number, y: number) => void) | undefined => {
    if (!isSpellSlotEnabled(slot, runeContext)) return undefined;
    if (slot.icon === HOME_TELEPORT_ICON) return onHomeTeleportCast;
    if (slot.label === MARK_OF_DARKNESS_SPELL) return onMarkOfDarknessCast;
    if (slot.label === DEATH_CHARGE_SPELL) return onDeathChargeCast;
    if (slot.label === VENGEANCE_SPELL) return onVengeanceCast;
    if (slot.label === CURE_ME_SPELL) return onCureMeCast;
    if (slot.label === SPELLBOOK_SWAP_SPELL) {
      return (
        onSpellbookSwapCast && ((x, y) => showContextMenu(buildSpellbookSwapMenu(slot.label, swapChoices(slot)), x, y))
      );
    }
    if (getThrallVariant(slot.label)) return onThrallCast && (() => onThrallCast(slot.label));
    // OSRS arms a combat spell and waits for a target; using the armed spell again puts it away.
    if (slot.category === 'combat') {
      return onArmSpell && (() => onArmSpell(armedSpell === slot.label ? null : slot.label));
    }
    return undefined;
  };
  const onSpellbookSwapCastRef = useRef(onSpellbookSwapCast);
  onSpellbookSwapCastRef.current = onSpellbookSwapCast;
  const resolveActivationRef = useRef(resolveActivation);
  resolveActivationRef.current = resolveActivation;
  /** Whether a menu opened on `slot` can still use it: its book can have gone, or the runes, while the menu is open. */
  const stillUsable = (slot: SpellSlot): boolean =>
    spellbookRef.current === spellbook && resolveActivationRef.current(slot) !== undefined;
  const swapChoices = (slot: SpellSlot) =>
    SWAPPABLE_SPELLBOOKS.map((book) => ({
      label: SWAP_CHOICE_LABELS[book],
      onChoose: resolveActivation(slot) && (() => stillUsable(slot) && onSpellbookSwapCastRef.current?.(book)),
    }));

  /** Uses the spell under a press that never became a drag. */
  const activatePressed = (drag: DragState, released: boolean) => {
    const slot = displayGridRef.current[drag.sourceIndex];
    // Home Teleport leaves the fight, so only a real release confirms it, and a chooser needs the panel to stay.
    const needsRelease = slot?.icon === HOME_TELEPORT_ICON || slot?.label === SPELLBOOK_SWAP_SPELL;
    if (slot && (released || !needsRelease)) resolveActivation(slot)?.(drag.currentX, drag.currentY);
  };

  const { startDrag: startRafDrag, interruptDrag } = useRafDrag({
    onMove: (clientX, clientY, eventTime) => {
      const drag = dragRef.current;
      if (!drag) return;
      drag.currentX = clientX;
      drag.currentY = clientY;

      if (!drag.isDragging) {
        if (!drag.canDrag) return;
        const dx = clientX - drag.startX;
        const dy = clientY - drag.startY;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const elapsed = Math.max(0, eventTime - drag.startTime);
        if (elapsed >= drag.dragThresholdMs && distance >= DRAG_PIXEL_THRESHOLD) {
          drag.isDragging = true;
        }
      }

      if (drag.isDragging && !committedDragRef.current) {
        committedDragRef.current = true;
        setDragState({ ...drag });
      }

      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const point = unstretchedClientPoint(containerRef.current, rect, clientX, clientY);
        const curLayout = layoutRef.current;

        if (floatRef.current) {
          const x = (point.clientX - rect.left) / scaleRef.current - curLayout.slotSize / 2;
          const y = (point.clientY - rect.top) / scaleRef.current - curLayout.slotSize / 2;
          floatRef.current.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        }

        if (hoverOverlayRef.current && drag.isDragging) {
          const slotIndex = getSlotIndexFromPoint(
            point.clientX,
            point.clientY,
            rect,
            scaleRef.current,
            curLayout.cols,
            displayGridRef.current.length,
            curLayout.slotSize,
            curLayout.startX,
            curLayout.startY,
            curLayout.gapX,
            curLayout.gapY,
          );
          const nextHover = slotIndex !== drag.sourceIndex ? slotIndex : null;
          if (nextHover !== null) {
            const col = nextHover % curLayout.cols;
            const row = Math.floor(nextHover / curLayout.cols);
            const hx = curLayout.startX + col * (curLayout.slotSize + curLayout.gapX);
            const hy = curLayout.startY + row * (curLayout.slotSize + curLayout.gapY);
            hoverOverlayRef.current.style.display = '';
            hoverOverlayRef.current.style.transform = `translate3d(${hx}px, ${hy}px, 0)`;
          } else {
            hoverOverlayRef.current.style.display = 'none';
          }
        }
      }
    },
    onEnd: (clientX, clientY, _eventTime, released) => {
      const drag = dragRef.current;
      if (!drag) return;

      if (drag.isDragging && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const point = unstretchedClientPoint(containerRef.current, rect, clientX, clientY);
        const curLayout = layoutRef.current;
        const targetIndex = getSlotIndexFromPoint(
          point.clientX,
          point.clientY,
          rect,
          scaleRef.current,
          curLayout.cols,
          displayGridRef.current.length,
          curLayout.slotSize,
          curLayout.startX,
          curLayout.startY,
          curLayout.gapX,
          curLayout.gapY,
        );
        if (targetIndex !== null && targetIndex !== drag.sourceIndex) {
          const nextOrder = displayGridRef.current.map((slot) => slot.icon);
          const [moved] = nextOrder.splice(drag.sourceIndex, 1);
          nextOrder.splice(targetIndex, 0, moved);
          onReorderRef.current(spellbookRef.current, nextOrder);
        }
      } else {
        activatePressed(drag, released);
      }

      dragRef.current = null;
      committedDragRef.current = false;
      setDragState(null);
    },
  });

  useImperativeHandle(heldPressRef, () => () => {
    if (!interruptDrag()) return;
    const drag = dragRef.current;
    dragRef.current = null;
    committedDragRef.current = false;
    setDragState(null);
    if (drag && !drag.isDragging) activatePressed(drag, false);
  });

  const handleMouseDown = useCallback(
    (e: React.MouseEvent, index: number) => {
      if (!reorderMode || isLayoutKeyHeld(e)) return;

      const ctrlBypass = antiDragCtrlToDrag && e.ctrlKey;
      const canDrag = ctrlBypass || !(antiDragEnabled && dragOnShiftOnly && !e.shiftKey);
      const dragThresholdMs = ctrlBypass
        ? 0
        : antiDragEnabled && !dragOnShiftOnly
          ? (antiDragDelay ?? DRAG_TIME_THRESHOLD_MS)
          : DRAG_TIME_THRESHOLD_MS;

      const state: DragState = {
        sourceIndex: index,
        startX: e.clientX,
        startY: e.clientY,
        startTime: e.timeStamp,
        currentX: e.clientX,
        currentY: e.clientY,
        isDragging: false,
        canDrag,
        dragThresholdMs,
      };
      dragRef.current = state;
      committedDragRef.current = false;
      setDragState(state);
      startRafDrag(e);
    },
    [antiDragCtrlToDrag, antiDragDelay, antiDragEnabled, dragOnShiftOnly, reorderMode, startRafDrag],
  );

  // Every spell icon paints into ONE canvas behind the transparent slot buttons. See
  // PixelSpriteLayer for why a canvas per sprite hitched on every tab switch.
  const gridSprites: LayerSprite[] =
    filterViewOpen && filteringEnabled
      ? []
      : displayGrid.map((slot, index) => {
          const pos = getPosition(index);
          const slotAlpha =
            dragState?.isDragging && dragState.sourceIndex === index
              ? 0.3
              : dragState !== null && !dragState.isDragging && dragState.sourceIndex === index
                ? 0.7
                : 1;
          return {
            src: getSpellIconPath(def.iconDir, slot.icon, layout.slotSize, isSpellSlotEnabled(slot, runeContext)),
            x: pos.x,
            y: pos.y,
            w: layout.slotSize,
            h: layout.slotSize,
            width: layout.slotSize,
            height: layout.slotSize,
            opacity: slotAlpha * (hiddenSet.has(slot.icon) ? 0.3 : 1) * spellIconOpacity(slot, runeContext),
          };
        });

  /**
   * The client's seven filter rows, in its order and with its labels verbatim.
   */
  const filterRows: FilterMenuRow[] = [
    ...ALL_SPELL_CATEGORIES.map((category) => ({
      key: category,
      label: (
        <>
          Show <LabelHighlight>{CATEGORY_LABELS[category]}</LabelHighlight> spells
        </>
      ),
      checked: activeCategorySet.has(category),
      onToggle: () => onToggleCategory(category),
    })),
    {
      key: 'showLackLevel',
      label: 'Show spells you lack the Magic level to cast',
      checked: filterOptions.showLackLevel,
      onToggle: () => onToggleFilterOption('showLackLevel'),
    },
    {
      key: 'showLackRunes',
      label: 'Show spells you lack the runes to cast',
      checked: filterOptions.showLackRunes,
      onToggle: () => onToggleFilterOption('showLackRunes'),
    },
    {
      key: 'showLackRequirements',
      label: 'Show spells you lack the requirements to cast',
      checked: filterOptions.showLackRequirements,
      onToggle: () => onToggleFilterOption('showLackRequirements'),
    },
    {
      key: 'showUnsimulated',
      label: 'Show spells this simulator cannot cast',
      checked: filterOptions.showUnsimulated,
      onToggle: () => onToggleFilterOption('showUnsimulated'),
    },
    {
      key: 'iconResizing',
      label: 'Enable icon resizing',
      checked: filterOptions.iconResizing,
      onToggle: () => onToggleFilterOption('iconResizing'),
    },
  ];

  return (
    <div ref={containerRef} style={{ width: 204, height: 275, position: 'relative' }}>
      <PixelSpriteLayer width={204} height={275} sprites={gridSprites} />
      {filterViewOpen && filteringEnabled ? (
        <FilterMenu rows={filterRows} />
      ) : (
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
          }}
        >
          {filteringEnabled && displayGrid.length === 0 && (
            // The client draws this in place of the grid rather than leaving the panel
            // blank.
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '0 12px',
                boxSizing: 'border-box',
                fontFamily: '"RuneScape Plain 12", sans-serif',
                fontSize: '16px',
                lineHeight: '13px',
                color: THEME.colors.native.orange,
                textShadow: '1px 1px 0 #000',
                textAlign: 'center',
                pointerEvents: 'none',
              }}
            >
              No spells match your selected filters.
            </div>
          )}
          {displayGrid.map((slot, index) => {
            const pos = getPosition(index);
            const hidden = hiddenSet.has(slot.icon);
            const isHomeTeleport = slot.icon === HOME_TELEPORT_ICON;
            const isThrall = getThrallVariant(slot.label) !== null;
            const isCastable = isHomeTeleport || SELF_CAST_SPELLS.has(slot.label) || isThrall;
            const enabled = isSpellSlotEnabled(slot, runeContext);
            const activate = resolveActivation(slot);
            const isManualCastable = !isCastable && enabled && slot.category === 'combat';
            const isArmed = armedSpell === slot.label;

            // Only for a spell the simulator casts: runes would not make another one castable.
            const lackedRunes =
              runeContext && isSpellSimulated(slot)
                ? missingRunes(slot.label, runeContext).map((id) => findSupportedRune(id)?.name ?? `Rune ${id}`)
                : [];

            const tooltipContent =
              lackedRunes.length > 0
                ? buildSpellTooltip(slot.label, lackedRunes)
                : isCastable || isManualCastable
                  ? {
                      lines: [
                        {
                          spans: [
                            { text: 'Cast ', color: '#00ff00' },
                            {
                              text: isHomeTeleport ? 'Teleport to Lobby' : slot.label,
                              color: THEME.colors.native.info,
                            },
                          ],
                        },
                      ],
                    }
                  : buildSpellTooltip(slot.label);

            const contextMenuProps = bindContextMenu(() => {
              if (slot.label === SPELLBOOK_SWAP_SPELL) {
                // Its three books are the ways to cast it, so a bare Cast, a click more, is left out.
                return buildSpellbookSwapMenu(
                  slot.label,
                  swapChoices(slot),
                  reorderMode
                    ? { isHidden: hidden, onToggleHidden: () => onToggleHidden(spellbook, slot.icon) }
                    : undefined,
                );
              }
              // Offered as things stand now, but resolved again when chosen: Magic or runes can run out,
              // the spell be armed or put away, or the book change, while the menu is open.
              // Only Spellbook Swap, whose menu is above, asks where it was used.
              const onCast = activate && (() => stillUsable(slot) && resolveActivationRef.current(slot)?.(0, 0));
              if (reorderMode) {
                return buildSpellReorderContextMenu(slot.label, hidden, {
                  onCast,
                  onToggleHidden: () => onToggleHidden(spellbook, slot.icon),
                });
              }

              return buildSpellContextMenu(slot.label, onCast, isHomeTeleport ? 'Teleport to Lobby' : 'Cast');
            });

            return (
              <button
                key={slot.icon}
                type="button"
                data-spell={slot.icon}
                data-spell-name={slot.label}
                onMouseDown={(e) => {
                  if (pressedMouseButton(e) !== 0) {
                    contextMenuProps.onMouseDown(e);
                  } else {
                    pressWithoutFocus(e);
                    handleMouseDown(e, index);
                    if (!reorderMode && !isHomeTeleport && activate) {
                      activate(e.clientX, e.clientY);
                      onReplayCursorClick?.(e.clientX, e.clientY, 'yellow', e.timeStamp);
                    }
                  }
                }}
                onContextMenu={contextMenuProps.onContextMenu}
                onPointerDownCapture={contextMenuProps.onPointerDownCapture}
                {...(dragState?.isDragging ? {} : bindTooltip(tooltipContent))}
                style={{
                  position: 'absolute',
                  left: pos.x,
                  top: pos.y,
                  width: layout.slotSize,
                  height: layout.slotSize,
                  background: 'transparent',
                  border: 'none',
                  borderRadius: 0,
                  boxShadow: isArmed ? `inset 0 0 0 1px ${THEME.colors.native.orange}` : 'none',
                  cursor: 'default',
                  padding: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  outline: 'none',
                }}
                onClick={
                  !reorderMode && isHomeTeleport && activate
                    ? (e) => {
                        activate(e.clientX, e.clientY);
                        onReplayCursorClick?.(e.clientX, e.clientY, 'yellow', e.timeStamp);
                      }
                    : undefined
                }
                aria-label={slot.label}
              />
            );
          })}
        </div>
      )}
      {dragState?.isDragging &&
        containerRef.current &&
        (() => {
          const sourceSlot = displayGrid[dragState.sourceIndex];
          if (!sourceSlot) return null;
          const drag = dragRef.current;
          const curLayout = layoutRef.current;
          const rect = containerRef.current.getBoundingClientRect();
          const point = drag ? unstretchedClientPoint(containerRef.current, rect, drag.currentX, drag.currentY) : null;
          const floatX = point ? (point.clientX - rect.left) / uiScale - curLayout.slotSize / 2 : 0;
          const floatY = point ? (point.clientY - rect.top) / uiScale - curLayout.slotSize / 2 : 0;
          const hidden = hiddenSet.has(sourceSlot.icon);

          return (
            <div
              ref={floatRef}
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                transform: `translate3d(${floatX}px, ${floatY}px, 0)`,
                width: curLayout.slotSize,
                height: curLayout.slotSize,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                pointerEvents: 'none',
                zIndex: 100,
              }}
            >
              <PixelSprite
                src={getSpellIconPath(
                  def.iconDir,
                  sourceSlot.icon,
                  curLayout.slotSize,
                  isSpellSlotEnabled(sourceSlot, runeContext),
                )}
                alt={sourceSlot.label}
                style={{
                  width: curLayout.slotSize,
                  height: curLayout.slotSize,
                  opacity: (hidden ? 0.3 : 1) * spellIconOpacity(sourceSlot, runeContext),
                  pointerEvents: 'none',
                  imageRendering: 'pixelated',
                }}
              />
            </div>
          );
        })()}

      {dragState?.isDragging && (
        <div
          ref={hoverOverlayRef}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: layout.slotSize,
            height: layout.slotSize,
            background: 'rgba(255, 255, 255, 0.12)',
            pointerEvents: 'none',
            display: 'none',
            zIndex: 50,
          }}
        />
      )}

      {reorderMode && (
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            background: 'rgba(255, 0, 0, 0.08)',
            pointerEvents: 'none',
            zIndex: 1,
          }}
        />
      )}

      {filteringEnabled && !reorderMode && !replayControlled && (
        <div
          style={{
            position: 'absolute',
            bottom: 8,
            left: 0,
            right: 0,
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 2,
          }}
        >
          <button
            type="button"
            aria-pressed={filterViewOpen}
            onClick={() => onFilterViewOpenChange(!filterViewOpen)}
            style={{
              position: 'relative',
              width: 56,
              height: 18,
              border: 'none',
              background: 'transparent',
              padding: '1px 0',
              margin: 0,
              cursor: 'default',
              outline: 'none',
              boxSizing: 'border-box',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: '"RuneScape Bold 12", sans-serif',
              fontSize: '14px',
              color: filterViewOpen ? THEME.colors.textHighlight : THEME.colors.native.orange,
              textShadow: '1px 1px 0 #000',
            }}
          >
            <NineSliceBg selected={filterViewOpen} />
            <span style={{ position: 'relative', zIndex: 1 }}>Filters</span>
          </button>
        </div>
      )}
    </div>
  );
};
