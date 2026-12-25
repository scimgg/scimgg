/**
 * `npm run build`'s WebAssembly check: the build ships exactly the binaries pinned here, byte for
 * byte, and no other. `licenseNotices.test.ts` holds the npm packages they come from to the same pins.
 *
 *   npx tsx scripts/check-wasm.ts [dist-directory]
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * SHA-256 of every WebAssembly file a build ships. Changing one is deliberate: update the package
 * version, the lockfile, the license notices (which list what is compiled into it) and this together.
 */
export const WASM_SHA256 = {
  '@foxglove/wasm-bz2 0.3.0': 'a8a96ffc1118ed9c2adc93a8ddd4e8069c617320cd6dc141bd1029b9104265d7',
  'brotli-dec-wasm 2.3.2': '79b29cb1790560f0a0f32b4a31d935e2782875e4a367fde23c81d986b327ec3f',
} as const;

export function checkWasm(dist: string, pins: Readonly<Record<string, string>> = WASM_SHA256): string[] {
  const problems: string[] = [];
  const missing = new Map(Object.entries(pins).map(([name, sha256]) => [sha256, name]));
  const pinned = new Set(missing.keys());
  for (const file of readdirSync(dist, { recursive: true, encoding: 'utf-8' }).sort()) {
    if (!file.endsWith('.wasm')) continue;
    const sha256 = createHash('sha256')
      .update(readFileSync(path.join(dist, file)))
      .digest('hex');
    missing.delete(sha256);
    if (!pinned.has(sha256))
      problems.push(`${file} has sha256 ${sha256}, which is not pinned in scripts/check-wasm.ts`);
  }
  for (const [sha256, name] of missing) problems.push(`no .wasm file is the pinned ${name} (sha256 ${sha256})`);
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const dist = path.resolve(process.argv[2] ?? 'dist');
  const problems = checkWasm(dist);
  if (problems.length > 0) {
    console.error(`[check-wasm] ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`);
    process.exit(1);
  }
  console.log(`[check-wasm] ${dist} ships only the ${Object.keys(WASM_SHA256).length} pinned WebAssembly files`);
}
