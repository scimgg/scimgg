import type { RenderCommand } from '../core/commands';
import { type ColorRGBA, rgba, type Vec2, vec2 } from '../core/types';

/** RuneScape Small at 16 px, the face of every name and marker label, is about 6 px a character. */
export const NAME_LABEL_CHARACTER_PX = 6;

/** A name in the 2D view, centered over `anchor`, its baseline: a second player's, the ghost's or a partner's. */
export function nameLabel2D(anchor: Vec2, label: string, color: ColorRGBA, zIndex: number): RenderCommand {
  return {
    kind: 'text2d',
    // text2d draws from its left baseline.
    position: vec2(anchor.x - (label.length * NAME_LABEL_CHARACTER_PX) / 2, anchor.y),
    text: label,
    color,
    font: '16px "RuneScape Small", sans-serif',
    zIndex,
    shadow: { color: rgba(0, 0, 0, color.a), blurPx: 0, offsetPx: vec2(1, 1) },
  };
}
