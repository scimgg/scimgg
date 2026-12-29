// Mesh builders take these peaks, and an effect at its default setting draws its mesh as built.
export const STAR_BELT_ALPHA = 0.34;
export const DEBRIS_ALPHA = 0.35;
export const ARENA_FLOOR_ALPHA = 0.34;
export const FALLEN_COLUMNS_ALPHA = 0.42;

export const LOBBY_EFFECT_TOGGLES = [
  { key: 'starBelt', label: 'Star Belt', defaultAlpha: STAR_BELT_ALPHA },
  { key: 'farStars', label: 'Far Stars', defaultAlpha: 1 },
  { key: 'midStars', label: 'Mid Stars', defaultAlpha: 0.9 },
  { key: 'closeStars', label: 'Close Stars', defaultAlpha: 0.7 },
  { key: 'shootingStars', label: 'Shooting Stars', defaultAlpha: 1 },
  { key: 'arenaFloorTiles', label: 'Floor Tiles', defaultAlpha: ARENA_FLOOR_ALPHA },
  { key: 'statueLight', label: 'Statue Lighting', defaultAlpha: 1 },
  { key: 'plazaDust', label: 'Plaza Dust', defaultAlpha: 0.89 },
  { key: 'debris', label: 'Debris Chunks', defaultAlpha: DEBRIS_ALPHA },
  { key: 'fallenColumns', label: 'Fallen Columns', defaultAlpha: FALLEN_COLUMNS_ALPHA },
];

export function getLobbyEffectDefaults(): Record<string, number> {
  return Object.fromEntries(LOBBY_EFFECT_TOGGLES.map(({ key, defaultAlpha }) => [key, defaultAlpha]));
}
