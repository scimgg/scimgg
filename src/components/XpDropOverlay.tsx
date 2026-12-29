import type React from 'react';
import type { UIPosition } from '../hooks/usePersistedSettings';
import type { ExclusionRect } from './DraggablePanel';
import { DraggablePanel } from './DraggablePanel';
import { PanelContentScaleProvider, usePanelContentScale } from './panelContentScale';
import { attachXpDropRow, useXpDropRows, type XpDropPlacement } from './useXpDropRows';
import { XpDropContent } from './XpDropContent';
import { type XpDropEntry, xpDropScale } from './xpDrops';
import './XpDropOverlay.css';

/**
 * Visual/behavioral parity target: the Plugin Hub "Customizable XP drops"
 * plugin (l2-/template-plugin, CustomizableXpDropsPlugin) at its defaults:
 *   - RuneScape Bold, white text with a hard shadow
 *   - drops rise straight up (default ~44 px/s) and live ~2s
 *   - alpha is full for the first 80% of the lifetime, then fades linearly
 *   - GROUPED (default): one drop per attack — summed amount, one icon per
 *     skill (2px gaps, icons sized to the font height)
 *   - UNGROUPED: one drop per skill, released 400ms apart (the plugin's
 *     20-frame groupedDelay), predicted hit attached to the first drop
 *   - optional predicted hit appended as " (N)"
 *
 * The sim emits one pre-grouped `xp_drop` event per player attack on the
 * ATTACK tick (see PlayerAutoAttackSystem). The drops on screen are a
 * projection of the displayed history (`xpDrops.ts`) at the displayed clock, so
 * live play and replay draw the same thing at the same simulation time, a seek
 * rebuilds the drops that were mid-flight at that moment, and a paused clock
 * holds them where they are.
 *
 * Because the panel is empty space most of the time it is fully click-through;
 * DraggablePanel makes its footprint visible and grabbable while the Adjust layout key is held.
 *
 * With "Show on target" on, `XpDropTargetLayer` draws the drops that name their target and this
 * panel any that do not.
 */

/**
 * Panel geometry: drops spawn near the bottom edge and rise through the box. The font size does not
 * change it: a larger drop spawns higher, so it still stands on the bottom edge, and may reach past
 * the other edges, which do not clip.
 */
export const XP_DROP_PANEL = { width: 170, height: 130 } as const;
const PANEL_WIDTH = XP_DROP_PANEL.width;
const PANEL_HEIGHT = XP_DROP_PANEL.height;
/** At the native font size. */
const SPAWN_BOTTOM_OFFSET_PX = 24;

/** Default slot: left of the minimap/orb cluster. */
const DEFAULT_POSITION: UIPosition = { x: 235, y: 96, anchorX: 'right', anchorY: 'top' };

const ALL_DROPS: XpDropPlacement = {
  includes: () => true,
  transform: (_drop, offsetPx) => `translate(-50%, ${offsetPx.toFixed(2)}px)`,
};
const DROPS_WITHOUT_TARGET: XpDropPlacement = { ...ALL_DROPS, includes: (drop) => drop.targetId === undefined };

interface XpDropOverlayProps {
  overlayScale?: number;
  /** Replay fit affects raster density, never the panel's logical geometry. */
  overlayOuterScale?: number;
  enabled: boolean;
  showPredictedHit: boolean;
  grouped: boolean;
  showIcons: boolean;
  /** Text size in px; the rest of the drop scales with it. */
  fontSize: number;
  /** Upward drift speed in px per second of displayed simulation time. */
  speed: number;
  /** Drops that name their target are drawn on it instead, by `XpDropTargetLayer`. */
  onTarget?: boolean;
  /** Persisted panel position; null = DEFAULT_POSITION. */
  position?: UIPosition | null;
  onPositionChange?: (position: UIPosition) => void;
  /** Mobile layout: pinned at its native place (osmHud). */
  locked?: boolean;
  viewportWidth?: number;
  viewportHeight?: number;
  exclusionRects?: ExclusionRect[];
}

function PanelDropContent({
  overlayOuterScale,
  ...content
}: {
  drop: XpDropEntry;
  scale: number;
  showIcons: boolean;
  showPredictedHit: boolean;
  overlayOuterScale: number;
}) {
  const appliedZoom = usePanelContentScale();
  return (
    <PanelContentScaleProvider value={appliedZoom * overlayOuterScale}>
      <XpDropContent {...content} />
    </PanelContentScaleProvider>
  );
}

export const XpDropOverlay: React.FC<XpDropOverlayProps> = ({
  overlayScale = 1,
  overlayOuterScale = 1,
  enabled,
  showPredictedHit,
  grouped,
  showIcons,
  fontSize,
  speed,
  onTarget = false,
  position,
  onPositionChange,
  locked,
  viewportWidth,
  viewportHeight,
  exclusionRects,
}) => {
  const scale = xpDropScale(fontSize);
  const rows = useXpDropRows({
    enabled,
    grouped,
    speed,
    onTarget,
    scale,
    placement: onTarget ? DROPS_WITHOUT_TARGET : ALL_DROPS,
  });

  if (!enabled) return null;

  return (
    <DraggablePanel
      defaultPosition={DEFAULT_POSITION}
      position={position ?? undefined}
      width={PANEL_WIDTH}
      height={PANEL_HEIGHT}
      scale={overlayScale}
      // Sized by Auto alone: the wheel resize over it is taken and does nothing, so it never
      // reaches the camera or a panel underneath.
      scaleLocked
      onPositionChange={onPositionChange}
      locked={locked}
      viewportWidth={viewportWidth}
      viewportHeight={viewportHeight}
      exclusionRects={exclusionRects}
      pointerPassthrough
      layoutHintLabel="XP drops"
      dataTutorial="xp-drops-panel"
    >
      <div className="xp-drop-panel">
        <div
          className="xp-drop-overlay"
          style={{ top: PANEL_HEIGHT - SPAWN_BOTTOM_OFFSET_PX * scale }}
          aria-hidden="true"
        >
          {rows.map((row) => (
            <div key={row.drop.key} className="xp-drop" ref={(el) => attachXpDropRow(row, el)}>
              <PanelDropContent
                drop={row.drop}
                scale={scale}
                showIcons={showIcons}
                showPredictedHit={showPredictedHit}
                overlayOuterScale={overlayOuterScale}
              />
            </div>
          ))}
        </div>
      </div>
    </DraggablePanel>
  );
};
