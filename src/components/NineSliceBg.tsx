import { useLayoutEffect, useRef } from 'react';
import { useDevicePixelRatio } from '../hooks/useDevicePixelRatio';
import { BUTTON } from '../resourcePack';
import { usePanelContentScaleOrNull } from './panelContentScale';
import { getComposedRaster, getSprite, loadSprite, subscribe } from './pixelSpriteStore';

const NINE_SLICE_INSET = 6;

/** Measures one background and returns the canvas work it needs, or null when there is none. */
type PreparePaint = () => (() => void) | null;

const queuedPaints = new Set<PreparePaint>();

/**
 * Resizing a canvas dirties layout, and the icons inside these buttons resize theirs in layout
 * effects that run between ours. Reading a size in the effect would therefore force a layout per
 * button. A microtask runs after the whole commit but still before the browser paints the frame,
 * so there every background is measured first, and only then is any canvas written.
 */
function queuePaint(prepare: PreparePaint): void {
  if (queuedPaints.size === 0) queueMicrotask(flushPaints);
  queuedPaints.add(prepare);
}

function flushPaints(): void {
  const batch = [...queuedPaints];
  queuedPaints.clear();
  const paints = batch.map((prepare) => prepare());
  for (const paint of paints) paint?.();
}

type SliceImage = HTMLImageElement | null;

/** `images` in the order of the component's `parts`; a sprite that failed to load is null. */
function drawNineSlice(
  flat: CanvasRenderingContext2D,
  images: readonly SliceImage[],
  logicalW: number,
  logicalH: number,
): void {
  const [tl, tr, bl, br, et, eb, el, er, mid] = images;
  const I = NINE_SLICE_INSET;
  const innerW = Math.max(0, logicalW - 2 * I);
  const innerH = Math.max(0, logicalH - 2 * I);
  // A pattern at 1:1 repeats on exact pixel boundaries, so no repeat can land off-grid.
  const fill = (image: SliceImage, x: number, y: number, w: number, h: number) => {
    if (!image || w <= 0 || h <= 0) return;
    const pattern = flat.createPattern(image, 'repeat');
    if (!pattern) return;
    flat.save();
    flat.translate(x, y);
    flat.fillStyle = pattern;
    flat.fillRect(0, 0, w, h);
    flat.restore();
  };
  fill(mid, I, I, innerW, innerH);
  fill(et, I, 0, innerW, I);
  fill(eb, I, logicalH - I, innerW, I);
  fill(el, 0, I, I, innerH);
  fill(er, logicalW - I, I, I, innerH);
  if (tl) flat.drawImage(tl, 0, 0, I, I);
  if (tr) flat.drawImage(tr, logicalW - I, 0, I, I);
  if (bl) flat.drawImage(bl, 0, logicalH - I, I, I);
  if (br) flat.drawImage(br, logicalW - I, logicalH - I, I, I);
}

/**
 * 9-slice button background, composed at 1:1 and resampled as ONE bitmap.
 *
 * The edges and middle are repeats, and that is what makes this a seam surface rather than an
 * ordinary sprite. Tiled through CSS `background-repeat` inside a panel scaled by `zoom`, each
 * repetition starts on a different subpixel phase at a fractional device scale, so the browser
 * rounds every tile boundary independently and a hairline shows up between repeats at some scales
 * and not others. Corners drawn as `<img>` round independently of the edges they butt against.
 *
 * Painting all nine pieces at their logical size first makes every seam an exact integer boundary
 * between whole source pixels; the resample then sees one continuous image with no internal edge
 * left to round. Same fix, and same reason, as the Skills panel raster.
 */
export const NineSliceBg: React.FC<{ selected?: boolean }> = ({ selected }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const uiScale = usePanelContentScaleOrNull() ?? 1;
  const dpr = useDevicePixelRatio(Number.POSITIVE_INFINITY);
  // What the canvas currently shows, so a re-render that changes nothing repaints nothing.
  const paintedRef = useRef<{ key: string; images: readonly SliceImage[] } | null>(null);

  const s = selected;
  const parts = [
    s ? BUTTON.cornerTopLeftSelected : BUTTON.cornerTopLeft,
    s ? BUTTON.cornerTopRightSelected : BUTTON.cornerTopRight,
    s ? BUTTON.cornerBottomLeftSelected : BUTTON.cornerBottomLeft,
    s ? BUTTON.cornerBottomRightSelected : BUTTON.cornerBottomRight,
    s ? BUTTON.edgeTopSelected : BUTTON.edgeTop,
    s ? BUTTON.edgeBottomSelected : BUTTON.edgeBottom,
    s ? BUTTON.edgeLeftSelected : BUTTON.edgeLeft,
    s ? BUTTON.edgeRightSelected : BUTTON.edgeRight,
    s ? BUTTON.middleSelected : BUTTON.middle,
  ] as const;

  // No dependency list: the host can be resized by something this component never sees, so every
  // render measures again. Only the canvas work is skipped.
  useLayoutEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    let unsubscribe: (() => void) | null = null;

    const prepare: PreparePaint = () => {
      // offsetWidth, not getBoundingClientRect: `zoom` is already folded into the rect, and the
      // logical box is what the 9-slice geometry is expressed in.
      const logicalW = host.offsetWidth;
      const logicalH = host.offsetHeight;
      if (logicalW <= 0 || logicalH <= 0) return null;

      const loaded = parts.map((src) => getSprite(src));
      if (loaded.some((image) => image === undefined)) {
        if (!unsubscribe) {
          for (const src of parts) {
            if (getSprite(src) === undefined) void loadSprite(src);
          }
          unsubscribe = subscribe(() => queuePaint(prepare));
        }
        return null;
      }
      unsubscribe?.();
      unsubscribe = null;
      const images = loaded as SliceImage[];

      const deviceScale = uiScale * dpr;
      const bufferW = Math.max(1, Math.round(logicalW * deviceScale));
      const bufferH = Math.max(1, Math.round(logicalH * deviceScale));
      const composedKey = `nineslice|${parts.join(',')}|${logicalW}x${logicalH}`;
      const key = `${composedKey}|${bufferW}x${bufferH}`;
      const painted = paintedRef.current;
      if (painted?.key === key && images.every((image, i) => image === painted.images[i])) return null;

      return () => {
        // Recorded only once drawn: a paint cut short must not count as what the canvas shows.
        paintedRef.current = null;
        if (canvas.width !== bufferW) canvas.width = bufferW;
        if (canvas.height !== bufferH) canvas.height = bufferH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, bufferW, bufferH);
        ctx.imageSmoothingEnabled = false;
        const composed = getComposedRaster(composedKey, logicalW, logicalH, bufferW, bufferH, (flat) =>
          drawNineSlice(flat, images, logicalW, logicalH),
        );
        if (!composed) return;
        ctx.drawImage(composed, 0, 0);
        paintedRef.current = { key, images };
      };
    };

    // A lost 2D context comes back empty, and with every input unchanged nothing else repaints it.
    const onContextRestored = () => {
      paintedRef.current = null;
      queuePaint(prepare);
    };

    queuePaint(prepare);
    canvas.addEventListener('contextrestored', onContextRestored);
    return () => {
      queuedPaints.delete(prepare);
      unsubscribe?.();
      canvas.removeEventListener('contextrestored', onContextRestored);
    };
  });

  return (
    <div ref={hostRef} style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
      <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
    </div>
  );
};
