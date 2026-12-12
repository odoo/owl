import {
  ComputationFlags,
  disposeComputation,
  updateComputation,
  createComputation,
  suspended,
} from "./computations";
import { addCleanup, getOwner, removeCleanup, runCleanups, withOwner } from "./ownership";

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

function createEffect<T>(fn: () => T, immediate: boolean) {
  const parent = getOwner();
  const computation = createComputation(
    () => {
      runCleanups(computation);
      if (computation.flags & ComputationFlags.DISPOSED) return;
      try {
        const result = withOwner(computation, fn);
        if (typeof result === "function") addCleanup(computation, result as () => void);
      } catch (error) {
        if (error !== suspended) throw error;
        // The run stopped partway through. Keep its reads for the retry.
        runCleanups(computation);
      } finally {
        // A callback can dispose its own scope, then read more signals or
        // return a cleanup. Release those too.
        if (computation.flags & ComputationFlags.DISPOSED) {
          dispose();
        }
      }
    },
    ComputationFlags.STALE | (immediate ? ComputationFlags.IMMEDIATE : 0)
  );

  function dispose() {
    if (parent) removeCleanup(parent, dispose);
    disposeComputation(computation);
    computation.flags = ComputationFlags.DISPOSED;
    runCleanups(computation);
  }

  if (parent) addCleanup(parent, dispose);
  try {
    updateComputation(computation);
  } catch (error) {
    // A standalone caller will never receive the disposer.
    if (!parent) dispose();
    throw error;
  }
  return dispose;
}
