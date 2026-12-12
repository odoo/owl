import {
  ComputationFlags,
  type ComputationAtom,
  updateComputation,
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
class Effect<O extends Owner | undefined> implements ComputationAtom {
  flags: number;
  runId = 0;
  value = undefined;
  sources?: ComputationAtom["sources"];
  lastSource?: ComputationAtom["lastSource"];
  depth?: number;
  cleanups?: Owner["cleanups"];
  errorTarget?: Owner["errorTarget"];

  constructor(
    private readonly parent: O,
    private readonly fn: () => unknown,
    flags: number,
    private readonly onError?: (owner: O, effect: ComputationAtom, error: unknown) => void
  ) {
    this.flags = flags | ComputationFlags.STALE;
    if (parent) {
      addCleanup(parent, this);
      if (!onError) this.errorTarget = parent.errorTarget;
    }
  }

  compute() {
    try {
      if (this.cleanups) {
        runCleanups(this);
        if (this.flags & ComputationFlags.DISPOSED) return;
      }
      const result = withOwner(this, this.fn);
      if (this.flags & ComputationFlags.RENDER) return;
      if (typeof result === "function") {
        addCleanup(this, result as () => void);
      } else if (isPromise(result)) {
        const run = this.runId;
        Promise.resolve(result).catch((error) => {
          // A retry or disposal ends this run's responsibility for the promise.
          if (
            error !== suspended &&
            this.runId === run &&
            !(this.flags & ComputationFlags.DISPOSED)
          ) {
            reportError(this, error);
          }
        });
      }
      // An async function wraps suspension in a rejected promise. Release
      // partial work now, even if the request never settles.
      if (this.flags & ComputationFlags.BLOCKED) runCleanups(this);
    } catch (error) {
      // A suspended run keeps its dependency edges for the retry.
      if (error === suspended) runCleanups(this);
      if (this.onError) this.onError(this.parent, this, error);
      else if (error !== suspended) reportError(this, error);
    } finally {
      // A callback can dispose its own scope, then acquire more resources.
      if (this.flags & ComputationFlags.DISPOSED) disposeEffect(this);
    }
  }
}

export function createOwnedEffect<O extends Owner | undefined>(
  parent: O,
  fn: () => unknown,
  flags: number,
  onError?: (owner: O, effect: ComputationAtom, error: unknown) => void
): ComputationAtom {
  return new Effect(parent, fn, flags, onError);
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
