/** What the page and the service worker say to each other. */

export type ToWorker =
  /** Take over from the running version now. Answered on the message's port only when refused: {@link ActivateRefusal}. */
  | { readonly type: 'offline-activate' }
  /** Download whatever is missing. Answered on the message's port: {@link DownloadAnswer}. */
  | { readonly type: 'offline-download' };

/** Taking over deletes files that another window may still be using, so only the last one open may ask for it. */
export type ActivateRefusal = 'other-windows-open';

export interface DownloadProgress {
  readonly receivedBytes: number;
  readonly totalBytes: number;
}

/** Progress, any number of times, then the result once. */
export type DownloadAnswer = DownloadProgress | { readonly ok: boolean };

/** Sent to every window while a version installs, which no message asked for. */
export type FromWorker = { readonly type: 'offline-progress' } & DownloadProgress;
