import { ComputationAtom, ComputationFlags, disposeComputation, untrack } from "./computations";
import { OwlError } from "./owl_error";

// Store computations directly. Rendering needs no disposer closure per binding.
type Cleanup = (() => void) | ComputationAtom;

export interface Owner {
  // A synchronous call may defer creating its lifetime until a hook needs it.
  materialize?(): Owner;
  cleanups?: Cleanup | Cleanup[];
  // A rendered scope supplies the destination for failures after setup.
  errorTarget?: {
    readonly componentName?: string;
    reportError(error: unknown): void;
    isDestroyed(): boolean;
  };
}

// undefined allows standalone effects. null marks a pure getter, even in untrack().
export let currentOwner: Owner | null | undefined;

export function getOwner() {
  const owner = readOwner();
  if (owner?.materialize) return (currentOwner = owner.materialize());
  return owner;
}

// Only for synchronous context reads that never keep the owner.
export function readOwner() {
  if (currentOwner === null) {
    throw new OwlError("Cannot create effects or acquire resources inside a computed getter");
  }
  return currentOwner;
}

export function withOwner<T, Args extends any[]>(
  owner: Owner | null | undefined,
  fn: (...args: Args) => T,
  ...args: Args
): T {
  const previous = currentOwner;
  currentOwner = owner;
  try {
    // Effect runs take no arguments. Rows and untrack take exactly one.
    if (!args.length) return (fn as Function)();
    if (args.length === 1) return (fn as Function)(args[0]);
    return fn(...args);
  } finally {
    currentOwner = previous;
  }
}

/** Release a resource when this effect runs again or its owner is destroyed. */
export function onCleanup(fn: () => void) {
  const owner = getOwner();
  if (!owner) {
    throw new OwlError("No active scope");
  }
  addCleanup(owner, fn);
}

export function addCleanup(owner: Owner, fn: Cleanup) {
  const previous = owner.cleanups;
  if (!previous) {
    owner.cleanups = fn;
  } else if (!Array.isArray(previous)) {
    owner.cleanups = [previous, fn];
  } else {
    previous.push(fn);
  }
}

export function removeCleanup(owner: Owner, fn: Cleanup) {
  const previous = owner.cleanups;
  if (previous === fn) {
    owner.cleanups = undefined;
  } else if (Array.isArray(previous)) {
    const index = previous.indexOf(fn);
    if (index >= 0) previous.splice(index, 1);
  }
}

// Detach before calling user code. A cleanup may itself dispose its owner.
export function runCleanups(owner: Owner) {
  const callbacks = owner.cleanups;
  if (!callbacks) return;
  owner.cleanups = undefined;
  untrack(() => withOwner(undefined, release, callbacks));
}

export function disposeEffect(effect: ComputationAtom) {
  disposeComputation(effect);
  effect.flags = ComputationFlags.DISPOSED;
  runCleanups(effect);
}

function releaseOne(cleanup: Cleanup) {
  if (typeof cleanup === "function") cleanup();
  else if (!(cleanup.flags & ComputationFlags.DERIVED)) disposeEffect(cleanup);
  else if (!cleanup.observers) disposeComputation(cleanup);
}

function release(callbacks: Cleanup | Cleanup[]) {
  if (!Array.isArray(callbacks)) {
    releaseOne(callbacks);
  } else {
    let errors: unknown[] | undefined;
    for (let i = callbacks.length - 1; i >= 0; i--) {
      try {
        releaseOne(callbacks[i]);
      } catch (e) {
        (errors ??= []).push(e);
      }
    }
    if (errors) {
      throw errors.length === 1 ? errors[0] : new AggregateError(errors);
    }
  }
}
