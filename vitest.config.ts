import { availableParallelism } from 'node:os';
import { configDefaults, defineConfig, mergeConfig } from 'vitest/config';
import { sharedModuleTests } from './src/test/sharedModuleTests.ts';
import viteConfig from './vite.config.ts';

/**
 * The suite `npx vitest` runs, on the settings in `vite.config.ts`. It is split in two only by how
 * modules are loaded: see `src/test/sharedModuleTests.ts`.
 */
export default defineConfig((env) => {
  const shared = sharedModuleTests(import.meta.dirname);
  // Not `extends: true`: a project that takes this file's `maxWorkers` for its own ignores `--maxWorkers`.
  const base = { extends: './vite.config.ts' };
  return mergeConfig(viteConfig(env), {
    test: {
      // Never oversubscribe the box. A dev machine has plenty of cores, but a slower machine has
      // 2-4, and a fixed pool of 8 there inflates every test's wall clock.
      maxWorkers: Math.min(8, availableParallelism()),
      projects: [
        {
          ...base,
          test: {
            name: 'shared',
            include: shared,
            isolate: false,
            setupFiles: ['./src/test/sharedModuleSetup.ts'],
          },
        },
        { ...base, test: { name: 'isolated', exclude: [...configDefaults.exclude, '.worktrees/**', ...shared] } },
      ],
    },
  });
});
