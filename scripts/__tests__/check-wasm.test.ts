import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { checkWasm } from '../check-wasm';

const sha256 = (bytes: string) => createHash('sha256').update(bytes).digest('hex');
const PINS = { one: sha256('one'), two: sha256('two') };

let dist: string;
beforeEach(() => {
  dist = mkdtempSync(join(tmpdir(), 'scimgg-check-wasm-'));
  mkdirSync(join(dist, 'assets'));
  writeFileSync(join(dist, 'one.wasm'), 'one');
  writeFileSync(join(dist, 'assets', 'two-hash.wasm'), 'two');
  writeFileSync(join(dist, 'assets', 'index.js'), 'not wasm');
});
afterEach(() => rmSync(dist, { recursive: true, force: true }));

it('accepts a build holding exactly the pinned files, whatever their names', () => {
  expect(checkWasm(dist, PINS)).toEqual([]);
});

it('refuses a changed file, naming it and the pin it no longer matches', () => {
  writeFileSync(join(dist, 'assets', 'two-hash.wasm'), 'twO');
  expect(checkWasm(dist, PINS)).toEqual([
    expect.stringContaining(`${join('assets', 'two-hash.wasm')} has sha256 ${sha256('twO')}`),
    expect.stringContaining('no .wasm file is the pinned two'),
  ]);
});

it('refuses an unpinned file and a missing one', () => {
  writeFileSync(join(dist, 'extra.wasm'), 'extra');
  expect(checkWasm(dist, PINS)).toEqual([expect.stringContaining('extra.wasm has sha256')]);
  rmSync(join(dist, 'extra.wasm'));
  rmSync(join(dist, 'one.wasm'));
  expect(checkWasm(dist, PINS)).toEqual([expect.stringContaining('no .wasm file is the pinned one')]);
});

it('runs in the build, after the bundle is written', () => {
  const steps = (JSON.parse(readFileSync('package.json', 'utf-8')).scripts.build as string).split(' && ');
  expect(steps.indexOf('tsx scripts/check-wasm.ts')).toBeGreaterThan(steps.indexOf('vite build'));
});
