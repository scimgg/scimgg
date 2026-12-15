/**
 * A fresh in-memory `localStorage` for a training suite that runs in Node: stub it in `beforeEach`
 * with `vi.stubGlobal('localStorage', memoryStorage())` and `vi.unstubAllGlobals()` in `afterEach`.
 * Under Node, `util/storage` sees no `window` and neither reads nor writes saved settings, so a session
 * there starts from the defaults (no progress, default help) every time; only run a suite in Node when
 * none of its assertions are about what was saved.
 */
export function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, String(value)),
  };
}
