/** The event that carries one of the collapsing floor's server-played sounds (`WardensAudioCue`). */
export const WARDENS_AUDIO_EVENT = 'wardens_audio';
/** Two ticks before a row starts to fall, four ticks after, and ten ticks after. */
export type WardensAudioCue = 'rowWarning' | 'rowDown' | 'rowSettled';
