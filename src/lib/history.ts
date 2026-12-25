/**
 * Undo and redo over whole states: what is on screen, what it was before, and
 * what was undone.
 *
 * The three are kept together, and changed in one call, because they are only
 * right together. When the stacks were React state and the present a ref that
 * an effect caught up afterwards, a second step taken before the first had been
 * drawn read the old ones and repeated it.
 *
 * Apart from the provider for the reason `save-queue.ts` is: it can be tested
 * without a browser.
 */

export interface History<T> {
  /**
   * Takes note of what is on screen now. The first state after a reset is the
   * starting point rather than a step, and a state that is the present one
   * already — an undo being drawn — is not a step either.
   */
  record(state: T): void;
  /** Steps back and returns the state to show, or null when there is none. */
  undo(): T | null;
  /** Puts back the last step undone, or returns null. */
  redo(): T | null;
  /** Forgets everything; the next `record` is a new starting point. */
  reset(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  /** Calls back after every change, for the buttons drawn from the two above. */
  subscribe(listener: () => void): () => void;
}

export function createHistory<T extends object>(limit: number): History<T> {
  let past: T[] = [];
  let present: T | null = null;
  let future: T[] = [];
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((listener) => listener());

  // By identity, part by part: an edit replaces the list it changes and leaves
  // the others as they were.
  const same = (a: T, b: T) => (Object.keys(b) as (keyof T)[]).every((key) => a[key] === b[key]);

  return {
    record(state) {
      if (present && same(present, state)) return;
      if (present) {
        past = [...past, present].slice(-limit);
        // A new edit is a new branch; whatever had been undone is gone.
        future = [];
      }
      present = state;
      changed();
    },
    undo() {
      const previous = past.at(-1);
      if (!previous || !present) return null;
      past = past.slice(0, -1);
      future = [present, ...future].slice(0, limit);
      present = previous;
      changed();
      return previous;
    },
    redo() {
      const next = future[0];
      if (!next || !present) return null;
      past = [...past, present].slice(-limit);
      future = future.slice(1);
      present = next;
      changed();
      return next;
    },
    reset() {
      past = [];
      present = null;
      future = [];
      changed();
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
