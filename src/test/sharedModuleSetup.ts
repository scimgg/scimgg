import { afterAll, vi } from 'vitest';
import { clearResolvedArenaConfigs, setArenaConfig } from '../core/constants';

// Runs before each file that shares its modules (sharedModuleTests.ts).

// Building an engine sets the arena, which movement and pathfinding then read. Back to how the
// module starts, whatever the file before left.
clearResolvedArenaConfigs();
setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);

// What a file did through `vi` and did not undo ends with it.
afterAll(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
