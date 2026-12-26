import { baseEncounterKind } from '../../../encounters/catalog';
import { LOBBY_BOSS_NPCS, LOBBY_NPC_ENCOUNTERS } from '../../../encounters/lobby/metadata';
import { rgbToHsl } from '../../../rs/util/ColorUtil';
import { STATUE_BEAMS_ALPHA } from '../lobbyEffectConfig';
import { LOBBY_DISPLAY_SIZE, lobbyStationCenter } from './lobbyConstants';
import { createLobbyMeshBuilder } from './lobbyMeshBuilder';

/** A statue's light from its outer haze, through the shaft, to the hot core, then the pool it casts on the glass. */
export type StatuePalette = readonly [
  deep: number,
  edge: number,
  body: number,
  hot: number,
  core: number,
  pool: number,
];
const [deep, edge, body, hot, core, pool] = [0, 1, 2, 3, 4, 5];

// At rest only the low core and the glint on the glass carry the statue's color.
const DUSK = [0x18192e, 0x303653, 0x4c597b, 0x7485a0].map(hslOf);
const COPPER: StatuePalette = [0x372031, 0x683831, 0x966040, 0xcd8a50, 0xeaba80, 0xd09557];
/** Full backlight on selection, by the base kind of the encounter the statue opens. */
const PALETTES: Readonly<Record<string, StatuePalette>> = {
  duke: [0x211d46, 0x5148ce, 0x8074f0, 0x9ab6ff, 0xaaa2fa, 0x8985c9],
  leviathan: [0x3b1c27, 0xc43c21, 0xf36b39, 0xff9a63, 0xffad81, 0xdf865f],
  vardorvis: [0x40132a, 0xcc1539, 0xeb3046, 0xff6250, 0xf87269, 0xd05b57],
  // A pale blue core behind the dark tentacles, with the Shadow Realm blue above on selection.
  whisperer: [0x14223d, 0x2a63a8, 0x4f93d6, 0x86bff2, 0xc3e5ff, 0x9fcdf2],
  inferno: [0x45141a, 0xd3340d, 0xff650d, 0xff9927, 0xff9d48, 0xff9133],
  yama_p3: [0x431124, 0xd41d17, 0xff4615, 0xff802c, 0xff7043, 0xe66539],
  sol_heredit: [0x43291c, 0xc47916, 0xf4ad30, 0xffcf65, 0xffda80, 0xfac263],
  great_olm: [0x122939, 0x098798, 0x1ac6bb, 0x62e6ce, 0x82e9d4, 0x6ab9a9],
  verzik: [0x241743, 0x732bc0, 0xa04ee3, 0xc48afa, 0xbf8bef, 0xad77df],
  // The sand gold of his headdress, paler than Sol's.
  wardens: [0x352714, 0x9a7431, 0xcda55c, 0xecd296, 0xead7a8, 0xc9b079],
  bandos: [0x1a281e, 0x587e31, 0x89ae55, 0xb1d181, 0xb7c592, 0x9aac80],
  zulrah: [0x273117, 0x77960e, 0xafca25, 0xcfdf57, 0xd5df66, 0xb6c14e],
  doom: [0x3d0d18, 0xa80f1f, 0xdb2a24, 0xf9642f, 0xf47a52, 0xc9543d],
};

export function statuePalette(actorId: string): StatuePalette {
  const card = LOBBY_NPC_ENCOUNTERS[actorId];
  return (card && PALETTES[baseEncounterKind(card.encounterKind)]) ?? COPPER;
}

function hslOf(rgb: number) {
  // The RGB converter can return a negative hue for reds on the violet side of zero.
  return rgbToHsl(rgb) & 0xffff;
}

interface LightStation {
  x: number;
  y: number;
  facingAngle: number;
  /** The optical focus, in tiles forward of the footprint's center. */
  beamFocusForward?: number;
  drawnWidth?: number;
  palette?: StatuePalette;
}

/** The way a statue faces on the ground: OSRS angles turn clockwise from south. */
function forwardOf(facingAngle: number) {
  const angle = (facingAngle / 2048) * 2 * Math.PI;
  return { x: -Math.sin(angle), y: -Math.cos(angle) };
}

/** Contact belongs at the snapped center even when the model's face is forward of it. */
export function getStatueLights(stations: readonly LightStation[]) {
  const lights = stations.map(
    ({ x, y, facingAngle, beamFocusForward = 0, drawnWidth = LOBBY_DISPLAY_SIZE, palette = COPPER }) => {
      const forward = forwardOf(facingAngle);
      const focus = { x: x + forward.x * beamFocusForward, y: y + forward.y * beamFocusForward };
      return { x, y, forward, focus, reach: drawnWidth / 2 + 0.95, palette };
    },
  );
  return lights.map(({ reach, ...light }, i) => {
    // With the soft chord falloff, the half-bright core is about one radius wide.
    // Leave a little dark space before the nearest optical midpoint.
    let radius = reach;
    for (const [j, other] of lights.entries()) {
      if (j === i) continue;
      const gap = Math.hypot(other.focus.x - light.focus.x, other.focus.y - light.focus.y);
      radius = Math.min(radius, gap / 2);
    }
    return { ...light, radius: radius * 0.96 };
  });
}

/** One light behind each statue, in `LOBBY_BOSS_NPCS` order. */
export function lobbyStatueLights(): StatueLight[] {
  return getStatueLights(
    LOBBY_BOSS_NPCS.map((boss) => ({
      ...lobbyStationCenter(boss),
      facingAngle: boss.facingAngle,
      beamFocusForward: boss.beamFocusForward,
      drawnWidth: boss.drawnWidth,
      palette: statuePalette(boss.actorId),
    })),
  );
}

const focusHeight = 1.1;
export const STATUE_LIGHT_TOP = 8;

type Band = readonly [height: number, weight: number, stop: number];

/**
 * Each light is three walls behind its statue, all drawn from the far side only: a broad halo that
 * spills past the body, the shaft itself, and a hot core on the shaft's own wall. `power` raises the
 * squared chord of the view (scene effect 11): 2 meets its neighbors with zero slope, and more draws
 * the wall's light in toward its middle.
 */
interface LightLayer {
  scale: number;
  power: number;
  /** Against the pool on the glass, the brightest part. Thirteen lights share the view, so none may glare. */
  strength: number;
  bands: readonly Band[];
}

// Height above the glass in tiles, then weight, then color. The light concentrates behind the
// body, still glows past the shoulders, and leaves a fading reflection below the glass.
const SHAFT: LightLayer = {
  scale: 1,
  power: 2,
  strength: 0.78,
  bands: [
    [-6, 0, deep],
    [-3.4, 0.13, edge],
    [-1.6, 0.21, body],
    [-0.5, 0.32, body],
    [0, 0.5, body],
    [0.4, 0.86, hot],
    [focusHeight, 1, hot],
    [2.4, 0.9, body],
    [3.8, 0.66, edge],
    [5.4, 0.34, edge],
    [7, 0.12, deep],
    [STATUE_LIGHT_TOP, 0, deep],
  ],
};

const HALO: LightLayer = {
  scale: 1.4,
  power: 3,
  strength: 0.85,
  bands: [
    [-8, 0, deep],
    [-3.5, 0.14, deep],
    [-1.2, 0.22, edge],
    [0, 0.3, edge],
    [1.6, 0.44, edge],
    [3.6, 0.36, edge],
    [6, 0.14, deep],
    [9, 0.03, deep],
    [12, 0, deep],
  ],
};

const CORE: LightLayer = {
  scale: 1,
  power: 4,
  strength: 0.4,
  bands: [
    [-1, 0, hot],
    [-0.25, 0.3, hot],
    [0, 0.56, hot],
    [0.5, 0.92, core],
    [1.4, 0.9, core],
    [2.7, 0.5, hot],
    [3.9, 0.16, body],
    [5.2, 0, edge],
  ],
};

export type StatueLight = ReturnType<typeof getStatueLights>[number];

// Use the same cross-section for a mote at its actual height and for the mesh.
export function lightAtHeight({ focus, radius }: Pick<StatueLight, 'focus' | 'radius'>, height: number) {
  // Lean through the optical focus and mirror the angle below the glass.
  // Equal offsets at each height preserve the spacing between neighbors.
  const shift = (Math.abs(height) - focusHeight) * 0.19;
  // Keep a broad, open end as the light fades out.
  const width = height < 0 ? 1 + height * 0.08 : 1 - 0.03 * Math.max(0, height - focusHeight);
  return { x: focus.x - shift, y: focus.y, radius: radius * width };
}

const SIDES = 36;

type Mesh = ReturnType<typeof createLobbyMeshBuilder>;

/**
 * An ellipse lying on the glass, ringed from its center out, `across` the way it faces and `along` it.
 * Its faces wind clockwise from above, so a front-face cull keeps them all for a camera above the glass.
 */
function addEllipse(
  mesh: Mesh,
  center: { x: number; y: number; z: number },
  forward: { x: number; y: number },
  across: number,
  along: number,
  rings: ReadonlyArray<readonly [reach: number, alpha: number, color: number]>,
) {
  for (const [index, [reach, alpha, color]] of rings.entries()) {
    const ring = mesh.vIdx();
    for (let s = 0; s < (index ? SIDES : 1); s++) {
      const angle = (s * 2 * Math.PI) / SIDES;
      const u = Math.cos(angle) * across * reach;
      const v = Math.sin(angle) * along * reach;
      // East of south is a statue's right hand: (-forward.y, forward.x) for one facing south is (1, 0).
      const x = center.x - forward.y * u + forward.x * v;
      const y = center.y + forward.x * u + forward.y * v;
      mesh.addVertex(x, y, center.z, 0, 0, 1, color, alpha);
      if (!index) continue;
      const a = ring + s;
      const b = ring + ((s + 1) % SIDES);
      if (index === 1) mesh.indices.push(ring - 1, a, b);
      else mesh.indices.push(a - SIDES, b, b - SIDES, a - SIDES, a, b);
    }
  }
}

// Fraction of the pool, weight, color. Strong under the feet, clear at its edge.
const POOL: readonly Band[] = [
  [0, 1, pool],
  [0.3, 0.56, pool],
  [0.55, 0.22, hot],
  [0.8, 0.08, body],
  [1, 0, deep],
];

/** Scene effect 11: the walls blend from dusk to the signature color, the pool stays as it is. */
export function buildStatueBeams(baseZ: number, light: StatueLight) {
  const mesh = createLobbyMeshBuilder();
  // Untextured UVs hold the chord power and a second packed HSL color. Only the mix changes per frame.
  const layers: number[] = [];
  const signature = light.palette.map(hslOf);
  const colors = [...DUSK, signature[core], signature[pool]];
  // Broadest first, so the narrower walls blend over it.
  for (const layer of [HALO, SHAFT, CORE]) {
    const first = mesh.vIdx();
    for (const [height, weight, stop] of layer.bands) {
      const { x, y, radius } = lightAtHeight(light, height);
      const alpha = weight * layer.strength * STATUE_BEAMS_ALPHA;
      const r = radius * layer.scale;
      const ring = mesh.vIdx();
      for (let s = 0; s < SIDES; s++) {
        const angle = (s * 2 * Math.PI) / SIDES;
        const nx = Math.cos(angle);
        const ny = Math.sin(angle);
        mesh.addVertex(x + nx * r, y + ny * r, baseZ + height, nx, ny, 0, colors[stop], alpha);
        layers.push(layer.power, signature[stop]);
        if (ring === first) continue;
        const a = ring + s;
        const b = ring + ((s + 1) % SIDES);
        mesh.indices.push(a - SIDES, b - SIDES, b, a - SIDES, b, a);
      }
    }
  }
  const { x, y, forward, radius } = light;
  addEllipse(
    mesh,
    // A little toward arrival, in front of the feet.
    { x: x + forward.x * 0.5, y: y + forward.y * 0.5, z: baseZ + 0.003 },
    forward,
    radius * 1.25,
    radius,
    POOL.map(([reach, weight, stop]) => [reach, weight * STATUE_BEAMS_ALPHA, colors[stop]]),
  );
  while (layers.length < mesh.vIdx() * 2) layers.push(0);
  const beams = mesh.toCommand('lobby-statue-beams', 7, {
    depth: 'read',
    blend: 'normal',
    shaderId: 'scene-effects',
    uniforms: { u_animParams: [11, 1, 0, 0] },
  });
  // Draw only the far wall so the models keep their native colors.
  beams.cullFace = 'front';
  return { ...beams, uvs: new Float32Array(layers) };
}
