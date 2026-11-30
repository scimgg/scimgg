export const LOBBY_EFFECT_TOGGLES = [
  { key: 'nebula', label: 'Nebula Clouds', defaultAlpha: 0.12 },
  { key: 'farStars', label: 'Far Stars', defaultAlpha: 1 },
  { key: 'midStars', label: 'Mid Stars', defaultAlpha: 0.9 },
  { key: 'closeStars', label: 'Close Stars', defaultAlpha: 0.7 },
  { key: 'shootingStars', label: 'Shooting Stars', defaultAlpha: 1 },
  { key: 'ambientHaze', label: 'Ambient Haze (atmosphere)', defaultAlpha: 0.2 },
  { key: 'arenaFloorTiles', label: 'Floor Tiles', defaultAlpha: 0.03 },
  { key: 'boundaryGems', label: 'Boundary Gems', defaultAlpha: 0.3 },
  { key: 'statueBeams', label: 'Statue Beams', defaultAlpha: 0.094 },
  { key: 'plazaDust', label: 'Plaza Dust', defaultAlpha: 0.89 },
  { key: 'debris', label: 'Debris Chunks', defaultAlpha: 0.32 },
  { key: 'fallenColumns', label: 'Fallen Columns', defaultAlpha: 1 },
];

export function getLobbyEffectDefaults(): Record<string, number> {
  return Object.fromEntries(LOBBY_EFFECT_TOGGLES.map(({ key, defaultAlpha }) => [key, defaultAlpha]));
}
