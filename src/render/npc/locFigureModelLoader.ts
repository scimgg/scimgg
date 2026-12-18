import type { OLM_LOC_FIGURE } from '../../npcs/olm/constants';
import { LocModelType } from '../../rs/config/loctype/LocModelType';
import type { LocTypeLoader } from '../../rs/config/loctype/LocTypeLoader';
import { NpcType } from '../../rs/config/npctype/NpcType';
import type { NpcTypeLoader } from '../../rs/config/npctype/NpcTypeLoader';
import type { ModelLoader } from '../../rs/model/ModelLoader';
import { NpcModelLoader } from '../../rs/model/NpcModelLoader';
import type { AnimationSystem } from '../core/animation';

/** All three loaders must read from the same cache. */
export interface LocFigureModelLoaders {
  npcModels: NpcModelLoader;
  locTypes: LocTypeLoader;
  models: ModelLoader;
}

/** Each active Olm LOC holds the body part followed by a section of the cave wall. */
function olmPartModels(locTypes: LocTypeLoader, locId: number) {
  const locType = locTypes.load(locId);
  const ids = locType.types ? locType.models?.[locType.types.indexOf(LocModelType.NORMAL)] : locType.models?.[0];
  if (ids?.length !== 2) throw new Error(`Expected body and wall models for LOC ${locId}`);
  if (locType.isRotated || [locType.modelSizeX, locType.modelSizeHeight, locType.modelSizeY].some((s) => s !== 128)) {
    throw new Error(`LOC ${locId} is mirrored or resized, which the figure does not draw`);
  }
  return { locType, body: ids[0], wall: ids[1] };
}

/** Fit one figure before the NPC loader merges, lights and animates it. */
function olmStatueModels(
  models: ModelLoader,
  figure: typeof OLM_LOC_FIGURE,
  ids: { head: number; wall: number; left: number; right: number },
  animation?: AnimationSystem,
): ModelLoader {
  return {
    getModel(id) {
      const model = models.getModel(id);
      if (!model) return undefined;
      if (id === ids.left || id === ids.right) {
        // Pose both hands once. computeAnimationTables consumes their skin labels, so the head's
        // idle can animate the merged figure without also moving the claws' same-numbered joints.
        const left = id === ids.left;
        const { idleSeqId } = left ? figure.leftClaw : figure.rightClaw;
        const first = animation?.loadSeqType(idleSeqId)?.frameIds?.[0];
        const frame = first === undefined ? undefined : animation?.loadFrame(first);
        if (!frame) return undefined;
        model.computeAnimationTables();
        model.animate(frame);
        // Cache 2772: the two posed wrists have different pivots and spans. Place the fingertips
        // just ahead of the rock and bring the thumbs in to the neck. Olm's left is the viewer's right.
        if (left) {
          model.resize(82, 144, 94);
          model.translate(213, 0, -30);
        } else {
          model.resize(108, 156, 110);
          model.translate(-365, -43, -30);
        }
      } else if (id === ids.wall) {
        // A low crystal surround rather than a full-height wall: leave the horns against the sky and
        // fit the 640 by 1024 model-unit slab between the neighboring statues. Resize uses 128 = 1.
        model.resize(112, 82, 72);
      } else if (id === ids.head && model.vertexSkins) {
        // Cache 2772, model 32523: the last three neck rings flare below the room floor. Lobby glass
        // doesn't occlude them. Fix them to the rock at the idle's base (about 110 units forward of
        // the rest pose) so the body and its clickbox end together, without touching the moving head.
        for (let i = 0; i < model.verticesCount; i++) {
          const skin = model.vertexSkins[i];
          if (skin !== 66 && skin !== 69 && skin !== 72) continue;
          model.vertexSkins[i] = -1;
          model.verticesY[i] = 0;
          model.verticesZ[i] -= 110;
        }
      }
      // Unlike the cave floor, lobby glass doesn't hide the underside of the wall and forearms.
      if (id !== ids.head) {
        for (let i = 0; i < model.verticesCount; i++) model.verticesY[i] = Math.min(0, model.verticesY[i]);
      }
      return model;
    },
  };
}

/**
 * An NPC model loader that draws NPC `npcTypeId` as `figure`: the NPC type keeps its name, size and
 * menu, with the LOC model's ids, recolors and lighting and the figure's idle. The lobby and portrait
 * each position the figure themselves, so the LOC's map offset does not apply.
 */
export function locFigureModelLoader(
  npcTypeId: number,
  figure: typeof OLM_LOC_FIGURE,
  { npcModels, locTypes, models }: LocFigureModelLoaders,
  animation?: AnimationSystem,
): NpcModelLoader {
  const npcType = npcModels.loadNpcType(npcTypeId);
  if (!npcType) throw new Error(`NPC ${npcTypeId} did not load`);
  const { locType, body: head, wall } = olmPartModels(locTypes, figure.locId);
  const { body: left } = olmPartModels(locTypes, figure.leftClaw.locId);
  const { body: right } = olmPartModels(locTypes, figure.rightClaw.locId);

  const figureType: NpcType = Object.assign(Object.create(NpcType.prototype) as NpcType, npcType, {
    modelIds: [head, wall, left, right],
    recolorFrom: locType.recolorFrom,
    recolorTo: locType.recolorTo,
    retextureFrom: locType.retextureFrom,
    retextureTo: locType.retextureTo,
    ambient: locType.ambient,
    contrast: locType.contrast,
    widthScale: 128,
    heightScale: 128,
    idleSeqId: figure.idleSeqId,
  });
  const figureTypes: NpcTypeLoader = {
    load: (id) => {
      if (id !== npcTypeId) throw new Error(`The LOC ${figure.locId} figure loads only NPC ${npcTypeId}, not ${id}`);
      return figureType;
    },
    getCount: () => 1,
    clearCache: () => {},
  };
  return new NpcModelLoader(figureTypes, olmStatueModels(models, figure, { head, wall, left, right }, animation));
}
