import { OwlError } from "./owl_error";
import {
  createAtom,
  atomSymbol,
  ComputationFlags,
  Equals,
  invalidateComputation,
  readAtom,
  writeAtom,
  onWriteAtom,
  ReactiveValue,
  toEqualsFn,
} from "./computations";
import { shallowProxy } from "./proxy";
import type { Constructor } from "./types";

export interface Signal<T> extends ReactiveValue<T> {
  /**
   * Update the value of the signal with a new value. If the new value is different
   * from the previous values, all computations that depends on this signal will
   * be invalidated, and effects will rerun.
   */
  set(nextValue: T): void;
}

// TValue is the type held by the signal, TElem the type carried by the
// (phantom) `type` option: they only differ for collection signals, where
// `type` names the element type while `equals` compares whole collections.
interface SignalOptions<TValue, TElem = TValue> {
  type?: TElem;
  /** Custom equality used by `set` to decide whether to notify (see Equals). */
  equals?: Equals<TValue>;
}

// Collection equality compares the caller's inputs. Store the shallow proxy
// before notifying so synchronous readers already see the new collection.
function collectionSignal<T extends object>(raw: T, equals?: Equals<T>): Signal<T> {
  const equal = toEqualsFn(equals);
  const result = signal(shallowProxy(raw), { equals: false });
  const set = result.set;
  result.set = (next) => {
    if (equal(raw, next)) return;
    const wrapped = shallowProxy(next);
    raw = next;
    set(wrapped);
  };
  return result;
}

function triggerSignal(value: ReactiveValue<any, any>): void {
  const atom = typeof value === "function" ? (value as any)[atomSymbol] : undefined;
  if (atom?.flags & ComputationFlags.DERIVED) {
    // a computed: its getter may read something that is not reactive
    invalidateComputation(atom);
  } else if (atom) {
    onWriteAtom(atom);
  } else {
    throw new OwlError(`Value is not a signal or a computed (${value})`);
  }
}

/**
 * Create a signal meant to receive an element through t-ref. It starts at null
 * and is typed as `Signal<HTMLElement | null>` (or narrower if a constructor
 * is given): `myRef = signal.ref()` or `inputRef = signal.ref(HTMLInputElement)`.
 */
function signalRef(): Signal<HTMLElement | null>;
function signalRef<T extends Constructor<HTMLElement>>(type: T): Signal<InstanceType<T> | null>;
function signalRef(): Signal<any> {
  return signal(null);
}

function signalArray<T>(): Signal<T[]>;
function signalArray<T>(initialValue: T[], options?: { equals?: Equals<T[]> }): Signal<T[]>;
function signalArray<T>(initialValue: NoInfer<T>[], options: SignalOptions<T[], T>): Signal<T[]>;
function signalArray<T>(initialValue: T[] = [], options: SignalOptions<T[], T> = {}): Signal<T[]> {
  return collectionSignal(initialValue, options.equals);
}

function signalObject<T extends Record<PropertyKey, any>>(): Signal<T>;
function signalObject<T extends Record<PropertyKey, any>>(
  initialValue: T,
  options?: { equals?: Equals<T> }
): Signal<T>;
function signalObject<T extends Record<PropertyKey, any>>(
  initialValue: NoInfer<T>,
  options: SignalOptions<T>
): Signal<T>;
function signalObject<T extends Record<PropertyKey, any>>(
  initialValue: T = {} as T,
  options: SignalOptions<T> = {}
): Signal<T> {
  return collectionSignal(initialValue, options.equals);
}

interface MapSignalOptions<K, V> {
  name?: string;
  keyType?: K;
  valueType?: V;
  /** Custom equality used by `set` to decide whether to notify (see Equals). */
  equals?: Equals<Map<K, V>>;
}

function signalMap<K, V>(): Signal<Map<K, V>>;
function signalMap<K, V>(
  initialValue: Map<K, V>,
  options?: { name?: string; equals?: Equals<Map<K, V>> }
): Signal<Map<K, V>>;
function signalMap<K, V>(
  initialValue: NoInfer<Map<K, V>>,
  options: MapSignalOptions<K, V>
): Signal<Map<K, V>>;
function signalMap<K, V>(
  initialValue: Map<K, V> = new Map(),
  options: MapSignalOptions<K, V> = {}
): Signal<Map<K, V>> {
  return collectionSignal(initialValue, options.equals);
}

function signalSet<T>(): Signal<Set<T>>;
function signalSet<T>(initialValue: Set<T>, options?: { equals?: Equals<Set<T>> }): Signal<Set<T>>;
function signalSet<T>(
  initialValue: Set<NoInfer<T>>,
  options: SignalOptions<Set<T>, T>
): Signal<Set<T>>;
function signalSet<T>(
  initialValue: Set<T> = new Set(),
  options: SignalOptions<Set<T>, T> = {}
): Signal<Set<T>> {
  return collectionSignal(initialValue, options.equals);
}

function signal<T>(value: T, options?: { equals?: Equals<T> }): Signal<T>;
function signal<T>(value: NoInfer<T>, options: SignalOptions<T>): Signal<T>;
function signal<T>(value: T, options: SignalOptions<T> = {}): Signal<T> {
  const atom = createAtom(value);
  const equals = toEqualsFn(options.equals);
  const read = () => readAtom(atom);
  read[atomSymbol] = atom;
  read.peek = () => atom.value;
  read.set = (next: T) => writeAtom(atom, next, equals);
  return read;
}

// Keep the factories on the public function without rooting them in
// applications that import only other reactive primitives.
const api = /* @__PURE__ */ Object.assign(signal, {
  trigger: triggerSignal,
  ref: signalRef,
  Array: signalArray,
  Map: signalMap,
  Object: signalObject,
  Set: signalSet,
});
export { api as signal };
