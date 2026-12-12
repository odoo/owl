import {
  atomSymbol,
  ComputationFlags,
  getCurrentComputation,
  suspended,
  suspendReader,
  Equals,
  onReadAtom,
  onWriteAtom,
  ReactiveValue,
  toEqualsFn,
  untrack,
  updateComputation,
  createComputation,
} from "./computations";
import { OwlError } from "./owl_error";
import { addCleanup, currentOwner, withOwner } from "./ownership";

interface ComputedOptions<TRead, TWrite = TRead> {
  set?(value: TWrite): void;
  /**
   * Custom equality used after a recompute to decide whether observers should
   * be notified (see Equals). Useful when the getter builds a fresh object
   * each time (e.g. a filtered array): with a structural equality such as
   * `shallowEqual`, an equal result stops the propagation.
   */
  equals?: Equals<TRead>;
}

function readonlySetter(): never {
  throw new OwlError(
    "Cannot write to a read-only computed value. Pass a `set` option to make it writable."
  );
}

/** Request cancellation only when the producer can use it, before the first await. */
export function getAbortSignal(): AbortSignal {
  const computation = getCurrentComputation();
  if (!computation || !(computation.flags & ComputationFlags.DERIVED)) {
    throw new OwlError("getAbortSignal requires a computed getter");
  }
  const request = (computation.request ??= {});
  return (request.controller ??= new AbortController()).signal;
}

function isPromise<T>(value: T | PromiseLike<T>): value is PromiseLike<T> {
  return value != null && typeof (value as PromiseLike<T>).then === "function";
}

export function computed<TRead, TWrite = TRead>(
  getter: () => TRead | PromiseLike<TRead>,
  options: ComputedOptions<TRead, TWrite> = {}
): ReactiveValue<TRead, TWrite> {
  const equalsFn = toEqualsFn(options.equals);
  let state: "initial" | "ready" | "failed" | "waiting" = "initial";

  const computation = createComputation(() => {
    const previous = state;
    let value: unknown;
    computation.flags &= ~ComputationFlags.BLOCKED;
    try {
      const result = withOwner(null, getter);
      if (computation.flags & ComputationFlags.BLOCKED) {
        // An async function wraps a thrown token in a rejected promise. The
        // dependency already provides our wakeup, so ignore this run's result.
        if (isPromise(result)) Promise.resolve(result).catch(() => {});
        state = "waiting";
        value = suspended;
      } else if (isPromise(result)) {
        const request = (computation.request ??= {});
        const settle = (result: unknown, failed: boolean) => {
          if (computation.request !== request) return;
          // A derived dependency might have changed before this microtask.
          // Pull it first. An actual change invalidates this run.
          if (computation.flags & ComputationFlags.PENDING) updateComputation(computation);
          if (computation.request !== request) return;
          computation.request = undefined;
          computation.value = result;
          state = failed ? "failed" : "ready";
          onWriteAtom(computation);
        };
        Promise.resolve(result).then(
          (value) => settle(value, false),
          (error) => settle(error, true)
        );
        state = "waiting";
        value = suspended;
      } else {
        if (previous === "ready" && equalsFn(computation.value, result)) return computation.value;
        state = "ready";
        value = result;
      }
    } catch (error) {
      state = error === suspended ? "waiting" : "failed";
      value = error;
    }
    if (previous !== "initial" && !(previous === "waiting" && state === "waiting")) {
      onWriteAtom(computation);
    }
    return value;
  }, ComputationFlags.DERIVED | ComputationFlags.STALE);

  function readComputed() {
    if (computation.flags & ComputationFlags.STATE_MASK) updateComputation(computation);
    onReadAtom(computation);
    if (state === "waiting") suspendReader(computation);
    if (state === "failed") throw computation.value;
    return computation.value;
  }
  readComputed[atomSymbol] = computation;
  readComputed.peek = () => untrack(readComputed);
  readComputed.set = options.set ?? readonlySetter;

  if (currentOwner) addCleanup(currentOwner, computation);

  return readComputed;
}
