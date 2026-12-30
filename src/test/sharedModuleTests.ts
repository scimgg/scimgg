import { globSync, readFileSync } from 'node:fs';

/**
 * Which test files may share one loaded copy of the source modules with the others in their worker.
 * Loading them anew for every file (`isolate`) was the largest cost of the suite: most files run in
 * milliseconds and import hundreds of modules first.
 *
 * A file shares when it runs in plain Node and leaves Vitest's `vi` alone: mocks, stubs, spies and
 * fake timers would reach the files after it. The state that source modules themselves keep between
 * tests, the arena, is put back before each file by `sharedModuleSetup.ts`. A file that needs
 * modules nobody has touched (one that tests what happens before something is loaded, say) opts out
 * with a comment: `// @isolate-modules: <why>`.
 */
const NEEDS_ISOLATION =
  /@vitest-environment|@isolate-modules|\bvi\s*\.\s*(?:mock|doMock|unmock|doUnmock|resetModules|importActual|importMock)\b|\bglobalThis\.\w+ =[^=]|\bprocess\.(?:env\.\w+ =[^=]|chdir\b)/;

export function sharedModuleTests(root: string): string[] {
  return globSync(['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'], { cwd: root })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => !NEEDS_ISOLATION.test(readFileSync(`${root}/${file}`, 'utf8')))
    .sort();
}
