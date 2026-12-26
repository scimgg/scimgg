import { getWeaponAnimationSetWithFallbacks } from '../../data/weaponAnimations';
import {
  DEFAULT_MALE_APPEARANCE,
  type PlayerEquipment,
  type PlayerModelLoader,
} from '../../rs/model/PlayerModelLoader';
import type { AnimationSystem } from '../core/animation';
import { firstFrameBasedSequence } from '../player/playerBody';
import { projectWidgetModel } from '../widgetModel/widgetModelMesh';
import { createWidgetModelRenderer } from '../widgetModel/widgetModelRenderer';

// Role equipment is immutable registry data. Reopening setup or using a kit twice costs no new draws.
const portraits = new WeakMap<PlayerEquipment, HTMLCanvasElement>();

/** Reopening setup should show a warm portrait immediately, without flashing the equipment grid. */
export function cachedPartnerPortraits(kits: readonly PlayerEquipment[]) {
  const result = new Map<PlayerEquipment, HTMLCanvasElement>();
  for (const kit of kits) {
    const image = portraits.get(kit);
    if (image) result.set(kit, image);
  }
  return result;
}

/** Draw the first standing frame once per kit. No WebGL context lives past this batch. */
export function partnerPortraits(
  kits: readonly PlayerEquipment[],
  loader: PlayerModelLoader,
  animations: AnimationSystem,
): ReadonlyMap<PlayerEquipment, HTMLCanvasElement> {
  const result = cachedPartnerPortraits(kits);
  const missing = [...new Set(kits)].filter((kit) => !result.has(kit));
  if (!missing.length || !animations.isInitialized()) return result;

  const canvas = document.createElement('canvas');
  const renderer = createWidgetModelRenderer(canvas);
  if (!renderer) return result;
  try {
    for (const kit of missing) {
      try {
        const body = loader.loadPlayerModel(DEFAULT_MALE_APPEARANCE, kit);
        if (!body) continue;
        const idle = firstFrameBasedSequence(
          animations,
          getWeaponAnimationSetWithFallbacks(kit.weapon).map((set) => set.idle),
        );
        const frame = idle && animations.loadFrame(idle.frameIds[0]);
        if (!frame) continue;
        const model = body.mergedModel;
        model.animate(frame);
        model.rotate(1968);
        model.calculateBounds();
        // Light the standing pose from the upper left, rather than reusing the unposed body's shading.
        const lit = model.computeLitColors(78, 780, -38, -46, -48);
        // Fit the whole width and the upper body, including tall hats and two-handers.
        // Keep extra torso below the bust for taller touch rows to reveal.
        const padding = 8;
        const width = Math.max(104, model.height + padding - 112, model.maxX - model.minX + 2 * padding);
        const height = (width * 3) / 2;
        const box = {
          x: -(model.maxX + model.minX) / 2,
          y: model.height + padding - height / 2,
          width,
          height,
        };
        const batch = projectWidgetModel(model, lit, { zoom: 512, orthographic: true }, box, 1, 1);
        if (!batch.positions.length) continue;
        renderer.draw([batch], width, height, 192, 288);
        if (canvas.getContext('webgl2')?.isContextLost()) break;
        // Copy before drawing the next kit, without synchronous pixel readback or PNG encoding.
        const image = document.createElement('canvas');
        image.width = canvas.width;
        image.height = canvas.height;
        const context = image.getContext('2d');
        if (!context) continue;
        context.drawImage(canvas, 0, 0);
        portraits.set(kit, image);
        result.set(kit, image);
      } catch {
        // A missing model or pose leaves just this kit on its equipment preview.
      }
    }
  } finally {
    renderer.dispose();
  }
  return result;
}
