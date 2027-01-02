import type { TileMarkerLabelOverlay } from '../core/commands';

/**
 * What each span was last given. Never read back from its style: the browser rewrites a color and rounds
 * a transform, so they would look changed, and be written again, for every label on every frame.
 */
const drawnLabels = new WeakMap<Element, TileMarkerLabelOverlay>();

/** Makes `container`'s spans show `labels`, one each in order, touching only what changed since the last frame. */
export function syncTileMarkerLabels(container: HTMLElement, labels: readonly TileMarkerLabelOverlay[]): void {
  while (container.children.length > labels.length) {
    container.removeChild(container.lastChild!);
  }

  for (let i = 0; i < labels.length; i++) {
    const label = labels[i];
    let span = container.children[i] as HTMLSpanElement | undefined;

    if (!span) {
      span = document.createElement('span');
      span.style.position = 'absolute';
      // Anchored at the origin and moved by transform, so per-frame movement
      // does not dirty layout.
      span.style.left = '0';
      span.style.top = '0';
      span.style.pointerEvents = 'none';
      span.style.fontSize = '16px';
      span.style.lineHeight = '1';
      span.style.whiteSpace = 'nowrap';
      span.style.textShadow = '1px 1px 0 #000';
      span.style.setProperty('-webkit-font-smoothing', 'none');
      span.style.setProperty('font-smooth', 'never');
      // The -50% centering is folded into the per-frame transform below.
      container.appendChild(span);
    }
    const { text, screenX, screenY, color } = label;
    const drawn = drawnLabels.get(span);
    if (!drawn || drawn.bold !== label.bold) {
      span.style.fontFamily = label.bold ? "'RuneScape Bold 12', sans-serif" : "'RuneScape Small', sans-serif";
    }
    if (drawn?.text !== text) span.textContent = text;
    // translate3d carries the position and keeps the original -50% centering,
    // replacing the layout-affecting left/top writes.
    if (drawn?.screenX !== screenX || drawn.screenY !== screenY) {
      span.style.transform = `translate3d(${screenX}px, ${screenY}px, 0px) translate(-50%, -50%)`;
    }
    if (drawn?.color !== color) span.style.color = color;
    // The queue's own object: a new one each frame, never edited.
    drawnLabels.set(span, label);
  }
}
