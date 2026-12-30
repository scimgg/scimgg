import { LogLevel, log } from '../../util/Logger';

const CATEGORY = 'Renderer';

/**
 * One scene's startup as opt-in debug log lines (`?logLevel=debug&logCategories=Renderer`), each
 * logged at most once per scene. Frame lines are written immediately before the first frame's scene
 * build and renderer submission, and again for the first frame once the scene is ready, so a halt
 * inside either leaves its checkpoint. "Renderer returned" is submission, not GPU completion. The
 * trace closes after the first ready frame returns or when its scene is replaced; if logging throws,
 * it closes instead of disturbing startup.
 */
export class StartupTrace {
  private readonly startMs = performance.now();
  private readonly logged = new Set<string>();
  private closed = false;
  private ready = false;
  private returned = false;

  private constructor(private readonly sceneKind: string) {}

  /** A trace for the scene of encounter `sceneKind`, or null while Renderer debug logging is off. */
  static create(sceneKind: string | undefined): StartupTrace | null {
    try {
      return log.isEnabled(LogLevel.DEBUG, CATEGORY) ? new StartupTrace(sceneKind ?? 'unknown') : null;
    } catch {
      return null;
    }
  }

  note(message: string): void {
    if (this.closed || this.logged.has(message)) return;
    this.logged.add(message);
    try {
      log.debug(CATEGORY, `Startup ${this.sceneKind} +${Math.round(performance.now() - this.startMs)}ms: ${message}`);
    } catch {
      this.closed = true;
    }
  }

  /**
   * Callers log or rethrow the original error. Keep thrown text out of the trace.
   * An error after the step finished belongs to whatever ran next.
   */
  failed(step: string): void {
    if (this.logged.has(`${step} finished`)) return;
    this.note(`${step} failed`);
  }

  sceneReady(): void {
    this.ready = true;
    this.note('scene ready');
  }

  /** Called immediately before a frame enters `stage`; logs only for the first and first ready frames. */
  frameStage(stage: 'scene build' | 'renderer submission'): void {
    if (this.returned && !this.ready) return;
    this.note(`${this.returned ? 'first ready frame' : 'first frame'}: ${stage} starting`);
  }

  /** The renderer returned from a frame. True once startup is complete and the trace can be dropped. */
  frameReturned(): boolean {
    if (this.returned && !this.ready) return this.closed;
    this.note(
      `${this.returned ? 'first ready frame' : 'first frame'}: renderer returned${this.ready ? '; startup complete' : ''}`,
    );
    this.returned = true;
    if (this.ready) this.closed = true;
    return this.closed;
  }

  abandon(): void {
    this.note('abandoned: scene replaced');
    this.closed = true;
  }
}
