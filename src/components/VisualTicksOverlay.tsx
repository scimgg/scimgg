import type React from 'react';
import { useMemo } from 'react';
import type { UIPosition } from '../hooks/usePersistedSettings';
import { useTickCycleOrigin } from '../hooks/useTickCycleOrigin';
import { layoutVisualTicks, type VisualTicksOptions, visualTickIndex } from '../types/visualTicks';
import type { ExclusionRect } from './DraggablePanel';
import { DraggablePanel } from './DraggablePanel';
import './VisualTicksOverlay.css';

/** Default slot: under the Zuk Set Timer's, clear of the other overlays' default slots. */
const DEFAULT_POSITION: UIPosition = { x: 359, y: 216, anchorX: 'left', anchorY: 'top' };

interface VisualTicksOverlayProps {
  overlayScale?: number;
  enabled: boolean;
  options: VisualTicksOptions;
  currentTick: number;
  /** The run or replay `currentTick` belongs to: the count starts over when it changes. */
  timelineKey?: string;
  position?: UIPosition | null;
  onPositionChange?: (position: UIPosition) => void;
  /** Mobile layout: pinned in ordinary play (see mobileLayoutEdit). */
  locked?: boolean;
  /** Mobile layout's "Edit layout": dragged by a plain press, touch included. */
  editDrag?: boolean;
  viewportWidth?: number;
  viewportHeight?: number;
  exclusionRects?: ExclusionRect[];
}

export const VisualTicksOverlay: React.FC<VisualTicksOverlayProps> = ({
  overlayScale = 1,
  enabled,
  options,
  currentTick,
  timelineKey,
  position,
  onPositionChange,
  locked,
  editDrag,
  viewportWidth,
  viewportHeight,
  exclusionRects,
}) => {
  const origin = useTickCycleOrigin('visualTicksReset', enabled, currentTick, timelineKey);
  const layout = useMemo(() => layoutVisualTicks(options), [options]);
  if (!enabled) return null;

  const current = visualTickIndex(currentTick, origin, options.tickCount);
  return (
    <DraggablePanel
      defaultPosition={DEFAULT_POSITION}
      position={position ?? undefined}
      width={layout.width}
      height={layout.height}
      scale={overlayScale}
      // Sized by its own options: the wheel resize over it is taken and does nothing, so it never
      // reaches the camera or a panel underneath.
      scaleLocked
      onPositionChange={onPositionChange}
      locked={locked}
      editDrag={editDrag}
      viewportWidth={viewportWidth}
      viewportHeight={viewportHeight}
      exclusionRects={exclusionRects}
      pointerPassthrough
      layoutHintLabel="Visual Ticks"
    >
      <div className="visual-ticks" role="img" aria-label={`Visual Ticks. ${options.tickCount} ticks.`}>
        {layout.cells.map((cell, index) => {
          const isCurrent = index === current;
          return (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: a cell is its place in the cycle.
              key={index}
              className={`visual-ticks__tick${isCurrent ? ' is-current' : ''}`}
              style={{ left: cell.x, top: cell.y, width: layout.cellWidth, height: layout.cellHeight }}
            >
              {options.shape !== 'none' && (
                <span
                  className={`visual-ticks__shape visual-ticks__shape--${options.shape}`}
                  style={{
                    width: options.size,
                    height: options.size,
                    backgroundColor: isCurrent ? options.currentTickColor : options.tickColor,
                  }}
                />
              )}
              {options.showNumbers && (
                <span
                  className={`visual-ticks__number${options.shape === 'none' ? ' has-shadow' : ''}`}
                  style={{
                    fontSize: options.numberSize,
                    color: isCurrent ? options.currentNumberColor : options.numberColor,
                  }}
                >
                  {index + 1}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </DraggablePanel>
  );
};
