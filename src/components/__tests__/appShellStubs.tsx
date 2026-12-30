import { type ComponentType, useRef } from 'react';
import type { LauncherGlyph } from '../launcher/launcherIcons';

/*
 * Stand-ins for `vi.mock` in suites that mount the whole app. The two below are most of the elements
 * the app draws, none of which those suites look at, so every mount and query pays for them.
 */

/**
 * A drawer that builds its content the first time it opens. The real Settings and Plugins drawers
 * build theirs while closed, two thirds of the app's elements. From its first opening on, or while
 * `eager`, it is the real drawer.
 */
export function lazyDrawer<Props extends { visible: boolean }>(
  Drawer: ComponentType<Props>,
  eager: () => boolean = () => false,
): ComponentType<Props> {
  return function LazyDrawer(props: Props) {
    const built = useRef(false);
    built.current ||= props.visible || eager();
    return built.current ? <Drawer {...props} /> : null;
  };
}

/** A launcher glyph without its pixels, about forty `rect`s each. launcherIcons.test.tsx draws them. */
export const BareLauncherIcon = ({ glyph }: { readonly glyph: LauncherGlyph }) => (
  <svg className="launcher-icon" data-glyph={glyph} aria-hidden="true" />
);
