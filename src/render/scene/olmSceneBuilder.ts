import { configureEncounterScene } from './encounterSceneBuilder';
import { OlmSceneCompositor } from './OlmSceneCompositor';
import type { SceneBuilderOptions } from './sceneBuilderFactory';
import type { SceneBuilder } from './types';

export function createOlmSceneBuilder(options: Partial<SceneBuilderOptions> = {}): SceneBuilder {
  return configureEncounterScene(new OlmSceneCompositor(), options);
}
