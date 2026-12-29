/** Steps a run until `done`, and returns the steps taken. Fails by naming `what` never came, where a bare loop would hang. */
export function playUntil(what: string, done: () => boolean, step: () => unknown, budget = 200): number {
  for (let steps = 0; ; steps++) {
    if (done()) return steps;
    if (steps === budget) break;
    step();
  }
  throw new Error(`${what}: not within ${budget} ticks`);
}
