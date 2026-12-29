import { getWeaponAnimationSetWithFallbacks } from '../../data/weaponAnimations';
import {
  DEFAULT_MALE_APPEARANCE,
  type PlayerEquipment,
  type PlayerModelLoader,
} from '../../rs/model/PlayerModelLoader';
import type { AnimationSystem } from '../core/animation';
import { firstFrameBasedSequence } from '../player/playerBody';
import { projectWidgetModel, WIDGET_MODEL_SCALE } from '../widgetModel/widgetModelMesh';
import { createWidgetModelRenderer } from '../widgetModel/widgetModelRenderer';

// A slight turn towards the middle of the lineup, left to right. Rotations are
// incremental on the one posed body (absolute angles 1920, 1984, 64 and 160).
const turns = [1920, 64, 128, 96];
type KitPortraits = readonly HTMLCanvasElement[];

// Role equipment is immutable registry data. Reopening setup or using a kit twice costs no new draws.
const portraits = new WeakMap<PlayerEquipment, KitPortraits>();

/** Reopening setup should show a warm portrait immediately, without flashing the equipment grid. */
export function cachedPartnerPortraits(kits: readonly PlayerEquipment[]) {
  const result = new Map<PlayerEquipment, KitPortraits>();
  for (const kit of kits) {
    const image = portraits.get(kit);
    if (image) result.set(kit, image);
  }
  return result;
}

/** Pose each kit once. No WebGL context lives past this batch. */
export function partnerPortraits(
  kits: readonly PlayerEquipment[],
  loader: PlayerModelLoader,
  animations: AnimationSystem,
) {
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
        const views: HTMLCanvasElement[] = [];
        for (const turn of turns) {
          model.rotate(turn);
          model.calculateBounds();
          // Fit weapons and headgear as well as the body. Anchor the feet, not
          // the midpoint, so a shorter kit doesn't float above the others.
          const bottom = Math.max(6, model.maxY + 3);
          const height = Math.max(248 + bottom, model.height + 8 + bottom, (model.maxX - model.minX + 16) * 1.5);
          const width = height / 1.5;
          const box = { x: -(model.maxX + model.minX) / 2, y: height / 2 - bottom, width, height };
          const lit = model.computeLitColors(105, 980, -16, -22, -64);
          const batch = projectWidgetModel(model, lit, { zoom: WIDGET_MODEL_SCALE, orthographic: true }, box, 1, 1);
          if (!batch.positions.length) break;
          renderer.draw([batch], width, height, 176, 264);
          // Copy before reusing the renderer, without pixel readback or PNG encoding.
          const image = document.createElement('canvas');
          image.width = canvas.width;
          image.height = canvas.height;
          const context = image.getContext('2d');
          if (!context) break;
          context.drawImage(canvas, 0, 0);
          views.push(image);
        }
        if (canvas.getContext('webgl2')?.isContextLost()) break;
        if (views.length !== turns.length) continue;
        portraits.set(kit, views);
        result.set(kit, views);
      } catch {
        // A missing model or pose leaves just this kit on its equipment preview.
      }
    }
  } finally {
    renderer.dispose();
  }
  return result;
}
