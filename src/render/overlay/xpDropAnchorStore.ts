import type { ScreenPoint } from '../core/commands';

const NO_ANCHORS: ReadonlyMap<string, ScreenPoint> = new Map();

/**
 * Where each NPC's attached XP drops stand in the drawn frame, in the scene's own pixels. The
 * viewport sets it every frame, so drops follow the NPC and the camera, also while the clock is
 * paused. A store like `TickProgressStore`, because it changes every frame.
 */
export class XpDropAnchorStore {
  private anchors = NO_ANCHORS;
  private readonly listeners = new Set<() => void>();

  getSnapshot = (): ReadonlyMap<string, ScreenPoint> => this.anchors;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  set(anchors: ReadonlyMap<string, ScreenPoint> = NO_ANCHORS): void {
    if (this.anchors === anchors) return;
    this.anchors = anchors;
    for (const listener of this.listeners) listener();
  }
}
