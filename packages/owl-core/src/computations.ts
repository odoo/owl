import { OwlError } from "./owl_error";
import type { Owner } from "./ownership";
import { batched } from "./batched";

export interface ReactiveValue<TRead, TWrite = TRead> {
  (): TRead;
  /** Read the value without subscribing the current computation. */
  peek(): TRead;
  /**
   * Update the value of the reactive with a new value. If the new value is different
   * from the previous values, all computations that depends on this reactive will
   * be invalidated, and effects will rerun.
   */
  set(nextValue: TWrite): void;
}

/**
 * The `equals` option accepted by `signal` and `computed`: a custom equality
 * used to decide whether a new value should notify observers. Defaults to
 * `Object.is`. Pass `false` to disable the check entirely (every write or
 * recompute notifies, even with an identical value — useful for values that
 * are mutated in place). The function receives (previous, next) and runs
 * untracked: it can safely read reactive values without subscribing to them.
 */
export type Equals<T> = false | ((a: T, b: T) => boolean);

function neverEqual() {
  return false;
}

export function toEqualsFn<T>(equals: Equals<T> | undefined): (a: T, b: T) => boolean {
  if (equals === false) {
    return neverEqual;
  }
  if (!equals) {
    return Object.is;
  }
  // A custom equals runs while tracking may be active (inside a computed's
  // recompute, or a signal set() issued from an effect): run it untracked so
  // reading through reactive proxies does not register spurious dependencies
  // on the active computation.
  return (a, b) => {
    const previousComputation = currentComputation;
    currentComputation = undefined;
    try {
      return equals(a, b);
    } finally {
      currentComputation = previousComputation;
    }
  };
}

/**
 * `ComputationAtom.flags` packs the mutable state (low two bits) with two
 * immutable kind bits and the disposed bit of an effect, so a notified
 * observer is classified from a single property read. EXECUTED is 0: "needs
 * an update" is `flags & STATE_MASK`, and clearing the state bits marks a
 * computation as executed.
 */
export enum ComputationFlags {
  EXECUTED = 0,
  STALE = 1,
  PENDING = 2,
  STATE_MASK = 3,
  // Produced by `computed`: lazy, pulled by its readers, notifies downstream.
  DERIVED = 4,
  // Effect that re-runs synchronously in the write that invalidated it,
  // instead of being batched in the microtask flush (see `immediateEffect`).
  IMMEDIATE = 8,
  // Effect disposed by its own dispose function or by its parent: a run still
  // in progress unsubscribes again when it ends.
  DISPOSED = 16,
  // Render effect (owl-runtime): queued separately and flushed before user
  // effects, in ascending `depth` order, so that a parent region runs (and
  // possibly disposes its children) before the children's own render effects.
  RENDER = 32,
  // Render effect currently running. A write to one of its sources during the
  // run (e.g. by a component it creates) marks it DIRTY, and it is queued
  // again when the run ends: otherwise, the write would be lost, as only an
  // executed computation is notified.
  RUNNING = 64,
  DIRTY = 128,
  // A tracked read suspended, even if an async function turned the throw into a rejection.
  BLOCKED = 256,
}

// One edge belongs to two ordered lists. A computation drops all its inputs
// together, but a source can lose an arbitrary reader in constant time.
class Link {
  nextSource?: Link;
  // The first reader points back to the last. Forward traversal ends at undefined.
  prev: Link = this;
  next?: Link;

  constructor(
    public source: Atom,
    readonly reader: ComputationAtom
  ) {}
}

export interface Atom<T = any> {
  observers?: Link;
  value: T;
}

export interface ComputationAtom<T = any> extends Atom<T>, Owner {
  compute: () => T;
  sources?: Link;
  lastSource?: Link;
  runId: number;
  // a combination of ComputationFlags
  flags: number;
  // render effects only: nesting depth of the region owning the effect
  depth?: number;
  // Only present while an async getter is active. Identity distinguishes
  // consecutive runs even when they return the very same promise.
  request?: { controller?: AbortController };
}

// Only tracked reads can suspend. A retry follows the usual dependency edges.
export const suspended = Symbol("suspended");

export const atomSymbol = Symbol("Atom");

let observers: ComputationAtom[] = [];
let renderObservers: ComputationAtom[] = [];
let immediateObservers: ComputationAtom[] = [];
let currentComputation: ComputationAtom | undefined;
let nextRunId = 0;
// Scratch space for the current synchronous run. Neither survives its return.
let reusable: Link | undefined;
let seenSources: Set<Atom> | undefined;

// Derived computations that were notified of a write while nothing observed
// them. Left alone, they would stay subscribed to their sources forever (a
// lazy computed with no observer never re-runs, so removeSources never fires
// for it): a long-lived signal would retain every discarded computed that
// ever read it. Disposal is deferred to the effect flush because "unobserved"
// can be transient — an effect queued by the same write may re-subscribe, and
// a computation being pulled lazily is unobserved while it recomputes — so
// the flush re-checks before disposing.
let pendingDisposals = new Set<ComputationAtom>();

export function createComputation(
  compute: () => any,
  flags: number = ComputationFlags.STALE
): ComputationAtom {
  return {
    flags,
    value: undefined,
    compute,
    sources: undefined,
    lastSource: undefined,
    observers: undefined,
    runId: 0,
  };
}

/** For the renderer. The token stays private to the reactive core. */
export function isSuspension(error: unknown): boolean {
  return error === suspended;
}

export function suspendReader(source: ComputationAtom): never {
  if (!currentComputation) {
    // A direct read can restart a request before the previous run's cleanup.
    pendingDisposals.delete(source);
    throw new OwlError("Cannot read a pending computed outside a tracked computation");
  }
  currentComputation.flags |= ComputationFlags.BLOCKED;
  throw suspended;
}

// All mutable inputs share one storage and notification rule. Proxies and
// computed values use the same edges but decide for themselves when to notify.
export function createAtom<T>(value: T): Atom<T> {
  return { value, observers: undefined };
}

export function readAtom<T>(atom: Atom<T>): T {
  const reader = currentComputation;
  if (!reader) return atom.value;
  const first = atom.observers;
  const lastReader = first?.prev.reader;
  if (lastReader === reader) return atom.value;
  // Only a nested computation can have subscribed since our own read.
  // Index this run's inputs on demand instead of scanning for each repeat.
  if (lastReader && lastReader.runId > reader.runId && reader.sources) {
    if (!seenSources) {
      seenSources = new Set();
      for (let link: Link | undefined = reader.sources; link; link = link.nextSource) {
        seenSources.add(link.source);
      }
    }
    if (seenSources.has(atom)) return atom.value;
  }
  seenSources?.add(atom);

  const link = reusable ?? new Link(atom, reader);
  if (reusable) {
    reusable = link.nextSource;
    link.source = atom;
    link.nextSource = link.next = undefined;
  }
  if (first) {
    link.prev = first.prev;
    first.prev.next = link;
    first.prev = link;
  } else {
    atom.observers = link.prev = link;
  }
  const last = reader.lastSource;
  if (last) last.nextSource = link;
  else reader.sources = link;
  reader.lastSource = link;
  return atom.value;
}

export function writeAtom<T>(atom: Atom<T>, next: T, equals: (a: T, b: T) => boolean = Object.is) {
  if (equals(atom.value, next)) return;
  atom.value = next;
  onWriteAtom(atom);
}

export function onWriteAtom(atom: Atom) {
  const first = atom.observers;
  // A bulk array operation can notify the same list once per index.
  // Its only reader is already queued. Running effects must still be dirtied.
  if (
    !first ||
    (!first.next && first.reader.flags === (ComputationFlags.RENDER | ComputationFlags.STALE))
  )
    return;
  notify(first);
}

function enqueueEffect(effect: ComputationAtom) {
  if (effect.flags & ComputationFlags.IMMEDIATE) immediateObservers.push(effect);
  else if (effect.flags & ComputationFlags.RENDER) renderObservers.push(effect);
  else observers.push(effect);
}

// Finish every queue before surfacing its first failure. Only a throw needs
// storage, including when a callback throws undefined.
type Failure = { error: unknown };

function runQueued(effect: ComputationAtom, failure?: Failure, loop = false) {
  try {
    if (loop) {
      const target = effect.errorTarget;
      const name = target?.componentName;
      const error = new OwlError("Detected a render loop" + (name ? " in " + name : ""));
      if (!target) throw error;
      target.reportError(error);
    } else {
      updateComputation(effect);
    }
  } catch (error) {
    failure ??= { error };
  }
  if (loop) {
    // Stay stale during error handling so the handler cannot restart the
    // loop. Keep dependencies so a later input change can recover.
    effect.flags &= ~ComputationFlags.STATE_MASK;
  }
  return failure;
}

type Observer = { reader: ComputationAtom; next?: Link };

function notify(link: Observer) {
  flushNotifications(markObservers(link));
}

// One collection mutation can change several reads. Mark all their readers
// before running an immediate effect or an abort handler, just as for one atom.
export function onWriteAtoms(atoms: (Atom | undefined)[]) {
  let aborts: AbortController[] | undefined;
  let changed = false;
  for (const atom of atoms) {
    if (atom?.observers) {
      changed = true;
      aborts = markObservers(atom.observers, aborts);
    }
  }
  if (changed) flushNotifications(aborts);
}

function markObservers(link: Observer | undefined, aborts?: AbortController[]) {
  while (link) {
    const ctx = link.reader;
    link = link.next;
    const flags = ctx.flags;
    if (flags & ComputationFlags.RUNNING) {
      ctx.flags = flags | ComputationFlags.DIRTY;
      continue;
    }
    if (!(flags & ComputationFlags.STATE_MASK)) {
      // EXECUTED
      if (flags & ComputationFlags.DERIVED) markDownstream(ctx);
      else enqueueEffect(ctx);
    }
    ctx.flags = (flags & ~ComputationFlags.STATE_MASK) | ComputationFlags.STALE;
    if (ctx.request) {
      if (ctx.request.controller) (aborts ??= []).push(ctx.request.controller);
      ctx.request = undefined;
    }
    if (flags & ComputationFlags.DERIVED && !ctx.observers) {
      pendingDisposals.add(ctx);
    }
  }
  return aborts;
}

function flushNotifications(aborts?: AbortController[]) {
  // An abort listener may synchronously read or write another signal.
  if (aborts) {
    for (const controller of aborts) controller.abort();
  }
  let failure: Failure | undefined;
  if (immediateObservers.length) {
    // A nested write drains its own queue.
    const pending = immediateObservers;
    immediateObservers = [];
    for (const effect of pending) failure = runQueued(effect, failure);
  }
  batchProcessEffects();
  if (failure) throw failure.error;
}

/**
 * Invalidates a derived computation as if one of its sources had been written:
 * it recomputes on its next read, and its readers re-run only if the new value
 * differs (according to its `equals` option).
 */
export function invalidateComputation(computation: ComputationAtom) {
  notify({ reader: computation });
}

/**
 * Runs the queued render effects, in ascending `depth` order. Running one may
 * queue others when, for example, a keyed row receives a new record.
 * Merge these into the rest of the queue so that the next
 * effect to run is always the one with the lowest depth (owl-runtime uses
 * this to run the effects of some kinds before others).
 */
function runRenderEffects() {
  if (!renderObservers.length) return;
  let failure: Failure | undefined;
  // Count only bindings that run again in this flush. Large lists and
  // separate updates pay no per-binding storage cost.
  const start = nextRunId;
  let retries: Map<ComputationAtom, number> | undefined;
  // A single write often wakes just one depth of bindings. Drain that
  // queue directly until a nested write could change the ordering.
  const initial = renderObservers;
  const depth = initial[0].depth;
  let same = 1;
  while (same < initial.length && initial[same].depth === depth) same++;
  let consumed = 0;
  if (same === initial.length) {
    renderObservers = [];
    while (consumed < same && !renderObservers.length)
      failure = runQueued(initial[consumed++], failure);
    if (!renderObservers.length) return failure;
  }
  // Depth includes the render phase. Preserve insertion order at equal depth.
  // Appending newly queued effects to their buckets avoids repeated sorts.
  const buckets = new Map<number, { items: ComputationAtom[]; index: number }>();
  let min = Infinity;
  if (consumed && consumed < initial.length) {
    min = depth!;
    buckets.set(min, { items: initial, index: consumed });
  }
  while (renderObservers.length || buckets.size) {
    if (renderObservers.length) {
      for (let i = 0; i < renderObservers.length; i++) {
        const item = renderObservers[i];
        const key = item.depth!;
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = { items: [], index: 0 };
          buckets.set(key, bucket);
        }
        bucket.items.push(item);
        if (key < min) min = key;
      }
      renderObservers = [];
    }
    const bucket = buckets.get(min)!;
    const item = bucket.items[bucket.index++];
    if (bucket.index === bucket.items.length) {
      buckets.delete(min);
      min = Infinity;
      for (const key of buckets.keys()) {
        if (key < min) min = key;
      }
    }
    let loop = false;
    if (item.runId > start && item.flags & ComputationFlags.STATE_MASK) {
      retries ??= new Map();
      const count = (retries.get(item) ?? 0) + 1;
      retries.set(item, count);
      loop = count > 100;
    }
    failure = runQueued(item, failure, loop);
  }
  return failure;
}

const batchProcessEffects = /* @__PURE__ */ batched(processEffects);
export function processEffects() {
  let failure = runRenderEffects();
  if (observers.length) {
    const pending = observers;
    observers = [];
    for (let i = 0; i < pending.length; i++) failure = runQueued(pending[i], failure);
  }
  if (pendingDisposals.size !== 0) {
    const candidates = pendingDisposals;
    pendingDisposals = new Set();
    for (const computation of candidates) {
      // Re-check: the effects above (or any read since the write) may have
      // re-subscribed to the candidate. Disposal marks it stale for the next read.
      if (!computation.observers) {
        disposeComputation(computation);
      }
    }
  }
  if (failure) throw failure.error;
}

export function getCurrentComputation() {
  return currentComputation;
}

export function updateComputation(computation: ComputationAtom) {
  const state = computation.flags & ComputationFlags.STATE_MASK;
  if (state === ComputationFlags.EXECUTED) {
    return;
  }
  if (state === ComputationFlags.PENDING) {
    for (let link = computation.sources; link; link = link.nextSource) {
      const source = link.source;
      if (!("compute" in source)) {
        continue;
      }
      updateComputation(source as ComputationAtom);
      // As soon as a source's recompute has marked us STALE (via onWriteAtom),
      // we already know this computation must re-run. Stop probing the rest of
      // the sources: any work they'd do is redundant, and worse, evaluating
      // them eagerly can surface errors from values the about-to-run body will
      // not actually read (e.g. an `if (lastValue()) uppercase()` guard whose
      // upstream signal just went falsy).
      if ((computation.flags & ComputationFlags.STATE_MASK) === ComputationFlags.STALE) {
        break;
      }
    }
    // If the state is still not stale after processing the sources, none of
    // the dependencies have actually changed.
    if ((computation.flags & ComputationFlags.STATE_MASK) !== ComputationFlags.STALE) {
      computation.flags &= ~ComputationFlags.STATE_MASK; // EXECUTED
      return;
    }
  }
  // Reuse the detached links in read order. Nested runs have their own list.
  const previousComputation = currentComputation;
  const previousLinks = reusable;
  const previousSeen = seenSources;
  reusable = removeSources(computation);
  seenSources = undefined;
  currentComputation = computation;
  computation.runId = ++nextRunId;
  const isRender = computation.flags & ComputationFlags.RENDER;
  if (isRender) {
    computation.flags |= ComputationFlags.RUNNING;
  }
  try {
    computation.value = computation.compute();
  } finally {
    // mark executed even after a throw, as onWriteAtom only notifies an executed computation
    const flags = computation.flags;
    computation.flags =
      flags &
      ~(
        ComputationFlags.STATE_MASK |
        ComputationFlags.BLOCKED |
        ComputationFlags.RUNNING |
        ComputationFlags.DIRTY
      );
    if ((flags & (ComputationFlags.DIRTY | ComputationFlags.DISPOSED)) === ComputationFlags.DIRTY) {
      computation.flags |= ComputationFlags.STALE;
      renderObservers.push(computation);
      batchProcessEffects();
    }
    reusable = previousLinks;
    seenSources = previousSeen;
    currentComputation = previousComputation;
  }
}

function removeSources(computation: ComputationAtom, disposing = false) {
  const sources = computation.sources;
  if (!sources) return;
  computation.sources = computation.lastSource = undefined;
  for (let link: Link | undefined = sources; link; link = link.nextSource) {
    const { source, prev, next }: Link = link;
    if (source.observers === link) source.observers = next;
    else prev.next = next;
    if (source.observers) {
      (next ?? source.observers).prev = prev;
      continue;
    }
    if (disposing) {
      const derived = source as ComputationAtom;
      if (derived.flags & ComputationFlags.DERIVED) disposeComputation(derived);
    } else if (source.value === suspended) {
      // A retry can read the same pending request. Check again after the flush.
      pendingDisposals.add(source as ComputationAtom);
      batchProcessEffects();
    }
  }
  return sources;
}

export function disposeComputation(computation: ComputationAtom) {
  removeSources(computation, true);
  // Mark as stale so it recomputes correctly if ever re-used (shared computed case)
  computation.flags = (computation.flags & ~ComputationFlags.STATE_MASK) | ComputationFlags.STALE;
  if (computation.request) {
    const { controller } = computation.request;
    computation.request = undefined;
    controller?.abort();
  }
}

function markDownstream(computation: ComputationAtom) {
  if (!computation.observers) return;
  const stack: ComputationAtom[] = [computation];
  let current: ComputationAtom | undefined;
  while ((current = stack.pop())) {
    for (let link = current.observers; link; link = link.next) {
      const observer = link.reader;
      const flags = observer.flags;
      // Collect dead branches before the staleness short-circuit below: an
      // already-stale unobserved derived still needs to be unsubscribed.
      if (flags & ComputationFlags.DERIVED && !observer.observers) {
        pendingDisposals.add(observer);
      }
      if (flags & ComputationFlags.RUNNING) {
        observer.flags = flags | ComputationFlags.DIRTY;
        continue;
      }
      if (flags & ComputationFlags.STATE_MASK) {
        continue;
      }
      // the state bits are 0 (EXECUTED) here
      observer.flags = flags | ComputationFlags.PENDING;
      if (flags & ComputationFlags.DERIVED) {
        if (observer.observers) stack.push(observer);
      } else {
        enqueueEffect(observer);
      }
    }
  }
}

export function untrack<T>(fn: (...args: any[]) => T): T {
  const previousComputation = currentComputation;
  if (!previousComputation) return fn();
  currentComputation = undefined;
  try {
    return fn();
  } finally {
    currentComputation = previousComputation;
  }
}
