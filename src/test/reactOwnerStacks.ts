/**
 * React 19's development build captures an "owner stack" for each element it creates: `jsxDEV`
 * (and `createElement`) build `new Error('react-stack-top-frame')` and a `console.createTask` for up
 * to 10,000 elements a second. Tests that render the real app create far more than that, so this
 * capture was 15-25% of their CPU. The setup file switches it off for tests.
 *
 * Trade-off: React's owner stacks are empty in tests (`captureOwnerStack()`, and the stack React
 * hands DevTools for a warning). Node's console never printed them, so test output is unchanged:
 * warnings still log, naming their component ("Check the render method of `X`"), and an error
 * boundary's `componentStack` is built from the fiber tree, not from owner stacks.
 *
 * This relies on a React internal, written against React 19.3.1: `jsxDEV` captures only while
 * `__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE.recentlyCreatedOwnerStacks++`
 * is below 10,000, and react-dom resets the count every second. Pinning the count at Infinity (its
 * reset ignored) turns the capture off. If a React upgrade moves or renames it, nothing here throws
 * and nothing changes: the pin is skipped. `src/test/__tests__/reactOwnerStacks.test.tsx` then
 * fails and says what to update.
 */

const INTERNALS = '__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE';
const COUNTER = 'recentlyCreatedOwnerStacks';

/** Pins React's owner-stack budget as spent. Returns whether the pin is in place. */
export function disableReactOwnerStacks(react: unknown): boolean {
  const internals = (react as Record<string, unknown> | null | undefined)?.[INTERNALS];
  if (typeof internals !== 'object' || internals === null) return false;
  const descriptor = Object.getOwnPropertyDescriptor(internals, COUNTER);
  // Already pinned (the setup file runs once per test file, against one React per worker).
  if (descriptor?.get?.() === Number.POSITIVE_INFINITY) return true;
  if (!descriptor?.configurable || typeof descriptor.value !== 'number') return false;
  try {
    Object.defineProperty(internals, COUNTER, {
      configurable: true,
      enumerable: descriptor.enumerable,
      get: () => Number.POSITIVE_INFINITY,
      set: () => {},
    });
    return true;
  } catch {
    return false;
  }
}
