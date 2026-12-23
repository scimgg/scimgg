/**
 * The overhead health bars: RuneLite's "2010" interface-style bars, fetched at setup from one pinned
 * RuneLite commit (BSD-2-Clause; see THIRD_PARTY_NOTICES.md), plus our two recolors of them.
 *
 * The cache's own health-bar sprites are flat 5px bars, not the shaded 7px bars the game view
 * draws, so these are not derived from it. Nothing here is committed: setup downloads each original,
 * checks it against its SHA-256 pin, and computes the recolors from it.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { HEAD_BAR_SPRITE_WIDTHS } from '../../src/render/overlay/headBar';
import { download } from '../httpsDownload';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const HEALTHBAR_DIR = path.join(REPO_ROOT, 'public/assets/ui/healthbar');

/** The last commit to touch the healthbar resources (2025-01-04). */
export const RUNELITE_COMMIT = 'ae11244136b396dcbf976b38974a3877bbe62cd6';
const SOURCE_BASE = `https://raw.githubusercontent.com/runelite/runelite/${RUNELITE_COMMIT}/runelite-client/src/main/resources/net/runelite/client/plugins/interfacestyles/2010/healthbar`;

/** Every width a head bar is drawn at (src/render/overlay/headBar.ts). */
export const HEALTHBAR_WIDTHS = HEAD_BAR_SPRITE_WIDTHS;

/** SHA-256 of each original at `RUNELITE_COMMIT`. */
export const HEALTHBAR_PINS: Readonly<Record<string, string>> = {
  'default_front_40px.png': 'a3fc2aaddd13e39e4089dbab913169c397f2f750954d9020246b9695c0be3e17',
  'default_front_100px.png': 'f5cf6b6fe853fb15aec2ef05164495de04536f191065e213a1c603b06153c401',
  'default_front_120px.png': 'd6e0c55aa952084f00f0e9983abcd97d909f6fad44858de9ac177710f96db063',
  'default_front_140px.png': '71886ff0ea5bde5b04645b6f6c8167ac94d4a656de3e09555d5ad21a5ed83b17',
  'default_front_160px.png': '8e2c83c4350d0450af3159ed530546d1f6a7c0b37f394acd2b66c6b4c3277b47',
  'default_back_40px.png': '1151351c2653294905b0ad9c864ccf698be8aa004a9f166165ade70abc83785c',
  'default_back_100px.png': 'd65e024924bda80f65038ec7fd35dcb222d7361f4821e18f90309230932c391f',
  'default_back_120px.png': 'e666051706f554653a16398ee907a71997e7b1eda5ad24b4d4b1f91d7a6356cb',
  'default_back_140px.png': 'c8f943a88e4d6a852909e435e6fd4eeb85c4ea81d6fa066bad1d64d65ff3041a',
  'default_back_160px.png': '524f90c96ad544880b073706e8b408c5301778c625ee9df954f40b7a81ed6dc5',
};

type Rgb = readonly [number, number, number];

/**
 * The NPC bars: a dark back and a yellow front, recolored from RuneLite's red back and green
 * front. Alpha is kept; only opaque pixels change.
 */
export const HEALTHBAR_RECOLOURS = [
  {
    prefix: 'dark_back',
    from: 'default_back',
    // Grayscale at 40% of BT.601 luma.
    colour: ([r, g, b]: Rgb): Rgb => {
      const grey = Math.floor((0.299 * r + 0.587 * g + 0.114 * b) * 0.4);
      return [grey, grey, grey];
    },
  },
  {
    prefix: 'yellow_front',
    from: 'default_front',
    // The green channel becomes red, and 78% of it green: green ramps to the same yellow ramp.
    colour: ([, g, b]: Rgb): Rgb => [g, Math.floor(g * 0.78), b],
  },
  /**
   * The Doom of Mokhaiotl's shield bar (head bar type 11): a teal front over a dark teal back, as a recording
   * of the shield phase shows it (the Wiki's "shield phase grubs" clip).
   */
  {
    prefix: 'teal_front',
    from: 'default_front',
    // Green ramps to teal: 15% of it red, all of it green, 75% of it blue.
    colour: ([, g]: Rgb): Rgb => [Math.floor(g * 0.15), g, Math.floor(g * 0.75)],
  },
  {
    prefix: 'teal_back',
    from: 'default_back',
    // Red ramps to a dark teal: a fifth of it green, a sixth of it blue.
    colour: ([r]: Rgb): Rgb => [0, Math.floor(r * 0.2), Math.floor(r * 0.16)],
  },
] as const;

/** Every file the healthbar step leaves in `HEALTHBAR_DIR`. */
export function healthbarFiles(): string[] {
  return [
    ...Object.keys(HEALTHBAR_PINS),
    ...HEALTHBAR_RECOLOURS.flatMap(({ prefix }) => HEALTHBAR_WIDTHS.map((width) => `${prefix}_${width}px.png`)),
  ];
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** Originals missing from disk or not matching their pin. */
export function unpinnedHealthbars(): string[] {
  return Object.entries(HEALTHBAR_PINS)
    .filter(([name, pin]) => {
      const file = path.join(HEALTHBAR_DIR, name);
      return !existsSync(file) || sha256(readFileSync(file)) !== pin;
    })
    .map(([name]) => name);
}

export async function recolourHealthbar(original: Buffer, colour: (rgb: Rgb) => Rgb): Promise<Buffer> {
  const { data, info } = await sharp(original).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const [r, g, b] = colour([data[i]!, data[i + 1]!, data[i + 2]!]);
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

function writeAtomically(file: string, bytes: Buffer): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, bytes);
  renameSync(tmp, file);
}

/** Downloads (unless `offline`) and verifies the originals, then writes the recolors. */
export async function ensureHealthbars({ offline = false }: { offline?: boolean } = {}): Promise<void> {
  mkdirSync(HEALTHBAR_DIR, { recursive: true });
  const todo = unpinnedHealthbars();
  if (todo.length > 0 && offline) {
    throw new Error(
      `[healthbars] --offline, and ${todo.length} RuneLite healthbar(s) are not on disk, e.g. ${todo[0]}. ` +
        `Run \`npm run setup\` online once, or place them in ${path.relative(REPO_ROOT, HEALTHBAR_DIR)}/ ` +
        `from ${SOURCE_BASE}/`,
    );
  }
  for (const name of todo) {
    const url = `${SOURCE_BASE}/${name}`;
    const { status, body } = await download(url).catch((err: unknown) => {
      throw new Error(`[healthbars] Could not fetch ${url}: ${err instanceof Error ? err.message : String(err)}`);
    });
    if (!body) throw new Error(`[healthbars] HTTP ${status} fetching ${url}`);
    const actual = sha256(body);
    if (actual !== HEALTHBAR_PINS[name]) {
      throw new Error(`[healthbars] ${url} has sha256 ${actual}, not the pinned ${HEALTHBAR_PINS[name]}.`);
    }
    writeAtomically(path.join(HEALTHBAR_DIR, name), body);
  }
  for (const { prefix, from, colour } of HEALTHBAR_RECOLOURS) {
    for (const width of HEALTHBAR_WIDTHS) {
      const original = readFileSync(path.join(HEALTHBAR_DIR, `${from}_${width}px.png`));
      writeAtomically(path.join(HEALTHBAR_DIR, `${prefix}_${width}px.png`), await recolourHealthbar(original, colour));
    }
  }
  console.log(
    `[healthbars] ${healthbarFiles().length} healthbar sprites in place (RuneLite ${RUNELITE_COMMIT.slice(0, 10)}).`,
  );
}
