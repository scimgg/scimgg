import type { Mesh3DCommand, RenderCommand } from '../../core/commands';

export interface Mesh3DBuckets {
  readonly opaque: Mesh3DCommand[];
  readonly sorted: Mesh3DCommand[];
  /** `drawOverActor` commands, opaque and translucent alike, in queue order. */
  readonly overActor: Mesh3DCommand[];
  readonly transparent: Mesh3DCommand[];
  readonly noDepth: Mesh3DCommand[];
}

/** Whether a command draws translucently (blended, not writing depth unless `readwrite`). */
export function isTranslucentMesh3D(command: Mesh3DCommand): boolean {
  return command.depth === 'read' || command.blend === 'normal';
}

export interface SortedBody {
  readonly sorted: readonly Mesh3DCommand[];
  readonly overActor: readonly Mesh3DCommand[];
}

/**
 * The sorted pass's commands one player body at a time (`Mesh3DCommand.playerBody`), in queue order. A
 * sorted body tests the scene's depth but writes its own only once its color is down, so two bodies in
 * one group would paint over each other by queue order, whichever is nearer. An effect whose body is not
 * drawn gets a group of its own.
 */
export function groupSortedBodies(
  sorted: readonly Mesh3DCommand[],
  overActor: readonly Mesh3DCommand[],
): readonly SortedBody[] {
  const single = (command: Mesh3DCommand) => command.playerBody === undefined;
  if (sorted.every(single) && overActor.every(single)) return [{ sorted, overActor }];
  const bodies = new Map<string | undefined, { sorted: Mesh3DCommand[]; overActor: Mesh3DCommand[] }>();
  const bodyOf = (command: Mesh3DCommand) => {
    let body = bodies.get(command.playerBody);
    if (!body) {
      body = { sorted: [], overActor: [] };
      bodies.set(command.playerBody, body);
    }
    return body;
  };
  for (const command of sorted) bodyOf(command).sorted.push(command);
  for (const command of overActor) bodyOf(command).overActor.push(command);
  return [...bodies.values()];
}

export function classifyMesh3DCommands(commands: readonly RenderCommand[]): Mesh3DBuckets {
  const opaque: Mesh3DCommand[] = [];
  const sorted: Mesh3DCommand[] = [];
  const overActor: Mesh3DCommand[] = [];
  const transparent: Mesh3DCommand[] = [];
  const noDepth: Mesh3DCommand[] = [];

  for (let i = 0; i < commands.length; i++) {
    const command = commands[i];
    if (command.kind !== 'mesh3d') {
      continue;
    }

    if (command.depth === 'none') {
      noDepth.push(command);
      continue;
    }

    if (command.depth === 'sorted') {
      sorted.push(command);
      continue;
    }

    if (command.drawOverActor) {
      overActor.push(command);
      continue;
    }

    if (isTranslucentMesh3D(command)) {
      transparent.push(command);
      continue;
    }

    opaque.push(command);
  }

  return { opaque, sorted, overActor, transparent, noDepth };
}
