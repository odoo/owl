import {
  ComputationFlags,
  type ComputationAtom,
  updateComputation,
  createComputation,
  suspended,
} from "./computations";
import { isPromise } from "./utils";
import {
  type Owner,
  addCleanup,
  disposeEffect,
  getOwner,
  removeCleanup,
  runCleanups,
  withOwner,
} from "./ownership";

export function effect<T>(fn: () => T) {
  return createEffect(fn, false);
}

/**
 * Like `effect`, but re-runs synchronously, as part of the write that
 * invalidated it, instead of being batched in a microtask. An immediate effect
 * reading two signals runs once per write and sees the intermediate state, so
 * prefer `effect` unless the synchronous timing is the point.
 */
export function immediateEffect<T>(fn: () => T) {
  return createEffect(fn, true);
}

/** Each run owns just the work done during that run. The parent owns the effect. */
export function createOwnedEffect<O extends Owner | undefined>(
  parent: O,
  fn: () => unknown,
  flags: number,
  onError?: (owner: O, effect: ComputationAtom, error: unknown) => void
) {
  const computation = createComputation(() => {
    try {
      if (computation.cleanups) {
        runCleanups(computation);
        if (computation.flags & ComputationFlags.DISPOSED) return;
      }
      const result = withOwner(computation, fn);
      if (typeof result === "function" && !(computation.flags & ComputationFlags.RENDER)) {
        addCleanup(computation, result as () => void);
      } else if (computation.errorTarget && isPromise(result)) {
        const target = computation.errorTarget;
        // A later run or disposal ends this run's responsibility for the promise.
        let active = true;
        addCleanup(computation, () => {
          active = false;
        });
        Promise.resolve(result).catch((error) => {
          if (active && error !== suspended) target.reportError(error);
        });
      }
    } catch (error) {
      // A suspended run keeps its dependency edges for the retry.
      if (error === suspended) runCleanups(computation);
      if (onError) onError(parent, computation, error);
      else if (error !== suspended) reportError(computation, error);
    } finally {
      // A callback can dispose its own scope, then acquire more resources.
      if (computation.flags & ComputationFlags.DISPOSED) disposeEffect(computation);
    }
  }, flags | ComputationFlags.STALE);
  if (parent) {
    addCleanup(parent, computation);
    if (!onError && parent.errorTarget) computation.errorTarget = parent.errorTarget;
  }
  return computation;
}

function reportError(effect: ComputationAtom, error: unknown) {
  if (!effect.errorTarget) throw error;
  effect.errorTarget.reportError(error);
}

function createEffect<T>(fn: () => T, immediate: boolean) {
  const parent = getOwner();
  const computation = createOwnedEffect(parent, fn, immediate ? ComputationFlags.IMMEDIATE : 0);
  try {
    updateComputation(computation);
  } catch (error) {
    // A standalone caller will never receive the disposer.
    if (!parent) disposeEffect(computation);
    throw error;
  }
  return () => {
    if (parent) removeCleanup(parent, computation);
    try {
      disposeEffect(computation);
    } catch (error) {
      reportError(computation, error);
    }
  };
}
